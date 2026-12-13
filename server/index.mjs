/** 启动本地 HTTP 服务，提供开发或生产页面、健康检查和 FFmpeg 视频转码。 */
import express from 'express';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdtemp, open, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { installSpeechRoutes } from './speech.mjs';
import { installVoiceCloneRoutes } from './voice-clone.mjs';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const uploadLimit = 512 * 1024 * 1024;
const processingTimeout = 600_000;

class ExportError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

function abortError() { return new ExportError(499, '导出已取消。'); }

function uploadLimitError(maximum) {
  const mebibytes = +(maximum / (1024 * 1024)).toFixed(2);
  const limit = mebibytes ? `${mebibytes} MiB` : `${maximum} 字节`;
  return new ExportError(413, `录制文件超过 ${limit}，请降低码率、缩短时长或单独导出一个屏幕。`);
}

function exportOptions(query) {
  function read(value, pattern, min, max, label) {
    if (value === undefined) return undefined;
    if (typeof value === 'string' && pattern.test(value)) {
      const number = Number(value);
      if (number >= min && number <= max) return number;
    }
    throw new ExportError(400, `导出的${label}超出支持范围。`);
  }
  return {
    fps: read(query.fps, /^\d+$/, 1, 120, '帧率') ?? 30,
    bitrate: read(query.bitrate, /^\d+$/, 500_000, 80_000_000, '视频码率'),
    duration: read(query.duration, /^\d+(?:\.\d{1,6})?$/, .000001, 1200, '时长'),
  };
}

function isLocalRequest(req) {
  const address = req.socket.remoteAddress;
  if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(address)) return false;
  try {
    if (!/^(?:127\.0\.0\.1|localhost|\[::1\])(?::\d{1,5})?$/i.test(req.headers.host || '')) return false;
    const requested = new URL(`http://${req.headers.host}`);
    if (!['127.0.0.1', 'localhost', '[::1]'].includes(requested.hostname)) return false;
    if (requested.username || requested.password || requested.pathname !== '/') return false;
    if (req.headers['sec-fetch-site'] === 'cross-site') return false;
    if (req.headers.origin && req.headers.origin !== requested.origin) return false;
    return true;
  } catch { return false; }
}

function checkFfmpeg(binary) {
  return new Promise((resolveCheck) => {
    const child = spawn(binary, ['-version'], { shell: false, windowsHide: true, stdio: 'ignore' });
    const timeout = setTimeout(() => { child.kill('SIGKILL'); resolveCheck(false); }, 4000);
    child.once('error', () => { clearTimeout(timeout); resolveCheck(false); });
    child.once('close', (code) => { clearTimeout(timeout); resolveCheck(code === 0); });
  });
}

// Stream to a unique file instead of holding a whole recording in server memory.
function receiveRecording(req, filename, maximum, signal) {
  return new Promise((resolveUpload, rejectUpload) => {
    const output = createWriteStream(filename, { flags: 'wx' });
    let bytes = 0;
    let settled = false;
    const cleanup = () => {
      req.off('data', onData); req.off('end', onEnd); req.off('error', onError);
      req.off('aborted', onAborted); output.off('drain', onDrain);
      signal.removeEventListener('abort', onAbort);
    };
    const fail = (error) => {
      if (settled) return;
      settled = true;
      cleanup();
      output.destroy();
      // Drain the request so a useful 413/408 response can reach the client.
      req.resume();
      rejectUpload(error);
    };
    const onData = (chunk) => {
      bytes += chunk.length;
      if (bytes > maximum) { fail(uploadLimitError(maximum)); return; }
      if (!output.write(chunk)) req.pause();
    };
    const onDrain = () => req.resume();
    const onError = (error) => fail(error);
    const onAborted = () => fail(abortError());
    const onAbort = () => fail(signal.reason || abortError());
    const onEnd = () => {
      output.end(() => {
        if (settled) return;
        settled = true;
        cleanup();
        if (bytes === 0) rejectUpload(new ExportError(400, '没有收到录制内容，请重新导出。'));
        else resolveUpload(bytes);
      });
    };
    output.on('error', onError);
    output.on('drain', onDrain);
    req.on('data', onData); req.once('end', onEnd); req.once('error', onError); req.once('aborted', onAborted);
    signal.addEventListener('abort', onAbort, { once: true });
    if (signal.aborted) onAbort();
  });
}

