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

test('Line 6 aligns full Chinese glyphs to the second lamp row from each edge', async ({ page }) => {
  await page.goto('/');
  const samples = await page.evaluate(async () => {
    const { DEFAULT_STATE } = await import('/src/data.ts');
    const { renderScreen } = await import('/src/renderer.ts');
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    const modes = [
      { mode: 'normal', top: 34, pitch: 110 / 16, lastRow: 16 },
      { mode: 'bilingual-static', top: 41, pitch: 156 / 40, lastRow: 23 },
      { mode: 'bilingual-scroll', top: 41, pitch: 156 / 40, lastRow: 23 },
    ] as const;
    const results: { label: string; rows: number[]; lastRow: number; glyph: string }[] = [];

    for (const presetId of ['06C02', '06C03']) for (const { mode, top, pitch, lastRow } of modes) {
      for (const fontScale of [.6, 1, 1.6]) for (const glyph of ['到', '了', '开', '右', '边', '门', '二', '口', '溪', '一', '。']) {
        renderScreen(canvas, { ...DEFAULT_STATE, presetId, fontScale, displayMode: mode, customMessage: `　${glyph}`,
          thinChineseLed: true, arrowPosition: 'none', ledTextColor: '#ff00ff' }, .1, 'gangway', { singlePass: true });
        const rows: number[] = [];
        for (let row = 0; row < lastRow; row++) {
          const y = Math.floor(top + (row + .5) * pitch);
          const { data } = ctx.getImageData(56, y, 1328, 1);
          if (data.some((channel, index) => index % 4 === 0 && channel === 255 &&
              data[index + 1] === 0 && data[index + 2] === 255)) rows.push(row + 1);
        }
        results.push({ label: `${presetId} ${mode} ${fontScale} ${glyph}`, rows, lastRow, glyph });
      }
    }
    return results;
  });

  for (const { label, rows, lastRow, glyph } of samples) {
    if (glyph === '一') {
      expect(rows.length, label).toBeGreaterThan(0);
      expect(rows.length, label).toBeLessThanOrEqual(2);
      expect(rows[0], label).toBeGreaterThan(lastRow / 3);
    } else if (glyph === '。') {
      expect(rows[0], label).toBeGreaterThan(lastRow / 2);
      expect(rows.at(-1), label).toBeLessThan(lastRow);
    } else {
      expect([rows[0], rows.at(-1)], label).toEqual([2, lastRow - 1]);
    }
  }
});

test('thin Chinese gives each Han character one extra column of width', async ({ page }) => {
  await page.goto('/');
  const widths = await page.evaluate(async () => {
    const { thinLedText } = await import('/src/led-thin.ts');
    const canvas = document.createElement('canvas');
    canvas.width = 16;
    canvas.height = 14;
    const ctx = canvas.getContext('2d')!;
    const options = { widthReferenceHeight: 12 };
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
