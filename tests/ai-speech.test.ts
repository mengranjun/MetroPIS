import { describe, expect, test } from 'vitest';
import { getAiSpeechTexts } from '../src/ai-speech';
import { buildMessageParts, DEFAULT_STATE, parseProject, selectPreset, SERVICE_HOLD_MESSAGE } from '../src/data';
import type { StudioState } from '../src/model';
import { createProjectPackage, readProjectPackage } from '../src/project-package';

const ordinary = { ...DEFAULT_STATE, terminalArrivalMode: 'off' } satisfies StudioState;

describe('AI 播报文案', () => {
  test('默认按运营场景生成，滚动全文和普通屏幕模板各自独立', () => {
    const overridden = {
      ...ordinary,
      customMessage: '请阅读屏幕。\nPlease read the screen.',
      ordinaryTemplates: { [ordinary.presetId]: { nextZh: '乘客提示', nextEn: 'Screen reminder.' } },
    };
    const defaults = getAiSpeechTexts(ordinary);
    expect(defaults['zh-CN']).toContain('世纪大道');
    expect(defaults['en-US']).toContain('Century Avenue');
    expect(getAiSpeechTexts(overridden)).toEqual(defaults);
    expect(getAiSpeechTexts({ ...overridden, customMessage: '' })).toEqual(defaults);
    expect(buildMessageParts(overridden).chinese).toBe(overridden.customMessage);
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
    expect(getAiSpeechTexts({ ...state, phase: 'arriving' })).toEqual({ 'zh-CN': '已到昌邑路。', 'en-US': '' });
    expect(buildMessageParts(state).chinese).not.toContain('请注意。');
  });

  test('完整 AI 文案保留原文并覆盖同阶段模板，空栏跳过对应语种', () => {
    const state = {
      ...ordinary,
      aiSpeechText: { nextZh: '广播原文 {station}', nextEn: '  ' },
      aiSpeechTemplates: { [ordinary.presetId]: { nextZh: '模板 {station}', arrivalEn: 'Arrived at {stationEn}.' } },
    };
    expect(getAiSpeechTexts(state)).toEqual({ 'zh-CN': '广播原文 {station}', 'en-US': '' });
    expect(getAiSpeechTexts({ ...state, phase: 'arriving' })['en-US']).toBe('Arrived at Century Avenue.');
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
