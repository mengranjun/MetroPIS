/** 校验终点站分阶段报站、换乘文案、英文标点和旧项目字段。 */
import {describe, expect, test} from 'vitest';
import {DEFAULT_STATE, PRESETS, buildMessage, buildMessageParts, displayState, getAdjacentStations, getRouteStations, getVisibleStations, isTerminalArrival, parseProject} from '../src/data';
import type {StudioState} from '../src/model';

const terminal: StudioState = {...DEFAULT_STATE, nextStation:'港城路', nextStationEn:'Gangcheng Road', doorSide:'left'};

describe('terminal announcements follow the selected playback phase', () => {
  test.each(['auto', 'on'] as const)('%s announces the terminal as the next stop before arrival', mode => {
    const state = {...terminal, terminalArrivalMode:mode};
    expect(buildMessageParts(state)).toEqual({
      chinese:'本次列车终点站港城路。下一站终点站港城路，开左边门。可换乘10号线。',
      english:'Next stop is the terminal station:Gangcheng Road.Doors will open on the left.You can transfer to Line 10.',
    });
    expect(isTerminalArrival(state)).toBe(false);
    expect(buildMessageParts(displayState(state))).toEqual(buildMessageParts(state));
    expect(buildMessageParts({...state, phase:'arriving'})).toEqual({
      chinese:'终点站港城路到了。开左边门。请全体乘客下车。',
      english:"We're now at the terminal station:Gangcheng Road.Doors will open on the left.",
    });
  });

  test('forced terminal mode changes wording without forcing an arrival', () => {
    const state = {...terminal, nextStation:'自定站', nextStationEn:'My station', terminalArrivalMode:'on' as const};
    expect(buildMessageParts(state).chinese).toBe('本次列车终点站港城路。下一站终点站自定站，开左边门。');
    expect(buildMessageParts(state).english).toBe('Next stop is the terminal station:My station.Doors will open on the left.');
    expect(buildMessageParts({...state, phase:'arriving'}).chinese).toBe('终点站自定站到了。开左边门。请全体乘客下车。');
    expect(buildMessageParts({...terminal, terminalArrivalMode:'off'}).english).toContain('Next station:');
  });

  test('branch endpoints and explicit ring terminals work in the next phase', () => {
    const branch = {...terminal, presetId:'05C02', routeBranch:'minhang', nextStation:'闵行开发区', nextStationEn:'Minhang Development Zone', terminal:'自定终点', direction:'自定方向'};
    expect(buildMessageParts(branch).chinese).toContain('下一站终点站闵行开发区，');
    expect(buildMessageParts({...branch, nextStation:'奉贤新城'}).chinese).not.toContain('下一站终点站');
    const ring = {...terminal, presetId:'04A02', nextStation:'宜山路', nextStationEn:'Yishan Road', terminal:'宜山路', showTerminal:false};
    expect(buildMessageParts(ring).chinese).not.toContain('下一站终点站');
    expect(buildMessageParts({...ring, showTerminal:true}).chinese).toContain('下一站终点站宜山路，');
    expect(buildMessageParts({...ring, phase:'arriving'}).chinese).not.toMatch(/内圈|外圈/);
    expect(buildMessageParts(ring).english).not.toMatch(/circle|running/i);
  });

  test('both terminal template sets preserve raw padding, literal dollars and unknown placeholders', () => {
    const state = {...terminal, terminalArrivalMode:'on' as const, nextStation:"  自定$&$`$'  ", nextStationEn:'  My $& Station  ', terminal:'  终点$&  ',
      terminalNextZh:'{terminal}|{station}|{door}|{unknown}', terminalNextEn:'{stationEn}|{doorEn}',
      terminalArrivalZh:'{terminal}|{station}|{door}', terminalArrivalEn:'{stationEn}|{doorEn}'};
    expect(buildMessageParts(state)).toEqual({chinese:`${state.terminal}|${state.nextStation}|左|{unknown}`, english:'  My $& Station  |left'});
    expect(buildMessageParts({...state, phase:'arriving'})).toEqual({chinese:`${state.terminal}|${state.nextStation}|左`, english:'  My $& Station  |left'});
    expect(buildMessageParts({...state, terminalNextZh:'', terminalNextEn:''})).toEqual({chinese:'', english:''});
    const blank = {...terminal, nextStation:'', terminal:'自定义车站', direction:'自定义车站'};
    expect(buildMessageParts(displayState(blank))).toEqual(buildMessageParts(blank));
  });
});

