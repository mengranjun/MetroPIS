/** 测量自定义 LED 柜体、灯距、方向箭头和预留区域。 */
import { expect, test } from '@playwright/test';

test('LED cabinet edges and dot pitch follow the native width', async ({ page }) => {
  await page.goto('/');
  const frames = await page.evaluate(async () => {
    const { DEFAULT_STATE } = await import('/src/data.ts');
    const { renderScreen } = await import('/src/renderer.ts');
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    const rgb = (x: number, y: number) => [...ctx.getImageData(x, y, 1, 1).data].slice(0, 3);
    const cases = [
      { scope: 'gangway', presetId: '06C02', width: 720, startX: 57, startY: 34, margin: 114, pitch: 110 / 16 },
      { scope: 'gangway', presetId: '06C02', width: 2880, startX: 57, startY: 34, margin: 114, pitch: 110 / 16 },
      { scope: 'gangway', presetId: '09A02', width: 898, startX: 48, startY: 24, margin: 96, pitch: 7 },
      { scope: 'gangway', presetId: '09A03', width: 1660, startX: 52, startY: 35, margin: 104, pitch: 4.2 },
      { scope: 'backToBack', presetId: '06C02', width: 640, startX: 139, startY: 62, margin: 278, pitch: 175 / 40 },
      { scope: 'backToBack', presetId: '06C02', width: 2560, startX: 139, startY: 62, margin: 278, pitch: 175 / 40 },
    ] as const;
    return cases.map(({ scope, presetId, width, startX, startY, margin, pitch }) => {
      renderScreen(canvas, { ...DEFAULT_STATE, presetId, speed: 0, arrowMode: 'off', gangwayWidth: width, backToBackWidth: width }, 0, scope);
      const lastColumn = Math.floor((width - margin) / pitch) - 1;
      const first = rgb(Math.floor(startX + pitch / 2), Math.floor(startY + pitch / 2));
      const last = rgb(Math.floor(startX + (lastColumn + .5) * pitch), Math.floor(startY + pitch / 2));
      return { width: canvas.width, height: canvas.height, first, last };
    });
  });
  expect(frames.map(({ width, height }) => [width, height])).toEqual([
    [720, 180], [2880, 180], [898, 216], [1660, 240], [640, 360], [2560, 360],
  ]);
  expect(frames.map(({ first }) => first)).toEqual([
    [54, 57, 46], [54, 57, 46], [36, 48, 35], [23, 21, 21], [23, 21, 21], [23, 21, 21],
  ]);
  for (const { first, last } of frames) {
    expect(last).toEqual(first);
  }
});

test('the composite keeps both narrow LED cabinets above the TV', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const { DEFAULT_STATE } = await import('/src/data.ts');
    const { renderScreen } = await import('/src/renderer.ts');
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    const state = { ...DEFAULT_STATE, presetId: '09A03' };
    renderScreen(canvas, state, 0, 'all');
    const baseline = ctx.getImageData(0, 704, canvas.width, 1).data;
    renderScreen(canvas, { ...state, gangwayWidth: 720, backToBackWidth: 640 }, 0, 'all');
    const narrow = ctx.getImageData(0, 704, canvas.width, 1).data;
    return {
      noOverlap: narrow.every((value, index) => value === baseline[index]),
      gangwayVisible: ctx.getImageData(620, 481, 1, 1).data[0] < 100,
      // Sample the bezel above the lamp rows so the check does not depend on the active glyph.
      backToBackVisible: ctx.getImageData(1524, 494, 1, 1).data[0] < 100,
      wallLeftOfGangway: ctx.getImageData(90, 510, 1, 1).data[0] > 200,
      wallLeftOfBackToBack: ctx.getImageData(1250, 515, 1, 1).data[0] > 200,
    };
  });
  expect(result).toEqual({ noOverlap: true, gangwayVisible: true, backToBackVisible: true, wallLeftOfGangway: true, wallLeftOfBackToBack: true });
});

