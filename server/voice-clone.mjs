/** Local Qwen voice cloning with one persistent, demand-started worker. */
import { spawn } from 'node:child_process';
import { statSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const maxReferenceBytes = 8 * 1024 * 1024;
const maxBase64Length = 4 * Math.ceil(maxReferenceBytes / 3);
const maxRequestBytes = maxBase64Length + 16 * 1024;
const maxOutputBytes = 32 * 1024 * 1024;
const headerSize = 5;
const canceledWorkerGraceMs = 500;
const workerScript = fileURLToPath(new URL('./qwen_voice.py', import.meta.url));
const defaultModel = 'Qwen/Qwen3-TTS-12Hz-0.6B-Base';
const setupMessage = '本地 Qwen3-TTS 运行环境尚未就绪。请按项目中的 docs/qwen-voice.md 安装 Python 依赖和模型。';
const workerMessage = 'Qwen3-TTS 无法启动。请检查本地 Python、模型和设备配置。';
const synthesisMessage = 'Qwen3-TTS 生成失败。请检查参考录音和原文后重试。';

class VoiceCloneError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function canceled() {
  return new VoiceCloneError(499, '声音复刻已取消。');
}

function isFile(filename) {
  try { return statSync(filename, { throwIfNoEntry: false })?.isFile() ?? false; }
  catch { return false; }
}

function modelFilesReady(directory) {
  const tokenizer = join(directory, 'speech_tokenizer');
  return isFile(join(directory, 'config.json'))
    && (isFile(join(directory, 'model.safetensors')) || isFile(join(directory, 'model.safetensors.index.json')))
    && isFile(join(tokenizer, 'config.json')) && isFile(join(tokenizer, 'model.safetensors'));
}

function installedPython(runtime) {
  const layouts = [
    ['Scripts/python.exe', 'Lib/site-packages'],
    ['bin/python', 'lib/python3.12/site-packages'],
  ];
  for (const name of ['.venv', '.cpu-venv', '']) {
    const environment = join(runtime, name);
    for (const [binary, packages] of layouts) {
      const python = join(environment, binary);
      if (isFile(python) && ['qwen_tts', 'torch', 'transformers'].every(dependency =>
        isFile(join(environment, packages, dependency, '__init__.py')))) return python;
    }
  }
}

function runtimeConfig(root) {
  const runtime = join(root, '.voice-runtime');
  const pythonPath = process.env.PIS_QWEN_PYTHON?.trim();
  const envPython = pythonPath && (isAbsolute(pythonPath) || /[/\\]/.test(pythonPath) ? resolve(root, pythonPath) : pythonPath);
  const python = envPython || installedPython(runtime);
  const localModel = join(runtime, 'model');
  const envModel = process.env.PIS_QWEN_MODEL?.trim();
  const model = envModel || (modelFilesReady(localModel) ? localModel : envPython && defaultModel);
  if (!python || !model || (isAbsolute(python) && !isFile(python))) return { message: setupMessage };
  const modelId = /^Qwen\/Qwen3-TTS-12Hz-(?:0\.6B|1\.7B)-Base$/.test(model);
  const modelPath = modelId ? model : resolve(root, model);
  const device = process.env.PIS_QWEN_DEVICE?.trim().toLowerCase() || 'auto';

  if (envModel && !modelId && !modelFilesReady(modelPath)) return { message: '配置的 Qwen3-TTS Base 模型文件不完整。请检查 docs/qwen-voice.md。' };
  if (!['auto', 'cpu', 'cuda'].includes(device)) return { message: 'Qwen3-TTS 设备配置应为 auto、cpu 或 cuda。' };
  return { python, model: modelPath, device };
}

function pcmDuration(audio) {
  if (!Buffer.isBuffer(audio) || audio.length < 44 || audio.toString('latin1', 0, 4) !== 'RIFF'
      || audio.toString('latin1', 8, 12) !== 'WAVE' || audio.readUInt32LE(4) !== audio.length - 8) return 0;

  let sampleRate = 0;
  let frameSize = 0;
  let dataSize = 0;
  let offset = 12;
  while (offset + 8 <= audio.length) {
    const name = audio.toString('latin1', offset, offset + 4);
    const size = audio.readUInt32LE(offset + 4);
    const start = offset + 8;
    offset = start + size + (size % 2);
    if (offset > audio.length) return 0;
    if (name === 'fmt ') {
      if (frameSize || (size !== 16 && size !== 18) || audio.readUInt16LE(start) !== 1) return 0;
      const channels = audio.readUInt16LE(start + 2);
      sampleRate = audio.readUInt32LE(start + 4);
      frameSize = audio.readUInt16LE(start + 12);
      if (![1, 2].includes(channels) || sampleRate < 8000 || sampleRate > 48000 || frameSize !== channels * 2
          || audio.readUInt32LE(start + 8) !== sampleRate * frameSize || audio.readUInt16LE(start + 14) !== 16
          || (size === 18 && audio.readUInt16LE(start + 16) !== 0)) return 0;
    } else if (name === 'data') {
      if (!frameSize || dataSize || size === 0 || size % frameSize) return 0;
      dataSize = size;
    }
  }
  return offset === audio.length && dataSize ? dataSize / frameSize / sampleRate : 0;
}

function checkedText(value, message) {
  if (typeof value !== 'string' || value.length > 1000 || !value.trim() || [...value.trim()].length > 500
      || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\p{Cs}]/u.test(value)) {
    throw new VoiceCloneError(400, message);
  }
  return value.trim();
}

