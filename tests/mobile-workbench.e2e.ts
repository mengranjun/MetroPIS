import { devices, expect, test } from '@playwright/test';

test.use({ ...devices['Pixel 7'], channel: 'chrome' });

test('phone opens on the preview and keeps navigation and playback within reach', async ({page}) => {
  await page.goto('/');
  const navigation = page.getByRole('navigation', { name: '工作台视图' });
  const preview = navigation.getByRole('button', { name: '预览' });
  const settings = navigation.getByRole('button', { name: '场景设置' });
  const play = page.getByRole('button', { name: '播放', exact: true });
  const settingsPanel = page.getByRole('complementary', { name: '场景设置' });

  await expect(preview).toHaveAttribute('aria-pressed', 'true');
  await expect(settingsPanel).toBeHidden();
  await expect(page.getByRole('button', { name: '放大连接处屏幕' })).toBeInViewport();
  await expect(play).toBeInViewport();
  await play.tap();
  await expect(page.getByRole('button', { name: '暂停', exact: true })).toBeInViewport();
  await page.getByRole('button', { name: '暂停', exact: true }).tap();
  const progress = page.getByRole('slider', { name: '播放进度' });
  const track = await progress.boundingBox();
  if (!track) throw new Error('没有找到播放进度条');
  const cdp = await page.context().newCDPSession(page);
  const touchY = track.y + track.height * .7;
  await cdp.send('Input.dispatchTouchEvent', { type:'touchStart', touchPoints:[{x:track.x + 10, y:touchY}] });
  for (const fraction of [.25, .5, .8]) {
    await cdp.send('Input.dispatchTouchEvent', { type:'touchMove', touchPoints:[{x:track.x + track.width * fraction, y:touchY}] });
  }
  await cdp.send('Input.dispatchTouchEvent', { type:'touchEnd', touchPoints:[] });
  expect(Number(await progress.inputValue())).toBeGreaterThan(14);
  await page.getByRole('button', { name: '回到开头' }).tap();
  await expect(progress).toHaveValue('0');

  await page.evaluate(() => window.scrollTo(0, 180));
  const previousScroll = await page.evaluate(() => scrollY);
  await settings.tap();
  await expect(settings).toHaveAttribute('aria-pressed', 'true');
  await expect(settingsPanel).toBeVisible();
  await expect(play).toBeHidden();
  const sceneTab = settingsPanel.getByRole('tab', { name: '线路车型' });
  await sceneTab.press('ArrowRight');
  await expect(settingsPanel.getByRole('tab', { name: '动画' })).toBeFocused();
  await expect(settingsPanel.getByRole('tab', { name: '动画' })).toHaveAttribute('aria-selected', 'true');
  expect(await settingsPanel.locator('.sidebar-body').evaluate(el => el.scrollHeight === el.clientHeight)).toBe(true);

  await preview.tap();
  await expect(play).toBeInViewport();
  expect(await page.evaluate(() => scrollY)).toBe(previousScroll);
  await settings.tap();
  await expect(settingsPanel.getByRole('tab', { name: '动画' })).toHaveAttribute('aria-selected', 'true');
});

test('phone landscape retains fit, single-screen preview and video import', async ({page}) => {
  await page.setViewportSize({width: 844, height: 390});
  await page.goto('/');
  await expect(page.getByRole('navigation', { name: '工作台视图' })).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  const openFocus = page.getByRole('button', { name: '放大连接处屏幕' });
  await openFocus.tap();
  const focus = page.getByRole('dialog', { name: '单屏放大' });
  await expect(focus).toBeInViewport();
  await expect(focus.locator('canvas')).toBeInViewport();
  await expect(focus.getByRole('button', { name: '导出此屏幕' })).toBeInViewport();
  await focus.getByRole('button', { name: '关闭放大' }).tap();

  await openFocus.focus();
  await page.keyboard.press('Enter');
  await expect(focus.getByRole('button', { name: '关闭放大' })).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(focus.getByRole('button', { name: '导出此屏幕' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(openFocus).toBeFocused();

  const chooseVideo = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: '替换电视视频' }).tap();
  expect(await (await chooseVideo).element().getAttribute('accept')).toBe('video/*');
});
