import { afterEach, expect, test, vi } from 'vitest';
import { get, type Server } from 'node:http';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/index.mjs';

const { workerProgram } = vi.hoisted(() => ({ workerProgram: vi.fn<() => string>() }));
vi.mock('node:child_process', async importOriginal => {
  const native = await importOriginal<typeof import('node:child_process')>();
  return {
    ...native,
    spawn: (binary: string, args: string[], options: import('node:child_process').SpawnOptions) => binary === 'pis-test-python'
      ? native.spawn(process.execPath, ['--eval', workerProgram()], options)
      : native.spawn(binary, args, options),
  };
});

const running: { app: Awaited<ReturnType<typeof createApp>>; server: Server }[] = [];

async function serve(options: Record<string, unknown> = {}) {
  const app = await createApp({ serveFrontend: false, ...options });
  const server = await new Promise<Server>(resolve => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('No server address');
  running.push({ app, server });
  return `http://127.0.0.1:${address.port}`;
}

afterEach(async () => {
  vi.unstubAllEnvs();
  for (const { app, server } of running.splice(0)) {
    await app.locals.dispose();
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});

function pcmWave(frames = 24_000, rate = 24_000) {
  const audio = Buffer.alloc(44 + frames * 2);
  audio.write('RIFF');
  audio.writeUInt32LE(audio.length - 8, 4);
  audio.write('WAVEfmt ', 8);
  audio.writeUInt32LE(16, 16);
  audio.writeUInt16LE(1, 20);
  audio.writeUInt16LE(1, 22);
  audio.writeUInt32LE(rate, 24);
  audio.writeUInt32LE(rate * 2, 28);
  audio.writeUInt16LE(2, 32);
  audio.writeUInt16LE(16, 34);
  audio.write('data', 36);
  audio.writeUInt32LE(frames * 2, 40);
  return audio;
}

const reference = {
  text: '龙阳路 “Longyang Road” $(literal)',
  language: 'zh-CN',
  referenceAudio: pcmWave().toString('base64'),
  referenceText: '请勿倚靠车门。',
};

function post(url: string, overrides: Record<string, unknown> = {}, options: RequestInit = {}) {
  return fetch(`${url}/api/voice-clone`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...reference, ...overrides }),
    ...options,
  });
}

function getStatus(url: string, headers?: HeadersInit) {
  return fetch(`${url}/api/voice-clone/status`, { headers });
}

test('reports readiness and returns a valid synthesized WAV for literal text', async () => {
  const output = pcmWave(2_000);
  const synthesize = vi.fn(async () => output);
  const url = await serve({ voiceCloneSynthesize: synthesize });
  const status = await getStatus(url);
  expect(status.status).toBe(200);
  expect(status.headers.get('Cache-Control')).toBe('no-store');
  expect(await status.json()).toMatchObject({ configured: true, status: 'ready' });
  const response = await post(url);
  expect(response.status).toBe(200);
  expect(response.headers.get('Content-Type')).toContain('audio/wav');
  expect(Buffer.from(await response.arrayBuffer())).toEqual(output);
  expect(synthesize).toHaveBeenCalledWith(reference, expect.any(AbortSignal));
});