function checkedInput(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new VoiceCloneError(400, '声音复刻请求需要 JSON 对象。');
  const text = checkedText(body.text, '请输入 1–500 字的有效合成文字。');
  const referenceText = checkedText(body.referenceText, '请输入 1–500 字的参考录音原文。');
  const { language, referenceAudio } = body;
  if (language !== 'zh-CN' && language !== 'en-US') throw new VoiceCloneError(400, '声音复刻支持中文和英文。');
  const waveMessage = '请提供 1–30 秒、8–48 kHz、单声道或双声道的 16 位 PCM WAV 参考录音。';
  if (typeof referenceAudio !== 'string') throw new VoiceCloneError(400, waveMessage);
  if (referenceAudio.length > maxBase64Length) throw new VoiceCloneError(413, '参考录音超过 8 MiB。');
  if (referenceAudio.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(referenceAudio)) throw new VoiceCloneError(400, waveMessage);
  const bytes = Buffer.from(referenceAudio, 'base64');
  if (bytes.length > maxReferenceBytes) throw new VoiceCloneError(413, '参考录音超过 8 MiB。');
  const duration = pcmDuration(bytes);
  if (duration < 1 || duration > 30 || bytes.toString('base64') !== referenceAudio) throw new VoiceCloneError(400, waveMessage);
  return { text, language, referenceAudio, referenceText };
}

function readJson(req, signal) {
  return new Promise((resolveBody, rejectBody) => {
    const chunks = [];
    let size = 0;
    const cleanUp = () => {
      req.off('data', data);
      req.off('end', end);
      signal.removeEventListener('abort', abort);
    };
    const fail = error => {
      cleanUp();
      chunks.length = 0;
      req.resume();
      rejectBody(error);
    };
    const abort = () => fail(signal.reason);
    const data = chunk => {
      size += chunk.length;
      if (size > maxRequestBytes) fail(new VoiceCloneError(413, '参考录音超过 8 MiB。'));
      else chunks.push(chunk);
    };
    const end = () => {
      cleanUp();
      req.off('error', fail);
      try { resolveBody(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks, size)))); }
      catch { rejectBody(new VoiceCloneError(400, '声音复刻请求的 JSON 格式无效。')); }
    };
    req.once('error', fail);
    req.on('data', data);
    req.once('end', end);
    signal.addEventListener('abort', abort, { once: true });
    if (signal.aborted) abort();
  });
}

