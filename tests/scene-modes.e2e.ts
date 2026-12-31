/** 验证终点站同步、两套报站模板的统一编辑器，以及新场景控件。 */
import { expect, test } from '@playwright/test';

test('3号线方向、终点和出站换乘同步更新，并保留手动终点', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('运营线路', {exact:true}).selectOption('3');
  const direction = page.getByLabel('行车方向', {exact:true});
  const terminal = page.getByLabel('本次终点站', {exact:true});
  const destinationMode = page.getByRole('switch', {name:'终点站跟随行车方向', exact:true});
  await direction.fill('上海南站');
  await expect(terminal).toHaveValue('上海南站');
  await page.getByLabel('车站名称', {exact:true}).fill('上海火车站');
  await page.getByRole('button', {name:'左侧开门', exact:true}).click();
  const message = page.locator('.message-preview');
  await expect(message).toContainText('本次列车终点站上海南站。');
  await expect(message).toContainText('开左边门。可换乘4号线。乘客持有效车票');
  await expect(message).toContainText('一票换乘1号线');
  await expect(message).toContainText('You can transfer to Line 4. Passengers holding the valid tickets can transfer to Line 1');
  await terminal.fill('宜山路');
  await expect(destinationMode).toHaveAttribute('aria-checked','false');
  await direction.fill('江杨北路');
  await expect(terminal).toHaveValue('宜山路');
  await destinationMode.click();
  await expect(terminal).toHaveValue('江杨北路');
  await page.reload();
  await expect(terminal).toHaveValue('江杨北路');
});

test('普通和终点文案共用编辑样式，停留可独立设置并恢复报站', async ({ page }) => {
  await page.goto('/');
  const templateCards = page.locator('details.display-options').filter({hasText:/编辑(?:普通报站|终点站)文案/});
  await expect(templateCards).toHaveCount(2);
  await page.getByText('编辑终点站文案',{exact:true}).click();
  await expect(page.getByLabel('终点到站中文模板',{exact:true})).toBeVisible();
  const hold = page.getByRole('switch',{name:'因故停留',exact:true});
  const font = page.getByLabel('停留提示字体',{exact:true});
  const color = page.getByLabel('停留提示底色',{exact:true});
  await expect(font).toHaveCount(0);
  const normal = await page.locator('.message-preview').innerText();
  await hold.click();
  await expect(page.locator('.message-preview')).toContainText('本次列车因故将稍作停留');
  await font.selectOption('serif');
  await color.fill('#18344b');
  await hold.click();
  await expect(font).toHaveCount(0);
  await expect(page.locator('.message-preview')).toHaveText(normal);
  await hold.click();
  await expect(font).toHaveValue('serif');
  await expect(color).toHaveValue('#18344b');
});

test('在背靠背标题旁选择样式并保存老老八和显示语言', async ({ page }) => {
  await page.setViewportSize({width:390,height:844});
  await page.goto('/');
  const navigation = page.getByRole('navigation', {name:'工作台视图'});
  const settings = navigation.getByRole('button', {name:'场景设置'});
  const style = page.locator('.back-to-back-card .card-heading').getByLabel('背靠背屏幕样式',{exact:true});
  await expect(style).toHaveValue('dual');
  await style.selectOption('monitor');
  await settings.click();
  await page.getByRole('tab',{name:'动画',exact:true}).click();
  const legacy = page.getByRole('switch',{name:'老老八模式',exact:true});
  await legacy.click();
  const english = page.getByRole('switch',{name:'老老八模式英文滚动',exact:true});
  await english.click();
  const language = page.getByLabel('分开播报',{exact:true});
  await language.selectOption('zh');
  await page.reload();
  await expect(style).toHaveValue('monitor');
  await settings.click();
  await page.getByRole('tab',{name:'动画',exact:true}).click();
  await expect(legacy).toHaveAttribute('aria-checked','true');
  await expect(english).toHaveAttribute('aria-checked','false');
  await expect(language).toHaveValue('zh');
  await navigation.getByRole('button', {name:'预览'}).click();
  await expect(style).toBeVisible();
  expect(await style.evaluate(element => element.getBoundingClientRect().right <= innerWidth)).toBe(true);
});
