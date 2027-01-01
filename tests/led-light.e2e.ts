import { expect, test } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import type { StudioState } from '../src/model';

const redScene = {
  presetId: '06C04', ledTextColor: '#ff0000', arrowColor: '#ff0000', arrowPosition: 'left',
  arrowMode: 'steady', arrowHeadWidth: 32, scrollStartPercent: 25,
} as const;

test('已饱和的红色仍能调亮，文字和箭头互不影响，10A02 原有光晕也能继续增强', async ({page}) => {
  await page.goto('/');
  const samples = await page.evaluate(async patch => {
    const { DEFAULT_STATE } = await import('/src/data.ts');
    const { renderScreen } = await import('/src/renderer.ts');
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', {willReadFrequently:true})!;
    function red(x: number, width: number) {
      const data = ctx.getImageData(x, 0, width, canvas.height).data;
      let sum = 0;
      for (let i = 0; i < data.length; i += 4) sum += Math.max(0, data[i] - data[i + 1] - 20);
      return sum;
    }
    function sample(levels: Partial<StudioState>) {
      const state = { ...DEFAULT_STATE, ...patch, ...levels };
      renderScreen(canvas, state, 0, 'gangway');
      const arrow = red(145, 110), text = red(350, 1000);
      renderScreen(canvas, state, 0, 'backToBack');
      const back = red(140, 1000);
      renderScreen(canvas, {...state, presetId:'10A02'}, 0, 'gangway');
      return {arrow, text, back, glass:red(450, 900)};
    }
    return {
      base: sample({}), bright: sample({ledTextBrightness:180}), contrast: sample({ledTextContrast:160}),
      arrowBright: sample({arrowBrightness:180}), arrowContrast: sample({arrowContrast:160}),
      off: sample({ledTextBrightness:0, arrowContrast:0}),
    };
  }, redScene);
  const {base, bright, contrast, arrowBright, arrowContrast, off} = samples;
  expect(base.arrow).toBeGreaterThan(0);
  for (const key of ['text', 'back', 'glass'] as const) {
    expect(base[key]).toBeGreaterThan(0);
    expect(bright[key]).toBeGreaterThan(base[key]);
    expect(contrast[key]).toBeGreaterThan(base[key]);
    expect(arrowBright[key]).toBe(base[key]);
    expect(arrowContrast[key]).toBe(base[key]);
    expect(off[key]).toBeLessThan(base[key]);
  }
  expect(arrowBright.arrow).toBeGreaterThan(base.arrow);
  expect(arrowContrast.arrow).toBeGreaterThan(base.arrow);
  expect(bright.arrow).toBe(base.arrow);
  expect(contrast.arrow).toBe(base.arrow);
  expect(off.arrow).toBe(0);
});

test('导出的 MP4 首帧保留自定起点，增强后红字与箭头更醒目', async ({page}, testInfo) => {
  await page.goto('/');
  async function readFrame(enhanced: boolean) {
    const downloading = page.waitForEvent('download');
    await page.evaluate(async ({enhanced, patch}) => {
      const {DEFAULT_STATE} = await import('/src/data.ts');
      const {exportVideo} = await import('/src/export.ts');
      const state = {...DEFAULT_STATE, ...patch, speed:354, duration:3, sound:false,
        ...(enhanced && {ledTextBrightness:150, ledTextContrast:130, arrowBrightness:150, arrowContrast:130})};
      const video = await exportVideo({state, scope:'gangway', settings:{durationMode:'custom', fps:30, bitrateMbps:16}, onProgress() {}});
      const link = document.createElement('a');
      link.href = URL.createObjectURL(video);
      link.download = 'red.mp4';
      link.click();
    }, {enhanced, patch:redScene});
    const path = testInfo.outputPath(enhanced ? 'enhanced.mp4' : 'original.mp4');
    await (await downloading).saveAs(path);
    const data = execFileSync(process.env.FFMPEG_PATH || 'ffmpeg', [
      '-nostdin', '-v', 'error', '-i', path, '-frames:v', '1', '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-',
    ], {windowsHide:true, maxBuffer:2 * 1024 * 1024});
    expect(data.length).toBe(1440 * 240 * 3);
    function red(start: number, end: number) {
      let total = 0;
      for (let y = 35; y < 203; y++) for (let x = start; x < end; x++) {
        const i = (y * 1440 + x) * 3;
        total += Math.max(0, data[i] - Math.max(data[i + 1], data[i + 2]) - 30);
      }
      return total;
    }
    return {arrow:red(145, 255), gap:red(265, 495), text:red(515, 1370)};
  }
  const base = await readFrame(false), tuned = await readFrame(true);
  expect(base.arrow).toBeGreaterThan(1000);
  expect(base.text).toBeGreaterThan(1000);
  expect(tuned.text).toBeGreaterThan(base.text * 1.2);
  expect(tuned.arrow).toBeGreaterThan(base.arrow * 1.2);
  expect(tuned.gap).toBeLessThan(tuned.text * .001);
});
