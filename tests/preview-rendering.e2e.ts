import { expect, test } from '@playwright/test';

test('enlarging a playing screen suspends the covered canvases and closing it resumes them', async ({ page }) => {
  await page.addInitScript(() => {
    const counts = { foreground: 0, background: 0 };
    Object.assign(window, { renderCounts: counts });
    const clear = CanvasRenderingContext2D.prototype.clearRect;
    CanvasRenderingContext2D.prototype.clearRect = function (...args) {
      if (this.canvas.matches('.focus-modal canvas')) counts.foreground++;
      if (this.canvas.matches('.preview-card canvas')) counts.background++;
      return clear.apply(this, args);
    };
  });
  await page.goto('/');
  await page.getByRole('button', { name: '放大连接处屏幕' }).click();
  const counts = () => page.evaluate(() => ({ ...(window as Window & { renderCounts: { foreground: number; background: number } }).renderCounts }));
  const start = await counts();
  await page.getByRole('dialog').getByRole('button', { name: '播放', exact: true }).click();
  await expect.poll(async () => (await counts()).foreground - start.foreground).toBeGreaterThan(3);
  expect((await counts()).background).toBe(start.background);
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await counts()).background - start.background).toBeGreaterThan(3);
});

test('continuous export describes the local system speech track and respects muted segments', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '连续报站', exact: true }).click();
  const exportButton = page.getByRole('button', { name: '导出视频', exact: true });
  await exportButton.click();
  await expect(page.getByRole('dialog')).toContainText('本次静音导出');
  await page.keyboard.press('Escape');
  await page.getByRole('tab', { name: '声音', exact: true }).click();
  await page.getByRole('switch', { name: '开启声音', exact: true }).click();
  await exportButton.click();
  await expect(page.getByRole('dialog')).toContainText('本地系统语音');
  await expect(page.getByRole('dialog')).not.toContainText('本次静音导出');
});
