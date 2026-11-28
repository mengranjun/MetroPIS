/** 验证到站报站省去行车前缀，覆盖常规车型、环线和 16 号线。 */
import { describe, expect, test } from 'vitest';
import { DEFAULT_STATE, PRESETS, buildMessageParts } from '../src/data';

const cases = PRESETS.flatMap(({ id: presetId }) =>
  (['next', 'arriving'] as const).flatMap(phase =>
    [false, true].map(terminal => ({ presetId, phase, terminal })),
  ),
);

describe('v10 automatic station announcements', () => {
  test.each(cases)('$presetId / $phase / terminal=$terminal keeps phase-specific terminal wording', ({ presetId, phase, terminal }) => {
    const parts = buildMessageParts({
      ...DEFAULT_STATE, presetId, phase, showTerminal: true, transferMode: 'off',
      nextStation: terminal ? '测试终点站' : '测试中间站',
      nextStationEn: terminal ? 'Test Terminal' : 'Test Station',
      terminal: '测试终点站', direction: '测试终点站',
    });

    if (phase === 'next') {
      expect(parts.chinese).toMatch(/本次(?:列车)?终点站测试终点站。/);
      expect(parts.chinese).toContain(terminal ? '下一站终点站测试终点站' : '下一站');
      expect(parts.english).toContain(terminal ? 'Next stop is the terminal station:Test Terminal.' : 'Next station:');
    } else {
      expect(parts.chinese).not.toMatch(/本次(?:列车)?终点站/);
      expect(parts.chinese.startsWith(terminal ? '终点站测试终点站到了。' : '测试中间站到了。')).toBe(true);
      expect(parts.chinese).not.toContain('下一站');
      expect(parts.english).toContain(terminal ? "We're now at the terminal station:Test Terminal." : "We're now at Test Station.");
      if (terminal) expect(parts.chinese).toBe('终点站测试终点站到了。开右边门。请全体乘客下车。');
    }
  });

  test.each(PRESETS.map(({ id }) => id))('%s does not reintroduce a terminal prefix when terminal templates are disabled', presetId => {
    const parts = buildMessageParts({
      ...DEFAULT_STATE, presetId, phase: 'arriving', showTerminal: true,
      terminalArrivalMode: 'off', nextStation: '测试终点站', nextStationEn: 'Test Terminal', terminal: '测试终点站',
    });
    expect(parts.chinese).not.toMatch(/本次(?:列车)?终点站/);
    expect(parts.chinese.startsWith('测试终点站到了。')).toBe(true);
  });

  test('arrival edits remain literal even when they intentionally contain a terminal prefix', () => {
    const state = { ...DEFAULT_STATE, presetId: '18A01', phase: 'arriving' as const, terminalArrivalMode: 'on' as const,
      nextStation: '测试站', terminalArrivalZh: '本次终点站{station}。 手写到站', terminalArrivalEn: '' };
    expect(buildMessageParts(state)).toEqual({ chinese: '本次终点站测试站。 手写到站', english: '' });
    expect(buildMessageParts({ ...state, customMessage: '  本次列车终点站自定义。  ' })).toEqual({ chinese: '  本次列车终点站自定义。  ', english: '' });
    expect(buildMessageParts({ ...state, terminalArrivalZh: '' })).toEqual({ chinese: '', english: '' });
  });
});
