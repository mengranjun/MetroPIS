// 用 Chrome 的实际字形度量检查电视站名与因故停留页面的文字布局。
import { expect, test } from '@playwright/test';

test('电视长站名在保持字号的情况下按单词换行，自定义长名称也不越界', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const { DEFAULT_STATE } = await import('/src/data.ts');
    const { renderScreen } = await import('/src/renderer.ts');
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d')!;
    const original = ctx.fillText.bind(ctx);
    const texts: { text: string; size: number; top: number; bottom: number; width: number }[] = [];
    ctx.fillText = (text, x, y, maxWidth) => {
      const metrics = ctx.measureText(text);
      if (x === 807.5 && y > 107 && y < 264) texts.push({
        text, size: Number(ctx.font.match(/([\d.]+)px/)?.[1]),
        top: y - metrics.actualBoundingBoxAscent,
        bottom: y + metrics.actualBoundingBoxDescent,
        width: metrics.width,
      });
      if (maxWidth === undefined) original(text, x, y);
      else original(text, x, y, maxWidth);
    };
    const nextStationEn = 'National Exhibition and Convention Center';
    const state = { ...DEFAULT_STATE, nextStation: '国家会展中心', nextStationEn, showTerminal: true };
    renderScreen(canvas, state, 0, 'tv');
    const exhibition = texts.splice(0);
    const longChinese = '环线列车枢纽换乘站北区汽车客运站'.repeat(6).slice(0, 100);
    const longEnglish = 'International Junction, Northside Interchange and City Greenway Station with Other Lines at the Bus Terminal and Railway Complex on the Southbound Main Corridor';
    renderScreen(canvas, { ...state, nextStation: longChinese, nextStationEn: longEnglish }, 0, 'tv');
    return { exhibition, long: texts, longChinese, longEnglish };
  });
  const english = result.exhibition.filter(line => /^[A-Za-z]/.test(line.text));
  expect(english).toHaveLength(2);
  expect(english.map(line => line.text).join(' ')).toBe('National Exhibition and Convention Center');
  expect(english.every(line => line.text.split(' ').length > 1 && line.size === 19)).toBe(true);
  expect(result.long.filter(line => /^\p{Script=Han}/u.test(line.text)).map(line => line.text).join('')).toBe(result.longChinese);
  expect(result.long.filter(line => /^[A-Za-z]/.test(line.text)).map(line => line.text).join(' ')).toBe(result.longEnglish);
  for (const line of [...result.exhibition, ...result.long]) {
    expect(line.top, line.text).toBeGreaterThan(92);
    expect(line.bottom, line.text).toBeLessThan(255);
    expect(line.width, line.text).toBeLessThanOrEqual(251);
  }
});

test('因故停留的两种 LCD 都绘制完整中英文，并按设定字体、字号与配色安全排版', async ({ page }) => {
  await page.goto('/');
  const results = await page.evaluate(async () => {
    const { DEFAULT_STATE, SERVICE_HOLD_MESSAGE } = await import('/src/data.ts');
    const { renderScreen, getAdaptiveVisualDuration } = await import('/src/renderer.ts');
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d')!;
    const original = ctx.fillText.bind(ctx);
    let lines: {value: string; fill: string; font: string; fits: boolean}[] = [];
    ctx.fillText = (value, x, y, maxWidth) => {
      const metrics = ctx.measureText(value);
      lines.push({
        value, fill: String(ctx.fillStyle), font: ctx.font,
        fits: x - metrics.actualBoundingBoxLeft >= 32 && x + metrics.actualBoundingBoxRight <= canvas.width - 32 &&
          y - metrics.actualBoundingBoxAscent >= 30 && y + metrics.actualBoundingBoxDescent <= canvas.height - 28,
      });
      if (maxWidth === undefined) original(value, x, y);
      else original(value, x, y, maxWidth);
    };
    const outputs = (['tv', 'overdoor'] as const).flatMap(scope => [false, true].map(custom => {
      const state = custom ? { ...DEFAULT_STATE, serviceHold: true, serviceHoldFont: 'mono' as const,
        serviceHoldFontSize: 120, serviceHoldTextColor: '#ffe100', serviceHoldBackground: '#002255' }
        : { ...DEFAULT_STATE, serviceHold: true };
      lines = [];
      renderScreen(canvas, state, 0, scope);
      return { scope, custom, lines, background: [...ctx.getImageData(50, 50, 1, 1).data].slice(0, 3),
        motion: getAdaptiveVisualDuration(state, scope) };
    }));
    return { outputs, message: SERVICE_HOLD_MESSAGE };
  });
  for (const item of results.outputs) {
    expect(item.background).toEqual(item.custom ? [0, 34, 85] : [21, 87, 166]);
    expect(item.motion).toBe(0);
    expect(item.lines.every(line => line.fits && line.fill === (item.custom ? '#ffe100' : '#ffffff'))).toBe(true);
    expect(item.lines.filter(line => /^\p{Script=Han}/u.test(line.value)).map(line => line.value).join('')).toBe(results.message.chinese);
    expect(item.lines.filter(line => /^[A-Za-z]/.test(line.value)).map(line => line.value).join(' ')).toBe(results.message.english);
    if (item.custom) expect(item.lines.every(line => line.font.includes('Consolas'))).toBe(true);
  }
});
