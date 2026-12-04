import { devices, expect, test, type Page } from '@playwright/test';

test.use(devices['Pixel 7']);

async function openAnimationSettings(page: Page) {
  await page.getByRole('navigation', { name: '工作台视图' })
    .getByRole('button', { name: '场景设置' }).tap();
  await page.getByRole('tab', { name: '动画', exact: true }).tap();
}

function savedFontScale(page: Page) {
  return page.evaluate(() => JSON.parse(localStorage.getItem('sh-pis-studio-v1') || '{}').fontScale);
}

test('a vertical touch swipe over the LED size control scrolls without changing the saved size', async ({ page }) => {
  await page.goto('/');
  await openAnimationSettings(page);
  const control = page.getByRole('button', { name: '放大 LED 字号' });
  await control.evaluate(element => element.scrollIntoView({ block: 'center' }));
  const box = (await control.boundingBox())!;
  await expect.poll(() => savedFontScale(page)).toBe(1);

  const x = Math.round(box.x + box.width / 2);
  const y = Math.round(box.y + box.height / 2);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  for (let distance = 7; distance <= 63; distance += 7) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y - distance }] });
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });

  await expect.poll(async () => (await control.boundingBox())?.y).toBeLessThan(box.y - 15);
  expect(await savedFontScale(page)).toBe(1);
});

test('mobile LED size buttons adjust by five percent, persist after reload, and restore the default', async ({ page }) => {
  await page.goto('/');
  await openAnimationSettings(page);
  const increase = page.getByRole('button', { name: '放大 LED 字号' });
  const decrease = page.getByRole('button', { name: '缩小 LED 字号' });
  const reset = page.getByRole('button', { name: '恢复 LED 默认字号' });
  await expect(page.getByRole('slider', { name: '文字大小', exact: true })).toHaveCount(0);

  await increase.tap();
  await expect.poll(() => savedFontScale(page)).toBe(1.05);
  await increase.tap();
  await expect.poll(() => savedFontScale(page)).toBe(1.1);

  await page.reload();
  await openAnimationSettings(page);
  await decrease.tap();
  await expect.poll(() => savedFontScale(page)).toBe(1.05);
  await reset.tap();
  await expect.poll(() => savedFontScale(page)).toBe(1);
});

test('the mobile editor keeps settings usable when the browser blocks autosave', async ({ page }) => {
  await page.addInitScript(() => {
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === 'sh-pis-studio-v1') throw new DOMException('Storage is full', 'QuotaExceededError');
      return setItem.call(this, key, value);
    };
  });
  await page.goto('/');
  await expect(page.getByText('无法自动保存，请手动保存项目。', { exact: true })).toBeVisible();
  await openAnimationSettings(page);
  await page.getByRole('button', { name: '放大 LED 字号' }).tap();
  await expect(page.getByText('105%', { exact: true })).toBeVisible();
});
