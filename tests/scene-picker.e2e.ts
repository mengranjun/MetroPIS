import { expect, test } from '@playwright/test';

test('the header switches modes and seeks a saved segment by ID on desktop and mobile', async ({ page }) => {
  await page.goto('/');
  const picker = page.getByRole('combobox', { name:'切换报站场景' });
  await picker.selectOption('timeline');
  const third = await picker.locator('optgroup option').nth(2).getAttribute('value');
  await picker.selectOption(third!);
  await expect(page.getByRole('img', { name: /^贯通道显示屏/ })).toHaveAccessibleName(/源深体育中心/);
  await picker.selectOption('scene');
  await expect(page.getByRole('img', { name: /^贯通道显示屏/ })).toHaveAccessibleName(/世纪大道/);
  await page.setViewportSize({ width:360, height:780 });
  await expect(picker).toBeVisible();
  await picker.selectOption(third!);
  await expect(page.getByRole('img', { name: /^贯通道显示屏/ })).toHaveAccessibleName(/源深体育中心/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
});
