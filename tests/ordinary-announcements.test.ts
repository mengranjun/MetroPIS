/** Per-vehicle ordinary announcement templates, substitutions, and project compatibility. */
import { describe, expect, test } from 'vitest';
import { DEFAULT_STATE, buildMessageParts, getOrdinaryAnnouncementTemplates, parseProject, selectPreset } from '../src/data';
import type { StudioState } from '../src/model';

const ordinary: StudioState = {
  ...DEFAULT_STATE,
  terminalArrivalMode: 'off',
  ordinaryTemplates: {
    '06C02': {
      nextZh: '前往{terminal}。下一站 {station}。{transfer}开{door}门。',
      nextEn: 'To {terminalEn}. {stationEn}. {transferEn} Exit {doorEn}.',
      arrivalZh: '{station}已到。',
      arrivalEn: '',
    },
  },
};

describe('ordinary announcement templates', () => {
  test('substitutes current station, terminal, door, and a single transfer message per language', () => {
    const result = buildMessageParts({ ...ordinary, doorSide: 'left', nextStation: ' 巨峰路 ', nextStationEn: 'Jufeng Road' });
    expect(result).toEqual({
      chinese: '前往港城路。下一站  巨峰路 。可换乘12号线。开左门。',
      english: 'To Gangcheng Road. Jufeng Road. You can transfer to Line 12. Exit left.',
    });
    expect(buildMessageParts({ ...ordinary, phase: 'arriving' })).toEqual({ chinese: '世纪大道已到。', english: '' });
  });

  test('uses the operating model even when a different display style is selected', () => {
    expect(buildMessageParts({ ...ordinary, displayPresetId: '18A02' })).toEqual(buildMessageParts(ordinary));
    const other = selectPreset(ordinary, '06C03');
    expect(buildMessageParts(other)).toEqual(buildMessageParts({ ...other, ordinaryTemplates: undefined }));
    expect(buildMessageParts(selectPreset(other, '06C02'))).toEqual(buildMessageParts(ordinary));
  });

  test('keeps terminal announcements and complete message overrides ahead of ordinary templates', () => {
    const terminal = { ...ordinary, terminalArrivalMode: 'auto' as const, nextStation: '港城路', nextStationEn: 'Gangcheng Road' };
    expect(buildMessageParts(terminal).chinese).toContain('下一站终点站港城路');
    expect(buildMessageParts({ ...terminal, phase: 'arriving' }).chinese).toContain('请全体乘客下车');
    expect(buildMessageParts({ ...terminal, customMessage: '整段自定广播' })).toEqual({ chinese: '整段自定广播', english: '' });
  });

  test('preserves automatic interchange placement before the door for Line 18', () => {
    const state = { ...selectPreset(ordinary, '18A02'), nextStation: '昌邑路', nextStationEn: 'Changyi Road' };
    const templates = getOrdinaryAnnouncementTemplates(state);
    const parts = buildMessageParts({
      ...state, ordinaryTemplates: { '18A02': { nextZh: '乘客您好。' + templates.nextZh, nextEn: 'Welcome. ' + templates.nextEn } },
    });
    expect(parts.chinese).toContain('昌邑路。可换乘14号线。开右边门。');
    expect(parts.english).toContain('Changyi Road. You can transfer to Line 14. Doors will open on the right.');
  });

  test('keeps ring announcements, express stop lists, and direct service defaults available as templates', () => {
    const ring = { ...selectPreset(ordinary, '04A02'), ringDirection: 'inner' as const, nextStation: '杨树浦路', nextStationEn: 'Yangshupu Road' };
    const ringTemplates = getOrdinaryAnnouncementTemplates(ring);
    expect(ringTemplates.nextZh).toContain('{ring}');
    expect(buildMessageParts(ring).chinese).toContain('内圈运行');
    expect(buildMessageParts({ ...ring, phase: 'arriving' })).toEqual({ chinese: '杨树浦路到了。', english: "We're now at Yangshupu Road." });

    const direct = selectPreset({ ...ordinary, serviceMode16: 'direct' }, '16A01');
    expect(getOrdinaryAnnouncementTemplates(direct).nextEn).toContain('terminal station');
    expect(buildMessageParts(direct).chinese).toContain('本次列车是直达车。');
    const express = { ...direct, serviceMode16: 'express' as const, direction: '龙阳路', terminal: '龙阳路', nextStation: '新场', nextStationEn: 'Xinchang' };
    expect(buildMessageParts(express).chinese).toContain('中途停靠临港大道、惠南、新场、罗山路。');
    expect(buildMessageParts({ ...express, phase: 'arriving' }).chinese).toContain('新场到了。');
  });

  test('round-trips valid overrides, filters unknown fields, and rejects invalid map values', () => {
    expect(parseProject(JSON.stringify(ordinary)).ordinaryTemplates).toEqual(ordinary.ordinaryTemplates);
    expect(parseProject(JSON.stringify(DEFAULT_STATE)).ordinaryTemplates).toBeUndefined();
    const raw = { ...DEFAULT_STATE, ordinaryTemplates: { '06C02': { nextZh: '测试', extra: '忽略' } } };
    expect(parseProject(JSON.stringify(raw)).ordinaryTemplates).toEqual({ '06C02': { nextZh: '测试' } });
    for (const invalid of [null, [], { unknown: { nextEn: '' } }, { '06C02': null }, { '06C02': { nextZh: 2 } }, { '06C02': { arrivalEn: 'x'.repeat(2001) } }]) {
      expect(() => parseProject(JSON.stringify({ ...DEFAULT_STATE, ordinaryTemplates: invalid }))).toThrow('普通报站模板');
    }
  });
});
