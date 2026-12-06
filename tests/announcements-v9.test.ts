 /** 校验到站文案、龙阳路磁浮提示和 16 号线运行模式。 */
import {describe, expect, test} from 'vitest';
import {DEFAULT_STATE, PRESETS, buildMessageParts, getAdjacentStations, getLine, getRouteStations, getTransferLines, getVisibleStations, isTerminalAnnouncement, parseProject, selectPreset} from '../src/data';
import type {StudioState} from '../src/model';

const line16 = (patch: Partial<StudioState> & {serviceMode16?: 'local'|'express'|'direct'} = {}) => ({...DEFAULT_STATE, presetId:'16A01', nextStation:'新场', nextStationEn:'Xinchang', terminal:'滴水湖', direction:'滴水湖', ...patch});

describe('all-model arrival phase', () => {
  test.each(PRESETS.map(preset => preset.id))('%s announces actual arrival in both languages', presetId => {
    const state = {...DEFAULT_STATE, presetId, nextStation:'测试中间站', nextStationEn:'Test Station', phase:'arriving' as const};
    const parts = buildMessageParts(state);
    expect(parts.chinese).toContain('测试中间站到了。');
    expect(parts.chinese).not.toContain('下一站');
    expect(parts.english).toContain("We're now at Test Station.");
    expect(parts.english).not.toMatch(/Next (station|stop)/);
    const next = buildMessageParts({...state, phase:'next'});
    expect(next.chinese).toContain('下一站');
    expect(next.english).toContain('Next station:');
  });

  test('modern arrival keeps its existing Chinese and English door information', () => {
    const parts = buildMessageParts({...DEFAULT_STATE, presetId:'18A01', phase:'arriving', doorSide:'left'});
    expect(parts.chinese).toContain('世纪大道到了。开左边门。');
    expect(parts.english).toBe("We're now at Century Avenue. Doors will open on the left.");
  });
});

describe('Longyang Road Maglev transfer', () => {
  test.each(['02A05','07A01','16A01','18A01'])('%s adds Maglev after its numeric metro interchange list', presetId => {
    const state = {...DEFAULT_STATE, presetId, nextStation:' 龙阳路 ', nextStationEn:'Longyang Road'};
    const ownLine = PRESETS.find(preset => preset.id === presetId)!.line;
    const expected = ['2','7','16','18'].filter(id => id !== ownLine);
    expect(getTransferLines(state)).toEqual(expected);
    expect(buildMessageParts(state).chinese).toContain(`可换乘${expected.map(id => `${id}号线`).join('，')}。可转乘磁浮线。`);
    expect(buildMessageParts(state).english).toContain('You can transfer to the Maglev.');
    expect(getLine(ownLine).stations.find(station => station.zh === '龙阳路')).toMatchObject({maglev:true});
  });

  test('manual metro overrides retain Maglev, while off and other stations suppress it', () => {
    const state = {...DEFAULT_STATE, presetId:'02A05', nextStation:'龙阳路', transferMode:'custom' as const, transferLines:''};
    expect(buildMessageParts(state).chinese).toContain('可转乘磁浮线。');
    expect(buildMessageParts(state).english).toContain('You can transfer to the Maglev.');
    expect(buildMessageParts({...state, transferLines:'9'}).chinese).toContain('可换乘9号线。可转乘磁浮线。');
    for (const patch of [{transferMode:'off' as const}, {nextStation:'陆家嘴'}, {phase:'arriving' as const}]) {
      expect(buildMessageParts({...state, ...patch}).chinese).not.toContain('磁浮');
    }
    expect(buildMessageParts({...state, presetId:'06C02'}).chinese).not.toContain('磁浮');
  });
});