function transcode(binary, input, output, signal, { fps, bitrate, duration }) {
  if (signal.aborted) return Promise.reject(signal.reason || abortError());
  const scale = 'scale=trunc(iw/2)*2:trunc(ih/2)*2';
  // MediaRecorder can stop just before the final frame. Clone at most a tenth of a second.
  const filters = duration === undefined ? scale : `${scale},fps=${fps},tpad=stop_mode=clone:stop_duration=0.1`;
  const quality = bitrate === undefined ? ['-crf', '20']
    : ['-b:v', String(bitrate), '-maxrate', String(bitrate), '-bufsize', String(bitrate * 2)];
  const args = [
    '-hide_banner', '-loglevel', 'error', '-nostdin', '-y',
    '-protocol_whitelist', 'file,pipe', '-max_pixels', '16777216', '-threads', '2',
    '-f', 'matroska', '-i', input,
    '-map', '0:v:0', '-map', '0:a:0?',
    '-vf', filters, '-filter_threads', '1',
    '-c:v', 'libx264', '-threads', '2', '-preset', 'veryfast', ...quality, '-pix_fmt', 'yuv420p', '-r', String(fps),
    '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-t', String(duration ?? 120), '-movflags', '+faststart', output,
  ];
  return new Promise((resolveConversion, rejectConversion) => {
    const child = spawn(binary, args, { shell: false, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
    let diagnostic = '';
    child.stderr.on('data', (chunk) => { diagnostic = (diagnostic + chunk.toString()).slice(-8192); });
    const onAbort = () => child.kill('SIGKILL');
    signal.addEventListener('abort', onAbort, { once: true });
    child.once('error', () => {
      signal.removeEventListener('abort', onAbort);
      rejectConversion(new ExportError(503, '无法启动 FFmpeg。请安装 FFmpeg 或设置 FFMPEG_PATH 后重新启动。'));
    });
    child.once('close', (code) => {
      signal.removeEventListener('abort', onAbort);
      if (signal.aborted) rejectConversion(signal.reason || abortError());
      else if (code === 0) resolveConversion();
      else {
        // Detailed paths and FFmpeg output stay local to the process.
        if (diagnostic && process.env.PIS_EXPORT_DEBUG) console.warn(`[PIS export] FFmpeg exited ${code}: ${diagnostic.trim()}`);
        rejectConversion(new ExportError(422, 'MP4 转码失败，录制内容可能损坏或不含视频。请缩短时长后重试。'));
      }
    });
    if (signal.aborted) onAbort();
  });
}

/** Import without opening a listening socket; tests can disable Vite with serveFrontend:false. */
export async function createApp({
  production = false,
  serveFrontend = true,
  root = projectRoot,
  ffmpegPath = process.env.FFMPEG_PATH || 'ffmpeg',
  tempRoot = tmpdir(),
  maxUploadBytes = uploadLimit,
  timeoutMs = processingTimeout,
  maxConcurrent = 2,
  speechSynthesize,
  speechTimeoutMs = 30000,
  voiceCloneSynthesize,
  voiceCloneTimeoutMs,
} = {}) {
  const app = express();
  app.disable('x-powered-by');
  const jobs = new Set();
  let vite;
  let capability;
  let capabilityChecked = 0;
  let disposed = false;
  const available = async () => {
    if (!capability || Date.now() - capabilityChecked > 5000) {
      capabilityChecked = Date.now();
      capability = checkFfmpeg(ffmpegPath);
    }
    return capability;
  };

  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (!isLocalRequest(req)) {
      res.status(403).json({ error: '仅允许本地同来源页面访问此服务。请通过 127.0.0.1 打开工作台。' });
      return;
    }
    if (req.path.startsWith('/api/')) res.setHeader('Cache-Control', 'no-store');
    next();
  });

  app.get('/api/health', async (_req, res) => res.json({ ok: true, ffmpeg: await available() }));
  const disposeSpeech = installSpeechRoutes(app,{synthesize:speechSynthesize,timeoutMs:speechTimeoutMs});
  const disposeVoiceClone = installVoiceCloneRoutes(app, { root, synthesize: voiceCloneSynthesize, timeoutMs: voiceCloneTimeoutMs });

  app.post('/api/export', async (req, res) => {
    if (disposed) { res.status(503).json({ error: '服务正在关闭，请稍后重试。' }); return; }
    if (!/^video\/webm(?:\s*;|$)/i.test(req.headers['content-type'] || '')) {
      res.status(415).json({ error: '需要浏览器录制的 WebM 视频，请从工作台重新导出。' }); return;
    }
    if (req.headers['content-encoding'] && req.headers['content-encoding'] !== 'identity') {
      res.status(415).json({ error: '不支持压缩的上传请求。' }); return;
    }
    const length = req.headers['content-length'];
    if (length && (!/^\d+$/.test(length) || Number(length) > maxUploadBytes)) {
      res.status(413).json({ error: uploadLimitError(maxUploadBytes).message }); return;
    }
    let options;
    try { options = exportOptions(req.query); }
    catch (error) {
      if (!(error instanceof ExportError)) throw error;
      res.status(error.status).json({ error: error.message });
      return;
    }
    if (jobs.size >= maxConcurrent) {
      res.status(429).json({ error: '当前已有导出任务，请等待完成后重试。' }); return;
    }

    const controller = new AbortController();
    let finishJob;
    const job = { controller, done: new Promise((resolveDone) => { finishJob = resolveDone; }) };
    jobs.add(job);
    let directory;
    let phase = 'upload';
    const timer = setTimeout(() => {
      controller.abort(new ExportError(phase === 'upload' ? 408 : 504, '导出处理超时，请缩短时长后重试。'));
    }, timeoutMs);
    const onDisconnect = () => {
      if (!res.writableFinished) controller.abort(abortError());
    };
    req.once('aborted', onDisconnect);
    res.once('close', onDisconnect);
    try {
      directory = await mkdtemp(join(tempRoot, 'pis-export-'));
      const input = join(directory, 'recording.webm');
      const output = join(directory, 'video.mp4');
      await receiveRecording(req, input, maxUploadBytes, controller.signal);
      phase = 'convert';
      if (controller.signal.aborted) throw controller.signal.reason;
      const handle = await open(input, 'r');
      const signature = Buffer.alloc(4);
      try { await handle.read(signature, 0, 4, 0); } finally { await handle.close(); }
      if (!signature.equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))) {
        throw new ExportError(422, '录制文件不是有效的 WebM 视频，请重新导出。');
      }
      await transcode(ffmpegPath, input, output, controller.signal, options);
      const metadata = await stat(output);
      if (metadata.size === 0) throw new ExportError(422, 'MP4 转码未生成视频，请重新导出。');
      res.setHeader('Content-Type', 'video/mp4');
      res.setHeader('Content-Disposition', 'attachment; filename="pis-export.mp4"');
      res.setHeader('Content-Length', metadata.size);
      await pipeline(createReadStream(output), res, { signal: controller.signal });
    } catch (error) {
      // 写错误响应前移除断连监听：Connection: close 下的 close 事件不应把 4xx 误判成取消。
      req.off('aborted', onDisconnect);
      res.off('close', onDisconnect);
      if (!res.headersSent && !res.destroyed) {
        if (!req.complete) res.setHeader('Connection', 'close');
        res.status(error instanceof ExportError ? error.status : 500).json({
          error: error instanceof ExportError ? error.message : '导出失败，请检查本地磁盘空间并重新尝试。',
        });
      }
    } finally {
      clearTimeout(timer);
      req.off('aborted', onDisconnect);
      res.off('close', onDisconnect);
      if (directory) {
        try { await rm(directory, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 }); }
        catch (error) { console.warn('[PIS export] Could not remove temporary export files:', error.message); }
      }
      jobs.delete(job);
      finishJob();
    }
  });

  app.use('/api', (_req, res) => res.status(404).json({ error: '没有此 API。' }));
  if (serveFrontend) {
    if (production) {
      app.use(express.static(join(root, 'dist')));
      app.get('/{*path}', (_req, res) => res.sendFile(join(root, 'dist', 'index.html')));
    } else {
      const { createServer } = await import('vite');
      vite = await createServer({ root, server: { middlewareMode: true, host: '127.0.0.1', hmr: { host: '127.0.0.1' } }, appType: 'spa' });
      app.use(vite.middlewares);
    }
  }
  app.locals.dispose = async () => {
    disposed = true;
    for (const job of jobs) job.controller.abort(abortError());
    await Promise.allSettled([disposeSpeech(), disposeVoiceClone(), ...[...jobs].map(job => job.done)]);
    await vite?.close();
  };
  return app;
}

