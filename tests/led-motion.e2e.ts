import { expect, test } from '@playwright/test';

test('moving by a fraction of a lamp never changes strokes on any LED row', async ({ page }) => {
  await page.goto('/');
  const samples = await page.evaluate(async () => {
    const { DEFAULT_STATE } = await import('/src/data.ts');
    const { renderScreen } = await import('/src/renderer.ts');
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    const setups = [
      { id: '06C02', x: 57, y: 34, pitch: 110 / 16, rows: 16 },
      { id: '08C02', x: 56, y: 41, pitch: 6, rows: 16 },
      { id: '18A02', x: 52, y: 34, pitch: 110 / 32, rows: 32 },
      { id: '10A02', x: 224, y: 80, pitch: 4.5, rows: 16, dy: 5.25 },
      { id: '09A02', x: 48, y: 24, pitch: 7, rows: 24 },
      { id: '06C04', x: 151, y: 35, pitch: 4.2, rows: 40 },
      { id: '06C04', x: 139, y: 62, pitch: 175 / 40, rows: 40, back: 'dual' },
      { id: '06C02', x: 107, y: 100, pitch: 4, rows: 32, back: 'single' },
    ] as const;
    return setups.map(setup => {
      const { id: presetId, x, y, pitch, rows } = setup;
      const dy = 'dy' in setup ? setup.dy : pitch;
      const backToBackStyle = 'back' in setup ? setup.back : undefined;
      const state = {
        ...DEFAULT_STATE, presetId, arrowPosition: 'none', ledTextColor: '#ff00ff',
        speed: 173, backToBackSpeed: 173, backToBackStyle, transferMode: 'off',
        terminalArrivalMode: 'on', terminalNextZh: '　世纪大道 Shanghai 轨道交通',
        terminalNextEn: '   Century Avenue. Next station: Longyang Road.',
      } as const;
      const frame = (distance: number) => {
        renderScreen(canvas, state, distance * pitch / state.speed, backToBackStyle ? 'backToBack' : 'gangway', { singlePass: true });
        const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
        return Array.from({ length: rows }, (_, row) => Array.from({ length: 104 }, (_, col) => {
          const index = (Math.floor(y + (row + .5) * dy) * canvas.width + Math.floor(x + (col + .5) * pitch)) * 4;
          return data[index] > 225 && data[index + 1] < 40 && data[index + 2] > 225 ? '#' : '.';
        }).join(''));
      };
      const first = frame(0);
      const errors = [.26, .42, .58, .76, 1, 2.37, 3.65].map(distance => {
        const current = frame(distance);
        const shift = Math.round(distance);
        return current.reduce((sum, line, row) => sum + [...line.slice(0, 100)].filter((lamp, i) => lamp !== first[row][i + shift]).length, 0);
      });
      return { id: presetId + '/' + (backToBackStyle ?? 'gangway'), errors, ink: first.join('').split('#').length - 1 };
    });
  });
  for (const sample of samples) expect(sample.ink, sample.id).toBeGreaterThan(75);
  expect(samples.filter(item => item.errors.some(Boolean))).toEqual([]);
});

test('09A02 English keeps every stroke row at small and large sizes', async ({ page }) => {
  await page.goto('/');
  const rows = await page.evaluate(async () => {
    const { DEFAULT_STATE } = await import('/src/data.ts');
    const { renderScreen } = await import('/src/renderer.ts');
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    return [.6, 1, 1.6].map(fontScale => {
      renderScreen(canvas, { ...DEFAULT_STATE, presetId: '09A02', gangwayLanguage: 'en',
        terminalArrivalMode: 'on', terminalNextEn: 'E', transferMode: 'off', fontScale, arrowPosition: 'none' }, 0, 'gangway');
      return Array.from({ length: 7 }, (_, row) => {
        const data = ctx.getImageData(48, 146 + row * 7, 70, 1).data;
        return Array.from({ length: 10 }, (_, col) => data[(col * 7 + 3) * 4] > 200).filter(Boolean).length;
      });
    });
  });
  for (const counts of rows) {
    const occupied = counts.filter(Boolean);
    expect(occupied.length).toBeGreaterThanOrEqual(4);
    expect(occupied[0]).toBeGreaterThan(occupied[1]);
    expect(occupied.at(-1)!).toBeGreaterThan(occupied.at(-2)!);
  }
});

test('large Chinese characters retain their top and bottom strokes in a fixed-height matrix', async ({page}) => {
  await page.goto('/');
  const samples = await page.evaluate(async () => {
    const { DEFAULT_STATE } = await import('/src/data.ts');
    const { renderScreen } = await import('/src/renderer.ts');
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', {willReadFrequently:true})!;
    return [['06C02', 57, 34, 110 / 16], ['09A02', 48, 24, 7], ['14A01', 56, 41, 6]].map(([presetId, x, y, pitch]) => {
      renderScreen(canvas, {...DEFAULT_STATE, presetId, arrowPosition:'none', fontScale:1.6,
        customMessage:'口', ledTextColor:'#ff00ff'}, 0, 'gangway');
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      const widths = Array.from({length:16}, (_, row) => {
        let lamps = 0;
        for (let col = 0; col < 30; col++) {
          const pixel = (Math.floor(+y + (row + .5) * +pitch) * canvas.width + Math.floor(+x + (col + .5) * +pitch)) * 4;
          if (data[pixel] > 200 && data[pixel + 2] > 200) lamps++;
        }
        return lamps;
      });
      return {presetId, top: Math.max(...widths.slice(0,5)), bottom: Math.max(...widths.slice(11))};
    });
  });
  for (const sample of samples) {
    expect(sample.top, sample.presetId).toBeGreaterThan(10);
    expect(sample.bottom, sample.presetId).toBeGreaterThan(10);
  }
});

test('a full text override stays visible under English-only and staged announcements', async ({page}) => {
  await page.goto('/');
  const samples = await page.evaluate(async () => {
    const { DEFAULT_STATE } = await import('/src/data.ts');
    const { getAdaptiveVisualDuration, renderScreen } = await import('/src/renderer.ts');
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', {willReadFrequently:true})!;
    const state = { ...DEFAULT_STATE, customMessage:'Special service  临时调整', arrowMode:'off' } as const;
    return [{}, { gangwayLanguage: 'en' }, { legacyAnnouncement:true }, { legacyAnnouncement:true, legacyEnglish:false, gangwayLanguage:'en' }].map(patch => {
      const scene = {...state,...patch};
      renderScreen(canvas,scene,.25,'gangway');
      const data = ctx.getImageData(57,34,1326,110).data;
      let hash = 0;
      for (const channel of data) hash = Math.imul(hash, 31) + channel | 0;
      return {duration:getAdaptiveVisualDuration(scene, 'gangway'), hash};
    });
  });
  expect(samples[0].duration).toBeGreaterThan(1);
  expect(samples.slice(1)).toEqual([samples[0], samples[0], samples[0]]);
});