function startWorker(config, { onReady, onClose }) {
  const child = spawn(config.python, ['-I', '-u', workerScript, config.model, config.device], {
    shell: false,
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'ignore'],
    env: { ...process.env, HF_HUB_OFFLINE: '1', TRANSFORMERS_OFFLINE: '1', HF_HUB_DISABLE_TELEMETRY: '1', DO_NOT_TRACK: '1' },
  });
  let ready = false;
  let header;
  let stopping = false;
  let workerError;
  let pending;
  let finish;
  const closed = new Promise(resolveClose => { finish = resolveClose; });

  function stop(error) {
    if (stopping) return;
    stopping = true;
    workerError = error;
    child.kill('SIGKILL');
    child.stdin.destroy();
    child.stdout.destroy();
  }

  function complete(error, wav) {
    if (!pending) return;
    const { rejectJob, resolveJob, signal, cancel } = pending;
    pending = undefined;
    signal.removeEventListener('abort', cancel);
    if (error) rejectJob(error);
    else resolveJob(wav);
  }

  function send() {
    if (!pending || stopping) return;
    const data = pending.data;
    pending.data = undefined;
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    child.stdin.write(length);
    child.stdin.write(data);
  }

  function readFrame() {
    if (!header) header = child.stdout.read(headerSize);
    if (!header) return;
    const type = header.toString('latin1', 0, 1);
    const length = header.readUInt32BE(1);
    if ((!ready && (!['R', 'U'].includes(type) || length !== 0))
        || (ready && (!pending || (type === 'W' ? length < 44 || length > maxOutputBytes : type !== 'E' || length !== 0)))) {
      stop(new VoiceCloneError(502, 'Qwen3-TTS 返回了无效的音频数据。'));
      return;
    }
    const data = length ? child.stdout.read(length) : undefined;
    if (length && !data) return;
    header = undefined;

    if (type === 'R') {
      ready = true;
      onReady();
      send();
    }
    else if (type === 'U') stop(new VoiceCloneError(503, workerMessage));
    else if (type === 'W') complete(undefined, data);
    else complete(new VoiceCloneError(422, synthesisMessage));
  }

  child.stdout.on('readable', () => { if (!stopping) readFrame(); });
  const fail = () => stop(new VoiceCloneError(503, workerMessage));
  child.once('error', fail);
  child.stdout.on('error', fail);
  child.stdin.on('error', fail);
  child.once('close', () => {
    const error = workerError || new VoiceCloneError(503, workerMessage);
    onClose(error);
    complete(error);
    finish();
  });

  return {
    isReady: () => ready,
    synthesize(input, signal) {
      signal.throwIfAborted();
      return new Promise((resolveJob, rejectJob) => {
        const cancel = () => stop(signal.reason);
        pending = { data: Buffer.from(JSON.stringify(input), 'utf8'), resolveJob, rejectJob, signal, cancel };
        signal.addEventListener('abort', cancel, { once: true });
        if (signal.aborted) cancel();
        else if (ready) send();
      });
    },
    async dispose() { stop(canceled()); await closed; },
  };
}

function localEngine(root) {
  let config = runtimeConfig(root);
  let worker;
  let failed = false;
  return {
    status(active) {
      if (!config.python) config = runtimeConfig(root);
      if (!config.python) return { configured: false, status: 'unavailable', message: config.message };
      if (worker && !worker.isReady()) return { configured: true, status: 'starting', message: '正在加载本地 Qwen3-TTS 模型。' };
      if (active) return { configured: true, status: 'busy' };
      if (failed) return { configured: true, status: 'error', message: workerMessage };
      const message = worker ? '本地 Qwen3-TTS 模型已加载。' : '已检测到本地 Qwen3-TTS，首次生成时会加载模型。';
      return { configured: true, status: 'ready', message };
    },
    synthesize(input, signal) {
      signal.throwIfAborted();
      worker ??= startWorker(config, {
        onReady: () => { failed = false; },
        onClose: error => {
          worker = undefined;
          failed = error.status !== 499 && error.status !== 504;
        },
      });
      return worker.synthesize(input, signal);
    },
    async dispose() { await worker?.dispose(); },
  };
}