test('waits for both checkpoints and uses a populated CPU environment when the primary environment is empty', async () => {
  vi.stubEnv('PIS_QWEN_PYTHON', '');
  vi.stubEnv('PIS_QWEN_MODEL', '');
  const root = await mkdtemp(join(tmpdir(), 'pis-voice-clone-'));
  try {
    const runtime = join(root, '.voice-runtime');
    const scripts = join(runtime, '.venv', 'Scripts');
    const cpuEnv = join(runtime, '.cpu-venv');
    const cpuScripts = join(cpuEnv, 'Scripts');
    const model = join(runtime, 'model');
    const tokenizer = join(model, 'speech_tokenizer');
    await mkdir(scripts, { recursive: true });
    await mkdir(cpuScripts, { recursive: true });
    await mkdir(tokenizer, { recursive: true });
    await Promise.all([
      writeFile(join(scripts, 'python.exe'), ''),
      writeFile(join(cpuScripts, 'python.exe'), ''),
      writeFile(join(model, 'config.json'), '{}'),
      writeFile(join(model, 'model.safetensors.partial'), 'partial'),
      writeFile(join(tokenizer, 'config.json'), '{}'),
    ]);
    const url = await serve({ root });
    expect(await (await getStatus(url)).json()).toMatchObject({ configured: false, status: 'unavailable' });
    expect((await post(url)).status).toBe(503);
    await writeFile(join(model, 'model.safetensors'), 'weights');
    expect(await (await getStatus(url)).json()).toMatchObject({ configured: false, status: 'unavailable' });
    await writeFile(join(tokenizer, 'model.safetensors'), 'weights');
    expect(await (await getStatus(url)).json()).toMatchObject({ configured: false, status: 'unavailable' });
    for (const dependency of ['qwen_tts', 'torch', 'transformers']) {
      const packageDirectory = join(cpuEnv, 'Lib', 'site-packages', dependency);
      await mkdir(packageDirectory, { recursive: true });
      await writeFile(join(packageDirectory, '__init__.py'), '');
    }
    expect(await (await getStatus(url)).json()).toMatchObject({ configured: true, status: 'ready' });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('reports ready after recovering from a worker startup failure', async () => {
  vi.stubEnv('PIS_QWEN_PYTHON', 'pis-test-python');
  vi.stubEnv('PIS_QWEN_MODEL', 'Qwen/Qwen3-TTS-12Hz-0.6B-Base');
  workerProgram.mockReturnValueOnce(`process.stdout.write(Buffer.from([0x55, 0, 0, 0, 0]));`)
    .mockReturnValueOnce(`
      const wav = Buffer.from('${pcmWave(2_000).toString('base64')}', 'base64');
      const header = Buffer.alloc(5, 0x57);
      header.writeUInt32BE(wav.length, 1);
      process.stdout.write(Buffer.from([0x52, 0, 0, 0, 0]));
      let request = Buffer.alloc(0);
      process.stdin.on('data', chunk => {
        request = Buffer.concat([request, chunk]);
        if (request.length >= 4 && request.length === 4 + request.readUInt32BE()) {
          process.stdout.write(Buffer.concat([header, wav]));
        }
      });
    `);
  const url = await serve();
  expect(await (await getStatus(url)).json()).toMatchObject({ configured: true, status: 'ready', message: expect.stringContaining('首次生成') });
  expect((await post(url)).status).toBe(503);
  expect(await (await getStatus(url)).json()).toMatchObject({ configured: true, status: 'error' });
  const response = await post(url);
  expect(response.status).toBe(200);
  expect(Buffer.from(await response.arrayBuffer())).toEqual(pcmWave(2_000));
  expect(await (await getStatus(url)).json()).toMatchObject({ configured: true, status: 'ready', message: expect.stringContaining('模型已加载') });
});

test('rejects foreign origins and hosts before reading a reference', async () => {
  const synthesize = vi.fn();
  const url = await serve({ voiceCloneSynthesize: synthesize });
  expect((await getStatus(url, { Origin: 'https://foreign.example' })).status).toBe(403);
  const invalidHostStatus = await new Promise<number | undefined>((resolve, reject) => {
    get(`${url}/api/voice-clone/status`, { headers: { Host: 'foreign.example' } }, response => {
      response.resume();
      resolve(response.statusCode);
    }).once('error', reject);
  });
  expect(invalidHostStatus).toBe(403);
  expect((await post(url, {}, { headers: { 'Content-Type': 'application/json', 'Sec-Fetch-Site': 'cross-site' } })).status).toBe(403);
  expect(synthesize).not.toHaveBeenCalled();
});

test('rejects malformed or unsupported input without invoking synthesis', async () => {
  const synthesize = vi.fn();
  const url = await serve({ voiceCloneSynthesize: synthesize });
  const brokenHeader = pcmWave();
  brokenHeader.writeUInt32LE(brokenHeader.length, 40);
  const invalidSignature = pcmWave();
  invalidSignature[0] |= 0x80;
  for (const overrides of [
    { text: '' }, { text: '龙'.repeat(501) }, { text: '\u0000hello' }, { language: 'Chinese' },
    { referenceText: '   ' }, { referenceAudio: `data:audio/wav;base64,${reference.referenceAudio}` },
    { referenceAudio: pcmWave(7999, 8000).toString('base64') }, { referenceAudio: brokenHeader.toString('base64') },
    { referenceAudio: pcmWave(8_000 * 31, 8000).toString('base64') }, { referenceAudio: invalidSignature.toString('base64') },
  ]) expect((await post(url, overrides)).status).toBe(400);
  expect((await post(url, { referenceAudio: 'A'.repeat(Math.ceil((8 * 1024 * 1024 + 1) / 3) * 4) })).status).toBe(413);
  expect((await post(url, {}, { headers: { 'Content-Type': 'text/plain' } })).status).toBe(415);
  expect(synthesize).not.toHaveBeenCalled();
});

test('rejects malformed WAV output', async () => {
  const url = await serve({ voiceCloneSynthesize: async () => pcmWave().subarray(0, 44) });
  expect((await post(url)).status).toBe(502);
});

function waitForCancellation(signal: AbortSignal) {
  return new Promise<never>((_resolve, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason), { once: true });
  });
}

test('limits synthesis concurrency, aborts on client disconnect and releases the slot', async () => {
  const synthesize = vi.fn((_input: unknown, signal: AbortSignal) => waitForCancellation(signal));
  const url = await serve({ voiceCloneSynthesize: synthesize });
  const client = new AbortController();
  const pending = post(url, {}, { signal: client.signal }).catch(() => undefined);
  await vi.waitFor(() => expect(synthesize).toHaveBeenCalledOnce());
  expect(await (await getStatus(url)).json()).toMatchObject({ configured: true, status: 'busy' });
  expect((await post(url)).status).toBe(429);
  client.abort();
  await pending;
  await vi.waitFor(() => expect(synthesize.mock.calls[0][1].aborted).toBe(true));
  expect(await (await getStatus(url)).json()).toMatchObject({ configured: true, status: 'ready' });
});

test('accepts a retry while the canceled synthesis releases its worker', async () => {
  let cancellationStarted!: () => void;
  const cancel = new Promise<void>(resolve => { cancellationStarted = resolve; });
  const synthesize = vi.fn<(_input: unknown, signal: AbortSignal) => Promise<Buffer>>()
    .mockImplementationOnce((_input, signal) => new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => {
        cancellationStarted();
        setTimeout(() => reject(signal.reason), 200);
      }, { once: true });
    }))
    .mockResolvedValueOnce(pcmWave(2_000));
  const url = await serve({ voiceCloneSynthesize: synthesize });
  const client = new AbortController();
  const pending = post(url, {}, { signal: client.signal }).catch(() => undefined);
  await vi.waitFor(() => expect(synthesize).toHaveBeenCalledOnce());
  client.abort();
  await Promise.all([pending, cancel]);
  expect((await post(url)).status).toBe(200);
});

test('times out and aborts overdue synthesis', async () => {
  const synthesize = vi.fn((_input: unknown, signal: AbortSignal) => waitForCancellation(signal));
  const url = await serve({ voiceCloneSynthesize: synthesize, voiceCloneTimeoutMs: 30 });
  expect((await post(url)).status).toBe(504);
  expect(synthesize.mock.calls[0][1].aborted).toBe(true);
});
