// 在实际画布上验证双行对齐、每块屏的速度和段间暂停。
import { expect, test, type Page } from '@playwright/test';
import type { ScreenScope, StudioState } from '../src/model';

interface LedCase {
  presetId: string;
  scope: 'gangway' | 'backToBack';
  split: number;
  patch?: Partial<StudioState>;
}

test('adaptive rendering ends one full pass and respects scope and blank entry', async ({ page }) => {
  await page.goto('/');
  const results = await page.evaluate(async () => {
    const { DEFAULT_STATE } = await import('/src/data.ts');
    const { getAdaptiveVisualDuration, renderScreen } = await import('/src/renderer.ts');
    const state = {
      ...DEFAULT_STATE, presetId: '06C02', customMessage: 'MMMMMM', gap: 0,
      arrowPosition: 'none', speed: 100, backToBackSpeed: 25,
    } as const;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently:true })!;
    const duration = getAdaptiveVisualDuration(state, 'gangway');
    const visible = (time: number, singlePass: boolean) => {
      renderScreen(canvas, state, time, 'gangway', { singlePass });
      const pixels = ctx.getImageData(57, 34, 1326, 110).data;
      return pixels.some((r, i) => i % 4 === 0 && r >= 215 && pixels[i + 1] > 140 && pixels[i + 2] < 80);
    };
    return {
      flashes: [visible(duration - .2, true), visible(duration + .2, true), visible(duration + .2, false)],
      duration,
      blankDuration: getAdaptiveVisualDuration({ ...state, scrollStart: 'blank' }, 'gangway'),
      backDuration: getAdaptiveVisualDuration(state, 'backToBack'),
      disabledBack: getAdaptiveVisualDuration({ ...state, backToBackEnabled: false }, 'backToBack'),
      tv: getAdaptiveVisualDuration(state, 'tv'),
      all: getAdaptiveVisualDuration(state, 'all'),
      staticGangway: getAdaptiveVisualDuration({ ...state, displayMode: 'bilingual-static' }, 'gangway'),
      overdoor: getAdaptiveVisualDuration(state, 'overdoor'),
    };
  });
  const pitch = 110 / 16;
  expect(results.blankDuration - results.duration).toBeCloseTo(Math.floor(1326 / pitch) * pitch / 100);
  expect(results.flashes).toEqual([true, false, true]);
  expect(results.all).toBe(Math.max(results.duration, results.backDuration, results.tv));
  expect(results.tv).toBeGreaterThan(0);
  expect([results.disabledBack, results.staticGangway, results.overdoor]).toEqual([0, 0, 0]);
});

test('文字起点按各屏滚动区计算，首帧与自适应时长一致', async ({page}) => {
  await page.goto('/');
  const frames = await page.evaluate(async () => {
    const {DEFAULT_STATE} = await import('/src/data.ts');
    const {renderScreen, getAdaptiveVisualDuration} = await import('/src/renderer.ts');
    const canvas = document.createElement('canvas');
    canvas.getContext('2d', {willReadFrequently:true});
    const scene = {...DEFAULT_STATE, presetId:'06C02', customMessage:'测试文字',
      arrowPosition:'both' as const, gangwayWidth:960, backToBackWidth:820, speed:200, tvSpeed:350, backToBackSpeed:175};
    return (['gangway','backToBack','tv'] as const).map(scope => {
      const sample = (percent: number, time = 0) => {
        const state = {...scene, scrollStartPercent:percent};
        renderScreen(canvas, state, time, scope);
        return {image:canvas.toDataURL(), duration:getAdaptiveVisualDuration(state,scope)};
      };
      const left = sample(0), middle = sample(50), right = sample(100);
      const elapsed = middle.duration - left.duration;
      return {elapsed, remaining:right.duration - middle.duration, moved:left.image !== middle.image,
        aligned:sample(50,elapsed).image === left.image};
    });
  });
  for (const frame of frames) {
    expect(frame.elapsed).toBeGreaterThan(0);
    expect(frame.elapsed).toBeCloseTo(frame.remaining);
    expect(frame.moved && frame.aligned).toBe(true);
  }
  expect(frames[0].elapsed).toBeCloseTo((Math.floor((960 - 114) / (110 / 16)) - 26) * (110 / 16) / 400);
  expect(frames[2].elapsed).toBeCloseTo(649 / 700);
});

