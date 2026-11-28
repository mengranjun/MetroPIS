/** 覆盖文字滚动模式、各类屏幕的柜体布局、背靠背屏和线路图。 */
import { test, expect } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';

test('LED sizes follow their photographed row count and display overrides', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const { DEFAULT_STATE } = await import('/src/data.ts');
    const { getScreenSize } = await import('/src/renderer.ts');
    return {
      classic: getScreenSize('gangway', { ...DEFAULT_STATE, presetId: '06C02' }),
      large: getScreenSize('gangway', { ...DEFAULT_STATE, presetId: '09A02' }),
      modernDual: getScreenSize('gangway', { ...DEFAULT_STATE, presetId: '06C04' }),
      forced: getScreenSize('gangway', { ...DEFAULT_STATE, displayMode: 'bilingual-static' }),
      back: getScreenSize('backToBack', DEFAULT_STATE),
    };
  });
  expect(result.classic).toEqual({ width: 1440, height: 180 });
  expect(result.large).toEqual({ width: 1440, height: 216 });
  expect(result.modernDual.height).toBeGreaterThanOrEqual(240);
  expect(result.forced.height).toBeGreaterThanOrEqual(240);
  expect(result.back).toEqual({ width: 1280, height: 360 });
});

test('door arrows blink only on arrival for 1.5 seconds on and 1.5 seconds off', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const { DEFAULT_STATE } = await import('/src/data.ts');
    const { renderScreen } = await import('/src/renderer.ts');
    const canvas = document.createElement('canvas');
    const state = { ...DEFAULT_STATE, presetId: '06C02', speed: 0, customMessage: '独立文字测试', arrowPosition: 'both' };
    function frame(phase: 'next' | 'arriving', time: number) {
      renderScreen(canvas, { ...state, phase }, time, 'gangway');
      const ctx = canvas.getContext('2d')!;
      const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      let green = 0;
      for (let i = 0; i < pixels.length; i += 4) if (pixels[i] < 160 && pixels[i + 1] > 180 && pixels[i + 2] < 80) green++;
      return { green, text: Array.from(ctx.getImageData(140, 34, 1150, 110).data).reduce((hash, n, i) => (hash + Math.imul(n, i + 1)) >>> 0, 0) };
    }
    return { next: frame('next', .1), on: frame('arriving', .1), edgeOn: frame('arriving', 1.49), off: frame('arriving', 1.5), edgeOff: frame('arriving', 2.99), repeat: frame('arriving', 3) };
  });
  expect(result.next.green).toBe(0);
  expect(result.on.green).toBeGreaterThan(300);
  expect(result.edgeOn.green).toBe(result.on.green);
  expect(result.off.green).toBe(0);
  expect(result.edgeOff.green).toBe(0);
  expect(result.repeat.green).toBe(result.on.green);
  expect(result.on.text).toBe(result.off.text);
});

test('two-row LED modes move only the languages selected by that mode', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const { DEFAULT_STATE } = await import('/src/data.ts');
    const { renderScreen } = await import('/src/renderer.ts');
    const canvas = document.createElement('canvas'),ctx=canvas.getContext('2d',{willReadFrequently:true})!;
    function sample(presetId: string, phase: 'next' | 'arriving', displayMode: 'normal' | 'zh-static-en-scroll' | 'bilingual-static', time: number) {
      const state = { ...DEFAULT_STATE, presetId, phase, displayMode, arrowPosition: 'hidden' };
      renderScreen(canvas, state, time, 'gangway');
      const ranges=presetId==='09A02'?[[24,112],[143,49]]:[[35,97],[132,71]];
      return ranges.map(([y,h])=>Array.from(ctx.getImageData(200,y,1000,h).data).reduce((hash,n)=>Math.imul(hash^n,16777619)>>>0,2166136261));
    }
    const cases = [['09A02', 'next', 'normal'], ['09A02', 'arriving', 'normal'], ['06C02', 'next', 'zh-static-en-scroll'], ['18A01', 'next', 'bilingual-static']] as const;
    return cases.map(([preset, phase, mode]) => ({ preset, phase, mode, a: sample(preset, phase, mode, 0), b: sample(preset, phase, mode, .4) }));
  });
  for (const row of result) {
    const fixedZh = row.phase === 'arriving' || row.mode !== 'normal';
    expect(row.a[0] === row.b[0],`${row.preset}: Chinese row`).toBe(fixedZh);
    expect(row.a[1] === row.b[1],`${row.preset}: English row`).toBe(row.mode === 'bilingual-static');
  }
});

