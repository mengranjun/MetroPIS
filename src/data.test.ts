import { describe, expect, test } from 'vitest';
import { DEFAULT_STATE, buildMessage, buildMessageParts, displayState, getLine, getTerminalEnglish, getVisibleStations, parseProject, selectPreset } from './data';

describe('station announcements', () => {
  test('uses the photographed 06C02 next-station announcement template', () => {
    const message = buildMessage(DEFAULT_STATE);
    expect(message).toBe('本次列车终点站港城路。下一站世纪大道。开右边门。可换乘2号线，4号线，9号线。    Next station:Century Avenue.Doors will open on the right.You can transfer to Line 2, Line 4 and Line 9.');
  });
  test('06C03 arrival uses 到了 and We’re now at rather than the previous arriving text', () => {
    expect(buildMessageParts({ ...DEFAULT_STATE, presetId:'06C03', phase:'arriving' })).toEqual({chinese:'世纪大道到了。',english:"We're now at Century Avenue."});
  });
  test('left door instruction and custom terminal remain explicit', () => {
    expect(buildMessageParts({...DEFAULT_STATE,doorSide:'left',terminal:'东方体育中心'}).chinese).toBe('本次列车终点站东方体育中心。下一站世纪大道。开左边门。可换乘2号线，4号线，9号线。');
  });
  test('direction reverses route order around Century Avenue', () => {
    const north = getVisibleStations({ ...DEFAULT_STATE, direction: '港城路' }).map(s => s.zh);
    const south = getVisibleStations({ ...DEFAULT_STATE, direction: '东方体育中心' }).map(s => s.zh);
    expect(north.indexOf('浦电路')).toBeLessThan(north.indexOf('世纪大道'));
    expect(south.indexOf('源深体育中心')).toBeLessThan(south.indexOf('世纪大道'));
  });
  test('custom stations remain visible and custom text is literal', () => {
    expect(getVisibleStations({ ...DEFAULT_STATE, nextStation: '我的车站' }).some(s => s.zh === '我的车站')).toBe(true);
    expect(buildMessage({ ...DEFAULT_STATE, customMessage: '特别广播    Custom' })).toBe('特别广播    Custom');
  });
  test('changing lines resets stale station, direction and terminal', () => {
    const state = selectPreset(DEFAULT_STATE, '14A01');
    expect(state.nextStation).not.toBe('世纪大道');
    expect(state.terminal).toBe(state.direction);
  });
  test('ring direction remains separate from its terminal station', () => {
    const state = selectPreset(DEFAULT_STATE, '04A01');
    expect(state.direction).toBe('外圈');
    expect(state.terminal).toBe('宜山路');
  });
  test('empty station has one consistent placeholder instead of a different real station', () => {
    const state = { ...DEFAULT_STATE, nextStation: '', nextStationEn: '' };
    expect(buildMessage(state)).toContain('下一站自定义车站');
    expect(buildMessage(state)).not.toContain('世纪大道');
  });
});

describe('project input boundary', () => {
  test('round trips valid project state', () => {
    expect(parseProject(JSON.stringify(DEFAULT_STATE))).toEqual(DEFAULT_STATE);
  });
  test.each(['{}', 'null', '{"version":2}', '{"__proto__":{}}', 'not json'] )('rejects invalid project %s', (input) => {
    expect(() => parseProject(input)).toThrow();
  });
  test('rejects unknown presets, invalid numbers and oversized text', () => {
    for (const patch of [{ presetId: 'bogus' }, { duration: 0 }, { speed: -1 }, { nextStation: 'x'.repeat(101) }, { sound: 'yes' }]) {
      expect(() => parseProject(JSON.stringify({ ...DEFAULT_STATE, ...patch }))).toThrow();
    }
  });
});

describe('current user controls', () => {
  test('speed defaults to 500 and accepts both limits of 1–800', () => {
    expect(DEFAULT_STATE.speed).toBe(500);
    for (const speed of [1,500,800]) expect(parseProject(JSON.stringify({...DEFAULT_STATE,speed})).speed).toBe(speed);
    for (const speed of [0,801]) expect(()=>parseProject(JSON.stringify({...DEFAULT_STATE,speed}))).toThrow();
  });
  test('station and terminal padding survives rendering, messages and JSON', () => {
    const state={...DEFAULT_STATE,nextStation:'  世纪大道',nextStationEn:'  Century Avenue',terminal:' 港城路 ',terminalEn:'  Gangcheng Road'};
    expect(displayState(state).nextStation).toBe('  世纪大道');
    expect(displayState(state).terminal).toBe(' 港城路 ');
    expect(buildMessageParts(state).chinese).toContain('终点站 港城路 。下一站  世纪大道。');
    expect(buildMessageParts(state).english).toContain('station:  Century Avenue.');
    expect(getTerminalEnglish(state)).toBe('  Gangcheng Road');
    expect(parseProject(JSON.stringify(state))).toEqual(state);
    expect(getVisibleStations(state).some(s=>s.zh===state.nextStation&&s.en===state.nextStationEn)).toBe(true);
  });
  test('old projects load editable labels with default values and accept custom captions', () => {
    const old={...DEFAULT_STATE} as Record<string,unknown>;
    for (const key of ['terminalEn','stationLabel','stationLabelEn','terminalLabel','terminalLabelEn']) delete old[key];
    expect(parseProject(JSON.stringify(old)).terminalLabel).toBe('终点站');
    const state={...DEFAULT_STATE,stationLabel:'  到达站',stationLabelEn:'Arriving',terminalLabel:'  本次终点',terminalLabelEn:'Destination'};
    expect(parseProject(JSON.stringify(state))).toEqual(state);
  });
  test('18 extends to Kangwen Road with correct new operating station order', () => {
    const line=getLine('18');
    expect(line.stations[0]).toMatchObject({zh:'康文路',en:'Kangwen Road'});
    expect(line.stations.map(s=>s.zh).slice(0,6)).toEqual(['康文路','呼兰路','爱辉路','长江西路','通南路','长江南路']);
    expect(line.stations).toHaveLength(31);
  });
  test('a new model starts its arrow at the right while same-model settings are retained', () => {
    expect(selectPreset({...DEFAULT_STATE,arrowPosition:'left'},'03A02').arrowPosition).toBe('right');
    expect(selectPreset({...DEFAULT_STATE,arrowPosition:'left'},'06C02').arrowPosition).toBe('left');
  });
});
