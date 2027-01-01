/** 验证屏幕速度、箭头设置、原生宽度与项目保存和刷新。 */
import {test, expect} from '@playwright/test';
import {readFile} from 'node:fs/promises';

test('display settings survive a project round trip, with session-only LED widths on refresh', async ({page}) => {
  await page.goto('/');
  await page.getByLabel('运营线路', {exact:true}).selectOption('22');
  const animation = page.getByRole('tab', {name:'动画',exact:true});
  await animation.click();
  const setNumber = async (name:string, value:string) => {
    const control = page.getByRole('spinbutton', {name,exact:true});
    await control.fill(value);
    await control.press('Tab');
    await expect(control).toHaveValue(value);
  };
  await setNumber('滚动速度', '302');
  await setNumber('电视滚动速度', '84');
  await setNumber('背靠背滚动速度', '182');
  const entry = page.getByRole('slider', { name:'文字起始位置' });
  await expect(entry).toHaveValue('0');
  await page.getByRole('slider', {name:'播放进度'}).fill('4');
  await entry.fill('45');
  await expect(page.getByRole('slider', {name:'播放进度'})).toHaveValue('0');
  await page.getByLabel('滚动开始位置').selectOption('blank');
  await expect(entry).toHaveCount(0);
  await page.getByRole('slider', { name:'LED 文字亮度',exact:true }).fill('150');
  await page.getByRole('slider', { name:'LED 文字对比度',exact:true }).fill('130');
  await page.getByRole('slider', { name:'箭头亮度',exact:true }).fill('80');
  await page.getByRole('slider', { name:'箭头对比度',exact:true }).fill('170');
  await page.getByText('屏幕宽度', {exact:true}).click();
  await setNumber('连接处屏幕宽度', '1000');
  await setNumber('背靠背屏幕宽度', '820');
  await page.getByText('箭头外观', {exact:true}).click();
  await page.getByLabel('箭头颜色', {exact:true}).fill('#3bef88');
  await setNumber('箭杆长度', '6');
  await setNumber('箭头三角形底边', '32');
  await page.getByLabel('开门箭头位置').selectOption('none');
  const gangway = page.locator('canvas.canvas-gangway').first();
  const back = page.locator('canvas.canvas-backToBack').first();
  await expect(gangway).toHaveAttribute('width','1000');
  await expect(back).toHaveAttribute('width','820');
  const saved = page.waitForEvent('download');
  await page.getByRole('button',{name:'保存项目',exact:true}).click();
  const buffer = await readFile((await (await saved).path())!);
  expect(JSON.parse(buffer.toString())).toMatchObject({
    gangwayWidth:1000,backToBackWidth:820,tvSpeed:84,backToBackSpeed:182,
    scrollStart:'blank',arrowColor:'#3bef88',arrowShaftLength:6,arrowPosition:'none',
    scrollStartPercent:45,arrowHeadWidth:32,ledTextBrightness:150,ledTextContrast:130,arrowBrightness:80,arrowContrast:170,
  });
  await page.getByRole('tab',{name:'线路车型',exact:true}).click();
  await page.getByLabel('运营线路',{exact:true}).selectOption('9');
  await expect(gangway).toHaveAttribute('width','1000');
  await page.reload();
  await expect(gangway).toHaveAttribute('width','1440');
  await expect(back).toHaveAttribute('width','1280');
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('sh-pis-studio-v1')!));
  expect(stored).not.toHaveProperty('gangwayWidth');
  expect(stored).not.toHaveProperty('backToBackWidth');
  expect(stored).toMatchObject({tvSpeed:84,backToBackSpeed:182,arrowShaftLength:6,scrollStart:'blank'});
  page.once('dialog', dialog => dialog.accept());
  await page.locator('input[accept*="application/json"]').setInputFiles({name:'scene.json',mimeType:'application/json',buffer});
  await expect(gangway).toHaveAttribute('width','1000');
  await expect(back).toHaveAttribute('width','820');
  await animation.click();
  await page.getByLabel('滚动开始位置').selectOption('text');
  await expect(entry).toHaveValue('45');
  await page.getByRole('button',{name:'重置文字起始位置'}).click();
  await expect(entry).toHaveValue('0');
  await page.getByRole('button',{name:'恢复车型默认箭头'}).click();
  await expect(page.getByRole('slider', { name:'箭头亮度',exact:true })).toHaveValue('100');
  await expect(page.getByRole('slider', { name:'箭头对比度',exact:true })).toHaveValue('100');
  await expect(page.getByRole('slider', { name:'LED 文字亮度',exact:true })).toHaveValue('150');
  await expect(page.getByRole('slider', { name:'LED 文字对比度',exact:true })).toHaveValue('130');
  await page.getByRole('button',{name:'重置LED 文字亮度'}).click();
  await expect(page.getByRole('slider', { name:'LED 文字亮度',exact:true })).toHaveValue('100');
  await expect(page.getByRole('slider', { name:'LED 文字对比度',exact:true })).toHaveValue('130');
  await page.getByRole('button',{name:'放大连接处屏幕',exact:true}).click();
  await expect(page.getByRole('dialog').locator('canvas')).toHaveAttribute('width','1000');
});