test('terminal hiding removes the terminal caption and value from every screen profile', async ({ page }) => {
  await page.goto('/');
  const failures = await page.evaluate(async () => {
    const { DEFAULT_STATE } = await import('/src/data.ts');
    const { renderScreen } = await import('/src/renderer.ts');
    const canvas = document.createElement('canvas');
    const native = CanvasRenderingContext2D.prototype.fillText;
    let texts: string[] = [];
    CanvasRenderingContext2D.prototype.fillText = function (text, x, y, maxWidth) { texts.push(text); if (maxWidth === undefined) native.call(this, text, x, y); else native.call(this, text, x, y, maxWidth); };
    const errors: string[] = [];
    for (const presetId of ['06C02', '01A06', '04A02', '08C04', '16A01', '14A01']) for (const scope of ['overdoor', 'gangway', 'tv', 'backToBack', 'all']) {
      texts = [];
      renderScreen(canvas, { ...DEFAULT_STATE, presetId, terminal: '秘密终点', terminalEn: 'Hidden Terminus', showTerminal: false }, 0, scope);
      const ringCard=presetId==='04A02'&&['tv','all'].includes(scope);
      if(texts.some(t=>/秘密终点|Hidden Terminus/.test(t))||(!ringCard&&texts.some(t=>/终点站|TERMINAL|Terminal Station/.test(t))))errors.push(`${presetId}/${scope}`);
    }
    return errors;
  });
  expect(failures).toEqual([]);
});

test('back-to-back screen has separate bilingual content and can be disabled', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const { DEFAULT_STATE } = await import('/src/data.ts');
    const { renderScreen } = await import('/src/renderer.ts');
    const canvas = document.createElement('canvas');
    const native = CanvasRenderingContext2D.prototype.fillText;
    let texts: string[] = [];
    CanvasRenderingContext2D.prototype.fillText = function (text, x, y, maxWidth) { texts.push(text); if (maxWidth === undefined) native.call(this, text, x, y); else native.call(this, text, x, y, maxWidth); };
    const state = { ...DEFAULT_STATE, backToBackEnabled: true, backToBackMessageZh: '  背靠背独立中文', backToBackMessageEn: '  Independent English' };
    renderScreen(canvas, state, 0, 'backToBack');
    const shown = { zh: texts.includes(state.backToBackMessageZh), en: texts.includes(state.backToBackMessageEn), image: canvas.toDataURL(), width: canvas.width, height: canvas.height };
    texts = [];
    renderScreen(canvas, { ...state, backToBackEnabled: false }, 0, 'all');
    return { ...shown, disabledLeaksContent: texts.some(t => t.includes('独立中文') || t.includes('Independent English')) };
  });
  expect(result.zh).toBe(true); expect(result.en).toBe(true);
  expect(result.width).toBe(1280); expect(result.height).toBe(360);
  expect(result.disabledLeaksContent).toBe(false);
  await mkdir('output', { recursive: true });
  await writeFile('output/profile-back-to-back.png', Buffer.from(result.image.split(',')[1], 'base64'));
});

