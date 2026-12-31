// 校验老老八车型词句、站内外换乘、语言筛选与单次播放时序。
import { describe, expect, it } from 'vitest';
import { DEFAULT_STATE, selectPreset } from '../src/data';
import { buildLegacyLedSequence, getLegacyLedPlacement, layoutLegacyLedSequence, type LegacyLedStage } from '../src/led-sequence';

describe('老老八 LED 报站', () => {
  const station = {nextStation:'上海火车站', nextStationEn:'Shanghai Railway Station'};
  it.each(['01A01', '01A02'])('uses the original destination and next station format for %s', presetId => {
    const scene = {...selectPreset(DEFAULT_STATE, presetId), ...station, terminal:'莘庄'};
    const sequence = buildLegacyLedSequence(scene, {chinese:'', english:'Next station.'}, 'gangway');
    expect(sequence.slice(0, 2)).toEqual([
      {kind:'terminal', text:'本次列车开往莘庄站'}, {kind:'next', text:'前方站  上海火车站'},
    ]);
    expect(sequence.at(-1)).toEqual({kind:'english', text:'Next station.'});
  });

  it.each([
    ['01A01', '本次列车开往   上海火车站', '前方站 上海火车站'],
    ['03A02', '本次列车终点站   上海火车站', '下一站： 上海火车站'],
  ])('preserves the two independently edited label gaps on %s', (presetId, destination, next) => {
    const scene = {
      ...selectPreset(DEFAULT_STATE, presetId), ...station, terminal:'上海火车站',
      legacyTerminalGap:3, legacyNextGap:1,
    };
    const message = {chinese:'', english:''};
    expect(buildLegacyLedSequence(scene, message, 'backToBack').slice(0, 2)).toEqual([
      {kind:'terminal', text:destination}, {kind:'next', text:next},
    ]);
    expect(buildLegacyLedSequence({...scene, legacyNextGap:0}, message, 'gangway')[1].text)
      .toBe(next.replace(' ', ''));
  });

  it('separates paid-area and exit transfers, and offers independent language selection on the gangway', () => {
    const scene = {...selectPreset(DEFAULT_STATE, '03A02'), ...station, terminal:'上海南站'};
    const english = 'Next station: Shanghai Railway Station.';
    const message = {chinese:'上海火车站到了。请注意站台间隙。', english};
    const sequence = buildLegacyLedSequence(scene, message, 'gangway');
    expect(sequence.slice(0, 3)).toEqual([
      {kind:'terminal', text:'本次列车终点站上海南站'}, {kind:'next', text:'下一站：上海火车站'},
      {kind:'transfer', text:'可换乘 4号线'},
    ]);
    expect(sequence[3].kind).toBe('exit');
    expect(sequence[3].text).toContain('一票换乘1号线');
    expect(buildLegacyLedSequence({...scene, gangwayLanguage:'en'}, message, 'gangway')).toEqual([{kind:'english', text:english}]);
    expect(buildLegacyLedSequence({...scene, gangwayLanguage:'en', legacyEnglish:false}, message, 'gangway'))
      .toEqual([{kind:'english', text:english}]);
    expect(buildLegacyLedSequence({...scene, gangwayLanguage:'zh'}, message, 'gangway')).toEqual(sequence.slice(0, -1));
    expect(buildLegacyLedSequence({...scene, gangwayLanguage:'zh'}, message, 'backToBack')).toEqual(sequence);
    expect(buildLegacyLedSequence({...scene, legacyEnglish:false}, message, 'backToBack')).toEqual(sequence.slice(0, -1));
    expect(buildLegacyLedSequence({...scene, phase:'arriving'}, message, 'gangway')[0]).toEqual({kind:'arrival', text:message.chinese});
  });

  it('holds short Chinese stages and moves long Chinese names and the English stage at the chosen speed', () => {
    const stages: LegacyLedStage[] = [
      {kind:'terminal', text:'终点站'}, {kind:'next', text:'这是一个较长的下一站名字'}, {kind:'english', text:'Next station.'},
    ];
    const viewport = 100;
    const speed = 50;
    const widths: Record<string,number> = {'终点站':40, '这是一个较长的下一站名字':140, 'Next station.':60};
    const layout = layoutLegacyLedSequence(stages, stage => widths[stage.text], viewport, speed, viewport, .5);
    expect(layout.duration).toBeCloseTo(11.5);
    expect(getLegacyLedPlacement(layout, 0, viewport)?.x).toBe(30);
    expect(getLegacyLedPlacement(layout, 1.1, viewport)?.x).toBe(30);
    expect(getLegacyLedPlacement(layout, 2.4, viewport)?.x).toBe(30);
    expect(getLegacyLedPlacement(layout, 2.7, viewport)).toBeUndefined();
    expect(getLegacyLedPlacement(layout, 3.5, viewport)?.x).toBe(75);
    expect(getLegacyLedPlacement(layout, 8.8, viewport)?.x).toBeCloseTo(75);
    expect(getLegacyLedPlacement(layout, layout.repeat + 1.1, viewport)?.text).toBe('终点站');
    expect(getLegacyLedPlacement(layout, layout.repeat + 1.1, viewport, true)).toBeUndefined();
  });

  it('keeps the other stages automatic when only one duration is set', () => {
    const scene = {
      ...selectPreset(DEFAULT_STATE, '02A05'),
      nextStation:'龙阳路', nextStationEn:'Longyang Road',
    };
    const stages = buildLegacyLedSequence(scene, {chinese:'', english:'Next station.'}, 'gangway');
    const layout = layoutLegacyLedSequence(stages, () => 60, 100, 50, 0, 0, {maglev:1.2});
    const maglev = layout.timeline.find(stage => stage.kind === 'maglev')!;
    const english = layout.timeline.find(stage => stage.kind === 'english')!;
    expect(maglev.text).toBe('可转乘磁浮线');
    expect(maglev.end - maglev.start).toBeCloseTo(1.2);
    expect(english.end - english.start).toBeCloseTo(3.2);
    expect(layout.timeline[0].end).toBe(2.5);
  });

  it('uses each explicit duration for its own hold or full traversal without cutting the text', () => {
    const durations = {terminal:3, next:2, arrival:4, transfer:1, maglev:5, exit:6, english:8} as const;
    const stages = Object.keys(durations).map(kind => ({kind, text:kind})) as LegacyLedStage[];
    const viewport = 100;
    const layout = layoutLegacyLedSequence(stages, stage => stage.kind === 'exit' ? 140 : 60, viewport, 60, viewport, .5, durations);
    for (const stage of layout.timeline) {
      expect(stage.end - stage.start).toBeCloseTo(durations[stage.kind]);
      const halfway = (stage.start + stage.end) / 2;
      expect(getLegacyLedPlacement(layout, halfway, viewport)?.x).toBe((viewport - stage.width) / 2);
      if (!stage.scroll) continue;
      expect(getLegacyLedPlacement(layout, stage.start, viewport)?.x).toBe(viewport);
      expect(getLegacyLedPlacement(layout, stage.end - .001, viewport)?.x).toBeCloseTo(-stage.width, 1);
    }
    expect(layout.duration).toBeCloseTo(32);
    expect(layout.repeat).toBeCloseTo(32.5);
  });

  it('starts a moving first stage immediately, honoring its offset and any custom duration', () => {
    const stages: LegacyLedStage[] = [{kind:'english', text:'Next station.'}];
    const layout = layoutLegacyLedSequence(stages, () => 60, 100, 50, 50, 0);
    expect(getLegacyLedPlacement(layout, 0, 100)?.x).toBe(50);
    expect(getLegacyLedPlacement(layout, .2, 100)?.x).toBe(40);
    expect(layout.duration).toBeCloseTo(2.2);
    const blank = layoutLegacyLedSequence(stages, () => 60, 100, 50, 100, 0, {english:4});
    expect(getLegacyLedPlacement(blank, .5, 100)?.x).toBe(80);
    expect(getLegacyLedPlacement(blank, 4.5, 100)?.x).toBe(80);
  });
});
