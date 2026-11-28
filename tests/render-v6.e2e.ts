/** 验证各车型的双语动画、箭头模式、琥珀色玻璃和字形清晰度。 */
import { test, expect } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';

test('bilingual scroll overrides arrival dwell and both rows move at the same pixel speed in all four modes', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const { DEFAULT_STATE } = await import('/src/data.ts');
    const { renderScreen } = await import('/src/renderer.ts');
    const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    const frames = [];
    for (const displayMode of ['normal', 'bilingual-scroll', 'zh-static-en-scroll', 'bilingual-static']) {
      const state = { ...DEFAULT_STATE, presetId: '09A02', phase: 'arriving', terminalArrivalMode: 'off',
        nextStation: '田'.repeat(40), nextStationEn: 'M'.repeat(100), speed: 70, arrowPosition: 'hidden', displayMode } as typeof DEFAULT_STATE;
      const sample = (time: number) => {
        renderScreen(canvas, state, time, 'gangway');
        return [0, 17].map((top, language) => Array.from({ length: language ? 7 : 16 }, (_, row) =>
          Array.from({ length: 140 }, (_, col) => {
            const p = ctx.getImageData(Math.floor(48 + (26 + col + .5) * 7), Math.floor(24 + (top + row + .5) * 7), 1, 1).data;
            return p[0] > 180 && p[1] > 130 ? 1 : 0;
          })));
      };
      const [a, b] = [sample(0), sample(.3)];
      frames.push({ displayMode, rows: a.map((row, language) => ({
        unchanged: JSON.stringify(row) === JSON.stringify(b[language]),
        movedThree: row.every((cells, y) => cells.slice(10, 125).every((cell, x) => cell === b[language][y][x + 7])),
      })) });
    }
    return frames;
  });
  for (const frame of result) {
    const fixedChinese = frame.displayMode !== 'bilingual-scroll';
    const fixedEnglish = frame.displayMode === 'bilingual-static';
    expect(frame.rows[0].unchanged, `${frame.displayMode}: Chinese`).toBe(fixedChinese);
    expect(frame.rows[1].unchanged, `${frame.displayMode}: English`).toBe(fixedEnglish);
    if (!fixedChinese) expect(frame.rows[0].movedThree).toBe(true);
    if (!fixedEnglish) expect(frame.rows[1].movedThree).toBe(true);
  }
});

test('arrow controls use independent on/off seconds and steady/off work in both playback phases', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const { DEFAULT_STATE } = await import('/src/data.ts'); const { renderScreen } = await import('/src/renderer.ts');
    const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    const cases = [];
    for (const phase of ['next', 'arriving']) for (const arrowMode of ['auto', 'steady', 'blink', 'off']) {
      const lit = [0, .39, .4, 1.09, 1.1, 1.49, 1.5, 2.99, 3].map(time => {
        renderScreen(canvas, { ...DEFAULT_STATE, presetId: '09A02', phase, arrowMode, arrowOnDuration: .4,
          arrowOffDuration: .7, customMessage: '田', arrowPosition: 'both', speed: 0 } as typeof DEFAULT_STATE, time, 'gangway');
        const p = ctx.getImageData(48, 24, 91, 168).data;
        for (let i = 0; i < p.length; i += 4) if (p[i] < 160 && p[i + 1] > 180 && p[i + 2] < 80) return true;
        return false;
      });
      cases.push({ phase, arrowMode, lit });
    }
    return cases;
  });
  for (const row of result) {
    const expected = row.arrowMode === 'steady' ? Array(9).fill(true) : row.arrowMode === 'off' || row.arrowMode === 'auto' && row.phase === 'next' ? Array(9).fill(false) :
      [true, true, false, false, true, true, false, false, false];
    expect(row.lit, `${row.phase}/${row.arrowMode}`).toEqual(expected);
  }
});

test('every arrow family applies the selected visibility mode to both fixed end slots', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const { DEFAULT_STATE } = await import('/src/data.ts'); const { renderScreen } = await import('/src/renderer.ts');
    const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    const errors: string[] = [];
    for (const presetId of ['06C02', '06C03', '09A02', '06C04', '09A03', '09A04', '18A01', '14A01']) {
      for (const phase of ['next', 'arriving']) for (const arrowPosition of ['left', 'right', 'both', 'hidden']) for (const arrowMode of ['auto', 'steady', 'blink', 'off']) {
        for (const time of [0, .2]) {
          renderScreen(canvas, { ...DEFAULT_STATE, presetId, phase, arrowPosition, arrowMode, arrowOnDuration: .2, arrowOffDuration: .8,
            displayMode: 'bilingual-static', speed: 0, customMessage: 'X' } as typeof DEFAULT_STATE, time, 'gangway');
          const p = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
          const actual = [false, false];
          for (let i = 0; i < p.length; i += 4) {
            const x = i / 4 % canvas.width;
            const lit = presetId === '18A01' ? p[i] > 180 && p[i + 1] < 120 && p[i + 2] < 120 : p[i] < 160 && p[i + 1] > 180 && p[i + 2] < 80;
            if (lit && x < canvas.width / 3) actual[0] = true;
            if (lit && x > canvas.width * 2 / 3) actual[1] = true;
          }
          const autoSteady = ['09A03', '09A04'].includes(presetId);
          const visible = arrowMode === 'steady' || arrowMode === 'blink' && time === 0 || arrowMode === 'auto' && (autoSteady || phase === 'arriving' && time === 0);
          const expected = [visible && ['left', 'both'].includes(arrowPosition), visible && ['right', 'both'].includes(arrowPosition)];
          if (actual.some((value, index) => value !== expected[index])) errors.push(`${presetId}/${phase}/${arrowPosition}/${arrowMode}/${time}: ${actual}`);
        }
      }
    }
    return errors;
  });
  expect(result).toEqual([]);
});

