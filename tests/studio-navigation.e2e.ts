import { expect, test } from '@playwright/test';

test('沿线切站使用当前方向的站序，同时更新英文、换乘与文案', async ({ page }) => {
  await page.goto('/');
  const station = page.getByLabel('车站名称', { exact: true });
  const next = page.getByRole('button', { name: '切到线路后一站' });
  const previous = page.getByRole('button', { name: '切到线路前一站' });
  await next.click();
  await expect(station).toHaveValue('源深体育中心');
  await expect(page.getByLabel('英文站名', { exact: true })).not.toHaveValue('Century Avenue');
  await expect(page.locator('.message-preview')).toContainText('源深体育中心');
  await previous.click();
  await expect(page.getByLabel('英文站名', { exact: true })).toHaveValue('Century Avenue');
  await expect(page.locator('.transfer-badges b')).toHaveText(['2', '4', '9']);
  await page.getByLabel('行车方向', { exact: true }).fill('东方体育中心');
  await next.click();
  await expect(station).toHaveValue('浦电路');
  await page.getByLabel('沿行车方向切换车站').selectOption('0');
  await expect(previous).toBeDisabled();
  await page.getByLabel('运营线路', { exact: true }).selectOption('4');
  await page.getByLabel('沿行车方向切换车站').selectOption('0');
  await expect(previous).toBeEnabled();
  await previous.click();
  await next.click();
  await expect(page.getByLabel('沿行车方向切换车站')).toHaveValue('0');
});

test('双向定位保留移动视图、设置分组和焦点', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.getByRole('button', { name: '查看车站与场景信息' }).click();
  await expect(page.locator('#scene-info')).toBeFocused();
  await expect(page.getByRole('button', { name: '返回预览' })).toBeInViewport();
  await page.getByRole('button', { name: '编辑完整文案' }).click();
  const editor = page.getByRole('textbox', { name: '完整滚动文案覆盖' });
  await expect(editor).toBeFocused();
  await expect(editor).toBeInViewport();
  await editor.fill('测试 文字');
  await page.getByLabel('快速定位设置').selectOption('led');
  await expect(page.getByRole('tab', { name: '动画' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#setting-led')).toBeFocused();
  await page.getByRole('navigation', { name: '工作台视图' }).getByText('预览').click();
  await expect(page.locator('.message-preview')).toHaveText('测试 文字');
  await page.getByRole('button', { name: '返回预览' }).click();
  await expect(page.getByRole('button', { name: '查看车站与场景信息' })).toBeFocused();
  await expect(page.getByRole('button', { name: '播放', exact: true })).toBeInViewport();
});

test('资料库检索、清除和跨线路应用可用，关闭后焦点返回原入口', async ({ page }) => {
  await page.goto('/');
  const trigger = page.getByRole('button', { name: '车型资料', exact: true });
  await trigger.click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('tab', { name: '车型目录' }).click();
  const search = dialog.getByRole('searchbox');
  await search.fill('09a03');
  await expect(dialog.locator('.source-preset-list button')).toHaveCount(1);
  await search.press('Escape');
  await expect(search).toHaveValue('');
  await dialog.getByLabel('按线路筛选车型').selectOption('9');
  await dialog.getByRole('button', { name: /09A03/ }).click();
  await expect(trigger).toBeFocused();
  await expect(page.getByLabel('运营线路', { exact: true })).toHaveValue('9');
  await expect(page.locator('.inspector-train h2')).toHaveText('09A03');
});

test('空格键遵循输入焦点，放大与多屏预览共享播放进度', async ({ page }) => {
  await page.goto('/');
  const slider = page.getByRole('slider', { name: '播放进度' });
  await expect(slider).toBeVisible();
  await page.keyboard.press('Space');
  await expect(slider).not.toHaveValue('0');
  await page.keyboard.press('Space');
  await expect(page.getByRole('button', { name: '播放', exact: true })).toBeVisible();
  const station = page.getByLabel('车站名称', { exact: true });
  await station.fill('自定义');
  await station.press('Space');
  await expect(station).toHaveValue('自定义 ');
  await expect(page.getByRole('button', { name: '播放', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '放大连接处屏幕' }).click();
  await page.getByRole('dialog').getByRole('slider', { name: '播放进度' }).fill('5');
  await page.keyboard.press('Escape');
  await expect(slider).toHaveValue('5');
});

test('静态线路图避免逐帧绘制，闪灯在半秒边界保持同步', async ({ page }) => {
  await page.goto('/');
  const canvas = page.locator('.canvas-overdoor');
  const lampOn = () =>
    canvas.evaluate((c: HTMLCanvasElement) => {
      // Sample the Century Avenue lens. Its white highlight and the magenta track are not red light.
      const lens = c.getContext('2d')!.getImageData(593, 112, 14, 8).data;
      let red = 0;
      for (let i = 0; i < lens.length; i += 4) {
        if (lens[i] > 220 && lens[i + 1] > 45 && lens[i + 1] < 105 && lens[i + 2] < 85) red++;
      }
      return red >= 10;
    });
  await canvas.evaluate((c: HTMLCanvasElement) => {
    const context = c.getContext('2d')!;
    c.dataset.draws = '0';
    const clear = context.clearRect.bind(context);
    context.clearRect = (...args) => {
      c.dataset.draws = String(Number(c.dataset.draws ?? 0) + 1);
      clear(...args);
    };
  });
  const slider = page.getByRole('slider', { name: '播放进度' });
  await slider.fill('0.5');
  await slider.fill('1');
  await expect(canvas).toHaveAttribute('data-draws', '0');
  await page.getByRole('button', { name: /06C03/ }).click();
  await expect.poll(lampOn).toBe(true);
  await canvas.evaluate(c => { c.dataset.draws = '0'; });
  await slider.fill('0.1');
  await slider.fill('0.3');
  await slider.fill('0.5');
  await expect.poll(lampOn).toBe(false);
  await expect(canvas).toHaveAttribute('data-draws', '1');
  await slider.fill('1');
  await expect.poll(lampOn).toBe(true);
});

test('短屏和长站名在分栏与手机布局之间切换时保持可用', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('车站名称', { exact: true }).fill('站'.repeat(100));
  await page.getByLabel('行车方向', { exact: true }).fill('A'.repeat(100));
  for (const width of [1440, 1280, 1024, 768, 651, 650, 455, 390, 381, 360, 320]) {
    await page.setViewportSize({ width, height: 760 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await expect(page.getByRole('button', { name: '导出视频', exact: true })).toBeInViewport();
  }
});
