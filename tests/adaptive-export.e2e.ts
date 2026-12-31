/** 验证 MP4 自适应结束、自定义时长和编码设置、音源播放次数及导出底边像素。 */
import { expect, test, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';

const ffmpeg = process.env.FFMPEG_PATH || 'ffmpeg';
const ffprobe = process.env.FFPROBE_PATH || 'ffprobe';

function probe(path: string) {
  const json = execFileSync(ffprobe, [
    '-v', 'error', '-show_entries',
    'format=duration:stream=codec_type,codec_name,width,height,r_frame_rate,avg_frame_rate,bit_rate',
    '-of', 'json', path,
  ], { encoding: 'utf8', windowsHide: true });
  return JSON.parse(json) as {
    format: { duration: string };
    streams: { codec_type: string; codec_name: string; width?: number; height?: number;
      r_frame_rate?: string; avg_frame_rate?: string; bit_rate?: string }[];
  };
}

function tone(seconds: number) {
  const rate = 48_000;
  const length = Math.round(rate * seconds);
  const audio = Buffer.alloc(44 + length * 2);
  audio.write('RIFF', 0); audio.writeUInt32LE(audio.length - 8, 4);
  audio.write('WAVEfmt ', 8); audio.writeUInt32LE(16, 16);
  audio.writeUInt16LE(1, 20); audio.writeUInt16LE(1, 22); audio.writeUInt32LE(rate, 24);
  audio.writeUInt32LE(rate * 2, 28); audio.writeUInt16LE(2, 32); audio.writeUInt16LE(16, 34);
  audio.write('data', 36); audio.writeUInt32LE(length * 2, 40);
  for (let i = 0; i < length; i++) {
    audio.writeInt16LE(Math.round(Math.sin(i * 2 * Math.PI * 440 / rate) * 8_000), 44 + i * 2);
  }
  return audio;
}

function audioPeak(path: string, from: number, seconds = .2) {
  const samples = execFileSync(ffmpeg, [
    '-nostdin', '-v', 'error', '-ss', String(from), '-i', path, '-t', String(seconds),
    '-map', '0:a:0', '-ac', '1', '-ar', '8000', '-f', 's16le', '-',
  ], { windowsHide: true });
  let peak = 0;
  for (let offset = 0; offset + 1 < samples.length; offset += 2) {
    peak = Math.max(peak, Math.abs(samples.readInt16LE(offset)));
  }
  return peak;
}

function redPixels(path: string, time: number) {
  const data = execFileSync(ffmpeg, [
    '-nostdin', '-v', 'error', '-ss', String(time), '-i', path, '-frames:v', '1',
    '-vf', 'crop=1100:110:180:34', '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-',
  ], { windowsHide: true });
  expect(data.length).toBe(1100 * 110 * 3);
  let count = 0;
  for (let offset = 0; offset + 2 < data.length; offset += 3) {
    if (data[offset] > 80 && data[offset] > data[offset + 1] + 50) count++;
  }
  return count;
}

async function setScene(page: Page, kind: 'fifteen' | 'speedy') {
  await page.goto('/');
  await page.evaluate(async (kind) => {
    const { DEFAULT_STATE } = await import('/src/data.ts');
    const text = kind === 'fifteen' ? '上海地铁车厢连接处显示屏测试' : '下一站';
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d')!;
    ctx.font = '400 30px SimSun, "宋体", "Times New Roman", serif';
    const lampPitch = 110 / 32;
    const speed = kind === 'fifteen' ? ctx.measureText(text).width * lampPitch / 15 : 800;
    localStorage.setItem('sh-pis-studio-v1', JSON.stringify({
      ...DEFAULT_STATE, presetId: '18A02', duration: 30, customMessage: text,
      arrowPosition: 'none', speed, scrollStart: 'text', gap: 0, loop: true,
      displayMode: 'normal',
    }));
  }, kind);
  await page.reload();
}

async function openGangwayExport(page: Page) {
  await page.getByRole('button', { name: '放大连接处屏幕', exact: true }).click();
  await page.getByRole('button', { name: '导出此屏幕', exact: true }).click();
  return page.getByRole('dialog', { name: '导出视频', exact: true });
}

async function exportMP4(page: Page) {
  const requestPending = page.waitForRequest(request =>
    request.method() === 'POST' && new URL(request.url()).pathname === '/api/export');
  const downloadPending = page.waitForEvent('download');
  await page.getByRole('button', { name: '生成 MP4', exact: true }).click();
  const [request, download] = await Promise.all([requestPending, downloadPending]);
  return { path: (await download.path())!, parameters: new URL(request.url()).searchParams };
}

test('默认自适应导出约 15 秒的报站，输出 60 fps 并移除现代屏底边的白线', async ({ page }) => {
  await setScene(page, 'fifteen');
  const dialog = await openGangwayExport(page);
  await expect(dialog.getByLabel('导出时长模式')).toHaveValue('adaptive');
  await expect(dialog.getByLabel('导出帧率', { exact: true })).toHaveValue('60');
  await expect(dialog.getByLabel('视频码率', { exact: true })).toHaveValue('16');
  const { path, parameters } = await exportMP4(page);
  expect(parameters.get('fps')).toBe('60');
  expect(parameters.get('bitrate')).toBe('16000000');

  const { format, streams } = probe(path);
  expect(streams.find(stream => stream.codec_type === 'video')).toMatchObject({
    codec_name: 'h264', height: 180, width: 1440, r_frame_rate: '60/1',
  });
  expect(Math.abs(Number(format.duration) - 15)).toBeLessThan(.14);
  expect(redPixels(path, .1)).toBeGreaterThan(100);
  expect(redPixels(path, 14.9)).toBeLessThan(50);

  const bottom = execFileSync(ffmpeg, [
    '-nostdin', '-v', 'error', '-i', path, '-frames:v', '1',
    '-vf', 'crop=1280:2:80:172', '-pix_fmt', 'gray', '-f', 'rawvideo', '-',
  ], { windowsHide: true });
  expect(bottom.length).toBe(1280 * 2);
  expect(Math.max(...bottom)).toBeLessThan(80);
});

test('导出可切回自定义时长，帧率和目标码率到达转码接口', async ({ page }) => {
  await setScene(page, 'speedy');
  const dialog = await openGangwayExport(page);
  await dialog.getByLabel('导出时长模式').selectOption('custom');
  await dialog.getByLabel('自定义导出时长', { exact: true }).fill('4');
  await dialog.getByLabel('导出帧率', { exact: true }).fill('48');
  await dialog.getByLabel('视频码率', { exact: true }).fill('24');
  await dialog.getByLabel('视频码率', { exact: true }).press('Tab');
  const { path, parameters } = await exportMP4(page);
  expect(Number(parameters.get('duration'))).toBe(4);
  expect(parameters.get('fps')).toBe('48');
  expect(parameters.get('bitrate')).toBe('24000000');
  const { format, streams } = probe(path);
  const video = streams.find(stream => stream.codec_type === 'video')!;
  expect(video.r_frame_rate).toBe('48/1');
  // 没有复杂运动的点阵屏可以小于目标平均码率。这里校验写入非零实际码率。
  expect(Number(video.bit_rate)).toBeGreaterThan(10_000);
  expect(Math.abs(Number(format.duration) - 4)).toBeLessThan(.12);
});

test('自适应完整保留较长音源，先结束的画面停在播完状态', async ({ page }) => {
  await setScene(page, 'speedy');
  await page.locator('input[type=file][accept="audio/*"]').setInputFiles({
    name: 'announcement.wav', mimeType: 'audio/wav', buffer: tone(3.3),
  });
  await openGangwayExport(page);
  const { path } = await exportMP4(page);
  const { format, streams } = probe(path);
  expect(streams.find(stream => stream.codec_type === 'audio')?.codec_name).toBe('aac');
  expect(Math.abs(Number(format.duration) - 3.3)).toBeLessThan(.14);
  expect(redPixels(path, 1.9)).toBe(0);
  expect(audioPeak(path, 2.9)).toBeGreaterThan(1_000);
});

test('较短的导入音源在自适应导出中仅播放一次，即使编辑预览已开启循环', async ({ page }) => {
  await setScene(page, 'speedy');
  await page.getByRole('tab', { name: '动画', exact: true }).click();
  await page.getByLabel('滚动开始位置', { exact: true }).selectOption('blank');
  await page.locator('input[type=file][accept="audio/*"]').setInputFiles({
    name: 'short.wav', mimeType: 'audio/wav', buffer: tone(.45),
  });
  await openGangwayExport(page);
  const { path } = await exportMP4(page);
  const duration = Number(probe(path).format.duration);
  expect(duration).toBeGreaterThan(1.8);
  expect(duration).toBeLessThan(2.3);
  expect(redPixels(path, .45)).toBeGreaterThan(100);
  expect(audioPeak(path, .1)).toBeGreaterThan(1_000);
  expect(audioPeak(path, 1.1)).toBeLessThan(100);
});

test('LED export follows the requested frame clock through a main-thread stall', async ({ page }) => {
  await page.goto('/');
  const download = page.waitForEvent('download');
  const stalled = await page.evaluate(async () => {
    const { DEFAULT_STATE, selectPreset } = await import('/src/data.ts');
    const { exportVideo } = await import('/src/export.ts');
    const state = { ...selectPreset(DEFAULT_STATE, '08C02'), speed:120, duration:3, sound:false,
      arrowPosition:'right' as const, customMessage:'上海地铁。下一站：人民广场。可换乘1号线、2号线。' };
    let stalled = false;
    const blob = await exportVideo({
      state, scope:'gangway', settings:{durationMode:'custom',fps:60,bitrateMbps:16},
      onProgress(value) {
        if (stalled || value < .10 || value > .7) return;
        stalled = true;
        const until = performance.now() + 300;
        while (performance.now() < until) { /* simulate a slow redraw or garbage collection */ }
      },
    });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = 'clock.mp4';
    link.click();
    return stalled;
  });
  const path = (await (await download).path())!;
  expect(stalled).toBe(true);
  // 6 px per lamp at 120 px/s means one column every three frames. The sampled
  // rectangle excludes both arrow slots and the entering/leaving edge glyphs.
  const frames = execFileSync(ffmpeg, ['-nostdin', '-v', 'error', '-i', path, '-an',
    '-vf', 'crop=1080:96:134:40', '-pix_fmt', 'gray', '-f', 'rawvideo', '-'],
    { windowsHide:true, maxBuffer:24*1024*1024 });
  const size = 1080*96;
  expect(frames.length).toBe(180*size);
  const lit = (frame: number, x: number, y: number) => frames[frame*size + (4 + y*6)*1080 + 3 + x*6] > 110;
  let ink = 0, errors = 0;
  for (let frame=0; frame<180; frame++) {
    const shift = Math.round(frame/3);
    for (let y=0; y<16; y++) for (let x=2; x<105; x++) {
      if (frame === 0 && lit(frame, x, y)) ink++;
      if (lit(frame, x, y) !== lit(0, x + shift, y)) errors++;
    }
  }
  expect(ink).toBeGreaterThan(200);
  expect(errors).toBe(0);
});

test('cancelling frame export removes its canvas, skips the upload and permits another export', async ({ page }) => {
  await page.goto('/');
  let uploads = 0;
  page.on('request', request => { if (new URL(request.url()).pathname === '/api/export') uploads++; });
  const result = await page.evaluate(async () => {
    const { DEFAULT_STATE } = await import('/src/data.ts');
    const { exportVideo } = await import('/src/export.ts');
    const controller = new AbortController();
    const active = () => document.querySelectorAll('body > canvas[aria-hidden="true"]').length;
    const options = {state:{ ...DEFAULT_STATE, duration:3, sound:false }, scope:'backToBack' as const,
      settings:{durationMode:'custom' as const, fps:24, bitrateMbps:8}};
    let reason = '';
    try {
      await exportVideo({ ...options, signal: controller.signal, onProgress(value) {
        if (value >= .1) controller.abort();
      }});
    } catch (error) { reason = (error as Error).name; }
    const remaining = active();
    const blob = await exportVideo({ ...options, onProgress() {} });
    return { remaining, reason, type:blob.type, finished:active() };
  });
  expect(result).toEqual({remaining:0, reason:'AbortError', type:'video/mp4', finished:0});
  expect(uploads).toBe(1);
});

test('a static paper diagram is drawn once per scene and a flashing map updates every half second', async ({ page }) => {
  await page.goto('/');
  const counts = await page.evaluate(async () => {
    const { DEFAULT_STATE } = await import('/src/data.ts');
    const { exportVideo } = await import('/src/export.ts');
    const original = CanvasRenderingContext2D.prototype.clearRect;
    let draws = 0;
    CanvasRenderingContext2D.prototype.clearRect = function (...args) {
      if (this.canvas.parentElement === document.body && this.canvas.height === 260) draws++;
      original.apply(this, args);
    };
    const timeline = ['世纪大道','源深体育中心'].map((station, i) => ({
      station, stationEn: 'Station ' + i, id:String(i), duration:1.1, phase:'next' as const,
    }));
    const counts: number[] = [];
    try {
      for (const presetId of ['06C02','06C03']) {
        draws = 0;
        await exportVideo({ state:{...DEFAULT_STATE,presetId}, timeline, scope:'overdoor',
          settings:{durationMode:'custom',fps:30,bitrateMbps:8}, onProgress() {} });
        counts.push(draws);
      }
    } finally { CanvasRenderingContext2D.prototype.clearRect = original; }
    return counts;
  });
  expect(counts).toEqual([2,6]);
});
