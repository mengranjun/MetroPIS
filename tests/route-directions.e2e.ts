import { expect, test } from '@playwright/test';

test('16号线反向短交路在相邻站和报站中使用滴水湖至惠南区间', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('运营线路', { exact: true }).selectOption('16');
  await page.getByLabel('16号线运行模式', { exact: true }).selectOption('express');
  await page.getByLabel('行车方向', { exact: true }).fill('龙阳路');
  await page.getByLabel('本次终点站', { exact: true }).fill('惠南');
  const station = page.getByLabel('车站名称', { exact: true });
  await station.fill('临港大道');

  const message = page.locator('.message-preview');
  await expect(message).toContainText('终点站惠南。中途停靠临港大道。下一站：临港大道');
  await expect(message).not.toContainText('罗山路');
  await page.getByLabel('相邻站模式', { exact: true }).selectOption('custom');
  await expect(page.getByLabel('上一站名称', { exact: true })).toHaveValue('滴水湖');
  await expect(page.getByLabel('后一站名称', { exact: true })).toHaveValue('惠南');

  await station.fill('惠南');
  await expect(message).toContainText('下一站终点站惠南');
});

test('22号线金吉路往裕安使用普通报站，反向仍可识别金吉路为终点', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('运营线路', { exact: true }).selectOption('22');
  const station = page.getByLabel('车站名称', { exact: true });
  const terminal = page.getByLabel('本次终点站', { exact: true });
  const message = page.locator('.message-preview');
  await expect(terminal).toHaveValue('裕安');

  await station.fill('金吉路');
  await expect(message).toContainText('下一站：金吉路');
  await page.getByRole('button', { name: '到站', exact: true }).click();
  await expect(message).toContainText('金吉路到了。');
  await expect(message).not.toContainText('请全体乘客下车');

  await station.fill('裕安');
  await expect(message).toContainText('终点站裕安到了。');
  await page.getByLabel('行车方向', { exact: true }).fill('金吉路');
  await expect(terminal).toHaveValue('金吉路');
  await station.fill('金吉路');
  await expect(message).toContainText('终点站金吉路到了。');
});
