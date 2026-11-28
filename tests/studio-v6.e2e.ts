/** 覆盖显示控制及换乘设置保存、终点站模板和 09A03 导出。 */
import {test,expect} from '@playwright/test';
import {mkdir,readFile} from 'node:fs/promises';

test('new display, arrow and transfer settings survive saving and reloading',async({page})=>{
  await page.goto('/');await page.getByRole('tab',{name:'动画',exact:true}).click();
  await expect(page.getByLabel('箭头显示方式',{exact:true})).toBeVisible({timeout:4000});
  await page.getByLabel('LED显示模式',{exact:true}).selectOption('bilingual-scroll');
  await page.getByLabel('箭头显示方式',{exact:true}).selectOption('blink');
  await page.getByLabel('箭头亮起时长',{exact:true}).fill('0.7');
  await page.getByLabel('箭头熄灭时长',{exact:true}).fill('2.1');
  await page.getByRole('tab',{name:'线路车型',exact:true}).click();
  await page.getByLabel('换乘信息模式',{exact:true}).selectOption('custom');
  await page.getByLabel('自定义换乘线路',{exact:true}).fill('2,4,9');
  await expect(page.locator('.message-preview')).toContainText('可换乘2号线，4号线，9号线');
  await page.reload();await expect(page.getByLabel('自定义换乘线路',{exact:true})).toHaveValue('2,4,9');
  await page.getByRole('tab',{name:'动画',exact:true}).click();
  await expect(page.getByLabel('LED显示模式',{exact:true})).toHaveValue('bilingual-scroll');
  await expect(page.getByLabel('箭头显示方式',{exact:true})).toHaveValue('blink');
  await expect(page.getByLabel('箭头亮起时长',{exact:true})).toHaveValue('0.7');
  await expect(page.getByLabel('箭头熄灭时长',{exact:true})).toHaveValue('2.1');
  const event=page.waitForEvent('download');await page.getByRole('button',{name:'保存项目',exact:true}).click();
  const download=await event;const state=JSON.parse(await readFile((await download.path())!,'utf8'));
  expect(state).toMatchObject({displayMode:'bilingual-scroll',arrowMode:'blink',arrowOnDuration:.7,arrowOffDuration:2.1,transferMode:'custom',transferLines:'2,4,9'});
});

test('forced terminal announcements remain phase-correct and editable',async({page})=>{
  await page.goto('/');await page.getByLabel('车站名称',{exact:true}).fill('港城路');
  await page.getByLabel('终点到站模式',{exact:true}).selectOption('on');
  await expect(page.locator('.message-preview')).toContainText('下一站终点站港城路');
  await expect(page.locator('.message-preview')).not.toContainText('到了');
  await expect(page.locator('.message-preview')).toContainText('Next stop is the terminal station:');
  await page.getByText('编辑终点站文案',{exact:true}).click();
  await page.getByLabel('终点下一站中文模板',{exact:true}).fill('前方终点{station}，开{door}门。');
  await expect(page.locator('.message-preview')).toContainText('前方终点港城路，开右门。');
  await page.getByRole('button',{name:'到站',exact:true}).click();
  await expect(page.locator('.message-preview')).toContainText('终点站港城路到了。');
  await expect(page.locator('.message-preview')).toContainText('请全体乘客下车');
});

test('09A03 photo layout exports as a real dual-row video',async({page})=>{
  await page.goto('/');await page.getByLabel('运营线路',{exact:true}).selectOption('9');await page.getByRole('button',{name:'09A03',exact:false}).click();
  await page.getByRole('tab',{name:'动画',exact:true}).click();await page.getByLabel('动画时长',{exact:true}).fill('3');
  await page.getByRole('button',{name:'放大连接处屏幕',exact:true}).click();
  const canvas=page.locator('.focus-modal canvas');await expect(canvas).toHaveAttribute('height','240');
  await mkdir('output',{recursive:true});await canvas.screenshot({path:'output/09a03-v6-preview.png'});
  await page.getByRole('button',{name:'导出此屏幕',exact:true}).click();
  await page.getByLabel('导出时长模式').selectOption('custom');
  const event=page.waitForEvent('download');await page.getByRole('button',{name:'生成 MP4',exact:true}).click();
  await(await event).saveAs('output/09a03-v6.mp4');
});

test('fractional gap input cannot save a project that fails its own reload validation',async({page})=>{
  await page.goto('/');await page.getByLabel('车站名称',{exact:true}).fill(' 自定保留站');
  await page.getByRole('button',{name:'高级文字设置',exact:true}).click();
  await page.getByLabel('中英文间隔',{exact:true}).fill('1.5');
  await expect(page.getByLabel('中英文间隔',{exact:true})).toHaveValue('2',{timeout:2000});
  await page.reload();await expect(page.getByLabel('车站名称',{exact:true})).toHaveValue(' 自定保留站');
  const parsed=await page.evaluate(async()=>{const {parseProject}=await import('/src/data.ts');return parseProject(localStorage.getItem('sh-pis-studio-v1')!).gap;});
  expect(parsed).toBe(2);
});