test('all presets render all five scopes and four clearly labelled screens in the composite', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const { DEFAULT_STATE, PRESETS } = await import('/src/data.ts');
    const { renderScreen, getScreenSize } = await import('/src/renderer.ts');
    const canvas = document.createElement('canvas');
    const errors: string[] = [];
    for (const preset of PRESETS) for (const scope of ['overdoor', 'gangway', 'tv', 'backToBack', 'all']) {
      try { const state = { ...DEFAULT_STATE, presetId: preset.id }; renderScreen(canvas, state, 1, scope); const size = getScreenSize(scope, state); if (canvas.width !== size.width || canvas.height !== size.height) errors.push(`${preset.id}/${scope}:size`); }
      catch (error) { errors.push(`${preset.id}/${scope}:${String(error)}`); }
    }
    const texts: string[] = [], ctx = canvas.getContext('2d')!, native = ctx.fillText.bind(ctx);
    ctx.fillText = ((text: string, ...args: unknown[]) => { texts.push(text); (native as any)(text, ...args); }) as typeof ctx.fillText;
    renderScreen(canvas, { ...DEFAULT_STATE, presetId: '06C04' }, .5, 'all');
    return { errors, four: ['门上线路图', '贯通道信息屏', '背靠背信息屏', '门旁电视'].every(name => texts.some(t => t.includes(name))), image: canvas.toDataURL() };
  });
  expect(result.errors).toEqual([]); expect(result.four).toBe(true);
  await mkdir('output', { recursive: true });
  await writeFile('output/profile-four-screen-composite.png', Buffer.from(result.image.split(',')[1], 'base64'));
});

test('the photographed LED families retain their own glass, colors and row layout', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const { DEFAULT_STATE } = await import('/src/data.ts');
    const { DISPLAY_PROFILES } = await import('/src/display-profiles.ts');
    const { renderScreen } = await import('/src/renderer.ts');
    const canvas = document.createElement('canvas');
    const captures = [];
    for (const presetId of ['06C02', '09A02', '18A01', '06C04']) {
      renderScreen(canvas, { ...DEFAULT_STATE, presetId, phase: 'arriving', arrowPosition: 'left' }, .2, 'gangway');
      const pixels = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
      let red = 0, green = 0, amber = 0;
      for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i] > 180 && pixels[i + 1] < 120 && pixels[i + 2] < 120) red++;
        if (pixels[i] < 160 && pixels[i + 1] > 180 && pixels[i + 2] < 80) green++;
        if (pixels[i] > 180 && pixels[i + 1] > 130 && pixels[i + 1] < 230 && pixels[i + 2] < 130) amber++;
      }
      captures.push({ presetId, red, green, amber, image: canvas.toDataURL() });
    }
    return { captures, mappings: ['01A06', '01A07', '02A05', '18A01', '18A02'].map(id => DISPLAY_PROFILES[id]?.ledProfile), amberMappings: ['09A03','09A04'].map(id=>DISPLAY_PROFILES[id]?.ledProfile), unknownClaimed: Boolean(DISPLAY_PROFILES['01A08']) };
  });
  expect(result.mappings.every(profile => profile === 'modern-single')).toBe(true);
  expect(result.amberMappings).toEqual(['modern-dual','modern-dual']);
  expect(result.unknownClaimed).toBe(false);
  const [classic, large, modern, dual] = result.captures;
  expect(classic.amber).toBeGreaterThan(500); expect(classic.green).toBeGreaterThan(100);
  expect(large.amber).toBeGreaterThan(500);
  expect(modern.red).toBeGreaterThan(500); expect(modern.green).toBe(0);
  expect(dual.red).toBeGreaterThan(500); expect(dual.green).toBeGreaterThan(100);
  await mkdir('output', { recursive: true });
  for (const capture of result.captures) await writeFile(`output/profile-led-${capture.presetId}.png`, Buffer.from(capture.image.split(',')[1], 'base64'));
});

test('manual adjacent stations appear in each LCD route profile and ring direction is independent of terminal', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const { DEFAULT_STATE } = await import('/src/data.ts');
    const { renderScreen } = await import('/src/renderer.ts');
    const canvas = document.createElement('canvas');
    const native = CanvasRenderingContext2D.prototype.fillText;
    let texts: string[] = [];
    CanvasRenderingContext2D.prototype.fillText = function (text, x, y, maxWidth) { texts.push(text); if (maxWidth === undefined) native.call(this, text, x, y); else native.call(this, text, x, y, maxWidth); };
    const failures: string[] = [];
    for (const presetId of ['01A06', '04A02', '08C04', '16A01', '14A01']) {
      texts = [];
      renderScreen(canvas, { ...DEFAULT_STATE, presetId, neighborMode: 'custom', previousStation: '  我前站', nextStation: '  我本站', followingStation: '  我后站', ringDirection: 'inner', direction: '任意自由方向', terminal: '  特殊终点' }, 0, 'overdoor');
      if (!['  我前站', '  我本站', '  我后站'].every(name => texts.includes(name))) failures.push(`${presetId}:neighbors`);
      if (presetId === '04A02' && (!texts.includes('内圈') || !texts.some(t => t.includes('  特殊终点')))) failures.push(`${presetId}:ring`);
    }
    return failures;
  });
  expect(result).toEqual([]);
});

