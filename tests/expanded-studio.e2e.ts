/** 验证支线选择、邻站编辑、环线设置、单屏预览和导出。 */
import {test,expect} from '@playwright/test';
import {mkdir,readFile} from 'node:fs/promises';

test('branch selector exposes missing terminals and editable station neighbours',async({page})=>{
  await page.goto('/');await page.getByLabel('运营线路',{exact:true}).selectOption('5');
  await page.getByLabel('运营支线',{exact:true}).selectOption('minhang');
  await expect(page.locator('datalist#directions option[value="闵行开发区"]')).toHaveCount(1);
  await page.getByLabel('车站名称',{exact:true}).fill('金平路');
  await expect(page.getByLabel('英文站名',{exact:true})).toHaveValue('Jinping Road');
  await page.getByLabel('相邻站模式',{exact:true}).selectOption('custom');
  await page.getByLabel('上一站名称',{exact:true}).fill('  前站');await page.getByLabel('上一站英文',{exact:true}).fill('  Before');
  await page.getByLabel('后一站名称',{exact:true}).fill('  后站');await page.getByLabel('后一站英文',{exact:true}).fill('  After');
  const download=page.waitForEvent('download');await page.getByRole('button',{name:'保存项目',exact:true}).click();
  const file=await(await download).path();expect(JSON.parse(await readFile(file!,'utf-8'))).toMatchObject({routeBranch:'minhang',previousStation:'  前站',followingStation:'  后站',neighborMode:'custom'});
  for(const [line,branch,terminal] of [['10','hangzhong','航中路'],['11','huaqiao','花桥']]){
    await page.getByLabel('运营线路',{exact:true}).selectOption(line);await page.getByLabel('运营支线',{exact:true}).selectOption(branch);
    await expect(page.locator(`datalist#directions option[value="${terminal}"]`)).toHaveCount(1);
  }
});

test('ring circulation and optional terminal are independent and persist',async({page})=>{
  await page.goto('/');await page.getByLabel('运营线路',{exact:true}).selectOption('4');
  await page.getByRole('button',{name:'内圈运行',exact:true}).click();
  await expect(page.locator('.message-preview')).toContainText('本次列车内圈运行');
  await expect(page.getByRole('switch',{name:'显示终点站',exact:true})).toHaveAttribute('aria-checked','false');
  await page.getByLabel('本次终点站',{exact:true}).fill('  回库终点');
  await expect(page.locator('.message-preview')).not.toContainText('回库终点');
  await page.getByRole('switch',{name:'显示终点站',exact:true}).click();
  await expect(page.locator('.message-preview')).toContainText('终点站  回库终点');
  await page.reload();await expect(page.getByRole('switch',{name:'显示终点站',exact:true})).toHaveAttribute('aria-checked','true');
  await expect(page.getByLabel('本次终点站',{exact:true})).toHaveValue('  回库终点');
});

test('all-mode selector, fourth-screen focus and actual MP4 export work together',async({page})=>{
  await page.goto('/');await page.getByLabel('运营线路',{exact:true}).selectOption('6');await page.getByRole('button',{name:'06C04',exact:false}).click();
  await expect(page.locator('canvas')).toHaveCount(4);
  await page.getByRole('tab',{name:'动画',exact:true}).click();
  await page.getByLabel('LED显示模式',{exact:true}).selectOption('zh-static-en-scroll');
  await page.getByLabel('背靠背中文覆盖',{exact:true}).fill('  自定义双面屏');
  await page.getByLabel('背靠背英文覆盖',{exact:true}).fill('  Custom double-sided display');
  await page.getByLabel('动画时长',{exact:true}).fill('3');
  await page.getByRole('button',{name:'放大背靠背屏幕',exact:true}).click();
  await expect(page.getByRole('dialog',{name:'单屏放大',exact:true})).toContainText('背靠背');
  await page.getByRole('button',{name:'导出此屏幕',exact:true}).click();
  await page.getByLabel('导出时长模式').selectOption('custom');
  const download=page.waitForEvent('download');await page.getByRole('button',{name:'生成 MP4',exact:true}).click();
  await mkdir('output',{recursive:true});await(await download).saveAs('output/pis-back-to-back.mp4');
  await page.getByLabel('LED显示模式',{exact:true}).selectOption('bilingual-static');
  await page.evaluate(()=>{window.scrollTo(0,0);document.querySelector('.sidebar-body')?.scrollTo(0,0);});
  if(await page.getByRole('button',{name:'关闭提示',exact:true}).isVisible())await page.getByRole('button',{name:'关闭提示',exact:true}).click();
  await page.getByRole('heading',{name:'让下一站，动起来。'}).click();
  await page.screenshot({path:'output/studio-expanded-pis.png',fullPage:true});
});

test('neighbor English clears inherited translations for custom names and keeps matched padding',async({page})=>{
  await page.goto('/');await page.getByLabel('运营线路',{exact:true}).selectOption('14');await page.getByLabel('车站名称',{exact:true}).fill('静安寺');
  await page.getByLabel('相邻站模式',{exact:true}).selectOption('custom');
  await expect(page.getByLabel('上一站英文',{exact:true})).toHaveValue('Wuding Road');
  await page.getByLabel('上一站名称',{exact:true}).fill('自定前站');
  await expect(page.getByLabel('上一站英文',{exact:true})).toHaveValue('');
  await page.getByLabel('上一站名称',{exact:true}).fill('  武定路  ');
  await expect(page.getByLabel('上一站英文',{exact:true})).toHaveValue('  Wuding Road  ');
  await page.getByLabel('后一站名称',{exact:true}).fill('自定后站');
  await expect(page.getByLabel('后一站英文',{exact:true})).toHaveValue('');
});
