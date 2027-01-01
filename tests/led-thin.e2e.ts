import { expect, test } from '@playwright/test';

test('06C02 and 06C03 thin Chinese retains its lamp pattern while scrolling', async ({ page }) => {
  await page.goto('/');
  const comparisons = await page.evaluate(async () => {
    const { DEFAULT_STATE } = await import('/src/data.ts');
    const { renderScreen } = await import('/src/renderer.ts');
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    const rows = 16;
    const pitch = 110 / rows;
    const columns = Math.floor(1326 / pitch);
    return ['06C02', '06C03'].map(presetId => {
      const state = {
        ...DEFAULT_STATE, presetId, customMessage: '　本站港城路。', arrowPosition: 'none' as const,
        speed: pitch, thinChineseLed: true, ledTextColor: '#ff00ff',
      };
      const readLamps = (time: number, fontScale = 1) => {
        renderScreen(canvas, { ...state, fontScale }, time, 'gangway', { singlePass: true });
        const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
        return Array.from({ length: rows }, (_, row) => Array.from({ length: columns }, (_, col) => {
          const x = Math.floor(57 + (col + 0.5) * pitch);
          const y = Math.floor(34 + (row + 0.5) * pitch);
          const offset = (y * canvas.width + x) * 4;
          return data[offset] === 255 && data[offset + 1] === 0 && data[offset + 2] === 255 ? '#' : '.';
        }).join(''));
      };
      const start = readLamps(0);
      const fractional = readLamps(0.4);
      const oneColumn = readLamps(1);
      const inkWidth = (lamps: string[]) => {
        const occupied = Array.from({ length: columns }, (_, col) => lamps.some(row => row[col] === '#'));
        return occupied.lastIndexOf(true) - occupied.indexOf(true) + 1;
      };
      return {
        presetId,
        inkWidth: inkWidth(start),
        smallInkWidth: inkWidth(readLamps(0, .6)),
        largeInkWidth: inkWidth(readLamps(0, 1.6)),
        sameDuringFractionalStep: fractional.every((row, index) => row === start[index]),
        movesOneColumn: oneColumn.every((row, index) => row === start[index].slice(1) + '.'),
        litLamps: start.join('').split('#').length - 1,
      };
    });
  });

  for (const comparison of comparisons) {
    expect(comparison.smallInkWidth, comparison.presetId).toBeLessThan(comparison.inkWidth);
    expect(comparison.largeInkWidth, comparison.presetId).toBeGreaterThan(comparison.inkWidth);
    expect(comparison.litLamps, comparison.presetId).toBeGreaterThan(100);
    expect(comparison.sameDuringFractionalStep, comparison.presetId).toBe(true);
    expect(comparison.movesOneColumn, comparison.presetId).toBe(true);
  }
});

test('所有车型的中文细字与 09A02 共用点阵，在无连接处 LED 的车型上作用于背靠背屏', async ({ page }) => {
  await page.goto('/');
  const results = await page.evaluate(async () => {
    const { DEFAULT_STATE, PRESETS } = await import('/src/data.ts');
    const { renderScreen } = await import('/src/renderer.ts');
    const { thinLedText } = await import('/src/led-thin.ts');
    const canvas = document.createElement('canvas');
    const expected = document.createElement('canvas');
    const source = '肇嘉浜路。';
    const read = CanvasRenderingContext2D.prototype.getImageData;
    let mask: ImageData | undefined;
    CanvasRenderingContext2D.prototype.getImageData = function (x, y, w, h) {
      const pixels = read.call(this, x, y, w, h);
      if (w > 45 && h <= 40) mask = pixels;
      return pixels;
    };
    const failures: string[] = [];
    try {
      for (const preset of PRESETS) {
        const scope = preset.gangwayDisplay === 'none' ? 'backToBack' : 'gangway';
        for (const scale of [1, 1.6]) {
          const render = () => {
            mask = undefined;
            renderScreen(canvas, { ...DEFAULT_STATE, presetId: preset.id, customMessage: source,
              fontScale: scale, thinChineseLed: true, arrowPosition: 'none', displayMode: 'normal' }, 0, scope);
            return mask as ImageData | undefined;
          };
          const image = render();
          if (!image) { failures.push(preset.id + ' missing'); continue; }
          const { width, height, data } = image;
          const cell = height === 40 ? 21 : height === 32 ? 30 : 16;
          const top = height === 40 || height === 32 ? 1 : 0;
          const scaled = Math.min(Math.round(cell * scale), height === 40 ? 25 : height === 32 ? 34 : 18);
          expected.width = width;
          expected.height = height;
          const ctx = expected.getContext('2d')!;
          const bitmap = thinLedText(source, cell, { widthReferenceHeight: scaled });
          bitmap.draw(ctx, 0, top, 0, width);
          const reference = read.call(ctx, 0, 0, width, height).data;
          if (!data.some((v, i) => i % 4 === 3 && v) ||
            !data.every((v, i) => i % 4 !== 3 || v === reference[i])) failures.push(preset.id + '/' + scale);
        }
      }
    } finally {
      CanvasRenderingContext2D.prototype.getImageData = read;
    }
    return { count: PRESETS.length, failures };
  });
  expect(results.count).toBeGreaterThan(50);
  expect(results.failures).toEqual([]);
});

test('10A02 photo back display keeps its original character spacing', async ({ page }) => {
  await page.goto('/');
  const widths = await page.evaluate(async () => {
    const { thinLedText } = await import('/src/led-thin.ts');
    const canvas = document.createElement('canvas');
    canvas.width = 16;
    canvas.height = 14;
    const ctx = canvas.getContext('2d')!;
    const options = { widthReferenceHeight: 12, style: '10A02-back' as const };
    const glyph = thinLedText('开', canvas.height, options);
    glyph.draw(ctx, 0, 0, 0, canvas.width);
    const { data } = ctx.getImageData(0, 0, canvas.width, 1);
    const lit = Array.from({ length: canvas.width }, (_, col) => data[col * 4 + 3] > 0);
    return { glyph: glyph.width, stroke: lit.lastIndexOf(true) - lit.indexOf(true) + 1,
      mixed: thinLedText('开。开', canvas.height, options).width };
  });
  expect(widths).toEqual({ glyph: 13, stroke: 11, mixed: 42 });
});

test('thin Chinese keeps an unlit column between compressed static characters', async ({ page }) => {
  await page.goto('/');
  const connectedGroups = await page.evaluate(async () => {
    const { thinLedText } = await import('/src/led-thin.ts');
    const canvas = document.createElement('canvas');
    canvas.width = 30;
    canvas.height = 12;
    const ctx = canvas.getContext('2d')!;
    const label = thinLedText('田田田田田田', canvas.height, { maxWidth: canvas.width });
    label.draw(ctx, 0, 0, 0, canvas.width);
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const columns = Array.from({ length: canvas.width }, (_, col) => {
      for (let row = 0; row < canvas.height; row++) {
        if (data[(row * canvas.width + col) * 4 + 3]) return '#';
      }
      return '.';
    }).join('');
    return columns.match(/#+/g)?.length;
  });
  expect(connectedGroups).toBe(6);
});
