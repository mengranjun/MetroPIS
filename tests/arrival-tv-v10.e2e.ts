/** 检查各车型的电视站名标题随播放阶段变化，并保留自定义标题。 */
import { expect, test } from '@playwright/test';

test('all 57 presets render phase-correct TV headings at intermediate and terminal stations', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const { DEFAULT_STATE, PRESETS } = await import('/src/data.ts');
    const { renderScreen } = await import('/src/renderer.ts');
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d')!;
    const original = ctx.fillText.bind(ctx);
    let headings: string[] = [];
    ctx.fillText = (text, x, y, maxWidth) => {
      if (x === 807.5 && (y === 62 || y === 91)) headings.push(text);
      if (maxWidth === undefined) original(text, x, y);
      else original(text, x, y, maxWidth);
    };
    const failures: Array<{ presetId: string; phase: string; terminal: boolean; actual: string[] }> = [];
    for (const { id: presetId } of PRESETS) for (const phase of ['next', 'arriving'] as const) for (const terminal of [false, true]) {
      headings = [];
      renderScreen(canvas, { ...DEFAULT_STATE, presetId, phase, nextStation: terminal ? '测试终点站' : '测试中间站', terminal: '测试终点站' }, 0, 'tv');
      const expected = phase === 'arriving' ? ['当前站', 'Current Station'] : ['下一站', 'Next station'];
      if (JSON.stringify(headings) !== JSON.stringify(expected)) failures.push({ presetId, phase, terminal, actual: [...headings] });
    }
    return { presetCount: PRESETS.length, failures };
  });
  expect(result.presetCount).toBe(57);
  expect(result.failures).toEqual([]);
});

test('TV headings preserve custom and blank fields and recognize old default English casing', async ({ page }) => {
  await page.goto('/');
  const failures = await page.evaluate(async () => {
    const { DEFAULT_STATE, PRESETS } = await import('/src/data.ts');
    const { renderScreen } = await import('/src/renderer.ts');
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d')!;
    const original = ctx.fillText.bind(ctx);
    let headings: string[] = [];
    ctx.fillText = (text, x, y, maxWidth) => {
      if (x === 807.5 && (y === 62 || y === 91)) headings.push(text);
      if (maxWidth === undefined) original(text, x, y);
      else original(text, x, y, maxWidth);
    };
    const failures: string[] = [];
    const cases = [
      { stationLabel: undefined, stationLabelEn: undefined, want: ['当前站', 'Current Station'] },
      { stationLabel: '下一站', stationLabelEn: 'Next Station', want: ['当前站', 'Current Station'] },
      { stationLabel: '下一站', stationLabelEn: 'NEXT STATION', want: ['当前站', 'Current Station'] },
      { stationLabel: '下一站', stationLabelEn: 'nExT sTaTiOn', want: ['当前站', 'Current Station'] },
      { stationLabel: '  手写标题  ', stationLabelEn: '  My Heading  ', want: ['  手写标题  ', '  My Heading  '] },
      { stationLabel: '到站', stationLabelEn: 'Now at', want: ['到站', 'Now at'] },
      { stationLabel: '', stationLabelEn: '', want: ['', ''] },
      { stationLabel: '下一站 ', stationLabelEn: 'Next station ', want: ['下一站 ', 'Next station '] },
    ];
    for (const { id: presetId } of PRESETS) for (const item of cases) {
      headings = [];
      renderScreen(canvas, { ...DEFAULT_STATE, presetId, phase: 'arriving', stationLabel: item.stationLabel, stationLabelEn: item.stationLabelEn }, 0, 'tv');
      if (JSON.stringify(headings) !== JSON.stringify(item.want)) failures.push(`${presetId}: ${JSON.stringify(item)} => ${JSON.stringify(headings)}`);
    }
    return failures;
  });
  expect(failures).toEqual([]);
});