export function installVoiceCloneRoutes(app, { root, synthesize, timeoutMs = 300_000, uploadTimeoutMs = 20_000 }) {
  const engine = synthesize
    ? { status: active => ({ configured: true, status: active ? 'busy' : 'ready' }), synthesize }
    : localEngine(root);
  let job;
  let disposed = false;

  app.get('/api/voice-clone/status', (_req, res) => {
    res.json(disposed ? { configured: false, status: 'unavailable', message: '声音复刻服务正在关闭。' } : engine.status(Boolean(job)));
  });

  app.post('/api/voice-clone', async (req, res) => {
    const status = engine.status(Boolean(job));
    if (disposed || !status.configured) {
      res.status(503).json({ error: disposed ? '声音复刻服务正在关闭。' : status.message });
      return;
    }
    if (!req.is('application/json') || (req.headers['content-encoding'] && req.headers['content-encoding'] !== 'identity')) {
      res.status(415).json({ error: '声音复刻请求需要未压缩的 JSON。' });
      return;
    }
    if (Number(req.headers['content-length']) > maxRequestBytes) {
      res.status(413).json({ error: '参考录音超过 8 MiB。' });
      return;
    }
    const previous = job;
    if (previous?.controller.signal.aborted && !previous.retryWaiting) {
      previous.retryWaiting = true;
      await Promise.race([previous.finished, delay(canceledWorkerGraceMs, undefined, { ref: false })]);
      if (res.destroyed) return;
      if (disposed) {
        res.status(503).json({ error: '声音复刻服务正在关闭。' });
        return;
      }
    }
    if (job) {
      res.status(429).json({ error: '当前已有声音复刻任务，请等待完成后重试。' });
      return;
    }

    const controller = new AbortController();
    const { signal } = controller;
    let done;
    job = { controller, retryWaiting: false, finished: new Promise(resolveJob => { done = resolveJob; }) };
    const disconnect = () => { if (!res.writableFinished) controller.abort(canceled()); };
    req.once('aborted', disconnect);
    res.once('close', disconnect);
    let timer = setTimeout(() => controller.abort(new VoiceCloneError(408, '上传参考录音超时。')), uploadTimeoutMs);
    try {
      const input = checkedInput(await readJson(req, signal));
      clearTimeout(timer);
      timer = setTimeout(() => controller.abort(new VoiceCloneError(504, '声音复刻超时，请缩短合成文字后重试。')), timeoutMs);
      signal.throwIfAborted();
      const wav = await engine.synthesize(input, signal);
      signal.throwIfAborted();
      if (!Buffer.isBuffer(wav) || wav.length > maxOutputBytes || !pcmDuration(wav)) throw new VoiceCloneError(502, 'Qwen3-TTS 返回了无效的 WAV。');
      res.set({ 'Content-Type': 'audio/wav', 'Content-Length': wav.length }).end(wav);
    } catch (error) {
      if (!res.destroyed && !res.headersSent) {
        if (!req.complete) res.set('Connection', 'close');
        res.status(error instanceof VoiceCloneError ? error.status : 503).json({
          error: error instanceof VoiceCloneError ? error.message : synthesisMessage,
        });
      }
    } finally {
      clearTimeout(timer);
      req.off('aborted', disconnect);
      res.off('close', disconnect);
      job = undefined;
      done();
    }
  });

  return async () => {
    disposed = true;
    job?.controller.abort(canceled());
    await Promise.all([job?.finished, engine.dispose?.()]);
  };
}
