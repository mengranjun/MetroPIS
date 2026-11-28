// 从 Canvas 的灯点与文字绘制中检查背靠背面板、老老八及因故停留。
import { test, expect } from '@playwright/test';

test('单屏滚动样式只在左监控位版本留出无遮挡的黑区', async ({page}) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const {DEFAULT_STATE} = await import('/src/data.ts');
    const {getAdaptiveVisualDuration, renderScreen} = await import('/src/renderer.ts');
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', {willReadFrequently:true})!;
    const state = {...DEFAULT_STATE, customMessage:'乘客们，本次列车因故将稍作停留。', arrowPosition:'none' as const};
    const retired = (style: 'dual' | 'single' | 'monitor') => {
      const scene = {...state, backToBackStyle:style};
      renderScreen(canvas, scene, 0, 'backToBack');
      const reds = (x: number, w: number) => {
        const pixels = ctx.getImageData(x, 105, w, 118).data;
        let count = 0;
        for (let i = 0; i < pixels.length; i += 4) if (pixels[i] >= 200 && pixels[i+1] < 105 && pixels[i+2] < 105) count++;
        return count;
      };
      return {left:reds(108, 150), right:reds(280, 760), width:canvas.width, height:canvas.height,
        duration:getAdaptiveVisualDuration({...scene, scrollStart:'blank'},'backToBack')};
    };
    return {single:retired('single'), monitor:retired('monitor'), dual:retired('dual')};
  });
  expect(result.single.left).toBeGreaterThan(100);
  expect(result.monitor.left).toBe(0);
  expect(result.monitor.right).toBeGreaterThan(100);
  expect(result.dual.duration).toBeGreaterThan(0);
  expect(result.monitor.duration).toBeLessThan(result.single.duration);
  expect(result.single).toMatchObject({width:1280, height:360});
  expect(result.monitor).toMatchObject({width:1280, height:360});
});

test('老老八可按语言筛选，停留通知优先于手动文案和静止设置', async ({page}) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const {DEFAULT_STATE, SERVICE_HOLD_MESSAGE, selectPreset} = await import('/src/data.ts');
    const {getAdaptiveVisualDuration, renderScreen} = await import('/src/renderer.ts');
    const canvas = document.createElement('canvas');
    const scene = {...selectPreset(DEFAULT_STATE, '01A01'), legacyAnnouncement:true, legacyEnglish:false,
      nextStation:'上海火车站', nextStationEn:'Shanghai Railway Station', terminal:'莘庄'};
    const record: string[] = [];
    const original = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function (text, x, y, maxWidth) {
      record.push(text);
      if (maxWidth === undefined) original.call(this, text, x, y);
      else original.call(this, text, x, y, maxWidth);
    };
    try {
      const first = (state: typeof scene, time: number, scope: 'gangway'|'backToBack', singlePass = false) => {
        record.length = 0;
        renderScreen(canvas, state, time, scope, {singlePass});
        return [...record];
      };
      const hold = {...scene, serviceHold:true, backToBackStyle:'dual' as const, displayMode:'bilingual-static' as const,
        customMessage:'手动覆盖', backToBackMessageZh:'背靠背覆盖'};
      const heldGangway = first(hold, 0, 'gangway');
      const heldBack = first(hold, 0, 'backToBack');
      const duration = getAdaptiveVisualDuration(scene, 'gangway');
      return {heldGangway, heldBack, holdNeedsScroll:getAdaptiveVisualDuration(hold,'backToBack') > 0,
        holdZh:SERVICE_HOLD_MESSAGE.chinese, holdEn:SERVICE_HOLD_MESSAGE.english,
        destination:first(scene, 0, 'gangway'), station:first(scene, 2.6, 'gangway'),
        afterFinished:first(scene, duration + .2, 'gangway', true),
        englishOnly:first({...scene, legacyEnglish:true, gangwayLanguage:'en'} as typeof scene, .5, 'gangway'),
      };
    } finally {
      CanvasRenderingContext2D.prototype.fillText = original;
    }
  });
  expect(result.destination).toContain('本次列车开往莘庄站');
  expect(result.station).toContain('前方站  上海火车站');
  expect(result.afterFinished).not.toContain('本次列车开往莘庄站');
  expect(result.englishOnly.some(text => text.includes('Next station'))).toBe(true);
  expect(result.englishOnly).not.toContain('本次列车开往莘庄站');
  expect(result.holdNeedsScroll).toBe(true);
  expect(result.heldBack).toEqual(expect.arrayContaining([result.holdZh, result.holdEn]));
  expect(result.heldGangway).toContain(result.holdZh);
  expect(result.heldBack).not.toContain('背靠背覆盖');
});
