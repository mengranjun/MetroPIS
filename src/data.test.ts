/** 验证报站句式、跨车型屏幕样式和项目 JSON 兼容性。 */
import { describe, expect, test } from 'vitest';
import { DEFAULT_STATE, LINES, PRESETS, buildMessage, buildMessageParts, displayState, followsRouteTerminal, getDisplayPreset, getLine, getTerminalEnglish, getVisibleStations, parseProject, selectDisplayPreset, selectPreset, selectRouteDirection } from './data';

describe('destination follows the operating direction', () => {
  test('synchronizes both directions on every non-ring route and its branches', () => {
    for (const line of LINES.filter(line => line.id !== '4')) {
      const state = selectPreset(DEFAULT_STATE, PRESETS.find(model => model.line === line.id)!.id);
      for (const route of line.branches ?? [{id:'',stations:line.stations}]) {
        const initial = {...state, routeBranch:route.id};
        for (const endpoint of [route.stations[0], route.stations.at(-1)!]) {
          const directed = selectRouteDirection(initial, endpoint.zh);
          expect(directed.terminal, line.name).toBe(endpoint.zh);
          expect(getTerminalEnglish(directed), line.name).toBe(endpoint.en);
        }
      }
    }
  });

  test('migrates a legacy default destination while preserving a separately edited name and the ring direction', () => {
    const line3 = selectPreset(DEFAULT_STATE, '03A02');
    const old = {...line3, terminalFollowsDirection:undefined, direction:'上海南站'};
    expect(parseProject(JSON.stringify(old)).terminal).toBe('上海南站');
    const manual = {...old, terminal:'上海火车站', terminalEn:'Shanghai Railway Station'};
    expect(followsRouteTerminal(manual)).toBe(false);
    expect(selectRouteDirection(parseProject(JSON.stringify(manual)), '江杨北路').terminal).toBe('上海火车站');
    const ring = selectRouteDirection(selectPreset(DEFAULT_STATE,'04A01'),'内圈');
    expect(ring).toMatchObject({ringDirection:'inner',terminal:'宜山路'});
  });
});

describe('custom legacy announcement settings', () => {
  test('persists independent gaps and per-stage durations, and accepts old projects', () => {
    const options = {legacyTerminalGap:0, legacyNextGap:4, legacyStageSeconds:{terminal:1.2, next:3, english:12}};
    expect(parseProject(JSON.stringify({...DEFAULT_STATE,...options}))).toMatchObject(options);
    expect(parseProject(JSON.stringify(DEFAULT_STATE)).legacyStageSeconds).toBeUndefined();
  });

  test.each([
    {legacyTerminalGap:-1}, {legacyNextGap:2.5}, {legacyNextGap:21}, {legacyStageSeconds:[]},
    {legacyStageSeconds:{next:0}}, {legacyStageSeconds:{english:121}}, {legacyStageSeconds:{transfer:'2'}},
    {legacyStageSeconds:{unknown:1}},
  ])('rejects invalid legacy settings %j', patch => {
    expect(() => parseProject(JSON.stringify({...DEFAULT_STATE,...patch}))).toThrow('老老八');
  });
});

describe('PIS display style', () => {
  test('borrowing a display preserves the operating route and both announcement phases', () => {
    const trip = selectPreset(DEFAULT_STATE, '18A02');
    for (const phase of ['next', 'arriving'] as const) {
      const original = { ...trip, phase, nextStation:'民生路', nextStationEn:'Minsheng Road' };
      const styled = selectDisplayPreset(original, '06C02');
      expect(getDisplayPreset(styled).id).toBe('06C02');
      expect(buildMessageParts(styled)).toEqual(buildMessageParts(original));
      expect(getVisibleStations(styled)).toEqual(getVisibleStations(original));
      expect(selectDisplayPreset(styled)).toEqual(original);
    }
  });

  test('preserves a selected style across train changes and JSON, and follows the train when reset', () => {
    const selected = selectDisplayPreset(DEFAULT_STATE, '09A02');
    expect(selected.arrowPosition).toBe('left');
    const changed = selectPreset({...selected, arrowPosition:'none', ledTextColor:'#46ace8'}, '18A02');
    expect(parseProject(JSON.stringify(changed))).toEqual(changed);
    expect(getDisplayPreset(changed).id).toBe('09A02');
    const reset = selectDisplayPreset(changed);
    expect(getDisplayPreset(reset).id).toBe('18A02');
    expect(reset).toMatchObject({arrowPosition:'none', ledTextColor:'#46ace8'});
    expect(getDisplayPreset(parseProject(JSON.stringify(reset))).id).toBe('18A02');
    expect(() => parseProject(JSON.stringify({...changed, displayPresetId:'missing'}))).toThrow('屏幕样式');
  });
});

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
  test('all three speeds default to 354 and accept the limits of 1–800', () => {
    expect(DEFAULT_STATE).toMatchObject({speed:354,tvSpeed:354,backToBackSpeed:354});
    for (const speed of [1,500,800]) expect(parseProject(JSON.stringify({...DEFAULT_STATE,speed})).speed).toBe(speed);
    for (const speed of [0,801]) expect(()=>parseProject(JSON.stringify({...DEFAULT_STATE,speed}))).toThrow();
  });
  test('older projects keep their shared speed on all displays', () => {
    const old = {...DEFAULT_STATE, speed: 612, tvSpeed: undefined, backToBackSpeed: undefined};
    expect(parseProject(JSON.stringify(old))).toMatchObject({speed:612,tvSpeed:612,backToBackSpeed:612});
  });
  test('a project restores independent speeds, widths, and custom arrow properties', () => {
    const display = {
      speed:375,tvSpeed:90,backToBackSpeed:165,scrollStart:'blank',
      gangwayWidth:1800,backToBackWidth:900,arrowPosition:'none',arrowColor:'#3bd95a',ledTextColor:'#a132cb',
      arrowShaftLength:11,arrowShaftThickness:5,arrowHeadLength:7,arrowHeadWidth:40,
      scrollStartPercent:37, ledTextBrightness:175, ledTextContrast:200, arrowBrightness:0, arrowContrast:50,
    };
    expect(parseProject(JSON.stringify({...DEFAULT_STATE,...display}))).toMatchObject(display);
    expect(parseProject(JSON.stringify({...DEFAULT_STATE,arrowColor:''})).arrowColor).toBeUndefined();
    expect(parseProject(JSON.stringify({...DEFAULT_STATE,ledTextColor:''})).ledTextColor).toBeUndefined();
  });
  test.each([
    {tvSpeed:801},{backToBackSpeed:0},{scrollStart:'later'},{gangwayWidth:719},
    {backToBackWidth:641},{arrowColor:'green'},{arrowShaftLength:21},{arrowHeadWidth:0},
    {arrowShaftThickness:2.5},{arrowHeadLength:13},{ledTextColor:'white'},
    {arrowHeadWidth:41},{scrollStartPercent:101},{scrollStartPercent:-1},{scrollStartPercent:0.5},
    {ledTextBrightness:201},{ledTextContrast:-1},{arrowContrast:null},{arrowBrightness:'100'},
  ])('rejects settings that cannot be rendered or exported safely: %j', patch => {
    expect(() => parseProject(JSON.stringify({...DEFAULT_STATE,...patch}))).toThrow();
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