test('every paper, continuous and LCD overdoor profile renders raw manual and unknown-station neighbors', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const { DEFAULT_STATE, PRESETS, getRouteStations } = await import('/src/data.ts');
    const { renderScreen } = await import('/src/renderer.ts');
    const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d')!;
    const nativeText = ctx.fillText.bind(ctx), nativeArc = ctx.arc.bind(ctx);
    let texts: string[] = [], trackLamps = 0;
    ctx.fillText = ((text: string, ...args: unknown[]) => { texts.push(text); (nativeText as any)(text, ...args); }) as typeof ctx.fillText;
    ctx.arc = ((x: number, y: number, radius: number, ...args: unknown[]) => { if (radius === 1.6) trackLamps++; (nativeArc as any)(x, y, radius, ...args); }) as typeof ctx.arc;
    const errors: string[] = [];
    const continuous = ['02A03', '02A04', '04A01', '10A01', '13A01'];
    for (const preset of PRESETS) for (const neighborMode of ['custom', 'auto'] as const) {
      texts = []; trackLamps = 0;
      const state = { ...DEFAULT_STATE, presetId: preset.id, neighborMode, previousStation: '  自定前站 ', previousStationEn: '  Previous Place ', nextStation: '  自定本站 ', nextStationEn: '  Current Place ', followingStation: '  自定后站 ', followingStationEn: '  Following Place ' };
      renderScreen(canvas, state, 0, 'overdoor');
      for (const name of [state.previousStation, state.previousStationEn, state.nextStation, state.nextStationEn, state.followingStation, state.followingStationEn]) if (!texts.includes(name)) errors.push(`${preset.id}/${neighborMode}:missing ${JSON.stringify(name)}`);
      if (continuous.includes(preset.id) && trackLamps) errors.push(`${preset.id}/${neighborMode}:full route lamp overlay`);
    }
    const normalPaper: string[] = [];
    for (const presetId of ['01A05', '06C02', '11A01', '13A02']) {
      texts = [];
      const route = getRouteStations({ ...DEFAULT_STATE, presetId });
      renderScreen(canvas, { ...DEFAULT_STATE, presetId, neighborMode: 'auto', nextStation: route[Math.floor(route.length / 2)].zh }, 0, 'overdoor');
      if (!texts.includes(route[0].zh[0]) || !texts.includes(route.at(-1)!.zh[0]) || !texts.some(t => t.includes('线路示意图'))) normalPaper.push(presetId);
    }
    return { errors, normalPaper, count: PRESETS.length };
  });
  expect(result.count).toBeGreaterThanOrEqual(56);
  expect(result.errors).toEqual([]);
  expect(result.normalPaper).toEqual([]);
});

test('static bilingual rows keep a readable lamp height while fitting long English across the window', async ({ page }) => {
  await page.goto('/');
  const englishHeight = await page.evaluate(async () => {
    const { DEFAULT_STATE } = await import('/src/data.ts');
    const { renderScreen } = await import('/src/renderer.ts');
    const canvas = document.createElement('canvas');
    renderScreen(canvas, { ...DEFAULT_STATE, presetId: '06C04', displayMode: 'bilingual-static', arrowPosition: 'hidden' }, 0, 'gangway');
    const ctx = canvas.getContext('2d')!, pixels = ctx.getImageData(0, 132, canvas.width, 71).data;
    const occupied: number[] = [];
    for (let y = 0; y < 71; y++) for (let x = 151; x < 1375; x++) {
      const index = (y * canvas.width + x) * 4;
      if (pixels[index] > 180 && pixels[index + 1] < 120 && pixels[index + 2] < 120) { occupied.push(y); break; }
    }
    return occupied.length ? Math.max(...occupied) - Math.min(...occupied) + 1 : 0;
  });
  expect(englishHeight).toBeGreaterThanOrEqual(40);
});
