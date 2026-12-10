/** 检查老老八模式的间距、分段计时和自适应视频时长。 */
import { expect, test, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';

async function openLegacyControls(page: Page) {
  await page.goto('/');
  await page.evaluate(async () => {
    const { DEFAULT_STATE, selectPreset } = await import('/src/data.ts');
    const state = {
      ...selectPreset(DEFAULT_STATE, '01A01'), direction:'莘庄', terminal:'莘庄',
      terminalFollowsDirection:false, nextStation:'莲花路', transferMode:'off',
      nextStationEn:'Lianhua Road', sound:false, duration:30, marqueePauseEnabled:false,
      scrollStart:'text', legacyAnnouncement:true,
    };
    localStorage.setItem('sh-pis-studio-v1', JSON.stringify(state));
  });
  await page.reload();
  await page.getByRole('tab', {name:'动画', exact:true}).click();
}

async function setNumber(page: Page, label: string, value: string) {
  const control = page.getByRole('spinbutton', {name:label, exact:true});
  await control.fill(value);
  await control.press('Tab');
  await expect(control).toHaveValue(value);
}

test('老老八的两组间距与七段时长可独立设置，保存和恢复时保持一致', async ({ page }) => {
  await openLegacyControls(page);
  const terminalGap = page.getByRole('spinbutton', {name:'终点提示间距', exact:true});
  const nextGap = page.getByRole('spinbutton', {name:'下一站提示间距', exact:true});
  await expect(terminalGap).toHaveAttribute('placeholder', '0');
  await expect(nextGap).toHaveAttribute('placeholder', '2');
  await setNumber(page, '终点提示间距', '3');
  await setNumber(page, '下一站提示间距', '0');
  for (const [label, value] of [
    ['终点提示时长','1.1'], ['下一站时长','1.8'], ['到站时长','0.9'],
    ['站内换乘时长','1.7'], ['磁浮换乘时长','1.6'], ['出站换乘时长','2.3'], ['英文时长','1.3'],
  ]) {
    await setNumber(page, label, value);
  }

  const rendered = await page.evaluate(async () => {
    const { parseProject, buildMessageParts } = await import('/src/data.ts');
    const { getAdaptiveVisualDuration, renderScreen } = await import('/src/renderer.ts');
    const state = parseProject(localStorage.getItem('sh-pis-studio-v1')!);
    const canvas = document.createElement('canvas');
    const captured: { text:string; x:number }[] = [];
    const original = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function (text, x, y, maxWidth) {
      captured.push({text,x});
      if (maxWidth === undefined) original.call(this, text, x, y);
      else original.call(this, text, x, y, maxWidth);
    };
    try {
      return ['gangway', 'backToBack'].map((key) => {
        const scope = key as 'gangway' | 'backToBack';
        const english = buildMessageParts(state).english;
        const sample = (time:number) => {
          captured.length = 0;
          renderScreen(canvas, state, time, scope, {singlePass:true});
          return [...captured];
        };
        const duration = getAdaptiveVisualDuration(state, scope);
        return {
          scope, duration, terminal:sample(1).map(({text}) => text), next:sample(2.8).map(({text}) => text),
          firstEnglish:sample(3.2).find(({text}) => text === english)?.x,
          lastEnglish:sample(3.8).find(({text}) => text === english)?.x,
          afterFinish:sample(4.3).some(({text}) => text === english || text.includes('本次列车')),
        };
      });
    } finally {
      CanvasRenderingContext2D.prototype.fillText = original;
    }
  });
  for (const screen of rendered) {
    expect(screen.terminal, screen.scope).toContain('本次列车开往   莘庄站');
    expect(screen.next, screen.scope).toContain('前方站莲花路站');
    expect(screen.duration, screen.scope).toBeCloseTo(4.2, 8);
    expect(screen.firstEnglish, screen.scope).toBeGreaterThan(screen.lastEnglish!);
    expect(screen.afterFinish, screen.scope).toBe(false);
  }

  const [saved] = await Promise.all([
    page.waitForEvent('download'), page.getByRole('button', {name:'保存项目', exact:true}).click(),
  ]);
  const project = await readFile((await saved.path())!);
  const settings = {
    legacyTerminalGap:3, legacyNextGap:0,
    legacyStageSeconds:{terminal:1.1,next:1.8,arrival:.9,transfer:1.7,maglev:1.6,exit:2.3,english:1.3},
  };
  expect(JSON.parse(project.toString())).toMatchObject(settings);

  await page.reload();
  await page.getByRole('tab', {name:'动画', exact:true}).click();
  await expect(terminalGap).toHaveValue('3');
  await expect(nextGap).toHaveValue('0');
  await expect(page.getByLabel('英文时长', {exact:true})).toHaveValue('1.3');
  await page.getByRole('button', {name:'恢复老老八默认设置', exact:true}).click();
  await expect(terminalGap).toHaveValue('');
  await expect(nextGap).toHaveValue('');
  await expect(page.getByLabel('英文时长', {exact:true})).toHaveValue('');
  await expect(page.getByRole('switch', {name:'老老八模式', exact:true})).toHaveAttribute('aria-checked','true');

  page.once('dialog', dialog => dialog.accept());
  await page.locator('input[type="file"][accept*="application/json"]').setInputFiles({
    name:'legacy-settings.json', mimeType:'application/json', buffer:project,
  });
  await expect(nextGap).toHaveValue('0');
  await expect(page.getByLabel('出站换乘时长', {exact:true})).toHaveValue('2.3');
});

test('老老八单屏自适应导出的 MP4 时长等于自定义段长之和', async ({ page }) => {
  await openLegacyControls(page);
  await setNumber(page, '终点提示时长', '0.8');
  await setNumber(page, '下一站时长', '1.3');
  await setNumber(page, '英文时长', '1.4');
  await page.getByRole('button', {name:'放大连接处屏幕', exact:true}).click();
  await page.getByRole('button', {name:'导出此屏幕', exact:true}).click();
  await expect(page.getByLabel('导出时长模式', {exact:true})).toHaveValue('adaptive');
  const [download] = await Promise.all([
    page.waitForEvent('download'), page.getByRole('button', {name:'生成 MP4', exact:true}).click(),
  ]);
  const value = execFileSync(process.env.FFPROBE_PATH || 'ffprobe', [
    '-v','error','-show_entries','format=duration','-of','default=noprint_wrappers=1:nokey=1',
    (await download.path())!,
  ], { encoding:'utf8', windowsHide:true });
  expect(Math.abs(Number(value.trim()) - 3.5)).toBeLessThan(.15);
});

test('老老八分段合计超过动画时长时，预览时间轴覆盖完整一轮', async ({ page }) => {
  await openLegacyControls(page);
  await setNumber(page, '终点提示时长', '20');
  await setNumber(page, '下一站时长', '20');
  await setNumber(page, '英文时长', '5');

  const timeline = page.getByRole('slider', {name:'播放进度', exact:true});
  await expect(timeline).toHaveAttribute('max', '45');
  await timeline.fill('42');
  await expect(timeline).toHaveValue('42');

  await page.getByRole('button', {name:'放大连接处屏幕', exact:true}).click();
  await page.getByRole('button', {name:'导出此屏幕', exact:true}).click();
  await page.getByLabel('导出时长模式', {exact:true}).selectOption('custom');
  await expect(page.getByRole('dialog')).toContainText('30 秒 · 60 FPS');
});