describe('automatic and manual transfer announcements', () => {
  test('complete current-line station records supply every interchange in numerical order', () => {
    expect(buildMessageParts(DEFAULT_STATE)).toEqual({
      chinese:'本次列车终点站港城路。下一站世纪大道。开右边门。可换乘2号线，4号线，9号线。',
      english:'Next station:Century Avenue.Doors will open on the right.You can transfer to Line 2, Line 4 and Line 9.',
    });
    expect(buildMessageParts({...DEFAULT_STATE, presetId:'01A06', nextStation:'汉中路'}).chinese).toContain('可换乘12号线，13号线。');
    expect(buildMessageParts({...DEFAULT_STATE, nextStation:' 浦电路 '}).chinese).not.toContain('可换乘');
    expect(buildMessageParts({...DEFAULT_STATE, nextStation:'不存在站'}).english).not.toContain('transfer');
  });

  test.each(['14A01','15A01','18A01'])('%s places transfers before the door instruction', presetId => {
    const parts = buildMessageParts({...DEFAULT_STATE, presetId, transferMode:'custom', transferLines:'9,2,4'});
    expect(parts.chinese).toContain('可换乘2号线，4号线，9号线。开右边门。');
    expect(parts.english).toContain('You can transfer to Line 2, Line 4 and Line 9. Doors will open on the right.');
  });

  test('manual transfers exclude the selected line, deduplicate and can be disabled', () => {
    const state = {...DEFAULT_STATE, transferMode:'custom' as const, transferLines:'9,02,6,4,9'};
    expect(buildMessageParts(state).chinese).toContain('开右边门。可换乘2号线，4号线，9号线。');
    expect(buildMessageParts({...state, transferLines:'6'}).english).not.toContain('transfer');
    expect(buildMessageParts({...state, transferMode:'off'}).chinese).not.toContain('可换乘');
    expect(buildMessageParts({...state, phase:'arriving'}).english).not.toContain('transfer');
  });
});

describe('automatic English punctuation and literal overrides', () => {
  test('every model terminates complete automatic next and arrival sentences', () => {
    for (const {id:presetId} of PRESETS) for (const phase of ['next','arriving'] as const) {
      const parts = buildMessageParts({...DEFAULT_STATE, presetId, phase, nextStation:'自定站', nextStationEn:'  My Station  '});
      expect(parts.english, `${presetId}/${phase}`).toMatch(/\.$/);
      expect(parts.english, `${presetId}/${phase}`).toContain('  My Station  ');
      if (phase === 'next') expect(parts.english, presetId).toContain('Next station:');
    }
  });

  test('normal legacy and ring arrival messages stay model-specific', () => {
    for (const presetId of ['06C02','06C03','09A02','04A02']) {
      const parts = buildMessageParts({...DEFAULT_STATE, presetId, phase:'arriving', showTerminal:false, nextStation:' 自定站 ', nextStationEn:' My Station '});
      expect(parts).toEqual({chinese:' 自定站 到了。', english:"We're now at  My Station ."});
    }
    expect(buildMessage({...DEFAULT_STATE, customMessage:'  原文No punctuation  '})).toBe('  原文No punctuation  ');
  });
});

