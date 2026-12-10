import { describe, expect, it } from 'vitest';
import { DEFAULT_STATE, selectPreset, selectRouteDirection } from './data';
import { buildTimelineSegments, getTimelineDuration, getTimelinePosition, getTimelineScene, parseTimeline, scheduleTimeline, type TimelineSegment } from './timeline';

const segment: TimelineSegment = {
  id: 'sample', station: '  人民广场 ', stationEn: " People's Square ", phase: 'arriving', duration: 2.5,
};

describe('连续报站编排', () => {
  it('从当前站开始，沿行车方向逐站生成下一站和到站', () => {
    const segments = buildTimelineSegments(DEFAULT_STATE);
    expect(segments.map(s => [s.station, s.phase])).toEqual([
      ['世纪大道', 'next'], ['世纪大道', 'arriving'], ['源深体育中心', 'next'], ['源深体育中心', 'arriving'],
    ]);
    expect(new Set(segments.map(s => s.id)).size).toBe(4);
    expect(parseTimeline(segments)).toEqual(segments);
    const reverse = selectRouteDirection(DEFAULT_STATE, '东方体育中心');
    expect(buildTimelineSegments(reverse)[2].station).toBe('浦电路');
    expect(buildTimelineSegments({ ...DEFAULT_STATE, nextStation: '港城路' })[0].station).toBe('外高桥保税区北');
  });

  it('环线跨越首尾，非环线拒绝逆向区间', () => {
    const ring = selectPreset(DEFAULT_STATE, '04A02');
    const segments = buildTimelineSegments(ring, '虹桥路', '上海体育馆');
    expect(segments.filter(s => s.phase === 'next').map(s => s.station)).toEqual(['虹桥路', '宜山路', '上海体育馆']);
    expect(buildTimelineSegments({ ...ring, nextStation: '虹桥路' })[2].station).toBe('宜山路');
    expect(buildTimelineSegments(DEFAULT_STATE, '民生路', '世纪大道')).toEqual([]);
  });

  it('按所选运行模式停站，长区间仍能完整导出', () => {
    const direct = { ...selectPreset(DEFAULT_STATE, '16A01'), serviceMode16: 'direct' as const };
    const segments = buildTimelineSegments(direct, '龙阳路', '滴水湖');
    expect(segments.map(s => s.station)).toEqual(['龙阳路', '龙阳路', '滴水湖', '滴水湖']);
    const all = buildTimelineSegments({ ...DEFAULT_STATE, duration: 120 }, '东方体育中心', '港城路');
    expect(all.at(-1)?.station).toBe('港城路');
    expect(getTimelineDuration(all)).toBeLessThanOrEqual(1200);
    expect(parseTimeline(all)).toEqual(all);
  });

  it('逐段覆盖全局设置，保留空文案、静音和零音量', () => {
    const base = { ...DEFAULT_STATE, customMessage: '共用', sound: true };
    expect(getTimelineScene(base, segment)).toMatchObject({ nextStation: '  人民广场 ', nextStationEn: " People's Square ",
      phase: 'arriving', duration: 2.5, customMessage: '共用', sound: true });
    const scene = getTimelineScene(base, { ...segment, doorSide: 'left', customMessage: '', volume: 0, sound: false,
      transferMode: 'custom', transferLines: '1、2', speed: 70, terminalArrivalMode: 'off' });
    expect(scene).toMatchObject({ doorSide: 'left', customMessage: '', volume: 0, sound: false, transferMode: 'custom', transferLines: '1、2' });
    expect(scene).not.toHaveProperty('id');
    expect(scene).toMatchObject({ speed: 70, tvSpeed: 70, backToBackSpeed: 70, terminalArrivalMode: 'off' });
    expect(base.customMessage).toBe('共用');
  });

  it('精确切换小数秒边界，结束时停留在最后一段', () => {
    const segments = [0.1, 0.2, 2.5].map((duration, i) => ({ ...segment, id: String(i), duration }));
    expect(getTimelinePosition([], 1)).toBeNull();
    expect(getTimelinePosition(segments, -1)).toMatchObject({ index: 0, time: 0 });
    expect(getTimelinePosition(segments, 0.299)).toMatchObject({ index: 1 });
    expect(getTimelinePosition(segments, 0.3)).toEqual({ segment: segments[2], index: 2, time: 0 });
    expect(getTimelinePosition(segments, 2.8)).toMatchObject({ index: 2, time: 2.5 });
    expect(getTimelinePosition(segments, 9)).toMatchObject({ index: 2, time: 2.5 });
  });

  it('等待音频和 LED 完成后再计时冷却，兼容已保存的最短时长', () => {
    const scenes = [segment, { ...segment, id: '2' }, { ...segment, id: '3' }];
    const schedule = scheduleTimeline(scenes, [7, 3, 0], [4, 5, 0], 1.25);
    expect(schedule.contentSeconds).toEqual([7, 5, 2.5]);
    expect(schedule.segments.map(scene => scene.duration)).toEqual([8.25, 6.25, 3.75]);
    expect(getTimelinePosition(schedule.segments, 7.3)).toMatchObject({ index: 0, time: 7.3 });
    expect(getTimelinePosition(schedule.segments, 8.25)).toMatchObject({ index: 1, time: 0 });
    expect(scenes[0].duration).toBe(2.5);
  });

  it('存档保留中英文和空格，拒绝整组中的非法条目', () => {
    expect(parseTimeline([])).toEqual([]);
    const valid = { ...segment, customMessage: '  试  验  ', volume: 0, sound: false };
    expect(parseTimeline([valid])).toEqual([valid]);
    for (const bad of [null, {}, [null], [segment, segment], Array(241).fill(segment),
      [segment, { ...segment, id: '2', duration: 1200 }]]) expect(() => parseTimeline(bad)).toThrow();
    for (const bad of [{ id: ' ' }, { station: 9 }, { stationEn: 'x'.repeat(161) }, { phase: 'other' },
      { volume: -1 }, { volume: Infinity }, { duration: NaN }, { duration: 0 }, { doorSide: 'both' },
      { customMessage: null }, { transferMode: 'yes' }, { transferLines: 4 }, { sound: 1 }, { speed: 801 }, { terminalArrivalMode: 'bad' }]) {
      expect(() => parseTimeline([valid, { ...segment, id: '2', ...bad }])).toThrow();
    }
  });
});
