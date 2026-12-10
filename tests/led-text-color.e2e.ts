/** 验证两块 LED 的字色设置、复原、保存与真实视频导出。 */
import { expect, test } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';

test('text color reaches each fitted LED and both languages independently of the arrow', async ({ page }) => {
  await page.goto('/');
  const failures = await page.evaluate(async () => {
    const { DEFAULT_STATE, PRESETS, selectPreset } = await import('/src/data.ts');
    const { renderScreen } = await import('/src/renderer.ts');
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    const failures: string[] = [];
    for (const preset of PRESETS) {
      const state = {
        ...selectPreset(DEFAULT_STATE, preset.id), terminalArrivalMode: 'on' as const,
        terminalNextZh: '下一站', terminalNextEn: 'Next station.', arrowMode: 'steady' as const,
        arrowPosition: 'right' as const, arrowColor: preset.id === '18A02' ? undefined : '#f51a70',
        backToBackEnabled: true,
      };
      for (const scope of ['gangway', 'backToBack'] as const) {
        const isBack = scope === 'backToBack';
        const fitted = isBack || preset.gangwayDisplay !== 'none';
        const inspect = (ledTextColor?: string) => {
          renderScreen(canvas, { ...state, ledTextColor }, 0, scope);
          const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
          const splitY = isBack ? 163 : preset.id === '09A02' ? 140 : 132;
          const splitByte = splitY * canvas.width * 4;
          let upper = 0, lower = 0, arrow = 0;
          for (let i = 0; i < pixels.length; i += 4) {
            const r = pixels[i], g = pixels[i + 1], b = pixels[i + 2];
            if (r === 19 && g === 219 && b === 199) {
              if (i < splitByte) upper++; else lower++;
            }
            const factoryArrow = !state.arrowColor && !isBack && r === 255 && g === 81 && b === 69
              && (i / 4) % canvas.width >= canvas.width - 160;
            if ((r === 245 && g === 26 && b === 112) || factoryArrow) arrow++;
          }
          return { upper, lower, arrow };
        };
        const factory = inspect(), custom = inspect('#13dbc7');
        if (factory.upper + factory.lower > 0 || (custom.upper > 0) !== fitted ||
            factory.arrow !== custom.arrow || (custom.arrow > 0) !== (fitted && !isBack) ||
            fitted && (isBack || preset.ledProfile?.endsWith('-dual')) && !custom.lower) {
          failures.push(`${preset.id}/${scope}: ${JSON.stringify({ factory, custom })}`);
        }
      }
    }
    return failures;
  });
  expect(failures).toEqual([]);
});

test('text color survives refresh and project import, resets to the model color and appears in MP4', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('运营线路', { exact: true }).selectOption('9');
  await page.getByRole('button', { name: /09A02/ }).click();
  const animation = page.getByRole('tab', { name: '动画', exact: true });
  await animation.click();
  const color = page.getByLabel('LED 文字颜色', { exact: true });
  const reset = page.getByRole('button', { name: '恢复默认文字颜色', exact: true });
  const ink = () => page.locator('.preview-card .canvas-gangway, .preview-card .canvas-backToBack').evaluateAll(nodes =>
    nodes.map(node => {
      const canvas = node as HTMLCanvasElement;
      const pixels = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
      let amber = 0, red = 0, turquoise = 0;
      for (let i = 0; i < pixels.length; i += 4) {
        const r = pixels[i], g = pixels[i + 1], b = pixels[i + 2];
        if (r === 255 && g === 208 && b === 106) amber++;
        if (r === 255 && g === 75 && b === 72) red++;
        if (r === 19 && g === 219 && b === 199) turquoise++;
      }
      return [amber > 100, red > 100, turquoise > 100];
    })
  );
  await expect(color).toHaveValue('#ffd06a');
  await color.fill('#13dbc7');
  const saving = page.waitForEvent('download');
  await page.getByRole('button', { name: '保存项目', exact: true }).click();
  const project = await readFile((await (await saving).path())!);
  expect(JSON.parse(project.toString()).ledTextColor).toBe('#13dbc7');
  await page.reload();
  await animation.click();
  await expect(color).toHaveValue('#13dbc7');
  await reset.click();
  await expect(color).toHaveValue('#ffd06a');
  await expect.poll(ink).toEqual([[true, false, false], [false, true, false]]);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('sh-pis-studio-v1')!).ledTextColor)).toBeUndefined();
  page.once('dialog', dialog => dialog.accept());
  await page.locator('input[accept*="application/json"]').setInputFiles({
    name: 'led-color.json', mimeType: 'application/json', buffer: project,
  });
  await expect(color).toHaveValue('#13dbc7');
  await expect.poll(ink).toEqual([[false, false, true], [false, false, true]]);
  await page.getByLabel('动画时长', { exact: true }).fill('3');
  await page.getByRole('button', { name: '放大连接处屏幕', exact: true }).click();
  await page.getByRole('button', { name: '导出此屏幕', exact: true }).click();
  await page.getByLabel('导出时长模式').selectOption('custom');
  const exporting = page.waitForEvent('download');
  await page.getByRole('button', { name: '生成 MP4', exact: true }).click();
  const mp4 = (await (await exporting).path())!;
  const frame = execFileSync(process.env.FFMPEG_PATH || 'ffmpeg', [
    '-nostdin', '-v', 'error', '-i', mp4, '-frames:v', '1', '-vf', 'crop=970:150:230:29',
    '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-',
  ], { windowsHide: true });
  let turquoise = 0;
  for (let i = 0; i < frame.length; i += 3) {
    const r = frame[i], g = frame[i + 1], b = frame[i + 2];
    if (g > 120 && b > 105 && g - r > 65 && b - r > 50) turquoise++;
  }
  expect(turquoise).toBeGreaterThan(100);
});
