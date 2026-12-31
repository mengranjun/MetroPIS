/** 验证跨线路套用屏幕样式及保留运营线路、音频和原生导出尺寸。 */
import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';

test('18A02 can use 06C02 screens while retaining its route, transfers and audio context', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('运营线路', { exact: true }).selectOption('18');
  await page.getByRole('button', { name: /18A02/ }).click();
  await page.getByLabel('车站名称', { exact: true }).fill('昌邑路');
  const announcement = page.locator('.message-preview');
  const original = await announcement.innerText();
  expect(original).toContain('可换乘14号线');
  const animation = page.getByRole('tab', { name: '动画', exact: true });
  const styleLine = page.getByLabel('样式线路', { exact: true });
  const styleModel = page.getByLabel('样式车型', { exact: true });
  await animation.click();
  await expect(styleLine).toHaveValue('');
  await styleLine.selectOption('6');
  await styleModel.selectOption('06C02');
  await expect(announcement).toHaveText(original);
  await expect(page.locator('.inspector-train h2')).toHaveText('18A02');
  await expect(page.locator('.preview-card').first().locator('.hardware-tag')).toContainText(/纸/);
  await expect(page.getByLabel('LED 文字颜色', { exact: true })).toHaveValue('#ffc22e');
  const yellow = await page.locator('canvas.canvas-gangway').first().evaluate((canvas: HTMLCanvasElement) => {
    const data = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
    let count = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i] === 255 && data[i + 1] === 194 && data[i + 2] === 46) count++;
    }
    return count;
  });
  expect(yellow).toBeGreaterThan(100);
  await page.getByRole('tab', { name: '声音', exact: true }).click();
  await page.getByRole('button', { name: '打开音频工作台', exact: true }).click();
  await expect(page.locator('.aw-context')).toContainText(/18 号线 · 18A02.*昌邑路/);
  await page.getByRole('button', { name: '关闭音频工作台', exact: true }).click();

  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: '保存项目', exact: true }).click();
  const project = await readFile((await (await downloading).path())!);
  expect(JSON.parse(project.toString())).toMatchObject({ presetId:'18A02', displayPresetId:'06C02', nextStation:'昌邑路' });
  await page.reload();
  await animation.click();
  await expect(styleLine).toHaveValue('6');
  await expect(styleModel).toHaveValue('06C02');
  await styleLine.selectOption('');
  await expect(page.getByLabel('LED 文字颜色', { exact: true })).toHaveValue('#ff5145');
  page.once('dialog', dialog => dialog.accept());
  await page.locator('input[accept*="application/json"]').setInputFiles({
    name: 'cross-line-style.json', mimeType: 'application/json', buffer: project,
  });
  await expect(styleModel).toHaveValue('06C02');
  await expect(announcement).toHaveText(original);
});

test('specialized donor maps render the service line, transfer list, and topology of the operating route', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const { DEFAULT_STATE, selectPreset } = await import('/src/data.ts');
    const { renderScreen } = await import('/src/renderer.ts');
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d')!;
    const captured: string[] = [];
    const draw = ctx.fillText.bind(ctx);
    ctx.fillText = (text, ...args) => { captured.push(text); draw(text, ...args); };
    const route18 = { ...selectPreset(DEFAULT_STATE, '18A02'), nextStation:'昌邑路', nextStationEn:'Changyi Road' };
    const frame = (displayPresetId: string, operating = route18) => {
      captured.length = 0;
      renderScreen(canvas, { ...operating, displayPresetId }, 0, 'overdoor');
      return captured.join(' | ');
    };
    const serviceStyle = frame('16A01');
    const fiveStation = frame('01A06');
    const folded = frame('04A02');
    const express = frame('04A02', {
      ...selectPreset(DEFAULT_STATE, '16A01'), serviceMode16:'express', nextStation:'惠南', nextStationEn:'Huinan',
    });
    const ring = frame('06C02', { ...selectPreset(DEFAULT_STATE, '04A02'), ringDirection:'inner' });
    return { serviceStyle, fiveStation, folded, express, ring };
  });
  expect(result.fiveStation).toMatch(/14\s*号线/);
  expect(result.fiveStation).toContain('昌邑路');
  expect(result.fiveStation).not.toContain('Rail Transit Line 1 |');
  expect(result.serviceStyle).toMatch(/18\s*号线/);
  expect(result.serviceStyle).toContain('昌邑路');
  expect(result.serviceStyle).not.toMatch(/16\s*号线|大站车|直达车|普通车|All-stop Train/);
  expect(result.folded).toContain('昌邑路');
  expect(result.folded).toContain('航头');
  expect(result.folded).not.toMatch(/宜山路|内圈|外圈|LOOP LINE/);
  expect(result.express).toContain('大站车');
  expect(result.express).toContain('惠南');
  expect(result.express).not.toMatch(/周浦东|内圈|外圈/);
  expect(result.ring).toContain('内圈');
  expect(result.ring).toContain('4号线');
});

test('focused preview and MP4 use the native height of the borrowed 09A02 hardware', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('运营线路', { exact: true }).selectOption('18');
  await page.getByRole('tab', { name:'动画', exact:true }).click();
  await page.getByLabel('样式线路', { exact: true }).selectOption('9');
  await page.getByLabel('样式车型', { exact: true }).selectOption('09A02');
  await expect(page.locator('canvas.canvas-gangway').first()).toHaveAttribute('height', '216');
  await page.getByLabel('动画时长', { exact:true }).fill('3');
  await page.getByRole('button', { name:'放大连接处屏幕', exact:true }).click();
  await expect(page.getByRole('dialog').locator('canvas')).toHaveAttribute('height', '216');
  await page.getByRole('button', { name:'导出此屏幕', exact:true }).click();
  await page.getByLabel('导出时长模式').selectOption('custom');
  await page.getByText('自定义导出命名', { exact: true }).click();
  await page.getByLabel('导出命名方案').selectOption('station-phase-preset-type');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name:'生成 MP4', exact:true }).click();
  const file = await download;
  expect(file.suggestedFilename()).toContain('18A01');
  const output = execFileSync(process.env.FFPROBE_PATH || 'ffprobe', [
    '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=codec_name,width,height',
    '-of', 'json', (await file.path())!,
  ], { encoding:'utf8', windowsHide:true });
  expect(JSON.parse(output).streams[0]).toMatchObject({ codec_name:'h264', width:1440, height:216 });
});