describe('v6 project fields', () => {
  test('old ring projects infer a padded inner direction without changing saved text', () => {
    const old={...DEFAULT_STATE,presetId:'04A02',direction:'  内圈 ',nextStation:'宜山路'} as Record<string,unknown>;
    delete old.ringDirection;
    const restored=parseProject(JSON.stringify(old));
    expect(restored.ringDirection).toBe('inner');
    expect(restored.direction).toBe('  内圈 ');
    expect(getAdjacentStations(restored)).toMatchObject({previous:{zh:'上海体育馆'},following:{zh:'虹桥路'}});
  });

  test('old projects receive defaults and editable settings survive roundtrip', () => {
    const old = {...DEFAULT_STATE} as Record<string,unknown>;
    for (const key of ['terminalNextZh','terminalNextEn','transferMode','transferLines','arrowMode','arrowOnDuration','arrowOffDuration']) delete old[key];
    const restored = parseProject(JSON.stringify(old));
    expect(restored).toMatchObject({terminalNextZh:'本次列车终点站{terminal}。下一站终点站{station}，开{door}边门。', terminalNextEn:'Next stop is the terminal station:{stationEn}.Doors will open on the {doorEn}.', transferMode:'auto', transferLines:'', arrowMode:'auto', arrowOnDuration:1.5, arrowOffDuration:1.5});
    const state = {...DEFAULT_STATE, terminalNextZh:'  {station}  ', terminalNextEn:'literal', transferMode:'custom', transferLines:'2,4,9', arrowMode:'blink', arrowOnDuration:.1, arrowOffDuration:30, displayMode:'bilingual-scroll'};
    expect(parseProject(JSON.stringify(state))).toEqual(state);
  });

  test('invalid enums, durations and template sizes fail import validation', () => {
    for (const patch of [{terminalNextZh:null},{terminalNextEn:'x'.repeat(2001)},{transferMode:'all'},{transferLines:'x'.repeat(161)}, {arrowMode:'invalid'}, {arrowOnDuration:0}, {arrowOffDuration:30.1}, {arrowOnDuration:'1.5'}, {displayMode:'scroll-all'}]) {
      expect(() => parseProject(JSON.stringify({...DEFAULT_STATE,...patch})), JSON.stringify(patch)).toThrow();
    }
  });

  test('only the exact old default arrival template receives its missing final period', () => {
    const oldDefault="We're now at the terminal station:{stationEn}.Doors will open on the {doorEn}";
    const migrated=parseProject(JSON.stringify({...DEFAULT_STATE, terminalArrivalEn:oldDefault}));
    expect(buildMessageParts({...migrated, phase:'arriving', nextStation:'港城路', nextStationEn:'Gangcheng Road'}).english).toBe("We're now at the terminal station:Gangcheng Road.Doors will open on the right.");
    const custom=parseProject(JSON.stringify({...DEFAULT_STATE, terminalArrivalEn:'My custom {stationEn}'}));
    expect(buildMessageParts({...custom, phase:'arriving', nextStation:'港城路', nextStationEn:'Gangcheng Road'}).english).toBe('My custom Gangcheng Road');
  });
});

describe('edited names in visible route stations', () => {
  test.each([
    ['06C02','  世纪大道 ','  My Century Avenue  ',['2','4','9']],
    ['04A02',' 宜山路  ','  My Yishan Road ',['3','9']],
  ])('%s overlays the current station while retaining transfers and canonical topology', (presetId,nextStation,nextStationEn,transfers) => {
    const state={...DEFAULT_STATE,presetId:presetId as string,nextStation:nextStation as string,nextStationEn:nextStationEn as string};
    const visible=getVisibleStations(state);
    expect(visible.find(station=>station.zh===nextStation)).toEqual({zh:nextStation,en:nextStationEn,transfers});
    expect(getRouteStations(state).find(station=>station.zh===state.nextStation.trim())?.en).toBe(presetId==='06C02'?'Century Avenue':'Yishan Road');
    expect(visible.filter(station=>station.zh!==nextStation).every(station=>station.zh===station.zh.trim())).toBe(true);
  });
});
