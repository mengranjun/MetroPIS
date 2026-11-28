/** 验证终点站双语模板编辑、09A02 预览和真实 MP4。 */
import {test,expect} from '@playwright/test';
import {mkdir,readFile} from 'node:fs/promises';

test('terminal arrival controls update both languages, preserve templates, and save project settings',async({page})=>{
  await page.goto('/');
  await page.getByLabel('车站名称',{exact:true}).fill('  港城路');
  await page.getByRole('button',{name:'到站',exact:true}).click();
  await expect(page.locator('.message-preview')).toContainText('终点站  港城路到了。开右边门。请全体乘客下车。');
  await expect(page.locator('.message-preview')).toContainText("We're now at the terminal station:  Gangcheng Road.Doors will open on the right");
  await page.getByText('左侧开门',{exact:true}).click();
  await expect(page.locator('.message-preview')).toContainText('开左边门');
  await page.getByLabel('终点到站模式',{exact:true}).selectOption('off');
  await expect(page.locator('.message-preview')).not.toContainText('请全体乘客下车');
  await page.getByLabel('终点到站模式',{exact:true}).selectOption('on');
  await page.getByText('编辑终点站文案',{exact:true}).click();
  await page.getByLabel('终点到站中文模板',{exact:true}).fill('  {station}，请从{door}门下车。');
  await page.getByLabel('终点到站英文模板',{exact:true}).fill('Terminal: {stationEn}; {doorEn}.');
  await expect(page.locator('.message-preview')).toContainText('港城路，请从左门下车。');
  await page.reload();
  await expect(page.getByLabel('终点到站模式',{exact:true})).toHaveValue('on');
  await page.getByText('编辑终点站文案',{exact:true}).click();
  await expect(page.getByLabel('终点到站中文模板',{exact:true})).toHaveValue('  {station}，请从{door}门下车。');
  const download=page.waitForEvent('download');await page.getByRole('button',{name:'保存项目',exact:true}).click();
  const result=await download;const json=JSON.parse(await readFile((await result.path())!,'utf8'));
  expect(json.terminalArrivalMode).toBe('on');expect(json.terminalArrivalZh).toBe('  {station}，请从{door}门下车。');
  await page.getByRole('button',{name:'恢复终点到站默认文案',exact:true}).click();
  await expect(page.locator('.message-preview')).toContainText('请全体乘客下车。');
});

test('09A02 terminal arrival renders the measured screen and exports a real MP4',async({page})=>{
  await page.goto('/');await page.getByLabel('运营线路',{exact:true}).selectOption('9');await page.getByRole('button',{name:'09A02',exact:false}).click();
  await page.getByLabel('车站名称',{exact:true}).fill('曹路');await page.getByRole('button',{name:'到站',exact:true}).click();
  await expect(page.locator('.message-preview')).toContainText('终点站曹路到了。');
  await page.getByRole('tab',{name:'动画',exact:true}).click();
  await page.getByLabel('动画时长',{exact:true}).fill('3');
  await page.getByLabel('滚动速度',{exact:true}).fill('100');
  await page.getByRole('button',{name:'放大连接处屏幕',exact:true}).click();
  const canvas=page.locator('.focus-modal canvas');await expect(canvas).toHaveAttribute('height','216');
  await mkdir('output',{recursive:true});await canvas.screenshot({path:'output/09a02-terminal-arrival.png'});
  await page.getByRole('button',{name:'导出此屏幕',exact:true}).click();
  await page.getByLabel('导出时长模式').selectOption('custom');
  const download=page.waitForEvent('download');await page.getByRole('button',{name:'生成 MP4',exact:true}).click();
  await(await download).saveAs('output/09a02-terminal-arrival.mp4');
});
