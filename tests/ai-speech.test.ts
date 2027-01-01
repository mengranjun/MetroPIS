import { describe, expect, test } from 'vitest';
import { getAiSpeechTexts } from '../src/ai-speech';
import { buildMessageParts, DEFAULT_STATE, getSpeechTransferParts, parseProject, selectPreset, SERVICE_HOLD_MESSAGE } from '../src/data';
import type { StudioState } from '../src/model';
import { createProjectPackage, readProjectPackage } from '../src/project-package';

const ordinary = { ...DEFAULT_STATE, terminalArrivalMode: 'off' } satisfies StudioState;

describe('AI 播报文案', () => {
  test('跟随普通报站模板和站名，不读屏幕的完整滚动文案覆盖', () => {
    const overridden = {
      ...ordinary,
      customMessage: '请阅读屏幕。\nPlease read the screen.',
      ordinaryTemplates: { [ordinary.presetId]: { nextZh: '乘客提示：{station}', nextEn: 'Reminder for {stationEn}.' } },
    };
    const defaults = getAiSpeechTexts(ordinary);
    expect(defaults['zh-CN']).toContain('世纪大道');
    expect(defaults['en-US']).toContain('Century Avenue');
    const expected = {
      'zh-CN': '乘客提示：世纪大道可换乘2号线，4号线，9号线。',
      'en-US': 'Reminder for Century Avenue. You can transfer to Line 2, Line 4 and Line 9.',
    };
    expect(getAiSpeechTexts(overridden)).toEqual(expected);
    expect(getAiSpeechTexts({ ...overridden, customMessage: '' })).toEqual(expected);
    expect(buildMessageParts(overridden).chinese).toBe(overridden.customMessage);
  });

  test('普通模板、AI 模板和单场景全文按语种和阶段逐项覆盖，清空不回填', () => {
    const state = {
      ...ordinary, transferMode: 'off' as const,
      ordinaryTemplates: { [ordinary.presetId]: { nextZh: '普通预告', nextEn: 'Next', arrivalZh: '普通到站', arrivalEn: 'Arrived' } },
      aiSpeechTemplates: { [ordinary.presetId]: { nextZh: '语音预告', arrivalEn: '' } },
      aiSpeechText: { nextEn: '', arrivalZh: '单独到站' },
    };
    expect(getAiSpeechTexts(state)).toEqual({ 'zh-CN': '语音预告', 'en-US': '' });
    expect(getAiSpeechTexts({ ...state, phase: 'arriving' })).toEqual({ 'zh-CN': '单独到站', 'en-US': '' });
    expect(getAiSpeechTexts({ ...state, aiSpeechText: undefined })['en-US']).toBe('Next');
    expect(getAiSpeechTexts({ ...state, aiSpeechTemplates: undefined })['zh-CN']).toBe('普通预告');
    expect(buildMessageParts(state)).toEqual({ chinese: '普通预告', english: 'Next' });
  });

  test('按运营车型和阶段选择 AI 模板，并沿用换乘插入规则', () => {
    const state = {
      ...selectPreset(ordinary, '18A02'),
      nextStation: '昌邑路',
      nextStationEn: 'Changyi Road',
      displayPresetId: ordinary.presetId,
      aiSpeechTemplates: {
        '18A02': {
          nextZh: '请注意。下一站{station}。开{door}边门。',
          nextEn: 'Welcome to {stationEn}. {transferEn} Exit {doorEn}.',
          arrivalZh: '已到{station}。',
          arrivalEn: '',
        },
      },
    };
    expect(getAiSpeechTexts(state)).toEqual({
      'zh-CN': '请注意。下一站昌邑路。可换乘14号线。开右边门。',
      'en-US': 'Welcome to Changyi Road. You can transfer to Line 14. Exit right.',
    });
    expect(getAiSpeechTexts({ ...state, phase: 'arriving' })).toEqual({ 'zh-CN': '已到昌邑路。可换乘14号线。', 'en-US': '' });
    expect(buildMessageParts(state).chinese).not.toContain('请注意。');
  });

  test('完整 AI 文案保留原文并覆盖同阶段模板，空栏跳过对应语种', () => {
    const state = {
      ...ordinary,
      aiSpeechText: { nextZh: '广播原文 {station}', nextEn: '  ' },
      aiSpeechTemplates: { [ordinary.presetId]: { nextZh: '模板 {station}', arrivalEn: 'Arrived at {stationEn}.' } },
    };
    expect(getAiSpeechTexts(state)).toEqual({ 'zh-CN': '广播原文 {station}', 'en-US': '' });
    expect(getAiSpeechTexts({ ...state, phase: 'arriving' })['en-US'])
      .toBe('Arrived at Century Avenue. You can transfer to Line 2, Line 4 and Line 9.');
  });

  test('保留内置终点与停留播报，并准许完整 AI 文案覆盖其中一种语言', () => {
    const terminal = {
      ...ordinary,
      phase: 'arriving' as const,
      terminalArrivalMode: 'on' as const,
      terminalArrivalZh: '屏幕终点。',
      aiSpeechTemplates: { [ordinary.presetId]: { arrivalZh: '语音普通到站。' } },
    };
    expect(getAiSpeechTexts(terminal)['zh-CN']).toContain('请全体乘客下车。');
    expect(buildMessageParts(terminal).chinese).toBe('屏幕终点。');
    expect(getAiSpeechTexts({ ...terminal, serviceHold: true, aiSpeechText: { arrivalZh: '暂缓发车。' } }))
      .toEqual({ 'zh-CN': '暂缓发车。', 'en-US': SERVICE_HOLD_MESSAGE.english });
  });
});

