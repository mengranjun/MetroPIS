// 验证普通模板按运营车型保存，并检查箭头选色、停顿开关与试用细字的画面。
import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';

test('普通模板按车型和阶段保存，套用其他屏幕样式后仍使用运营车型的文案', async ({ page }) => {
  await page.goto('/');
  const templates = page.getByText(/编辑普通报站文案/);
  await templates.click();
  const nextZh = page.getByLabel('普通下一站中文模板', {exact:true});
  const arrivalEn = page.getByLabel('普通到站英文模板', {exact:true});
  const message = page.locator('.message-preview');
  await nextZh.fill('下一站〈{station}〉。{transfer}');
  await arrivalEn.fill('Welcome to {stationEn}.');
  await expect(message).toContainText('下一站〈世纪大道〉。可换乘2号线，4号线，9号线。');
  await page.getByRole('button', {name:'到站', exact:true}).click();
  await expect(message).toContainText('Welcome to Century Avenue.');
  await page.getByRole('button', {name:/06C03/}).click();
  await expect(arrivalEn).toHaveValue("We're now at {stationEn}.");
  await arrivalEn.fill('Arrival at {stationEn} for 06C03.');
  await page.getByRole('button', {name:/06C02/}).click();
  await expect(message).toContainText('Welcome to Century Avenue.');

  await page.getByRole('tab', {name:'动画', exact:true}).click();
  await page.getByLabel('样式线路', {exact:true}).selectOption('18');
  await expect(message).toContainText('Welcome to Century Avenue.');
  const saved = page.waitForEvent('download');
  await page.getByRole('button', {name:'保存项目', exact:true}).click();
  const project = await readFile((await (await saved).path())!);
  expect(JSON.parse(project.toString()).ordinaryTemplates).toMatchObject({
    '06C02': {nextZh:'下一站〈{station}〉。{transfer}', arrivalEn:'Welcome to {stationEn}.'},
    '06C03': {arrivalEn:'Arrival at {stationEn} for 06C03.'},
  });
  await page.reload();
  await templates.click();
  await expect(arrivalEn).toHaveValue('Welcome to {stationEn}.');
  await page.getByRole('button', {name:'恢复本车型默认普通文案', exact:true}).click();
  await expect(arrivalEn).toHaveValue("We're now at {stationEn}.");
  await page.getByRole('button', {name:/06C03/}).click();
  await expect(arrivalEn).toHaveValue('Arrival at {stationEn} for 06C03.');
  page.once('dialog', dialog => dialog.accept());
  await page.locator('input[accept*="application/json"]').setInputFiles({
    name:'templates.json', mimeType:'application/json', buffer:project,
  });
  await expect(arrivalEn).toHaveValue('Welcome to {stationEn}.');
});

test('动画页直接提供箭头选色、可关闭的停顿和试用细字', async ({ page }) => {
  await page.goto('/');
  const animation = page.getByRole('tab', {name:'动画', exact:true});
  await animation.click();
  const arrow = page.getByLabel('箭头颜色', {exact:true});
  await expect(arrow).toBeVisible();
  await arrow.fill('#52edfb');
  await page.getByLabel('箭头显示方式', {exact:true}).selectOption('steady');
  const gangway = page.locator('canvas.canvas-gangway').first();
  const containsCustomArrow = () => gangway.evaluate((canvas: HTMLCanvasElement) => {
    const pixels = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
    return pixels.some((value, i) => i % 4 === 0 && value === 82 && pixels[i + 1] === 237 && pixels[i + 2] === 251);
  });
  await expect.poll(containsCustomArrow).toBe(true);

  const pause = page.getByRole('switch', {name:'LED 段间停顿', exact:true});
  const duration = page.getByRole('spinbutton', {name:'段间停顿时长', exact:true});
  await expect(pause).toHaveAttribute('aria-checked', 'false');
  await pause.click();
  await expect(duration).toHaveValue('1');
  await duration.fill('1.5');
  await duration.press('Tab');
  const thin = page.getByRole('switch', {name:'中文细字（试用版）', exact:true});
  await thin.click();
  await page.reload();
  await animation.click();
  await expect(arrow).toHaveValue('#52edfb');
  await expect(duration).toHaveValue('1.5');
  await expect(thin).toHaveAttribute('aria-checked', 'true');
  await pause.click();
  await expect(duration).toHaveCount(0);
  await pause.click();
  await expect(duration).toHaveValue('1.5');
  await page.getByLabel('样式线路', {exact:true}).selectOption('18');
  await expect(thin).toHaveCount(0);
});

test('06C02 与 06C03 的中文点阵变细，英文和其他屏幕的字形仍按原样绘制', async ({ page }) => {
  await page.goto('/');
  const comparisons = await page.evaluate(async () => {
    const {DEFAULT_STATE} = await import('/src/data.ts');
    const {renderScreen} = await import('/src/renderer.ts');
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', {willReadFrequently:true})!;
    return ['06C02', '06C03', '06C04'].map(presetId => {
      const state = {
        ...DEFAULT_STATE, presetId, arrowPosition:'none' as const,
        ordinaryTemplates:{[presetId]:{nextZh:'田上海铁路', nextEn:'Next station.'}},
        terminalArrivalMode:'off' as const, transferMode:'off' as const, fontScale:1.6,
      };
      function frame(thinChineseLed: boolean, scope: 'gangway'|'backToBack', englishOnly = false) {
        const input = englishOnly
          ? {...state, ordinaryTemplates:{[presetId]:{nextZh:'', nextEn:'Next station.'}}}
          : state;
        renderScreen(canvas, {...input, thinChineseLed}, 0, scope);
        return ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      }
      const original = frame(false, 'gangway');
      const thinned = frame(true, 'gangway');
      const yellow = (frame: Uint8ClampedArray) => frame.filter((v, i) => i % 4 === 0 && v === 255 &&
        frame[i+1] === 194 && frame[i+2] === 46).length;
      const same = (a: Uint8ClampedArray, b: Uint8ClampedArray) => a.every((channel, i) => channel === b[i]);
      return {
        presetId, original:yellow(original), thinned:yellow(thinned),
        identical:same(original,thinned),
        english:same(frame(false,'gangway',true),frame(true,'gangway',true)),
        back:same(frame(false,'backToBack'),frame(true,'backToBack')),
      };
    });
  });
  for (const result of comparisons) {
    expect(result.english, result.presetId).toBe(true);
    expect(result.back, result.presetId).toBe(true);
    if (result.presetId === '06C04') expect(result.identical).toBe(true);
    else {
      expect(result.thinned).toBeGreaterThan(100);
      expect(result.thinned).toBeLessThan(result.original * .9);
    }
  }
});
