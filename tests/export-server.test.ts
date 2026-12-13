/** 校验服务器的上传校验、转码、超时、并发和资源清理。 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Server } from 'node:http';
import { createApp, startServer } from '../server/index.mjs';

const ffmpeg = process.env.FFMPEG_PATH || 'ffmpeg';
const hasFfmpeg = spawnSync(ffmpeg, ['-version'], { windowsHide: true }).status === 0;
let fixtureRoot: string;
let fixture: Buffer;
let silentFixture: Buffer;
const running: { server: Server; app: any; temporary: string }[] = [];

it('reports a busy port without disrupting the already running server', async () => {
  const first = await startServer({ port: 0, production: true });
  try {
    const { port } = first.server.address();
    await expect(startServer({ port, production: true })).rejects.toMatchObject({ code: 'EADDRINUSE', port });
    const health = await fetch(`http://127.0.0.1:${port}/api/health`);
    expect(health.ok).toBe(true);
  } finally {
    await first.close();
  }
});

async function serve(options: Record<string, unknown> = {}) {
  const temporary = await mkdtemp(join(tmpdir(), 'pis-server-test-'));
  const app = await createApp({ serveFrontend: false, tempRoot: temporary, ...options });
  const server = await new Promise<Server>((resolve) => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });
  running.push({ server, app, temporary });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('No listening address');
  return { url: `http://127.0.0.1:${address.port}`, temporary, app };
}

beforeAll(async () => {
  fixtureRoot = await mkdtemp(join(tmpdir(), 'pis-fixture-'));
  if (!hasFfmpeg) return;
  const input = join(fixtureRoot, 'input.webm');
  const result = spawnSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'lavfi', '-i', 'color=c=green:s=160x90:r=30:d=0.5',
    '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=0.5',
    '-c:v', 'libvpx', '-c:a', 'libopus', '-shortest', input], { windowsHide: true });
  if (result.status !== 0) throw new Error(result.stderr.toString());
  fixture = await readFile(input);
  const silentInput = join(fixtureRoot, 'silent.webm');
  const silent = spawnSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-i', input, '-an', '-c:v', 'copy', silentInput], { windowsHide: true });
  if (silent.status !== 0) throw new Error(silent.stderr.toString());
  silentFixture = await readFile(silentInput);
});

afterAll(async () => {
  for (const { server, app, temporary } of running) {
    await app.locals.dispose();
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await rm(temporary, { recursive: true, force: true });
  }
  if (fixtureRoot) await rm(fixtureRoot, { recursive: true, force: true });
});

describe('local export service', () => {
  it('reports a missing FFmpeg installation without claiming export support', async () => {
    const { url } = await serve({ ffmpegPath: join(tmpdir(), 'no-such-pis-ffmpeg.exe') });
    const response = await fetch(`${url}/api/health`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, ffmpeg: false });
  });

  it('rejects a foreign origin before processing an upload', async () => {
    const { url, temporary } = await serve();
    const response = await fetch(`${url}/api/export`, {
      method: 'POST', headers: { Origin: 'https://foreign.example', 'Content-Type': 'video/webm' }, body: 'test',
    });
    expect(response.status).toBe(403);
    expect((await response.json()).error).toMatch(/来源|本地/);
    expect(await readdir(temporary)).toEqual([]);
  });

  it('rejects DNS rebinding hostnames', async () => {
    const { url } = await serve();
    const status = await new Promise<number | undefined>((resolve, reject) => {
      const outgoing = request(`${url}/api/health`, { headers: { Host: 'foreign.example' } }, (incoming) => {
        incoming.resume();
        incoming.on('end', () => resolve(incoming.statusCode));
      });
      outgoing.on('error', reject);
      outgoing.end();
    });
    expect(status).toBe(403);
  });

  it('rejects unsupported content and oversized uploads', async () => {
    const { url, temporary } = await serve({ maxUploadBytes: 1024 });
    const wrongType = await fetch(`${url}/api/export`, { method: 'POST', body: 'not video' });
    expect(wrongType.status).toBe(415);
    const tooLarge = await fetch(`${url}/api/export`, {
      method: 'POST', headers: { 'Content-Type': 'video/webm' }, body: new Uint8Array(1025),
    });
    expect(tooLarge.status).toBe(413);
    expect(await readdir(temporary)).toEqual([]);
  });

  it('enforces the byte limit on a chunked upload without Content-Length', async () => {
    const { url, temporary } = await serve({ maxUploadBytes: 1024 });
    const status = await new Promise<number | undefined>((resolve, reject) => {
      const outgoing = request(`${url}/api/export`, { method: 'POST', headers: { 'Content-Type': 'video/webm' } }, (incoming) => {
        incoming.resume();
        incoming.on('end', () => resolve(incoming.statusCode));
      });
      outgoing.on('error', reject);
      outgoing.write(Buffer.alloc(800));
      outgoing.end(Buffer.alloc(800));
    });
    expect(status).toBe(413);
    await vi.waitFor(async () => expect(await readdir(temporary)).toEqual([]));
  });

  it('rejects unsupported or duplicate export parameters before allocating temporary files', async () => {
    const { url, temporary } = await serve();
    for (const [query, field] of [
      ['fps=0', '帧率'], ['fps=121', '帧率'], ['fps=59.94', '帧率'], ['fps=60&fps=30', '帧率'],
      ['bitrate=499999', '视频码率'], ['bitrate=80000001', '视频码率'], ['bitrate=-preset', '视频码率'],
      ['duration=0', '时长'], ['duration=1200.001', '时长'], ['duration=NaN', '时长'],
    ]) {
      const response = await fetch(`${url}/api/export?${query}`, {
        method: 'POST', headers: { 'Content-Type': 'video/webm' }, body: 'not an input',
      });
      expect(response.status, query).toBe(400);
      expect((await response.json()).error, query).toContain(field);
    }
    expect(await readdir(temporary)).toEqual([]);
  });

  it('bounds concurrent uploads and releases a cancelled upload', async () => {
    const { url, temporary } = await serve({ maxConcurrent: 1 });
    const held = request(`${url}/api/export`, { method: 'POST', headers: { 'Content-Type': 'video/webm' } });
    held.on('error', () => {});
    held.flushHeaders();
    await new Promise((resolve) => setTimeout(resolve, 80));
    const busy = await fetch(`${url}/api/export`, {
      method: 'POST', headers: { 'Content-Type': 'video/webm' }, body: 'test',
    });
    expect(busy.status).toBe(429);
    held.destroy();
    await vi.waitFor(async () => expect(await readdir(temporary)).toEqual([]));
    const next = await fetch(`${url}/api/export`, {
      method: 'POST', headers: { 'Content-Type': 'video/webm' }, body: 'test',
    });
    expect(next.status).toBe(422);
    await vi.waitFor(async () => expect(await readdir(temporary)).toEqual([]));
  });

  it('times out incomplete uploads and removes their temporary directories', async () => {
    const { url, temporary } = await serve({ timeoutMs: 80 });
    const response = await new Promise<{ status: number; text: string }>((resolve, reject) => {
      const held = request(`${url}/api/export`, {
        method: 'POST', headers: { 'Content-Type': 'video/webm' },
      }, (incoming) => {
        let text = '';
        incoming.on('data', (part) => { text += part; });
        incoming.on('end', () => { held.destroy(); resolve({ status: incoming.statusCode!, text }); });
      });
      held.on('error', reject);
      held.flushHeaders();
    });
    expect(response.status).toBe(408);
    expect(response.text).toMatch(/超时/);
    await new Promise((resolve) => setTimeout(resolve, 30));
    await vi.waitFor(async () => expect(await readdir(temporary)).toEqual([]));
  });

  it.skipIf(!hasFfmpeg)('produces H.264 yuv420p video and AAC audio in an MP4 container', async () => {
    const { url, temporary } = await serve();
    const response = await fetch(`${url}/api/export`, {
      method: 'POST', headers: { 'Content-Type': 'video/webm', Origin: url }, body: fixture,
    });
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toMatch(/^video\/mp4/);
    const output = join(fixtureRoot, 'output.mp4');
    await writeFile(output, Buffer.from(await response.arrayBuffer()));
    const probe = spawnSync('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', output], { windowsHide: true });
    expect(probe.status, probe.stderr.toString()).toBe(0);
    const metadata = JSON.parse(probe.stdout.toString());
    const video = metadata.streams.find((stream: any) => stream.codec_type === 'video');
    const audio = metadata.streams.find((stream: any) => stream.codec_type === 'audio');
    expect(video.codec_name).toBe('h264');
    expect(video.pix_fmt).toBe('yuv420p');
    expect(video.avg_frame_rate).toBe('30/1');
    expect(audio.codec_name).toBe('aac');
    expect(Number(metadata.format.duration)).toBeGreaterThanOrEqual(0.45);
    expect(Number(metadata.format.duration)).toBeLessThan(1);
    await vi.waitFor(async () => expect(await readdir(temporary)).toEqual([]));
  }, 20000);

  it.skipIf(!hasFfmpeg)('applies 60 FPS and a fractional duration, with a target video bitrate', async () => {
    const { url, temporary } = await serve();
    const noiseInput = join(fixtureRoot, 'bitrate-input.webm');
    const generate = spawnSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y',
      '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=60:duration=1.2,noise=alls=25:allf=t+u',
      '-c:v', 'libvpx', '-b:v', '8000k', '-deadline', 'realtime', '-cpu-used', '8', noiseInput], { windowsHide: true });
    expect(generate.status, generate.stderr.toString()).toBe(0);
    const recording = await readFile(noiseInput);
    const measuredRates: number[] = [];
    for (const bitrate of [500_000, 2_000_000]) {
      const response = await fetch(`${url}/api/export?fps=60&bitrate=${bitrate}&duration=0.750`, {
        method: 'POST', headers: { 'Content-Type': 'video/webm' }, body: recording,
      });
      expect(response.status).toBe(200);
      const output = join(fixtureRoot, `quality-${bitrate}.mp4`);
      await writeFile(output, Buffer.from(await response.arrayBuffer()));
      const probe = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_streams', '-of', 'json', output], { windowsHide: true });
      expect(probe.status, probe.stderr.toString()).toBe(0);
      const [video] = JSON.parse(probe.stdout.toString()).streams;
      expect(video.codec_name).toBe('h264');
      expect(video.avg_frame_rate).toBe('60/1');
      expect(Number(video.nb_frames)).toBe(45);
      expect(Number(video.duration)).toBeCloseTo(.75, 2);
      measuredRates.push(Number(video.bit_rate));
    }
    expect(measuredRates[1]).toBeGreaterThan(measuredRates[0] * 1.4);
    await vi.waitFor(async () => expect(await readdir(temporary)).toEqual([]));
  }, 20000);

  it.skipIf(!hasFfmpeg)('recovers the final capture frames within one tenth of a second', async () => {
    const { url } = await serve();
    const response = await fetch(`${url}/api/export?fps=60&duration=0.550`, {
      method: 'POST', headers: { 'Content-Type': 'video/webm' }, body: fixture,
    });
    expect(response.status).toBe(200);
    const output = join(fixtureRoot, 'padded-output.mp4');
    await writeFile(output, Buffer.from(await response.arrayBuffer()));
    const probe = spawnSync('ffprobe', ['-v', 'error', '-show_streams', '-of', 'json', output], { windowsHide: true });
    expect(probe.status, probe.stderr.toString()).toBe(0);
    const { streams } = JSON.parse(probe.stdout.toString());
    expect(streams.find((stream: any) => stream.codec_type === 'audio').codec_name).toBe('aac');
    const video = streams.find((stream: any) => stream.codec_type === 'video');
    expect(Number(video.nb_frames)).toBe(33);
    expect(Number(video.duration)).toBeCloseTo(.55, 2);
  }, 20000);

  it.skipIf(!hasFfmpeg)('returns a useful error for malformed WebM and clears its files', async () => {
    const { url, temporary } = await serve();
    const response = await fetch(`${url}/api/export`, {
      method: 'POST', headers: { 'Content-Type': 'video/webm' }, body: Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0, 0, 0, 0]),
    });
    expect(response.status).toBe(422);
    expect((await response.json()).error).toMatch(/转码|录制/);
    await vi.waitFor(async () => expect(await readdir(temporary)).toEqual([]));
  });

  it.skipIf(!hasFfmpeg)('exports a silent recording without inventing an audio track', async () => {
    const { url, temporary } = await serve();
    const response = await fetch(`${url}/api/export`, {
      method: 'POST', headers: { 'Content-Type': 'video/webm' }, body: silentFixture,
    });
    expect(response.status).toBe(200);
    const output = join(fixtureRoot, 'silent-output.mp4');
    await writeFile(output, Buffer.from(await response.arrayBuffer()));
    const probe = spawnSync('ffprobe', ['-v', 'error', '-show_streams', '-of', 'json', output], { windowsHide: true });
    expect(probe.status, probe.stderr.toString()).toBe(0);
    const metadata = JSON.parse(probe.stdout.toString());
    expect(metadata.streams.some((stream: any) => stream.codec_type === 'video')).toBe(true);
    expect(metadata.streams.some((stream: any) => stream.codec_type === 'audio')).toBe(false);
    await vi.waitFor(async () => expect(await readdir(temporary)).toEqual([]));
  });
});