describe('AI 换乘报站', () => {
  test.each(['next', 'arriving'] as const)('%s 按本站换乘生成，终点站也能换乘', phase => {
    const state = { ...DEFAULT_STATE, phase, nextStation: '港城路', nextStationEn: 'Gangcheng Road' };
    const text = getAiSpeechTexts(state);
    expect(text['zh-CN']).toContain('终点站港城路');
    expect(text['en-US']).toContain('terminal station');
    expect(text['zh-CN'].match(/可换乘10号线/g)).toHaveLength(1);
    expect(text['en-US'].match(/You can transfer to Line 10/g)).toHaveLength(1);
    if (phase === 'arriving') expect(buildMessageParts(state).chinese).not.toContain('换乘');
  });

  test('到站 AI 模板可决定换乘提示的位置，单场景原文覆盖不会被追加换乘', () => {
    const scene = { ...ordinary, phase: 'arriving' as const, aiSpeechTemplates: {
      [ordinary.presetId]: { arrivalZh: '{transfer}到达{station}。', arrivalEn: '{transferEn} Arriving at {stationEn}.' },
    } };
    expect(getAiSpeechTexts(scene)).toEqual({
      'zh-CN': '可换乘2号线，4号线，9号线。到达世纪大道。',
      'en-US': 'You can transfer to Line 2, Line 4 and Line 9. Arriving at Century Avenue.',
    });
    expect(getAiSpeechTexts({ ...scene, aiSpeechText: { arrivalZh: '原样朗读', arrivalEn: '' } }))
      .toEqual({ 'zh-CN': '原样朗读', 'en-US': '' });
  });

  test('纯 AI 和录音共用运营线路的换乘数据，区分站内、磁浮及出站换乘', () => {
    const scene = { ...ordinary, phase: 'arriving' as const, displayPresetId: '06C02' };
    const longyang = getSpeechTransferParts({ ...scene, presetId: '16A01', nextStation: '龙阳路' });
    expect(longyang.afterPrefix).toEqual({ chinese: '2号线，7号线，18号线，磁浮线', english: 'Line 2, Line 7, Line 18 and the Maglev' });
    const railway = getSpeechTransferParts({ ...scene, presetId: '03A02', nextStation: '上海火车站' });
    expect(railway.afterPrefix.chinese).toMatch(/^4号线。乘客持.*一票换乘1号线/);
    expect(railway.full.english).toMatch(/^You can transfer to Line 4\. Passengers.*Line 1/);
    const outOnly = getSpeechTransferParts({ ...scene, presetId: '02A01', nextStation: '南京西路' });
    expect(outOnly.afterPrefix).toEqual({ chinese: '', english: '' });
    expect(outOnly.full.chinese).toContain('一票换乘12号线，13号线');
    expect(outOnly.full.english).toContain('after exiting station');
    expect(getSpeechTransferParts({ ...scene, presetId: '14A01', nextStation: '昌邑路' }).beforeDoor).toBe(true);
    expect(getSpeechTransferParts({ ...scene, presetId: '14A01', nextStation: '曹杨路' }).beforeDoor).toBe(false);
  });

  test('非换乘站、关闭换乘及因故停留时均不误报，手动线路去重并过滤本线', () => {
    const scene = { ...ordinary, phase: 'arriving' as const };
    for (const input of [{ ...scene, nextStation: '源深体育中心' }, { ...scene, transferMode: 'off' as const }, { ...scene, serviceHold: true }]) {
      expect(getSpeechTransferParts(input).full).toEqual({ chinese: '', english: '' });
      expect(getAiSpeechTexts(input)['en-US']).not.toMatch(/transfer/i);
    }
    expect(getSpeechTransferParts({ ...scene, transferMode: 'custom', transferLines: '09,6,9,2,0' }).afterPrefix)
      .toEqual({ chinese: '2号线，9号线', english: 'Line 2 and Line 9' });
  });

  test.each(['2号线、4号线，09 号线；６号线', 'Line 2, Line 4; LINE 09 Line 6', '02 4、9，6'])(
    '兼容手填线路的日常写法 %s', transferLines => {
      const scene = { ...ordinary, transferMode: 'custom' as const, transferLines };
      expect(getSpeechTransferParts(scene).afterPrefix.chinese).toBe('2号线，4号线，9号线');
      expect(buildMessageParts(scene).english).toContain('Line 2, Line 4 and Line 9');
    });

  test('手填线路匹配完整条目，不把站名、编号片段、负数或未知线路当作换乘', () => {
    const scene = { ...ordinary, transferMode: 'custom' as const,
      transferLines: '浦东1号2号航站楼、12号线站、Line2Museum，line2A、-4、1.5、999号线、2号线到4号线' };
    expect(getSpeechTransferParts(scene).full).toEqual({ chinese: '', english: '' });
  });
});

