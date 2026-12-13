import { expect, test } from '@playwright/test';

test('shared gangway housings follow the donor vehicle, independently of text color', async ({ page }) => {
  await page.goto('/');
  const samples = await page.evaluate(async () => {
    const { DEFAULT_STATE } = await import('/src/data.ts');
    const { renderScreen } = await import('/src/renderer.ts');
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    return ['03A01', '08C02', '11A01', '15A01'].map(displayPresetId => {
      const state = { ...DEFAULT_STATE, displayPresetId, arrowMode: 'steady', arrowPosition: 'right',
        ledTextColor: '#ff00ff', customMessage: '测试' } as const;
      renderScreen(canvas, state, 0, 'gangway');
      const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const frame = data[(20 * canvas.width + 320) * 4];
      const arrow = [];
      for (let y = 40; y < 138; y++) for (let x = 1160; x < 1390; x++) {
        const p = (canvas.width * y + x) * 4;
        if (data[p] < 160 && data[p + 1] > 180 && data[p + 2] < 80) arrow.push({ x, y });
      }
      const span = (values: number[]) => Math.max(...values) - Math.min(...values);
      return { displayPresetId, frame, lit: arrow.length, horizontal: span(arrow.map(p => p.x)) > span(arrow.map(p => p.y)) };
    });
  });
  for (const sample of samples) expect(sample.lit, sample.displayPresetId).toBeGreaterThan(100);
  expect(samples[0].frame).toBeGreaterThan(120);
  for (const sample of samples.slice(1)) expect(sample.frame, sample.displayPresetId).toBeLessThan(65);
  expect(samples.slice(1).map(item => item.horizontal)).toEqual([false, true, true]);
});

test('shared LCD shows the entire operating route, staggered bilingual names and the correct door side', async ({ page }) => {
  await page.goto('/');
  const samples = await page.evaluate(async () => {
    const { DEFAULT_STATE, getRouteStations, selectPreset } = await import('/src/data.ts');
    const { renderScreen } = await import('/src/renderer.ts');
    const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d')!;
    const text = new Map<string, number>();
    const lines: string[] = [];
    const fill = ctx.fillText.bind(ctx);
    ctx.fillText = (str, ...args) => { text.set(str, args[1]); lines.push(str); fill(str, ...args); };
    return ['02A05', '14A01', '22-TEMP-18A02'].flatMap(displayPresetId => (['left', 'right'] as const).map(doorSide => {
      const state = { ...selectPreset(DEFAULT_STATE, '18A02'), displayPresetId, doorSide, nextStation:'昌邑路',
        nextStationEn:'Edited Station', terminalEn:'Custom Terminus' };
      const route = getRouteStations(state);
      text.clear(); lines.length = 0;
      renderScreen(canvas, state, 0, 'overdoor');
      return {
        missing: route.filter(station => !text.has(station.zh) ||
          !lines.join(' ').includes(station.zh === state.nextStation ? state.nextStationEn : station.en)).map(station => station.zh),
        separate: Math.abs(text.get('复旦大学')! - text.get('国权路')!) > 30,
        terminal: text.has('Custom Terminus'),
        correctSide: [...text.keys()].some(str => str.includes(doorSide === 'left' ? '左' : '右')),
        wrongRoute: text.has('世纪大道') || text.has('桂桥路'),
      };
    }));
  });
  for (const sample of samples) expect(sample).toEqual({ missing:[], separate:true, terminal:true, correctSide:true, wrongRoute:false });
});