export async function startServer({ port = Number(process.env.PORT || 5173), production = process.argv.includes('--production') } = {}) {
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('PORT 必须是 0 至 65535 之间的整数。');
  const app = await createApp({ production });
  let server;
  try {
    server = app.listen(port, '127.0.0.1');
    await once(server, 'listening');
  } catch (error) {
    // Vite watchers and the speech services can outlive a failed HTTP bind.
    await app.locals.dispose();
    throw error;
  }
  server.requestTimeout = processingTimeout;
  server.headersTimeout = 15000;
  const address = server.address();
  console.log(`PIS Studio: http://127.0.0.1:${address.port}`);
  const close = async () => {
    await app.locals.dispose();
    server.closeAllConnections();
    await new Promise((resolveClose) => server.close(resolveClose));
  };
  return { app, server, close };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  startServer().then(({ close }) => {
    let closing = false;
    const shutdown = () => {
      if (closing) return;
      closing = true;
      close().then(() => process.exit(0), (error) => { console.error(error.message); process.exit(1); });
    };
    process.once('SIGINT', shutdown);
    process.once('SIGTERM', shutdown);
  }).catch((error) => {
    const reason = error.code === 'EADDRINUSE' ? `端口 ${error.port} 已被占用。请检查已运行的实例或更改 PORT。` : error.message;
    console.error(`无法启动 PIS Studio：${reason}`);
    process.exitCode = 1;
  });
}