test('09A03 and 09A04 show amber bilingual glass, a green steady default arrow, and no red metro logo', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const { DEFAULT_STATE } = await import('/src/data.ts'); const { renderScreen } = await import('/src/renderer.ts');
    const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    const captures = [];
    for (const presetId of ['09A03', '09A04']) {
      const counts = [];
      for (const phase of ['next', 'arriving']) for (const time of [0, 1.5, 3]) {
        renderScreen(canvas, { ...DEFAULT_STATE, presetId, phase, arrowMode: 'auto', displayMode: 'bilingual-static', arrowPosition: 'right' } as typeof DEFAULT_STATE, time, 'gangway');
        let upper = 0, lower = 0, green = 0, red = 0;
        const p = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        for (let i = 0; i < p.length; i += 4) {
          const y = Math.floor(i / 4 / canvas.width);
          if (p[i] > 180 && p[i + 1] > 100 && p[i + 1] < 230 && p[i + 2] < 150) { if (y < 132) upper++; else lower++; }
          if (p[i] < 160 && p[i + 1] > 180 && p[i + 2] < 80) green++;
          if (p[i] > 180 && p[i + 1] < 90 && p[i + 2] < 120) red++;
        }
        counts.push({ upper, lower, green, red });
      }
      captures.push({ presetId, height: canvas.height, counts, image: canvas.toDataURL() });
    }
    return captures;
  });
  await mkdir('output', { recursive: true });
  for (const capture of result) {
    expect(capture.height).toBe(240);
    for (const frame of capture.counts) {
      expect(frame.upper).toBeGreaterThan(300); expect(frame.lower).toBeGreaterThan(300);
      expect(frame.green).toBeGreaterThan(100); expect(frame.red).toBe(0);
    }
    expect(new Set(capture.counts.map(frame => frame.green)).size).toBe(1);
    await writeFile(`output/v6-${capture.presetId}-amber-dual.png`, Buffer.from(capture.image.split(',')[1], 'base64'));
  }
});

test('09A02 English keeps recognizable five-by-seven letters and empty columns between adjacent glyphs', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const { DEFAULT_STATE } = await import('/src/data.ts'); const { renderScreen } = await import('/src/renderer.ts');
    const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    renderScreen(canvas, { ...DEFAULT_STATE, presetId: '09A02', phase: 'arriving', arrowPosition: 'hidden', speed: 0,
      terminalArrivalMode: 'on', terminalArrivalZh: '世纪大道到了。', terminalArrivalEn: "We'a.:" }, 0, 'gangway');
    const matrix = Array.from({ length: 7 }, (_, row) => Array.from({ length: 42 }, (_, col) => {
      const p = ctx.getImageData(Math.floor(48 + (26 + col + .5) * 7), Math.floor(24 + (17 + row + .5) * 7), 1, 1).data;
      return p[0] > 180 && p[1] > 130 ? '1' : '0';
    }).join(''));
    const glyph = (start: number) => matrix.map(row => row.slice(start, start + 5));
    return { glyphs: [0, 7, 14, 21, 28, 35].map(glyph), gaps: [5, 6, 12, 13, 19, 20, 26, 27, 33, 34, 40, 41].map(col => matrix.every(row => row[col] === '0')), image: canvas.toDataURL() };
  });
  expect(result.glyphs[0]).toEqual(['10001', '10001', '10001', '10101', '10101', '10101', '01010']);
  expect(result.glyphs[1]).toEqual(['00000', '00000', '01110', '10001', '11111', '10000', '01110']);
  expect(result.glyphs[2].slice(0, 3)).toEqual(['00100', '00100', '00000']);
  expect(result.glyphs[3]).toEqual(['00000', '00000', '01110', '00001', '01111', '10001', '01111']);
  expect(result.glyphs[4].slice(-2)).toEqual(['00110', '00110']);
  expect(result.glyphs[5]).toEqual(['00000', '00110', '00110', '00000', '00110', '00110', '00000']);
  expect(result.gaps).toEqual(Array(12).fill(true));
  await mkdir('output', { recursive: true });
  await writeFile('output/v6-09A02-crisp-english.png', Buffer.from(result.image.split(',')[1], 'base64'));
});