test('custom LED arrow dots retain their color and face the physical door direction', async ({ page }) => {
  await page.goto('/');
  const arrows = await page.evaluate(async () => {
    const { DEFAULT_STATE } = await import('/src/data.ts');
    const { renderScreen } = await import('/src/renderer.ts');
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    const shapes = [
      { presetId: '06C02', x: 57, y: 34, pitch: 110 / 16, cols: 192, rows: 16 },
      { presetId: '09A02', x: 48, y: 24, pitch: 7, cols: 192, rows: 24 },
    ];
    return shapes.map(({ presetId, x, y, pitch, cols, rows }) => {
      renderScreen(canvas, {
        ...DEFAULT_STATE, presetId, speed: 0, arrowMode: 'steady', arrowPosition: 'both', arrowColor: '#0cd3ea',
        arrowShaftLength: 3, arrowShaftThickness: 1, arrowHeadLength: 4, arrowHeadWidth: 7,
      }, 0, 'gangway');
      const frame = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      const dots = [[], []] as [number[][], number[][]];
      for (let row = 0; row < rows; row++) {
        for (let col = 0; col < cols; col++) {
          const pixel = (Math.floor(y + (row + .5) * pitch) * canvas.width + Math.floor(x + (col + .5) * pitch)) * 4;
          if (frame[pixel] === 12 && frame[pixel + 1] === 211 && frame[pixel + 2] === 234) {
            dots[Number(col >= cols / 2)].push([col, row]);
          }
        }
      }
      const down = presetId === '06C02';
      return dots.map((points, edge) => {
        const sectionCounts = Array.from({ length: 7 }, (_, index) => points.filter(([col, row]) => (
          down ? row === index + 4 : col === (edge === 0 ? 8 - index : cols - 9 + index)
        )).length);
        const shaft = points.filter(([col, row]) => down ? row === 4 : col === (edge === 0 ? 8 : cols - 9));
        return { total: points.length, sectionCounts, shaft };
      });
    });
  });
  const sectionCounts = [1, 1, 1, 7, 5, 3, 1];
  expect(arrows).toEqual([
    [{ total: 19, sectionCounts, shaft: [[5, 4]] }, { total: 19, sectionCounts, shaft: [[186, 4]] }],
    [{ total: 19, sectionCounts, shaft: [[8, 11]] }, { total: 19, sectionCounts, shaft: [[183, 11]] }],
  ]);
});

test('加宽的水平箭头底边受点阵高度限制，向下箭头为窄屏文字留位', async ({page}) => {
  await page.goto('/');
  const rows = await page.evaluate(async () => {
    const { DEFAULT_STATE } = await import('/src/data.ts');
    const { renderScreen } = await import('/src/renderer.ts');
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', {willReadFrequently:true})!;
    return [
      {presetId:'06C04', x:151, y:35, pitch:4.2, height:40, width:32},
      {presetId:'06C04', x:151, y:35, pitch:4.2, height:40, width:40},
      {presetId:'09A02', x:48, y:24, pitch:7, height:24, width:40},
      {presetId:'06C02', x:57, y:34, pitch:110/16, height:16, width:40},
    ].map(({presetId,x,y,pitch,height,width}) => {
      renderScreen(canvas, {...DEFAULT_STATE, presetId, gangwayWidth:720, customMessage:'田田田田',
        arrowPosition:'both', arrowMode:'steady', arrowColor:'#00ff00', ledTextColor:'#ff0000', arrowHeadWidth:width}, 0, 'gangway');
      const pixels = ctx.getImageData(0,0,canvas.width,canvas.height).data;
      let text = 0;
      const section = new Map<number, number>();
      for (let row=0; row<height; row++) for (let col=0; col<42; col++) {
        const i = 4 * (Math.floor(y + (row+.5)*pitch) * canvas.width + Math.floor(x + (col+.5)*pitch));
        if (pixels[i] === 255 && pixels[i+1] === 0) text++;
        if (pixels[i] || pixels[i+1] !== 255) continue;
        const depth = presetId === '06C02' ? row : col;
        section.set(depth, (section.get(depth) ?? 0) + 1);
      }
      return [Math.max(...section.values()),text>0];
    });
  });
  expect(rows).toEqual([[32,true],[40,true],[24,true],[32,true]]);
});

test('a narrow dual LED reserves the custom arrow width only on selected sides', async ({ page }) => {
  await page.goto('/');
  const pixels = await page.evaluate(async () => {
    const { DEFAULT_STATE } = await import('/src/data.ts');
    const { renderScreen } = await import('/src/renderer.ts');
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    const state = {
      ...DEFAULT_STATE, presetId: '09A02', gangwayWidth: 720, displayMode: 'bilingual-static' as const,
      customMessage: '站'.repeat(44), arrowShaftLength: 20, arrowHeadLength: 12, arrowShaftThickness: 16, arrowHeadWidth: 16,
    };
    return (['hidden', 'right', 'none'] as const).map(arrowPosition => {
      renderScreen(canvas, { ...state, arrowPosition, arrowMode: arrowPosition === 'right' ? 'off' : 'steady' }, 0, 'gangway');
      const box = ctx.getImageData(48, 24, 624, 112).data;
      const count = (start: number, end: number) => {
        let total = 0;
        for (let y = 0; y < 112; y++) for (let x = start; x < end; x++) {
          const pixel = (y * 624 + x) * 4;
          if (box[pixel] === 255 && box[pixel + 1] === 208 && box[pixel + 2] === 106) total++;
        }
        return total;
      };
      return { left: count(0, 34 * 7), right: count((89 - 34) * 7, 624), center: count(36 * 7, 53 * 7) };
    });
  });
  expect(pixels[0].center).toBeGreaterThan(0);
  expect(pixels.map(p => [p.left > 0, p.right > 0])).toEqual([[false, false], [true, false], [true, true]]);
});
