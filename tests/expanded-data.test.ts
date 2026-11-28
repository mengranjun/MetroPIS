/** 校验可编辑相邻站、环线方向、支线和车型专用报站。 */
import {describe,expect,test} from 'vitest';
import {DEFAULT_STATE,buildMessageParts,getAdjacentStations,getRouteStations,getVisibleStations,getTerminalEnglish,parseProject,selectPreset,shouldShowTerminal} from '../src/data';

describe('editable neighbours and ring service',()=>{
  test('all lines keep both manually specified neighbours and their padding',()=>{
    for(let line=1;line<=18;line++){
      const ids:Record<number,string>={1:'01A06',2:'02A05',3:'03A02',4:'04A02',5:'05C02',6:'06C02',7:'07A02',8:'08C04',9:'09A02',10:'10A02',11:'11A02',12:'12A02',13:'13A02',14:'14A01',15:'15A01',16:'16A01',17:'17A01',18:'18A01'};
      const state={...selectPreset(DEFAULT_STATE,ids[line]),nextStation:'  自定站',nextStationEn:'  My Station',neighborMode:'custom' as const,previousStation:' 前一站',previousStationEn:' Before',followingStation:' 后一站',followingStationEn:' After'};
      expect(getVisibleStations(state).map(s=>[s.zh,s.en])).toEqual([[' 前一站',' Before'],['  自定站','  My Station'],[' 后一站',' After']]);
    }
  });
  test('unknown auto station uses a following-station placeholder instead of inventing a terminal neighbour',()=>{
    const stations=getVisibleStations({...DEFAULT_STATE,nextStation:'新建站'});
    expect(stations.map(s=>s.zh)).toEqual(['上一站','新建站','下一站']);
  });
  test('ring service defaults to circulation without terminal and can opt a custom terminal in',()=>{
    const ring=selectPreset(DEFAULT_STATE,'04A02');
    expect(shouldShowTerminal(ring)).toBe(false);
    const hidden=buildMessageParts({...ring,ringDirection:'inner',terminal:'  自定终点'});
    expect(hidden.chinese).toContain('本次列车内圈运行。');
    expect(hidden.chinese).not.toContain('终点');
    const shown=buildMessageParts({...ring,ringDirection:'outer',showTerminal:true,terminal:'  自定终点'});
    expect(shown.chinese).toContain('本次列车外圈运行。');expect(shown.chinese).toContain('终点站  自定终点');
  });
  test('ring arrival omits circulation and English never announces it',()=>{
    for(const presetId of ['04A01','04A02'])for(const ringDirection of ['inner','outer'] as const){
      const state={...DEFAULT_STATE,presetId,ringDirection,showTerminal:false,nextStation:'杨树浦路',nextStationEn:'Yangshupu Road'};
      const next=buildMessageParts({...state,phase:'next'}),arrived=buildMessageParts({...state,phase:'arriving'});
      expect(next.chinese).toContain(`本次列车${ringDirection==='inner'?'内':'外'}圈运行。`);
      expect(arrived.chinese).toBe('杨树浦路到了。');
      expect(arrived.english).toBe("We're now at Yangshupu Road.");
      expect(next.english).not.toMatch(/circle|running/i);
    }
  });
  test('a ring arrival omits the destination prefix even when its terminal card is enabled',()=>{
    const parts=buildMessageParts({...DEFAULT_STATE,presetId:'04A02',phase:'arriving',ringDirection:'inner',showTerminal:true,terminal:' 自定终点 ',nextStation:'杨树浦路'});
    expect(parts.chinese).toBe('杨树浦路到了。');expect(parts.chinese).not.toMatch(/终点站|内圈|外圈|运行/);expect(parts.english).not.toMatch(/circle|running/i);
  });
  test('hidden terminals leave ordinary automatic announcements too',()=>{
    const parts=buildMessageParts({...DEFAULT_STATE,showTerminal:false,terminal:'绝不能泄露'});
    expect(parts.chinese).not.toContain('绝不能泄露');expect(parts.chinese).not.toContain('终点');
  });
  test('the photographed modern LED families include the Chinese door instruction',()=>{
    for(const presetId of ['06C04','18A01','18A02','02A05','09A03','09A04','01A06','01A07']){
      expect(buildMessageParts({...DEFAULT_STATE,presetId,doorSide:'right'}).chinese).toContain('开右边门。');
      expect(buildMessageParts({...DEFAULT_STATE,presetId,doorSide:'left'}).chinese).toContain('开左边门。');
    }
  });
  test('old ring JSON derives circulation and terminal visibility without discarding saved content',()=>{
    const state={...DEFAULT_STATE,presetId:'04A02',direction:'内圈',terminal:'宜山路'} as Record<string,unknown>;
    for(const key of ['displayMode','ringDirection','showTerminal','neighborMode','previousStation','previousStationEn','followingStation','followingStationEn','routeBranch','backToBackEnabled','backToBackMessageZh','backToBackMessageEn'])delete state[key];
    const read=parseProject(JSON.stringify(state));
    expect(read.ringDirection).toBe('inner');expect(read.showTerminal).toBe(false);expect(read.displayMode).toBe('normal');expect(read.terminal).toBe('宜山路');
    expect(()=>parseProject(JSON.stringify({...read,displayMode:'invalid'}))).toThrow();
  });
});

describe('complete branch routes',()=>{
  test.each([
    ['05C02','minhang','闵行开发区',['东川路','金平路','华宁路','文井路','闵行开发区']],
    ['10A02','hangzhong','航中路',['航中路','紫藤路','龙柏新村','龙溪路']],
    ['11A02','huaqiao','花桥',['花桥','光明路','兆丰路','安亭']],
  ])('%s routes include the branch in physical order', (presetId,routeBranch,direction,sequence)=>{
    const route=getRouteStations({...DEFAULT_STATE,presetId:presetId as string,routeBranch:routeBranch as string,direction:direction as string});
    const names=route.map(s=>s.zh);expect(names).toContain(direction);
    expect(names.join('|')).toContain((sequence as string[]).join('|'));
  });
  test('branch neighbours do not jump across the other branch',()=>{
    const state={...DEFAULT_STATE,presetId:'05C02',routeBranch:'minhang',direction:'闵行开发区',nextStation:'金平路'};
    expect(getAdjacentStations(state)).toMatchObject({previous:{zh:'东川路'},following:{zh:'华宁路'}});
    expect(getRouteStations(state).some(s=>s.zh==='奉贤新城')).toBe(false);
  });
  test('older branch projects infer the unique terminal and fill its English name',()=>{
    const state={...DEFAULT_STATE,presetId:'05C02',routeBranch:'',direction:'莘庄',terminal:' 闵行开发区 '};
    expect(getRouteStations(state).some(s=>s.zh==='闵行开发区')).toBe(true);
    expect(getTerminalEnglish(state)).toBe(' Minhang Development Zone ');
  });
  test('4 wraps in the official inner/outer order at Yishan Road',()=>{
    const outer={...DEFAULT_STATE,presetId:'04A02',nextStation:'宜山路',ringDirection:'outer' as const};
    expect(getRouteStations(outer)).toHaveLength(26);
    expect(getAdjacentStations(outer)).toMatchObject({previous:{zh:'虹桥路'},following:{zh:'上海体育馆'}});
    expect(getAdjacentStations({...outer,ringDirection:'inner'})).toMatchObject({previous:{zh:'上海体育馆'},following:{zh:'虹桥路'}});
  });
});
