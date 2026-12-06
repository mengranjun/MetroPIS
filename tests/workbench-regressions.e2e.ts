import { expect, test } from '@playwright/test';

test('line-specific scroll copy survives switching lines and reloading', async ({ page }) => {
  await page.goto('/');
  const line = page.getByLabel('运营线路', { exact: true });
  const advanced = page.getByRole('button', { name: '高级文字设置' });
  const message = page.getByRole('textbox', { name: '完整滚动文案覆盖' });
  await line.selectOption('6');
  await advanced.click();
  await message.fill('6 号线自定义播报');
  await line.selectOption('7');
  await expect(message).toHaveValue('');
  await message.fill('7 号线自定义播报');
  await page.reload();
  await advanced.click();
  await expect(message).toHaveValue('7 号线自定义播报');
  await line.selectOption('6');
  await expect(message).toHaveValue('6 号线自定义播报');
  await message.clear();
  await line.selectOption('7');
  await expect(message).toHaveValue('7 号线自定义播报');
  await line.selectOption('6');
  await expect(message).toHaveValue('');
});

test('desktop playback is on the first screen and the copy shortcut focuses the editor', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await expect(page.getByRole('button', { name: '播放', exact: true })).toBeInViewport();
  await page.getByRole('tab', { name: '声音', exact: true }).click();
  await page.getByRole('button', { name: '编辑完整文案' }).click();
  const message = page.getByRole('textbox', { name: '完整滚动文案覆盖' });
  await expect(message).toBeFocused();
  await expect(message).toBeInViewport();
});

test.describe('touch layout', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test('tablet preview keeps video replacement and looping reachable', async ({ page }) => {
    await page.setViewportSize({ width: 768, height: 1024 });
    await page.goto('/');
    const loop = page.getByRole('button', { name: '切换循环播放' });
    const replace = page.getByRole('button', { name: '替换电视视频', exact: true });
    await expect(loop).toBeInViewport();
    await expect(replace).toBeVisible();
    expect((await loop.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    expect((await replace.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    const choose = page.waitForEvent('filechooser');
    await replace.tap();
    expect(await (await choose).element().getAttribute('accept')).toBe('video/*');
  });

  test('phone settings pause preview drawing while playback time advances', async ({ page }) => {
    await page.addInitScript(() => {
      const preview = window as Window & { previewDraws: number };
      preview.previewDraws = 0;
      const clear = CanvasRenderingContext2D.prototype.clearRect;
      CanvasRenderingContext2D.prototype.clearRect = function (x, y, width, height) {
        if (this.canvas.matches('#workbench-preview canvas')) preview.previewDraws++;
        clear.call(this, x, y, width, height);
      };
    });
    await page.goto('/');
    const draws = () => page.evaluate(() => (window as Window & { previewDraws: number }).previewDraws);
    const progress = page.locator('#workbench-preview input[aria-label="播放进度"]');
    const navigation = page.getByRole('navigation', { name: '工作台视图' });
    await page.getByRole('button', { name: '播放', exact: true }).tap();
    await expect.poll(draws).toBeGreaterThan(4);
    await navigation.getByRole('button', { name: '场景设置' }).tap();
    const hiddenDraws = await draws();
    const hiddenTime = Number(await progress.inputValue());
    await expect.poll(async () => Number(await progress.inputValue())).toBeGreaterThan(hiddenTime + .15);
    expect(await draws()).toBe(hiddenDraws);
    await navigation.getByRole('button', { name: '预览' }).tap();
    await expect.poll(draws).toBeGreaterThan(hiddenDraws);
  });
});
