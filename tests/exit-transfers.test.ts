/** 核对出站换乘线路组合、报站顺序和自定义模板中的换乘占位符。 */
import { describe, expect, it } from 'vitest';
import {
  buildMessageParts, DEFAULT_STATE, getExitTransferLines, getInStationTransferLines, getTransferLines,
} from '../src/data';
import type { StudioState } from '../src/model';

const shanghaiRailway = {
  ...DEFAULT_STATE, presetId: '03A02', nextStation: '上海火车站', nextStationEn: 'Shanghai Railway Station',
  terminal: '上海南站', direction: '上海南站', doorSide: 'left', phase: 'next',
} satisfies StudioState;

describe('出站换乘', () => {
  it('分别播报 3 号线在上海火车站的站内换乘和 1 号线出站规则', () => {
    expect(getTransferLines(shanghaiRailway)).toEqual(['1', '4']);
    expect(getInStationTransferLines(shanghaiRailway)).toEqual(['4']);
    expect(getExitTransferLines(shanghaiRailway)).toEqual(['1']);
    const { chinese, english } = buildMessageParts(shanghaiRailway);
    expect(chinese).toContain('上海火车站。开左边门。可换乘4号线。乘客持有效车票，可在出站后30分钟内，一票换乘1号线，享受连续计费。持单程票，需重新购票。');
    expect(english).toContain('You can transfer to Line 4. Passengers holding the valid tickets can transfer to Line 1');
    expect(english).toContain('within 30 minutes after exiting station. Those with the single ticket need to purchase new tickets for transfer.');
  });

  it.each([
    ['01A01', '上海火车站', [], ['3','4']],
    ['04A01', '上海火车站', ['3'], ['1']],
    ['02A01', '南京西路', [], ['12','13']],
    ['07A01', '长清路', [], ['13']],
    ['03A02', '曹杨路', ['4','11'], ['14']],
    ['14A01', '曹杨路', [], ['3','4','11']],
    ['02A01', '娄山关路', ['15'], []],
    ['10A01', '虹桥2号航站楼', [], ['2']],
  ] as const)('%s 在 %s 按具体线路组合分类', (presetId, nextStation, inside, outside) => {
    const state: StudioState = { ...shanghaiRailway, presetId, nextStation };
    expect(getInStationTransferLines(state)).toEqual(inside);
    expect(getExitTransferLines(state)).toEqual(outside);
  });

  it('虹桥2号航站楼提示乘客按方向看站内指引', () => {
    const state: StudioState = {
      ...shanghaiRailway, presetId: '10A01', nextStation: '虹桥2号航站楼', nextStationEn: 'Hongqiao Airport Terminal 2',
    };
    const { chinese, english } = buildMessageParts(state);
    expect(chinese).toContain('本站部分方向可站内换乘');
    expect(english).toContain('In-station transfer is available in some directions.');
  });

  it('使用占位符时按自定义位置只插入一次，到站或关闭换乘时省略', () => {
    const custom: StudioState = {
      ...shanghaiRailway, ordinaryTemplates: { '03A02': { nextZh: '【{transfer}】前方{station}。', nextEn: '' } },
    };
    expect(buildMessageParts(custom).chinese).toMatch(/^【可换乘4号线。乘客持.*购票。】前方上海火车站。$/);
    expect(buildMessageParts(custom).english).toBe('');
    expect(buildMessageParts({ ...custom, transferMode: 'off' }).chinese).toBe('【】前方上海火车站。');
    expect(buildMessageParts({ ...custom, phase: 'arriving' }).chinese).not.toContain('30分钟');
    expect(getExitTransferLines({ ...custom, nextStation: 'toString', transferMode: 'custom', transferLines: '1' })).toEqual([]);
  });
});