test('modern dark-glass renderers do not draw a bright bottom stripe', async ({ page }) => {
  await page.goto('/');
  const brightest = await page.evaluate(async () => {
    const { DEFAULT_STATE } = await import('/src/data.ts');
    const { renderScreen } = await import('/src/renderer.ts');
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently:true })!;
    return ['18A02', '06C04', '09A03', '22-TEMP-18A02'].map(presetId => {
      renderScreen(canvas, { ...DEFAULT_STATE, presetId }, 0, 'gangway', { singlePass:true });
      return Math.max(...ctx.getImageData(30, canvas.height - 8, canvas.width - 60, 1).data.filter((_, index) => index % 4 !== 3));
    });
  });
  for (const channel of brightest) expect(channel).toBeLessThan(40);
});

async function sampleLed(page: Page, cases: LedCase[], times: number[]) {
  return page.evaluate(async ({ cases, times }) => {
    const { DEFAULT_STATE } = await import('/src/data.ts');
    const { renderScreen } = await import('/src/renderer.ts');
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    return cases.map(({ presetId, scope, split, patch }) => {
      const state = {
        ...DEFAULT_STATE, presetId, speed: 800, backToBackSpeed: 800, gap: 0, arrowPosition: 'hidden',
        terminalArrivalMode: 'on', terminalNextZh: '田田田田田', terminalNextEn: 'M'.repeat(250),
        transferMode: 'off', ...patch,
      } as StudioState;
      return times.map(time => {
        renderScreen(canvas, state, time, scope);
        const { width } = canvas;
        const data = ctx.getImageData(0, 0, width, canvas.height).data;
        const columns: [Set<number>, Set<number>] = [new Set(), new Set()];
        for (let y = 20; y < canvas.height - 20; y++) {
          for (let x = 130; x < width; x++) {
            const i = (y * width + x) * 4;
            if (data[i] >= 215 && data[i + 1] <= 220 && data[i] - data[i + 2] >= 100) {
              columns[y < split ? 0 : 1].add(x);
            }
          }
        }
        return columns.map(row => [...row].sort((a, b) => a - b));
      });
    });
  }, { cases, times });
}

test('06C04 shows both languages at the start and keeps the shorter line clear while English continues', async ({ page }) => {
  await page.goto('/');
  const [frames] = await sampleLed(page, [{ presetId: '06C04', scope: 'gangway', split: 132 }], [0, 1.5, 2, 2.5, 3]);
  expect(frames.map(rows => rows.map(row => row.length > 0))).toEqual([
    [true, true], [false, true], [false, true], [false, true], [false, true],
  ]);
});

test('bilingual scrolling keeps the shorter line clear across other LED profiles and back-to-back', async ({ page }) => {
  await page.goto('/');
  const cases: LedCase[] = [
    { presetId: '06C02', scope: 'gangway', split: 131 },
    { presetId: '01A06', scope: 'gangway', split: 132 },
    { presetId: '09A02', scope: 'gangway', split: 140 },
    { presetId: '09A03', scope: 'gangway', split: 132 },
    { presetId: '09A04', scope: 'gangway', split: 132 },
    { presetId: '06C04', scope: 'backToBack', split: 163 },
  ];
  const frames = await sampleLed(page, cases.map(testCase => ({ ...testCase, patch: { displayMode: 'bilingual-scroll' } })), [0, 1.5, 2, 2.5, 3]);
  frames.forEach((caseFrames, index) => {
    expect(caseFrames.map(rows => rows.map(row => row.length > 0)), cases[index].presetId).toEqual([
      [true, true], [false, true], [false, true], [false, true], [false, true],
    ]);
  });
});

test('blank start brings in scrolling rows immediately and leaves static rows in place', async ({ page }) => {
  await page.goto('/');
  const blankPatch = { scrollStart: 'blank' } as const;
  const cases: LedCase[] = [
    { presetId: '06C04', scope: 'gangway', split: 132, patch: blankPatch },
    { presetId: '06C04', scope: 'backToBack', split: 163, patch: blankPatch },
    { presetId: '06C02', scope: 'gangway', split: 200, patch: blankPatch },
    { presetId: '06C02', scope: 'gangway', split: 200, patch: { ...blankPatch, singleLineSequence: 'follow' } },
    { presetId: '06C04', scope: 'gangway', split: 132, patch: { ...blankPatch, displayMode: 'zh-static-en-scroll' } },
    { presetId: '06C04', scope: 'gangway', split: 132, patch: { ...blankPatch, displayMode: 'bilingual-static' } },
    { presetId: '09A02', scope: 'gangway', split: 140, patch: { ...blankPatch, phase: 'arriving', terminalArrivalMode: 'off' } },
  ];
  const frames = await sampleLed(page, cases, [0, .1, .3]);
  expect(frames.map(caseFrames => caseFrames.map(rows => rows.map(row => row.length > 0)))).toEqual([
    [[false, false], [true, true], [true, true]],
    [[false, false], [true, true], [true, true]],
    [[false, false], [true, false], [true, false]],
    [[false, false], [true, false], [true, false]],
    [[true, false], [true, true], [true, true]],
    [[true, true], [true, true], [true, true]],
    [[true, false], [true, true], [true, true]],
  ]);
  for (const [index, englishFixed] of [[4, false], [5, true], [6, false]] as const) {
    expect(frames[index][0][0]).toEqual(frames[index][2][0]);
    if (englishFixed) expect(frames[index][0][1]).toEqual(frames[index][2][1]);
  }
});

