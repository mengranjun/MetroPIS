/** 校验终点判断、下一站和到站措辞、占位符及项目兼容。 */
import {describe,expect,test} from 'vitest';
import {DEFAULT_STATE,PRESETS,buildMessageParts,displayState,isTerminalAnnouncement,isTerminalArrival,isTerminalStation,parseProject,TERMINAL_ARRIVAL_DEFAULTS} from '../src/data';
import type {StudioState} from '../src/model';

const arriving:StudioState={...DEFAULT_STATE,phase:'arriving',nextStation:'港城路',nextStationEn:'Gangcheng Road'};

describe('generated next-station wording',()=>{
  test('all models use Next station in their next-station English',()=>{
    for(const preset of PRESETS){
      const parts=buildMessageParts({...DEFAULT_STATE,presetId:preset.id});
      expect(parts.english,preset.id).toContain('Next station:');
      expect(parts.english,preset.id).not.toMatch(/Next stop/i);
    }
  });
  test('generic models distinguish next station from actual arrival',()=>{
    for(const presetId of ['01A05','02A05','03A02','07A01','18A01'])for(const phase of ['next','arriving'] as const){
      const parts=buildMessageParts({...DEFAULT_STATE,presetId,phase});
      if(phase==='next'){
        expect(parts.chinese).toContain('下一站');
        expect(parts.english).toContain('Next station:');
      }else{
        expect(parts.chinese).toContain('世纪大道到了。');expect(parts.chinese).not.toContain('下一站');
        expect(parts.english).toContain("We're now at Century Avenue.");expect(parts.english).not.toContain('Next station:');
      }
    }
  });
});

describe('terminal arrival templates',()=>{
  test('automatic endpoint arrival uses the requested bilingual template and door side',()=>{
    expect(isTerminalArrival(arriving)).toBe(true);
    expect(buildMessageParts(arriving)).toEqual({chinese:'终点站港城路到了。开右边门。请全体乘客下车。',english:"We're now at the terminal station:Gangcheng Road.Doors will open on the right."});
    expect(buildMessageParts({...arriving,doorSide:'left'}).chinese).toContain('开左边门。');
    expect(buildMessageParts({...arriving,doorSide:'left'}).english).toContain('on the left.');
    expect(isTerminalArrival({...arriving,phase:'next'})).toBe(false);
    expect(isTerminalStation({...arriving,phase:'next'})).toBe(true);
    expect(isTerminalAnnouncement({...arriving,phase:'next'})).toBe(true);
    expect(isTerminalArrival({...arriving,nextStation:'世纪大道'})).toBe(false);
  });
  test('selected branches and custom terminals determine automatic detection',()=>{
    for(const [presetId,routeBranch,end,sibling] of [['05C02','minhang','闵行开发区','奉贤新城'],['10A02','hangzhong','航中路','虹桥火车站'],['11A02','huaqiao','花桥','嘉定北']]){
      const state={...arriving,presetId,routeBranch,terminal:'自定终点',direction:'自定义方向',nextStation:end};
      expect(isTerminalArrival(state)).toBe(true);expect(isTerminalArrival({...state,nextStation:sibling})).toBe(false);
    }
    expect(isTerminalArrival({...arriving,terminal:'  自定终点 ',nextStation:' 自定终点  '})).toBe(true);
    expect(isTerminalArrival({...arriving,terminal:'',direction:'世纪大道',nextStation:'世纪大道'})).toBe(true);
    expect(isTerminalArrival({...arriving,nextStation:' '})).toBe(false);
  });
  test('ring service ignores physical endpoints unless an explicit terminal matches',()=>{
    const state={...arriving,presetId:'04A02',nextStation:'宜山路',terminal:'宜山路',showTerminal:false};
    expect(isTerminalArrival(state)).toBe(false);
    expect(isTerminalArrival({...state,showTerminal:true})).toBe(true);
    expect(isTerminalArrival({...state,showTerminal:true,terminal:'虹桥路'})).toBe(false);
    expect(isTerminalArrival({...state,phase:'next',terminalArrivalMode:'on'})).toBe(false);
    expect(isTerminalAnnouncement({...state,phase:'next',terminalArrivalMode:'on'})).toBe(true);
    expect(buildMessageParts({...state,showTerminal:true}).chinese).not.toMatch(/内圈|外圈/);
  });
  test('force, disable and full literal override preserve their intent',()=>{
    expect(isTerminalArrival({...arriving,phase:'next',nextStation:'自定站',terminalArrivalMode:'on'})).toBe(false);
    expect(isTerminalAnnouncement({...arriving,phase:'next',nextStation:'自定站',terminalArrivalMode:'on'})).toBe(true);
    expect(isTerminalArrival({...arriving,terminalArrivalMode:'off'})).toBe(false);
    expect(buildMessageParts({...arriving,terminalArrivalMode:'off'}).chinese).toBe('港城路到了。');
    expect(buildMessageParts({...arriving,customMessage:'  手写整段文案  '})).toEqual({chinese:'  手写整段文案  ',english:''});
  });
  test('editable templates substitute raw padded names and literal dollars safely',()=>{
    const state={...arriving,nextStation:"  自定$&$`$'  ",nextStationEn:'  My $& Station  ',terminalArrivalMode:'on' as const,terminalArrivalZh:'{station}|{station}|{door}|{unknown}',terminalArrivalEn:'{stationEn}|{doorEn}'};
    expect(buildMessageParts(state)).toEqual({chinese:`${state.nextStation}|${state.nextStation}|右|{unknown}`,english:'  My $& Station  |right'});
    expect(buildMessageParts({...state,terminalArrivalZh:'',terminalArrivalEn:''})).toEqual({chinese:'',english:''});
  });
  test('renderer normalization and message preview agree on detection',()=>{
    for(const state of [{...arriving,terminal:'',direction:'世纪大道',nextStation:'世纪大道'},{...arriving,terminal:'',direction:'自定义车站',nextStation:''}]){
      expect(isTerminalArrival(displayState(state))).toBe(isTerminalArrival(state));
      expect(buildMessageParts(displayState(state))).toEqual(buildMessageParts(state));
    }
  });
});

describe('terminal project compatibility',()=>{
  test('old files receive defaults and all new fields survive a roundtrip',()=>{
    const old={...DEFAULT_STATE} as Record<string,unknown>;for(const key of ['terminalArrivalMode','terminalArrivalZh','terminalArrivalEn'])delete old[key];
    const read=parseProject(JSON.stringify(old));expect(read.terminalArrivalMode).toBe('auto');
    expect(read.terminalArrivalZh).toBe(TERMINAL_ARRIVAL_DEFAULTS.chinese);expect(read.terminalArrivalEn).toBe(TERMINAL_ARRIVAL_DEFAULTS.english);
    const state={...arriving,terminalArrivalMode:'on' as const,terminalArrivalZh:'  {station}  ',terminalArrivalEn:''};
    expect(parseProject(JSON.stringify(state))).toEqual(state);
  });
  test('invalid mode, type, null or oversized template is rejected',()=>{
    for(const patch of [{terminalArrivalMode:'bad'},{terminalArrivalZh:null},{terminalArrivalEn:5},{terminalArrivalZh:'x'.repeat(2001)}])expect(()=>parseProject(JSON.stringify({...DEFAULT_STATE,...patch}))).toThrow();
  });
});