test('non-ASCII custom English preserves accented and CJK glyphs', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const { DEFAULT_STATE } = await import('/src/data.ts'); const { renderScreen } = await import('/src/renderer.ts');
    const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    const frames = ['Café 浦东', 'Caf? ??'].map(terminalArrivalEn => {
      renderScreen(canvas, { ...DEFAULT_STATE, presetId: '09A02', phase: 'arriving', arrowPosition: 'hidden', speed: 0, terminalArrivalMode: 'on', terminalArrivalEn }, 0, 'gangway');
      return Array.from(ctx.getImageData(139, 143, 1162, 49).data).reduce((hash, n) => Math.imul(hash ^ n, 16777619) >>> 0, 2166136261);
    });
    return frames;
  });
  expect(result[0]).not.toBe(result[1]);
});

test('09A03 rows cross the export-duration boundary at equal pixel speed while unequal sentences finish independently', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const { DEFAULT_STATE } = await import('/src/data.ts'); const { renderScreen } = await import('/src/renderer.ts');
    const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    const state = { ...DEFAULT_STATE, presetId: '09A03', phase: 'arriving', terminalArrivalMode: 'off', displayMode: 'bilingual-scroll',
      nextStation: '田'.repeat(40), nextStationEn: 'M'.repeat(100), duration: 3, speed: 84, arrowPosition: 'hidden' } as typeof DEFAULT_STATE;
    const sample = (time: number) => {
      renderScreen(canvas, state, time, 'gangway');
      return [[0, 23], [23, 17]].map(([top, height]) => Array.from({ length: height }, (_, row) => Array.from({ length: 266 }, (_, col) => {
        const p = ctx.getImageData(Math.floor(52 + (26 + col + .5) * 4.2), Math.floor(35 + (top + row + .5) * 4.2), 1, 1).data;
        return p[0] > 180 && p[1] > 100 ? 1 : 0;
      })));
    };
    const [a, b] = [sample(2.9), sample(3.05)];
    const moved = a.map((row, language) => row.every((cells, y) => cells.slice(15, 235).every((cell, x) => cell === b[language][y][x + 12])));
    renderScreen(canvas, { ...DEFAULT_STATE, presetId: '09A02', phase: 'arriving', terminalArrivalMode: 'on',
      terminalArrivalZh: '田', terminalArrivalEn: 'M'.repeat(30), displayMode: 'bilingual-scroll', speed: 70, arrowPosition: 'hidden' }, 3, 'gangway');
    const occupied = [[24, 112], [143, 49]].map(([y, h]) => {
      const p = ctx.getImageData(139, y, 1162, h).data; let count = 0;
      for (let i = 0; i < p.length; i += 4) if (p[i] > 180 && p[i + 1] > 130) count++;
      return count;
    });
    return { moved, occupied };
  });
  expect(result.moved).toEqual([true, true]);
  expect(result.occupied[0]).toBe(0); expect(result.occupied[1]).toBeGreaterThan(200);
});

test('known station edits reach the folded and three-station route labels without dropping their active marker', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const { DEFAULT_STATE } = await import('/src/data.ts'); const { renderScreen } = await import('/src/renderer.ts');
    const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d')!, draw = ctx.fillText.bind(ctx), arc = ctx.arc.bind(ctx);
    let texts: Array<{ text: string; y: number }> = [], active = 0;
    ctx.fillText = ((text: string, x: number, y: number, width?: number) => { texts.push({ text, y }); if (width === undefined) draw(text, x, y); else draw(text, x, y, width); }) as typeof ctx.fillText;
    ctx.arc = ((x: number, y: number, radius: number, ...rest: unknown[]) => { if (radius === 10 || radius === 22 || radius === 5 && [112, 186].includes(y)) active++; (arc as any)(x, y, radius, ...rest); }) as typeof ctx.arc;
    return [['04A02', '宜山路'], ['04A01', '宜山路'], ['08C04', '人民广场'], ['16A01', '周浦东']].map(([presetId, station]) => {
      texts = []; active = 0;
      renderScreen(canvas, { ...DEFAULT_STATE, presetId, nextStation: `  ${station}`, nextStationEn: '  My Edited English' }, 0, 'overdoor');
      return { presetId, english: texts.some(item => item.text === '  My Edited English' && item.y > 85),
        chinese: texts.some(item => item.text === `  ${station}` && item.y > 85), active };
    });
  });
  for (const frame of result) { expect(frame.english, frame.presetId).toBe(true); expect(frame.chinese, frame.presetId).toBe(true); expect(frame.active).toBe(1); }
});