test('09A03 and 09A04 preserve the English terminal anchor on immediate entry and repeat', async ({ page }) => {
  await page.goto('/');
  const samples = await page.evaluate(async () => {
    const { DEFAULT_STATE, buildMessageParts } = await import('/src/data.ts');
    const { renderScreen } = await import('/src/renderer.ts');
    const canvas = document.createElement('canvas');
    const native = CanvasRenderingContext2D.prototype.fillText;
    return ['09A03', '09A04'].map(presetId => {
      const state = {
        ...DEFAULT_STATE, presetId, phase: 'next', speed: 650, gap: 0, scrollStart: 'blank',
        terminal: '曹路', nextStation: '肇嘉浜路', nextStationEn: 'M'.repeat(120),
        terminalArrivalMode: 'off', transferMode: 'off', arrowPosition: 'hidden',
      } as const;
      const messages = buildMessageParts(state);
      let positions: Record<string, number> = {};
      let anchor = 0, englishWidth = 0, columns = 0;
      CanvasRenderingContext2D.prototype.fillText = function(text, x, y, width) {
        if (text === messages.chinese) {
          positions.chinese = x;
          anchor = this.measureText('本次列车终点站曹').width;
        }
        if (text === messages.english) {
          positions.english = x;
          englishWidth = this.measureText(text).width;
          columns = this.canvas.width;
        }
        if (width === undefined) native.call(this, text, x, y);
        else native.call(this, text, x, y, width);
      };
      try {
        renderScreen(canvas, { ...state, scrollStart: 'text' }, 0, 'gangway');
        const pitch = 168 / 40;
        const cycle = (englishWidth + anchor + columns - 2 * 14) * pitch / state.speed;
        const bothVisible = anchor * pitch / state.speed + .2;
        const frames = [0, .05, .15, bothVisible, bothVisible + .1, cycle + .05, cycle + bothVisible].map(time => {
          positions = {};
          renderScreen(canvas, state, time, 'gangway');
          return positions;
        });
        return { frames, anchor, cellsPerTenth: state.speed * .1 / pitch };
      } finally {
        CanvasRenderingContext2D.prototype.fillText = native;
      }
    });
  });
  for (const { frames, anchor, cellsPerTenth } of samples) {
    expect(frames[0]).toEqual({});
    expect(Object.keys(frames[1])).toEqual(['chinese']);
    expect(Object.keys(frames[2])).toEqual(['chinese']);
    expect(frames[3].english - frames[3].chinese).toBe(Math.round(anchor));
    expect(frames[4].english - frames[4].chinese).toBe(Math.round(anchor));
    const traveled = frames[3].english - frames[4].english;
    expect(Number.isInteger(traveled)).toBe(true);
    expect(Math.abs(traveled - cellsPerTenth)).toBeLessThan(1);
    expect(frames[5]).toEqual(frames[1]);
    expect(frames[6].chinese).toBeCloseTo(frames[3].chinese);
    expect(frames[6].english).toBeCloseTo(frames[3].english);
  }
});

test('TV ticker enters from just outside the screen immediately at the start and next cycle', async ({ page }) => {
  await page.goto('/');
  const visible = await page.evaluate(async () => {
    const { DEFAULT_STATE } = await import('/src/data.ts');
    const { renderScreen } = await import('/src/renderer.ts');
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    let tickerWidth = 0;
    const drawText = ctx.fillText.bind(ctx);
    ctx.fillText = (text, x, y, maxWidth) => {
      if (y === 500) tickerWidth = ctx.measureText(text).width;
      if (maxWidth === undefined) drawText(text, x, y);
      else drawText(text, x, y, maxWidth);
    };
    const state = { ...DEFAULT_STATE, tvSpeed: 400 };
    renderScreen(canvas, state, 0, 'tv');
    const cycle = (649 + tickerWidth) / state.tvSpeed;
    return [0, .1, .3, cycle, cycle + .1, cycle + .3].map(time => {
      renderScreen(canvas, { ...state, scrollStart: 'blank' }, time, 'tv');
      const pixels = ctx.getImageData(22, 477, 635, 44).data;
      return pixels.some((value, i) => i % 4 === 0 && value < 90);
    });
  });
  expect(visible).toEqual([false, true, true, false, true, true]);
});