test('paper diagrams retain bilingual names and single lamp diagrams follow the station even when reversed', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const { DEFAULT_STATE, getRouteStations } = await import('/src/data.ts');
    const { renderScreen } = await import('/src/renderer.ts');
    const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d', {willReadFrequently:true})!;
    const text: string[] = [];
    const fill = ctx.fillText.bind(ctx);
    ctx.fillText = (str, ...args) => { text.push(str); fill(str, ...args); };
    const first = getRouteStations(DEFAULT_STATE)[0].zh;
    const frame = (displayPresetId: string, time: number, direction = DEFAULT_STATE.direction) => {
      text.length = 0;
      renderScreen(canvas, { ...DEFAULT_STATE, displayPresetId, direction, nextStationEn:'  Century Av.  ' }, time, 'overdoor');
      return canvas.toDataURL();
    };
    const printed = frame('06C02', 0);
    const missing = getRouteStations(DEFAULT_STATE).filter(s => !text.includes(s.zh) ||
      !text.join(' ').includes(s.zh === '世纪大道' ? '  Century Av.  ' : s.en)).map(s => s.zh);
    const stable = printed === frame('06C02', .51);
    const lamps = frame('06C03', 0);
    return { missing, stable, blinks: lamps !== frame('06C03', .51),
      reversed: lamps !== frame('06C03', 0, first) };
  });
  expect(result).toEqual({ missing:[], stable:true, blinks:true, reversed:true });
});

test('long English station captions wrap within their own column on dense routes', async ({page}) => {
  await page.goto('/');
  const labels = await page.evaluate(async () => {
    const { DEFAULT_STATE, selectPreset } = await import('/src/data.ts');
    const { renderScreen } = await import('/src/renderer.ts');
    const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d')!;
    const fill = ctx.fillText.bind(ctx);
    const labels: {text:string; x:number; y:number; size:number}[] = [];
    ctx.fillText = (str, ...args) => {
      if (/Shanghai University|Finance|Economics/.test(str)) {
        labels.push({ text:str, x:args[0], y:args[1], size:parseFloat(ctx.font.match(/[.\d]+px/)![0]) });
      }
      fill(str, ...args);
    };
    renderScreen(canvas, selectPreset(DEFAULT_STATE, '18A02'), 0, 'overdoor');
    return labels;
  });
  expect(labels.map(label => label.text).join(' ')).toBe('Shanghai University of Finance and Economics');
  expect(new Set(labels.map(label => label.x)).size).toBe(1);
  expect(new Set(labels.map(label => label.y)).size).toBe(2);
  expect(labels.every(label => label.size >= 7)).toBe(true);
});

test('two-row LCDs follow the selected branch around the bend and retain the service data', async ({ page }) => {
  await page.goto('/');
  const samples = await page.evaluate(async () => {
    const { DEFAULT_STATE, getRouteStations, selectPreset } = await import('/src/data.ts');
    const { renderScreen } = await import('/src/renderer.ts');
    const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d')!;
    const fill = ctx.fillText.bind(ctx);
    const captions = new Map<string, {x:number; y:number; rotated:boolean}>();
    ctx.fillText = (str, ...args) => {
      const matrix = ctx.getTransform();
      const {x,y} = new DOMPoint(args[0], args[1]).matrixTransform(matrix);
      captions.set(str, { x, y, rotated: Math.abs(matrix.b) > .3 });
      fill(str, ...args);
    };
    return ['03A02','10A02'].flatMap(displayPresetId => ['10A02','18A02'].map(id => {
      const state = { ...selectPreset(DEFAULT_STATE, id), displayPresetId, routeBranch:'hangzhong',
        terminalEn:'Edited Terminus', doorSide:'left' as const };
      captions.clear();
      renderScreen(canvas, state, 0, 'overdoor');
      const route = getRouteStations(state);
      const stops = route.map(s => captions.get(s.zh));
      const n = Math.ceil(stops.length / 2);
      return {
        id, displayPresetId, missing:route.filter((_,i) => !stops[i]).map(s => s.zh),
        top:stops.slice(0, n).every((s,i) => s && s.y < 128 && (!i || stops[i-1]!.x < s.x)),
        bottom:stops.slice(n).every((s,i) => s && s.y > 140 && (!i || stops[n+i-1]!.x > s.x)),
        angled:stops.every(s => s?.rotated === (displayPresetId === '10A02')),
        branch:id !== '10A02' || (captions.has('航中路') && !captions.has('虹桥火车站')),
        edits:captions.has('Edited Terminus') && captions.has('左侧开门'),
      };
    }));
  });
  for (const sample of samples) expect(sample).toMatchObject({
    missing:[], top:true, bottom:true, angled:true, branch:true, edits:true,
  });
});
