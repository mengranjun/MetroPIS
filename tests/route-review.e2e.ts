import { expect, test } from '@playwright/test';

test('unmodified timeline switches lines without prompting in both timeline and single-scene modes', async ({ page }) => {
  await page.goto('/');
  const line = page.getByLabel('运营线路', {exact:true});
  await page.getByRole('button',{name:'连续报站',exact:true}).click();
  await line.selectOption('3');
  await expect(page.getByRole('dialog',{name:'切换运营线路'})).toHaveCount(0);
  await expect(line).toHaveValue('3');
  const clips = page.getByRole('group',{name:'片段预览'}).getByRole('button');
  expect((await clips.allTextContents()).join(' ')).not.toContain('世纪大道');
  await page.getByRole('button',{name:'单场景',exact:true}).click();
  await line.selectOption('10');
  await expect(page.getByRole('dialog',{name:'切换运营线路'})).toHaveCount(0);
  await expect(line).toHaveValue('10');
});

test('changing lines protects existing segments, checks retained stops, and jumps from export to the chosen segment', async ({ page }) => {
  await page.goto('/');
  const line = page.getByLabel('运营线路', {exact:true});
  await page.getByRole('button',{name:'连续报站',exact:true}).click();
  await page.getByLabel('片段时长（秒）',{exact:true}).fill('3');
  const clips = page.getByRole('group',{name:'片段预览'}).getByRole('button');
  const entries = () => clips.evaluateAll(rows => rows.map(row => row.getAttribute('aria-label')));
  const old = await entries();
  await line.selectOption('10');
  const choice = page.getByRole('dialog',{name:'切换运营线路'});
  await expect(choice).toContainText('4 段不在新线路停靠表内');
  await choice.getByRole('button',{name:'取消',exact:true}).click();
  await expect(line).toHaveValue('6'); expect(await entries()).toEqual(old);
  await line.selectOption('10');
  await choice.getByRole('button',{name:'保留原有分镜'}).click();
  await expect(line).toHaveValue('10'); expect(await entries()).toEqual(old);
  await expect(page.getByRole('button',{name:/整线分镜检查.*4 段/})).toBeVisible();
  await page.getByRole('button',{name:'导出视频',exact:true}).click();
  const dialog = page.getByRole('dialog',{name:'导出视频'});
  await expect(dialog.getByRole('button',{name:'生成 MP4'})).toBeEnabled();
  await dialog.getByRole('button',{name:/第 3 段 · 源深体育中心/}).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText('编辑第 3 段',{exact:true})).toBeVisible();
  await expect(clips.nth(2)).toBeFocused();
  await page.reload();
  await expect(line).toHaveValue('10');
  await expect(clips).toHaveCount(4);
  await line.selectOption('16'); await choice.getByRole('button',{name:'按新线路重建'}).click();
  const names=await clips.allTextContents();
  expect(names.length).toBeGreaterThan(4);
  expect(names.join(' ')).not.toContain('世纪大道');
  expect(names.join(' ')).toContain('滴水湖');
  await expect(page.getByRole('button',{name:/整线分镜检查.*段不在/})).toHaveCount(0);
});

test('custom operating stops remain editable, while direct and express candidate lists match the active service', async ({page}) => {
  await page.goto('/');
  const line=page.getByLabel('运营线路',{exact:true});
  await line.selectOption('16');
  const mode=page.getByLabel('16号线运行模式',{exact:true});
  await mode.selectOption('direct');
  const stations=page.locator('#stations option');
  await expect(stations).toHaveCount(2);
  expect(await stations.evaluateAll(rows=>rows.map(row=>(row as HTMLOptionElement).value).sort())).toEqual(['滴水湖','龙阳路'].sort());
  const station=page.getByLabel('车站名称',{exact:true});
  await station.fill('罗山路'); await expect(station).toHaveValue('罗山路');
  await mode.selectOption('express'); await expect(stations).toHaveCount(6);
  await station.fill('试验站'); await expect(station).toHaveValue('试验站');
});

test('a saved timeline in single-scene mode is still protected and same-line models never replace it', async({page})=>{
  await page.goto('/');
  await page.getByRole('button',{name:'连续报站',exact:true}).click();
  await page.getByLabel('片段时长（秒）',{exact:true}).fill('3');
  await page.getByRole('button',{name:'单场景',exact:true}).click();
  await page.getByRole('button',{name:/06C03/}).first().click();
  await expect(page.getByRole('dialog',{name:'切换运营线路'})).toHaveCount(0);
  await page.getByLabel('运营线路',{exact:true}).selectOption('10');
  await expect(page.getByRole('dialog',{name:'切换运营线路'})).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByLabel('运营线路',{exact:true})).toHaveValue('6');
});