test('each scrolling speed affects only its own screen and old projects use the shared value', async ({ page }) => {
  await page.goto('/');
  const results = await page.evaluate(async (scopes: ScreenScope[]) => {
    const { DEFAULT_STATE } = await import('/src/data.ts');
    const { renderScreen } = await import('/src/renderer.ts');
    const canvas = document.createElement('canvas');
    // 连续读取画布时，Chrome 切换渲染后端会使相同的线路图也产生不同像素。
    canvas.getContext('2d', { willReadFrequently: true });
    const state = { ...DEFAULT_STATE, presetId: '06C04', speed: 500 };
    delete state.tvSpeed;
    delete state.backToBackSpeed;
    const frame = (scope: ScreenScope, patch: Partial<StudioState>) => {
      renderScreen(canvas, { ...state, ...patch }, .18, scope);
      return canvas.toDataURL();
    };
    return scopes.map(scope => {
      const original = frame(scope, {});
      return [
        frame(scope, { speed: 180, tvSpeed: 500, backToBackSpeed: 500 }) !== original,
        frame(scope, { tvSpeed: 180 }) !== original,
        frame(scope, { backToBackSpeed: 180 }) !== original,
        frame(scope, { speed: 180 }) !== original,
      ];
    });
  }, ['gangway', 'tv', 'backToBack', 'overdoor']);
  expect(results).toEqual([
    [true, false, false, true],
    [false, true, false, true],
    [false, false, true, true],
    [false, false, false, false],
  ]);
});

test('the renderer holds per-segment pauses on a single row and between shared dual-row cycles', async ({ page }) => {
  await page.goto('/');
  const visible = await page.evaluate(async () => {
    const { DEFAULT_STATE } = await import('/src/data.ts');
    const { renderScreen } = await import('/src/renderer.ts');
    const canvas = document.createElement('canvas');
    const native = CanvasRenderingContext2D.prototype.fillText;
    const chinese = '田田田田田';
    const english = 'MMMMMMMMMMMMMMMMMMMM';
    let rows = new Map<string, number>();
    CanvasRenderingContext2D.prototype.fillText = function (text, x, y, maxWidth) {
      if (text === chinese || text === english) rows.set(text, this.measureText(text).width);
      if (maxWidth === undefined) native.call(this, text, x, y);
      else native.call(this, text, x, y, maxWidth);
    };
    try {
      const state = {
        ...DEFAULT_STATE, presetId: '06C02', terminalArrivalMode: 'on',
        terminalNextZh: chinese, terminalNextEn: english, transferMode: 'off',
        arrowPosition: 'hidden', singleLineSequence: 'follow', gap: 0,
        speed: 400, backToBackSpeed: 200, marqueePauseSeconds: 1.5,
      } as const;
      const frame = (scope: 'gangway' | 'backToBack', time: number, enabled = true) => {
        rows = new Map();
        renderScreen(canvas, { ...state, marqueePauseSeconds: enabled ? state.marqueePauseSeconds : 0 }, time, scope);
        return rows;
      };

      const single = frame('gangway', 0);
      const singleEnd = single.get(chinese)! * 110 / 16 / state.speed;
      const dual = frame('backToBack', 0);
      const dualWidth = Math.max(dual.get(chinese)!, dual.get(english)!);
      const dualEnd = dualWidth * 175 / 40 / state.backToBackSpeed;
      return {
        singleOff: [...frame('gangway', 0, false).keys()],
        singleOn: [...single.keys()],
        singleBlank: [...frame('gangway', singleEnd + 1.4).keys()],
        singleAfter: [...frame('gangway', singleEnd + 1.6).keys()],
        dualOn: [...dual.keys()],
        dualBlank: [...frame('backToBack', dualEnd + 1.4).keys()],
        dualAfter: [...frame('backToBack', dualEnd + 1.6).keys()],
        chinese, english,
      };
    } finally {
      CanvasRenderingContext2D.prototype.fillText = native;
    }
  });
  expect(visible.singleOff).toEqual([visible.chinese, visible.english]);
  expect(visible.singleOn).toEqual([visible.chinese]);
  expect(visible.singleBlank).toEqual([]);
  expect(visible.singleAfter).toEqual([visible.english]);
  expect(visible.dualOn).toEqual([visible.chinese, visible.english]);
  expect(visible.dualBlank).toEqual([]);
  expect(visible.dualAfter).toEqual([visible.chinese, visible.english]);
});
