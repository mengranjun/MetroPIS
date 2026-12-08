import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';

function tone() {
  const samples = 12_000;
  const wav = Buffer.alloc(44 + samples * 2);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(24_000, 24);
  wav.writeUInt32LE(48_000, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i++) wav.writeInt16LE(Math.round(Math.sin(Math.PI * i / 24) * 6500), 44 + i * 2);
  return wav;
}

test('the preview mode buttons switch between one scene and a seekable multi-stop timeline', async ({ page }) => {
  await page.goto('/');
  const mode = page.getByRole('group', { name: '报站播放模式' });
  await expect(mode.getByRole('button', { name: '单场景' })).toHaveAttribute('aria-pressed', 'true', { timeout: 3000 });
  await page.getByLabel('车站名称', { exact: true }).fill('世纪大道');
  await mode.getByRole('button', { name: '连续报站' }).click();
  const timeline = page.getByRole('slider', { name: '播放进度' });
  const duration = Number(await timeline.getAttribute('max'));
  const screen = page.getByRole('img', { name: /^贯通道显示屏/ });
  await expect(screen).toHaveAccessibleName(/下一站世纪大道/);
  await timeline.fill(String(duration));
  await expect(screen).toHaveAccessibleName(/当前站源深体育中心/);
  await mode.getByRole('button', { name: '单场景' }).click();
  await expect(screen).toHaveAccessibleName(/下一站世纪大道/);
  await mode.getByRole('button', { name: '连续报站' }).click();
  await page.reload();
  await expect(mode.getByRole('button', { name: '连续报站' })).toHaveAttribute('aria-pressed', 'true');
});

test('the mobile preview exposes the mode buttons and saves custom segment settings', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const mode = page.getByRole('group', { name: '报站播放模式' });
  await mode.getByRole('button', { name: '连续报站' }).click();
  await expect(mode).toBeInViewport();
  await page.screenshot({ path: testInfo.outputPath('continuous-preview-mobile.png') });
  await page.locator('.preview-mode-bar').getByRole('button', { name: '编辑分镜' }).click();
  const editor = page.getByRole('region', { name: '连续报站分镜' });
  await expect(editor).toBeFocused();
  const duration = editor.getByRole('spinbutton', { name: '片段时长（秒）' });
  await duration.fill('4.5');
  await duration.press('Tab');
  await editor.getByLabel('片段开门方向').selectOption('left');
  await editor.getByLabel('片段完整滚动文案').fill('请从左侧车门下车');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.reload();
  await expect(mode.getByRole('button', { name: '连续报站' })).toHaveAttribute('aria-pressed', 'true');
  await expect(duration).toHaveValue('4.5');
  await expect(editor.getByLabel('片段开门方向')).toHaveValue('left');
  await expect(editor.getByLabel('片段完整滚动文案')).toHaveValue('请从左侧车门下车');
});

test('a complete project restores scene, timeline and referenced media in a fresh browser context', async ({ page, browser }, testInfo) => {
  await page.goto('/');
  await page.locator('input[type=file][accept="audio/*"]').setInputFiles({ name: 'report.wav', mimeType: 'audio/wav', buffer: tone() });
  await page.locator('input[type=file][accept="video/*"]').setInputFiles({
    name: 'program.mp4', mimeType: 'video/mp4', buffer: await readFile('public/media/pis-placeholder.mp4'),
  });
  await page.getByRole('button', { name: '连续报站', exact: true }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: '保存完整项目' }).click({ timeout: 3000 });
  const saved = await download;
  expect(saved.suggestedFilename()).toMatch(/\.pisp$/);
  const file = testInfo.outputPath(saved.suggestedFilename());
  await saved.saveAs(file);
  const fresh = await browser.newContext();
  try {
    const target = await fresh.newPage();
    await target.goto('/');
    target.on('dialog', dialog => dialog.accept());
    await target.locator('input[type=file][accept*=".pisp"]').setInputFiles(file);
    await expect(target.getByRole('status').filter({ hasText: '完整项目已载入' })).toBeVisible();
    await expect(target.getByRole('button', { name: '连续报站', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await target.getByRole('tab', { name: '声音' }).click();
    await expect(target.getByText('report.wav', { exact: true })).toBeVisible();
    await target.getByRole('tab', { name: '动画' }).click();
    await expect(target.getByText('program.mp4', { exact: false }).first()).toBeVisible();
  } finally {
    await fresh.close();
  }
});

test('a continuous export contains sound across the first and second station', async ({ page }, testInfo) => {
  await page.goto('/');
  await page.locator('input[type=file][accept="audio/*"]').setInputFiles({ name: 'report.wav', mimeType: 'audio/wav', buffer: tone() });
  await page.getByRole('button', { name: '连续报站', exact: true }).click({ timeout: 3000 });
  await page.getByRole('button', { name: '放大连接处屏幕' }).click();
  await page.getByRole('button', { name: '导出此屏幕' }).click();
  await expect(page.getByText('按分镜时长导出', { exact: true })).toBeVisible();
  const result = page.waitForEvent('download');
  await page.getByRole('button', { name: '生成 MP4' }).click();
  const file = testInfo.outputPath('timeline.mp4');
  await (await result).saveAs(file);
  const decoded = execFileSync(process.env.FFMPEG_PATH || 'ffmpeg', [
    '-nostdin', '-v', 'error', '-i', file, '-map', '0:a:0', '-ac', '1', '-ar', '8000', '-f', 's16le', '-',
  ], { windowsHide: true, maxBuffer: 3 * 1024 * 1024 });
  const peak = (from: number, until: number) => {
    let max = 0;
    for (let offset = Math.floor(from * 16_000); offset + 1 < Math.min(decoded.length, until * 16_000); offset += 2) {
      max = Math.max(max, Math.abs(decoded.readInt16LE(offset)));
    }
    return max;
  };
  expect(peak(0, .4)).toBeGreaterThan(500);
  expect(peak(decoded.length / 32_000, decoded.length / 16_000)).toBeGreaterThan(500);
});