describe('AI 播报文案存档', () => {
  test('读取已有项目并保留新项目中没有文字的静音栏', () => {
    const legacy = parseProject(JSON.stringify(ordinary));
    expect(legacy.aiSpeechText).toBeUndefined();
    expect(legacy.aiSpeechTemplates).toBeUndefined();
    const next = parseProject(JSON.stringify({
      ...ordinary,
      aiSpeechText: { nextZh: '欢迎乘车。', arrivalEn: '', unsupported: 1 },
      aiSpeechTemplates: { [ordinary.presetId]: { nextEn: 'Next, {stationEn}.', unsupported: 'ignore' } },
    }));
    expect(next.aiSpeechText).toEqual({ nextZh: '欢迎乘车。', arrivalEn: '' });
    expect(next.aiSpeechTemplates).toEqual({ [ordinary.presetId]: { nextEn: 'Next, {stationEn}.' } });
  });

  test('拒绝错误类型、未知车型和超长文案', () => {
    for (const invalid of [null, [], { nextZh: 2 }, { nextZh: 'x'.repeat(2001) }]) {
      expect(() => parseProject(JSON.stringify({ ...ordinary, aiSpeechText: invalid }))).toThrow('AI 播报文案');
    }
    for (const invalid of [null, [], { invalidModel: {} }, { [ordinary.presetId]: { arrivalEn: null } }]) {
      expect(() => parseProject(JSON.stringify({ ...ordinary, aiSpeechTemplates: invalid }))).toThrow('AI 普通报站模板');
    }
  });

  test('从完整项目包恢复模板和静音栏', async () => {
    const state = {
      ...ordinary,
      aiSpeechText: { nextEn: '' },
      aiSpeechTemplates: { [ordinary.presetId]: { nextZh: '下一站是{station}。{transfer}' } },
    };
    const restored = await readProjectPackage(createProjectPackage({ state }));
    expect(restored.state.aiSpeechText).toEqual(state.aiSpeechText);
    expect(restored.state.aiSpeechTemplates).toEqual(state.aiSpeechTemplates);
    expect(getAiSpeechTexts(restored.state)['en-US']).toBe('');
  });
});