describe('line 16 service patterns', () => {
  test('local keeps all 13 physical stations and the requested ordinary announcement', () => {
    expect(getRouteStations(line16())).toHaveLength(13);
    expect(buildMessageParts(line16()).chinese).toBe('本次列车终点站滴水湖。下一站新场。开右边门。');
  });

  test('express skips unserved stops in both directions and all neighbouring displays', () => {
    const state = line16({serviceMode16:'express'});
    expect(getRouteStations(state).map(station => station.zh)).toEqual(['龙阳路','罗山路','新场','惠南','临港大道','滴水湖']);
    expect(getAdjacentStations(state)).toMatchObject({previous:{zh:'罗山路'}, following:{zh:'惠南'}});
    expect(getAdjacentStations({...state, direction:'龙阳路', terminal:'龙阳路'})).toMatchObject({previous:{zh:'惠南'}, following:{zh:'罗山路'}});
    expect(getVisibleStations(state).map(station => station.zh)).toEqual(['龙阳路','罗山路','新场','惠南','临港大道','滴水湖']);
    expect(getVisibleStations({...state, direction:'龙阳路'}).map(station => station.zh)).toEqual(['滴水湖','临港大道','惠南','新场','罗山路','龙阳路']);
    expect(buildMessageParts(state).chinese).toBe('本次列车是大站车。终点站滴水湖。中途停靠罗山路、新场、惠南、临港大道。到其他车站的乘客，请在罗山路、新场、惠南换乘。下一站：新场，开右边门。');
    expect(buildMessageParts({...state, direction:'龙阳路', terminal:'龙阳路', doorSide:'left'}).chinese).toBe('本次列车是大站车。终点站龙阳路。中途停靠临港大道、惠南、新场、罗山路。到其他车站的乘客，请在惠南、新场、罗山路换乘。下一站：新场，开左边门。');
  });

  test('reverse short express keeps the Dishui Lake side of Huinan on displays and in announcements', () => {
    const state = line16({serviceMode16:'express', direction:'龙阳路', terminal:'惠南', nextStation:'临港大道', nextStationEn:'Lingang Avenue'});
    expect(getRouteStations(state).map(station => station.zh)).toEqual(['惠南','临港大道','滴水湖']);
    expect(getVisibleStations(state).map(station => station.zh)).toEqual(['滴水湖','临港大道','惠南']);
    expect(getAdjacentStations(state)).toMatchObject({previous:{zh:'滴水湖'}, following:{zh:'惠南'}});
    expect(buildMessageParts(state).chinese).toBe('本次列车是大站车。终点站惠南。中途停靠临港大道。下一站：临港大道，开右边门。');
    expect(isTerminalAnnouncement({...state, nextStation:'滴水湖'})).toBe(false);
    expect(isTerminalAnnouncement({...state, nextStation:'龙阳路'})).toBe(false);
    expect(isTerminalAnnouncement({...state, nextStation:'惠南'})).toBe(true);
  });

  test('forward short express keeps the Longyang Road side of Huinan', () => {
    const state = line16({serviceMode16:'express', terminal:'惠南'});
    expect(getVisibleStations(state).map(station => station.zh)).toEqual(['龙阳路','罗山路','新场','惠南']);
    expect(getAdjacentStations(state)).toMatchObject({previous:{zh:'罗山路'}, following:{zh:'惠南'}});
    expect(buildMessageParts(state).chinese).toBe('本次列车是大站车。终点站惠南。中途停靠罗山路、新场。到其他车站的乘客，请在罗山路、新场换乘。下一站：新场，开右边门。');
  });

  test('direct connects only the two terminals with the requested next-terminal wording', () => {
    const state = line16({serviceMode16:'direct', nextStation:'滴水湖', nextStationEn:'Dishui Lake'});
    expect(getRouteStations(state).map(station => station.zh)).toEqual(['龙阳路','滴水湖']);
    expect(getAdjacentStations(state)).toMatchObject({previous:{zh:'龙阳路'}, following:null});
    expect(buildMessageParts(state)).toEqual({chinese:'本次列车是直达车。终点站滴水湖。下一站终点站滴水湖。开右边门。', english:'Next stop is the terminal station:Dishui Lake.Doors will open on the right.'});
    const reverse = {...state, terminal:'龙阳路', direction:'龙阳路', nextStation:'龙阳路', nextStationEn:'Longyang Road', doorSide:'left' as const};
    expect(getAdjacentStations(reverse)).toMatchObject({previous:{zh:'滴水湖'}, following:null});
    expect(buildMessageParts(reverse).chinese).toContain('本次列车是直达车。终点站龙阳路。下一站终点站龙阳路。开左边门。可换乘2号线，7号线，18号线。可转乘磁浮线。');
    expect(buildMessageParts({...reverse, phase:'arriving'}).chinese).toBe('终点站龙阳路到了。开左边门。请全体乘客下车。');
    expect(buildMessageParts({...state, phase:'arriving'}).english).toBe("We're now at the terminal station:Dishui Lake.Doors will open on the right.");
  });

  test.each(PRESETS.filter(preset => preset.line === '16').map(preset => preset.id))('%s applies service modes and keeps transfers on the physical line', presetId => {
    const state = line16({presetId, serviceMode16:'express', nextStation:'罗山路', nextStationEn:'Luoshan Road'});
    expect(buildMessageParts(state).chinese).toContain('本次列车是大站车。');
    expect(buildMessageParts(state).chinese).toContain('可换乘11号线。');
    expect(getTransferLines({...state, serviceMode16:'direct'})).toEqual(['11']);
    expect(buildMessageParts({...state, phase:'arriving'}).chinese).toContain('罗山路到了。');
    expect(buildMessageParts({...state, phase:'arriving'}).chinese).not.toContain('下一站');
    const changed = selectPreset({...state, serviceMode16:'direct'}, presetId);
    expect(changed.serviceMode16).toBe('direct');
  });

  test('switching onto 16 chooses a served next station for retained direct mode', () => {
    const state = selectPreset({...DEFAULT_STATE, serviceMode16:'direct'} as StudioState, '16A01');
    expect(getRouteStations(state).some(station => station.zh === state.nextStation)).toBe(true);
  });

  test('service prefixes preserve literal terminal placeholders and edited terminal templates', () => {
    for (const serviceMode16 of ['express','direct'] as const) {
      const state = line16({serviceMode16, terminal:'  自定{station}$&  ', nextStation:'滴水湖', nextStationEn:'Dishui Lake'});
      expect(buildMessageParts(state).chinese).toContain('终点站  自定{station}$&  。');
      expect(buildMessageParts({...state, terminalNextZh:'自定{terminal}|{station}', terminalNextEn:'My {stationEn}'})).toEqual({chinese:'自定  自定{station}$&  |滴水湖', english:'My Dishui Lake'});
    }
  });
});

describe('v9 project compatibility', () => {
  test('old projects receive service and single-line defaults', () => {
    const old = {...DEFAULT_STATE} as Record<string,unknown>;
    delete old.serviceMode16;
    delete old.singleLineSequence;
    expect(parseProject(JSON.stringify(old))).toMatchObject({serviceMode16:'local', singleLineSequence:'separate'});
  });

  test('valid new settings survive import and invalid settings are rejected', () => {
    for (const serviceMode16 of ['local','express','direct']) for (const singleLineSequence of ['separate','follow']) {
      const state = {...DEFAULT_STATE, serviceMode16, singleLineSequence};
      expect(parseProject(JSON.stringify(state))).toEqual(state);
    }
    for (const patch of [{serviceMode16:'fast'}, {serviceMode16:null}, {singleLineSequence:'joined'}, {singleLineSequence:4}]) {
      expect(() => parseProject(JSON.stringify({...DEFAULT_STATE, ...patch}))).toThrow();
    }
  });
});
