/** Train presets, route and announcement resolution, and validation for saved projects. */
import type { MetroLine, OrdinaryAnnouncementTemplates, Station, StudioState, TrainPreset } from './model';
import { ARROW_DIMENSION_LIMITS, BACK_SCREEN_STYLES, HOLD_TEXT_STYLE, LED_LEVEL, LED_WIDTHS, LEGACY_LED_LIMITS, LEGACY_STAGE_LABELS } from './model';
import { CATALOG } from './catalog';
import { PIS_EVIDENCE } from './pis-evidence';
import { ROUTE_UPDATES } from './route-data';
import { TRAIN_NICKNAMES } from './nicknames';
import { DISPLAY_PROFILES } from './display-profiles';
import { getService16AnnouncementPrefix, getService16Stations } from './service16';
import { DIRECTIONAL_TRANSFER_STATION, usesExitTransfer } from './exit-transfers';
import { parsePronunciations } from './station-pronunciation';

const stations = (items: string): Station[] => items.split('|').map(item => {
  const [zh, en, transfers] = item.split('~');
  return { zh, en, ...(transfers ? { transfers: transfers.split(',') } : {}) };
});
export const LINES: MetroLine[] = [
  { id: '6', name: '6号线', color: '#d80068', stations: stations('东方体育中心~Oriental Sports Center~8,11|灵岩南路~South Lingyan Road|上南路~Shangnan Road|华夏西路~West Huaxia Road|高青路~Gaoqing Road|东明路~Dongming Road~13|高科西路~West Gaoke Road~7|临沂新村~Linyi Xincun|上海儿童医学中心~Shanghai Children’s Medical Center|蓝村路~Lancun Road~4|浦电路~Pudian Road|世纪大道~Century Avenue~2,4,9|源深体育中心~Yuanshen Sports Center|民生路~Minsheng Road~18|北洋泾路~Beiyangjing Road|德平路~Deping Road|云山路~Yunshan Road~14|金桥路~Jinqiao Road|博兴路~Boxing Road|五莲路~Wulian Road|巨峰路~Jufeng Road~12|东靖路~Dongjing Road|五洲大道~Wuzhou Avenue|洲海路~Zhouhai Road|外高桥保税区南~South Waigaoqiao Free Trade Zone|航津路~Hangjin Road|外高桥保税区北~North Waigaoqiao Free Trade Zone|港城路~Gangcheng Road~10') },
  { id: '1', name: '1号线', color: '#e3002b', stations: stations('莘庄~Xinzhuang~5|上海南站~Shanghai South Railway Station~3,15|徐家汇~Xujiahui~9,11|常熟路~Changshu Road~7|陕西南路~South Shaanxi Road~10,12|一大会址·黄陂南路~Site of the First CPC National Congress · South Huangpi Road~14|人民广场~People’s Square~2,8|新闸路~Xinzha Road|汉中路~Hanzhong Road~12,13|上海火车站~Shanghai Railway Station~3,4|富锦路~Fujin Road') },
  { id: '2', name: '2号线', color: '#7fba00', stations: stations('蟠祥路·国家会计学院~Panxiang Road · National Accounting Institute|虹桥火车站~Hongqiao Railway Station~10,17|中山公园~Zhongshan Park~3,4|静安寺~Jing’an Temple~7,14|南京西路~West Nanjing Road~12,13|人民广场~People’s Square~1,8|南京东路~East Nanjing Road~10|陆家嘴~Lujiazui~14|东昌路~Dongchang Road|世纪大道~Century Avenue~4,6,9|上海科技馆~Shanghai Science and Technology Museum|龙阳路~Longyang Road~7,16,18|浦东1号2号航站楼~Pudong Airport Terminal 1&2') },
  { id: '3', name: '3号线', color: '#f8cc00', stations: stations('上海南站~Shanghai South Railway Station|宜山路~Yishan Road|虹桥路~Hongqiao Road|延安西路~West Yan’an Road|中山公园~Zhongshan Park|金沙江路~Jinshajiang Road|曹杨路~Caoyang Road|镇坪路~Zhenping Road|上海火车站~Shanghai Railway Station|江杨北路~North Jiangyang Road') },
  { id: '4', name: '4号线', color: '#5c2a88', stations: stations('宜山路~Yishan Road|虹桥路~Hongqiao Road|中山公园~Zhongshan Park|曹杨路~Caoyang Road|上海火车站~Shanghai Railway Station|海伦路~Hailun Road|大连路~Dalian Road|浦东大道~Pudong Avenue|世纪大道~Century Avenue~2,6,9|浦电路~Pudian Road|蓝村路~Lancun Road~6|塘桥~Tangqiao|南浦大桥~Nanpu Bridge|西藏南路~South Xizang Road|大木桥路~Damuqiao Road|上海体育场~Shanghai Stadium|上海体育馆~Shanghai Indoor Stadium|宜山路~Yishan Road') },
  { id: '5', name: '5号线', color: '#a35cab', stations: stations('莘庄~Xinzhuang|春申路~Chunshen Road|银都路~Yindu Road|颛桥~Zhuanqiao|北桥~Beiqiao|剑川路~Jianchuan Road|东川路~Dongchuan Road|奉贤新城~Fengxian Xincheng') },
  { id: '7', name: '7号线', color: '#ed6f00', stations: stations('美兰湖~Meilan Lake|顾村公园~Gucun Park|上海大学~Shanghai University|镇坪路~Zhenping Road|长寿路~Changshou Road|昌平路~Changping Road|静安寺~Jing’an Temple~2,14|常熟路~Changshu Road|肇嘉浜路~Zhaojiabang Road|花木路~Huamu Road') },
  { id: '8', name: '8号线', color: '#0099d8', stations: stations('市光路~Shiguang Road|四平路~Siping Road|虹口足球场~Hongkou Football Stadium|曲阜路~Qufu Road|人民广场~People’s Square~1,2|大世界~Dashijie~14|老西门~Laoximen~10|陆家浜路~Lujiabang Road~9|西藏南路~South Xizang Road~4|中华艺术宫~China Art Museum|东方体育中心~Oriental Sports Center~6,11|沈杜公路~Shendu Highway') },
  { id: '9', name: '9号线', color: '#71c8e8', stations: stations('上海松江站~Shanghai Songjiang Railway Station|松江大学城~Songjiang University Town|七宝~Qibao|宜山路~Yishan Road|徐家汇~Xujiahui~1,11|肇嘉浜路~Zhaojiabang Road~7|嘉善路~Jiashan Road~12|打浦桥~Dapuqiao|马当路~Madang Road~13|陆家浜路~Lujiabang Road~8|小南门~Xiaonanmen|商城路~Shangcheng Road|世纪大道~Century Avenue~2,4,6|杨高中路~Middle Yanggao Road~18|芳甸路~Fangdian Road|蓝天路~Lantian Road|曹路~Caolu') },
  { id: '10', name: '10号线', color: '#c6afd4', stations: stations('虹桥火车站~Hongqiao Railway Station|虹桥路~Hongqiao Road|交通大学~Jiao Tong University~11|上海图书馆~Shanghai Library|陕西南路~South Shaanxi Road~1,12|新天地~Xintiandi~13|老西门~Laoximen~8|豫园~Yuyuan Garden~14|南京东路~East Nanjing Road~2|天潼路~Tiantong Road~12|四川北路~North Sichuan Road|海伦路~Hailun Road~4|四平路~Siping Road~8|江湾体育场~Jiangwan Stadium|基隆路~Jilong Road') },
  { id: '11', name: '11号线', color: '#871c2b', stations: stations('嘉定北~Jiading North|南翔~Nanxiang|真如~Zhenru|曹杨路~Caoyang Road|隆德路~Longde Road|江苏路~Jiangsu Road|交通大学~Jiao Tong University|徐家汇~Xujiahui|东方体育中心~Oriental Sports Center|罗山路~Luoshan Road|迪士尼~Disney Resort') },
  { id: '12', name: '12号线', color: '#007b69', stations: stations('七莘路~Qixin Road|龙华~Longhua|嘉善路~Jiashan Road|陕西南路~South Shaanxi Road|南京西路~West Nanjing Road|汉中路~Hanzhong Road|曲阜路~Qufu Road|天潼路~Tiantong Road|国际客运中心~International Cruise Terminal|巨峰路~Jufeng Road|金海路~Jinhai Road') },
  { id: '13', name: '13号线', color: '#e89bb5', stations: stations('金运路~Jinyun Road|金沙江路~Jinshajiang Road|隆德路~Longde Road|长寿路~Changshou Road|汉中路~Hanzhong Road|自然博物馆~Shanghai Natural History Museum|南京西路~West Nanjing Road|淮海中路~Middle Huaihai Road|新天地~Xintiandi|马当路~Madang Road|张江路~Zhangjiang Road') },
  { id: '14', name: '14号线', color: '#808b35', stations: stations('封浜~Fengbang|真如~Zhenru~11|武宁路~Wuning Road~13|武定路~Wuding Road|静安寺~Jing’an Temple~2,7|一大会址·黄陂南路~Site of the First CPC National Congress · South Huangpi Road~1|大世界~Dashijie~8|豫园~Yuyuan Garden~10|陆家嘴~Lujiazui~2|浦东大道~Pudong Avenue~4|源深路~Yuanshen Road|昌邑路~Changyi Road~18|歇浦路~Xiepu Road|云山路~Yunshan Road~6|桂桥路~Guiqiao Road') },
  { id: '15', name: '15号线', color: '#b6a17b', stations: stations('顾村公园~Gucun Park|祁安路~Qi’an Road|古浪路~Gulang Road|上海西站~Shanghai West Railway Station|梅岭北路~North Meiling Road|大渡河路~Daduhe Road~13|长风公园~Changfeng Park|娄山关路~Loushanguan Road~2|红宝石路~Hongbaoshi Road|桂林路~Guilin Road~9|上海南站~Shanghai South Railway Station~1,3|紫竹高新区~Zizhu High-Tech Park') },
  { id: '16', name: '16号线', color: '#7ac9c0', stations: stations('龙阳路~Longyang Road|华夏中路~Middle Huaxia Road|罗山路~Luoshan Road|周浦东~Zhoupu East|鹤沙航城~Heshahangcheng|航头东~Hangtou East|新场~Xinchang|野生动物园~Wild Animal Park|惠南~Huinan|惠南东~Huinan East|书院~Shuyuan|临港大道~Lingang Avenue|滴水湖~Dishui Lake') },
  { id: '17', name: '17号线', color: '#b85b60', stations: stations('虹桥火车站~Hongqiao Railway Station|诸光路~Zhuguang Road|蟠龙路~Panlong Road|徐盈路~Xuying Road|徐泾北城~Xujingbeicheng|嘉松中路~Middle Jiasong Road|赵巷~Zhaoxiang|汇金路~Huijin Road|青浦新城~Qingpu Xincheng|漕盈路~Caoying Road|淀山湖大道~Dianshanhu Avenue|朱家角~Zhujiajiao|东方绿舟~Oriental Land|西岑~Xicen') },
  { id: '18', name: '18号线', color: '#c4984f', stations: stations('康文路~Kangwen Road|呼兰路~Hulan Road~1|爱辉路~Aihui Road|长江西路~West Changjiang Road|通南路~Tongnan Road|长江南路~South Changjiang Road~3|殷高路~Yingao Road|上海财经大学~Shanghai University of Finance and Economics|复旦大学~Fudan University|国权路~Guoquan Road~10|抚顺路~Fushun Road|江浦路~Jiangpu Road~8|江浦公园~Jiangpu Park~12|平凉路~Pingliang Road|丹阳路~Danyang Road|昌邑路~Changyi Road~14|民生路~Minsheng Road~6|杨高中路~Middle Yanggao Road~9|迎春路~Yingchun Road|龙阳路~Longyang Road~2,7,16|芳芯路~Fangxin Road|北中路~Beizhong Road|莲溪路~Lianxi Road~13|御桥~Yuqiao~11|康桥~Kangqiao|周浦~Zhoupu|繁荣路~Fanrong Road|沈梅路~Shenmei Road|鹤涛路~Hetao Road|下沙~Xiasha|航头~Hangtou') },
  // 规划站序和换乘 https://www.shanghai.gov.cn/nw15343/20260827/4e90432266924139b00ebfdd685e548b.html
  // 英文站名参考 https://touch.shio.gov.cn/jsp/zfxw_detail.jsp?id=20241120200610896
  {
    id: '22', name: '22号线', color: '#7c3298',
    stations: stations([
      '金吉路~Jinji Road~9',
      '申江路~Shenjiang Road~12',
      '高宝路~Gaobao Road',
      '凌空北路~North Lingkong Road',
      '长兴岛~Changxing Island',
      '陈家镇~Chenjia Town',
      '东滩~Dongtan',
      "裕安~Yu'an",
    ].join('|')),
  },
];
for(const line of LINES)if(ROUTE_UPDATES[line.id])Object.assign(line,ROUTE_UPDATES[line.id]);
for(const line of LINES)for(const station of [...line.stations,...(line.branches?.flatMap(branch=>branch.stations)??[])])if(station.zh==='龙阳路')station.maglev=true;

function preset(id: string, line: string, alias: string, style: TrainPreset['style'], ledColor: string, description: string, fidelity = '结构示意 · 细节待核验'): TrainPreset {
  return { id, name: id, line, alias, style, ledColor, description, fidelity, manufacturer: '详见车型资料', era: '运营车型参考', source: `https://zh.wikipedia.org/wiki/上海轨道交通${line}号线` };
}
export const PRESETS: TrainPreset[] = [
  preset('06C01','6','早期阿尔斯通','paper','#f4b83d','门上纸质线路图；早期车内无贯通道 LED。此预设连接处显示“未配置”，电视为通用示意。'),
  {...preset('06C02','6','纸花木兰','paper','#ffc22e','门上为纸质线路图。电视依照实拍，左侧播放视频，右侧在白底上显示站名。','车厢实拍参考 · 字库与时序近似'),manufacturer:'北车长春轨道客车',era:'2009—2010 年制造'},
  {...preset('06C03','6','电花木兰','dots','#ffc22e','门上为单点闪灯线路图。电视依照实拍，左侧播放视频，右侧在白底上显示站名。','车厢实拍参考 · 字库与时序近似'),manufacturer:'北车长春轨道客车',era:'2011—2012 年制造'},
  {...preset('06C04','6','新一代花木兰','lcd','#ff4a35','门上 LCD 动态线路图，贯通道及中部红色 LED。','结构有资料 · LCD版式为近似'),manufacturer:'中车长春轨道客车',era:'2018—2020 年制造'},
  preset('01A05','1','经典纸质图','paper','#ff4e38','纸质线路图与端部红色 LED 的结构模拟，改造后的不同批次可能不同。'),
  preset('01A06','1','LCD 增购列车','lcd','#ff4e38','LCD 线路图、端部及中部红色 LED 的近似示意。'),
  preset('02A02','2','经典八节编组','dots','#ffb52e','闪灯线路图和 LED 示意，具体改造批次待补充。'),
  preset('02A05','2','增购列车','lcd','#ff4e38','LCD 动态信息屏通用示意，具体车号版本待核验。'),
  preset('03A02','3','窗上信息屏','lcd','#ff4e38','LCD 路线图、红色 LED；部分车窗上方配 LCD 信息屏，版式为示意。'),
  preset('04A01','4','环线经典型','dots','#ffb52e','闪灯线路图、LED 与电视示意。'),
  preset('05C02','5','六节编组','lcd','#ff4e38','门上 LCD 动态图与车内 LED 的通用近似版式。'),
  preset('07A01','7','经典型','dots','#ffb52e','闪灯线路图、贯通道 LED 与电视示意。'),
  preset('08C01','8','阿尔斯通','dots','#ffb52e','门上线路图及车内电视的通用示意。'),
  preset('08C04','8','LCD 线路图','lcd','#ff5939','LCD 路线图，贯通道和中部橘红色 LED。','结构有资料 · LCD版式为近似'),
  preset('09A01','9','经典型','paper','#ffb52e','早期纸质线路图、LED 和电视的近似示意，改造状态待核验。'),
  preset('09A04','9','新一代列车','lcd','#ff4e38','LCD 路线图与 LED 的通用模拟，具体版式待核验。'),
  preset('10A01','10','全自动驾驶','dots','#ffb52e','闪灯线路图和 LED 的通用模拟。'),
  preset('10A02','10','增购列车','lcd','#ff4e38','LCD 路线图与 LED 的通用模拟，具体版式待核验。'),
  preset('11A01','11','经典型','dots','#ffb52e','闪灯线路图、LED 和电视的近似示意。'),
  preset('12A01','12','六节 A 型','dots','#ffb52e','闪灯线路图、LED 和电视的近似示意。'),
  preset('13A01','13','六节 A 型','dots','#ffb52e','闪灯线路图、LED 和电视的近似示意。'),
  {...preset('14A01','14','全自动八节 A 型','lcd','#ff4e38','宽幅 LCD 动态线路图、车内液晶信息屏的近似布局。','实拍可参考 · 版式为近似'),manufacturer:'中车南京浦镇车辆'},
  preset('15A01','15','全自动六节 A 型','lcd','#ff4e38','LCD 信息屏通用示意，车窗/门上具体布局待核验。'),
  preset('16A01','16','市域快线','lcd','#ff4e38','LCD 线路图与 LED 通用示意，支持普通车、大站车与直达车停站及播报。'),
  preset('17A01','17','六节 A 型','lcd','#ff4e38','LCD 动态线路图、LED 的近似示意。'),
  preset('18A01','18','全自动六节 A 型','lcd','#ff4e38','宽幅 LCD 线路图与液晶信息屏通用示意。')
];
for (const entry of CATALOG) {
  if (PRESETS.some(p => p.id === entry.id)) continue;
  PRESETS.push(preset(entry.id, entry.line, `${entry.status} · 通用示意`, 'lcd', '#ff4e38', `${entry.alias}。此车型仅收录目录，尚无经核验的专用 PIS 模板，暂用通用 LCD 版式示意。`, `${entry.status} · PIS待核验`));
}
for (const item of PRESETS) {
  if (item.id === '06C01') item.gangwayDisplay='none';
  if (PIS_EVIDENCE[item.id]) Object.assign(item,PIS_EVIDENCE[item.id]);
  const display=DISPLAY_PROFILES[item.id];
  if(display){item.ledProfile=display.ledProfile;item.ledColor=display.ledColor??item.ledColor;item.backToBackDisplay=display.backToBackDisplay;item.defaultArrowPosition=display.defaultArrowPosition??item.defaultArrowPosition;if(display.description)item.description+=` ${display.description}`;if(display.ledProfile!=='classic'){item.gangwayDisplay='led';item.fidelity='线路图参考现有资料 · LED 按所提供的样式模拟 · 字库近似';}}
  const nickname=TRAIN_NICKNAMES[item.id];
  if(nickname){item.nicknames=nickname.names;item.nicknameStatus=nickname.status;item.nicknameSource=nickname.source;}
  if (item.line !== '6') item.description+=' 电视使用共享模板，实车版式待核验。';
}
export const getPreset = (id: string): TrainPreset => PRESETS.find(p => p.id === id) ?? PRESETS[1];
export const getDisplayPreset = (state: StudioState): TrainPreset => getPreset(state.displayPresetId ?? state.presetId);
export const getBackToBackStyle = (state: StudioState) =>
  state.backToBackStyle ?? DISPLAY_PROFILES[getDisplayPreset(state).id]?.defaultBackToBackStyle ?? 'dual';

// Use only the resolved display settings. Line 22 has its own route, metadata and evidence.
const template18A02 = getPreset('18A02');
PRESETS.push({
  id: '22-TEMP-18A02',
  line: '22',
  name: '22号线临时样式',
  alias: '崇明线 · 暂用 18A02 样式',
  manufacturer: '中车株洲电力机车',
  era: '2026 年首批列车交付',
  style: template18A02.style,
  ledColor: template18A02.ledColor,
  ledProfile: template18A02.ledProfile,
  gangwayDisplay: template18A02.gangwayDisplay,
  backToBackDisplay: template18A02.backToBackDisplay,
  defaultArrowPosition: template18A02.defaultArrowPosition,
  description: '门上 LCD 动态线路图、红色单行 LED 和水平开门箭头暂沿用 18A02 样式，电视使用共享模板。线路色采用近似紫色，站序和规划换乘按公开资料录入，英文站名采用公开译名供参考。',
  source: 'https://www.gzw.sh.gov.cn/shgzw_zxzx_gqdt/20260710/0585f389eb024441abbb1f9cd199c578.html',
  fidelity: '临时模拟 · 车厢 PIS 待核验',
});

export const getLine = (id: string): MetroLine => LINES.find(l => l.id === id) ?? LINES[0];
export const TERMINAL_ARRIVAL_DEFAULTS = {
  chinese:'终点站{station}到了。开{door}边门。请全体乘客下车。',
  english:"We're now at the terminal station:{stationEn}.Doors will open on the {doorEn}."
};
export const TERMINAL_NEXT_DEFAULTS = {
  chinese:'本次列车终点站{terminal}。下一站终点站{station}，开{door}边门。',
  english:'Next stop is the terminal station:{stationEn}.Doors will open on the {doorEn}.'
};
export const SERVICE_HOLD_MESSAGE = {
  chinese: '乘客们，本次列车因故将稍作停留，请您耐心等待，谢谢配合。',
  english: 'Attention please. The train will be stationary here for a short time. Please be patient. Thank you.',
} as const;
export const DEFAULT_STATE: StudioState = {
  timelineCooldownSeconds: undefined,
  version: 1, presetId: '06C02', displayPresetId: undefined, nextStation: '世纪大道', nextStationEn: 'Century Avenue',
  direction: '港城路', terminal: '港城路', terminalEn: '', terminalFollowsDirection: undefined, doorSide: 'right',
  arrowPosition: 'right', arrowMode: 'auto', arrowOnDuration: 1.5, arrowOffDuration: 1.5,
  ledTextColor: undefined, arrowColor: undefined, arrowShaftLength: undefined, arrowShaftThickness: undefined,
  ledTextBrightness: LED_LEVEL.default, ledTextContrast: LED_LEVEL.default,
  arrowBrightness: LED_LEVEL.default, arrowContrast: LED_LEVEL.default,
  arrowHeadLength: undefined, arrowHeadWidth: undefined,
  speed: 354, tvSpeed: 354, backToBackSpeed: 354, scrollStart: 'text', scrollStartPercent: 0,
  marqueePauseEnabled: undefined, marqueePauseSeconds: 0, thinChineseLed: false,
  gangwayWidth: LED_WIDTHS.gangway.default, backToBackWidth: LED_WIDTHS.backToBack.default,
  duration: 20, fontScale: 1, gap: 4, sound: false, loop: true, volume: .8,
  customMessage: '', ordinaryTemplates: undefined, phase: 'next', stationLabel: '下一站', stationLabelEn: 'Next station',
  terminalLabel: '终点站', terminalLabelEn: 'Terminal Station', terminalArrivalMode: 'auto',
  terminalArrivalZh: TERMINAL_ARRIVAL_DEFAULTS.chinese, terminalArrivalEn: TERMINAL_ARRIVAL_DEFAULTS.english,
  terminalNextZh: TERMINAL_NEXT_DEFAULTS.chinese, terminalNextEn: TERMINAL_NEXT_DEFAULTS.english,
  transferMode: 'auto', transferLines: '', routeBranch: '', neighborMode: 'auto',
  previousStation: '', previousStationEn: '', followingStation: '', followingStationEn: '',
  ringDirection: 'outer', showTerminal: true, displayMode: 'normal', singleLineSequence: 'separate',
  serviceMode16: 'local', backToBackEnabled: true, backToBackStyle: undefined,
  backToBackMessageZh: '', backToBackMessageEn: '',
  legacyAnnouncement: false, legacyEnglish: true, gangwayLanguage: 'both',
  legacyTerminalGap: undefined, legacyNextGap: undefined, legacyStageSeconds: undefined,
  serviceHold: false, serviceHoldFont: HOLD_TEXT_STYLE.font, serviceHoldFontSize: HOLD_TEXT_STYLE.fontSize,
  serviceHoldTextColor: HOLD_TEXT_STYLE.textColor, serviceHoldBackground: HOLD_TEXT_STYLE.background,
};

export function isLegacyLine6(preset: string | Pick<StudioState, 'presetId'>): boolean {
  const id = typeof preset === 'string' ? preset : preset.presetId;
  return id === '06C02' || id === '06C03';
}

export function getRingDirection(state:StudioState):'内圈'|'外圈' {
  return state.ringDirection ? state.ringDirection==='inner'?'内圈':'外圈' : state.direction.trim()==='内圈'?'内圈':'外圈';
}

export function shouldShowTerminal(state:StudioState):boolean {
  return state.showTerminal ?? getPreset(state.presetId).line!=='4';
}

export function isTerminalStation(state:StudioState):boolean {
  const selected=state.nextStation.trim();
  if(!selected)return false;
  const terminal=(state.terminal || state.direction).trim();
  if(getPreset(state.presetId).line==='4')return shouldShowTerminal(state)&&selected===terminal;
  if(selected===terminal)return true;
  const route=getOrderedRouteStations(state);
  if(route.some(station=>station.zh===terminal))return false;
  if(selected===route.at(-1)?.zh)return true;
  if(selected!==route[0]?.zh)return false;
  // With a custom direction and terminal, older branch scenes can match either endpoint.
  const physical=getPhysicalRouteStations(state),direction=state.direction.trim();
  return direction!==physical[0]?.zh && direction!==physical.at(-1)?.zh;
}

export function isTerminalAnnouncement(state:StudioState):boolean {
  if(state.terminalArrivalMode==='off')return false;
  return state.terminalArrivalMode==='on' || isTerminalStation(state);
}

export function isTerminalArrival(state:StudioState):boolean {
  return state.phase==='arriving' && isTerminalAnnouncement(state);
}

function parseCustomTransferLines(text: string): string[] {
  // Keep spaces inside a line name together before splitting space-separated entries.
  const normalized = text.normalize('NFKC').replace(/\bline\s+(?=\d)/gi, 'Line').replace(/(\d)\s*号\s*线/g, '$1号线');
  return normalized.split(/[,、;\s]+/).flatMap(part => {
    const match = /^(?:line(\d+)|(\d+)(?:号线)?)$/i.exec(part);
    return match ? [match[1] ?? match[2]] : [];
  });
}

export function getTransferLines(state:StudioState):string[] {
  if(state.transferMode==='off')return [];
  // Stay on the selected physical route: equal station names on other lines
  // (for example 浦电路) do not establish an interchange.
  const raw=state.transferMode==='custom'
    ? parseCustomTransferLines(state.transferLines ?? '')
    : getPhysicalRouteStations(state).filter(station=>station.zh===state.nextStation.trim()).flatMap(station=>station.transfers??[]);
  const ownLine=getPreset(state.presetId).line;
  const known=new Set(LINES.map(line=>line.id));
  return [...new Set(raw.filter(id=>/^\d+$/.test(id)).map(Number).filter(id=>Number.isSafeInteger(id)&&id>0).map(String))]
    .filter(id=>id!==ownLine && known.has(id)).sort((a,b)=>Number(a)-Number(b));
}

export function hasMaglevTransfer(state:StudioState):boolean {
  return state.transferMode!=='off' && getPhysicalRouteStations(state).some(station=>station.zh===state.nextStation.trim()&&station.maglev);
}

type AnnouncementParts = { chinese: string; english: string };

function categorizeTransfers(state: StudioState): { inStation: string[]; exit: string[] } {
  const ownLine = getPreset(state.presetId).line;
  const station = state.nextStation.trim();
  const inStation: string[] = [];
  const exit: string[] = [];
  for (const line of getTransferLines(state)) {
    (usesExitTransfer(station, ownLine, line) ? exit : inStation).push(line);
  }
  return { inStation, exit };
}

export function getInStationTransferLines(state: StudioState): string[] {
  return categorizeTransfers(state).inStation;
}

export function getExitTransferLines(state: StudioState): string[] {
  return categorizeTransfers(state).exit;
}

function formatEnglishLines(lines: readonly string[]): string {
  return formatEnglishList(lines.map(id => `Line ${id}`));
}

function formatEnglishList(names: readonly string[]): string {
  return names.length < 2 ? names.join('') : names.slice(0, -1).join(', ') + ' and ' + names.at(-1);
}

/** Use the historical ticket wording requested for the simulated announcement. */
export function buildExitTransferAnnouncement(state: StudioState, lines = getExitTransferLines(state)): AnnouncementParts {
  return state.phase === 'next' ? formatExitTransferAnnouncement(state, lines) : { chinese: '', english: '' };
}

function formatExitTransferAnnouncement(state: StudioState, lines: readonly string[]): AnnouncementParts {
  if (!lines.length) return { chinese: '', english: '' };
  const directional = state.nextStation.trim() === DIRECTIONAL_TRANSFER_STATION;
  const stationGuideZh = directional ? '本站部分方向可站内换乘，请留意站内指引。' : '';
  const stationGuideEn = directional ? 'In-station transfer is available in some directions. Please follow the signs. ' : '';
  return {
    chinese: `${stationGuideZh}乘客持有效车票，可在出站后30分钟内，一票换乘${lines.map(id => `${id}号线`).join('，')}，享受连续计费。持单程票，需重新购票。`,
    english: `${stationGuideEn}Passengers holding the valid tickets can transfer to ${formatEnglishLines(lines)} and enjoy the continuous fare calculation within 30 minutes after exiting station. Those with the single ticket need to purchase new tickets for transfer.`,
  };
}

function getTransferAnnouncement(lines: readonly string[], maglev: boolean): AnnouncementParts {
  const chinese=`${lines.length?`可换乘${lines.map(id=>`${id}号线`).join('，')}。`:''}${maglev?'可转乘磁浮线。':''}`;
  const english=`${lines.length?`You can transfer to ${formatEnglishLines(lines)}.`:''}${maglev?`${lines.length?' ':''}You can transfer to the Maglev.`:''}`;
  return { chinese, english };
}

function transferBeforeDoor(preset: TrainPreset): boolean {
  return ['14', '15', '18'].includes(preset.line);
}

/** Speech cues describe the selected station during both its approach and its arrival. */
export function getSpeechTransferParts(state: StudioState) {
  const blank = { chinese: '', english: '' };
  if (state.serviceHold || state.transferMode === 'off') return { afterPrefix: blank, full: blank, beforeDoor: false };
  const { inStation, exit } = categorizeTransfers(state);
  const maglev = hasMaglevTransfer(state);
  const ordinary = getTransferAnnouncement(inStation, maglev);
  const exitNotice = formatExitTransferAnnouncement(state, exit);
  const full = { chinese: ordinary.chinese + exitNotice.chinese, english: [ordinary.english, exitNotice.english].filter(Boolean).join(' ') };
  // A generic transfer recording cannot introduce exit-only interchanges. Use the full exit notice for those.
  if (!inStation.length && !maglev) return { afterPrefix: blank, full, beforeDoor: false };
  const zh = [...inStation.map(id => `${id}号线`), ...(maglev ? ['磁浮线'] : [])].join('，');
  const en = formatEnglishList([...inStation.map(id => `Line ${id}`), ...(maglev ? ['the Maglev'] : [])]);
  return { afterPrefix: {
    chinese: exitNotice.chinese ? zh + '。' + exitNotice.chinese : zh,
    english: exitNotice.english ? en + '. ' + exitNotice.english : en,
  }, full, beforeDoor: transferBeforeDoor(getPreset(state.presetId)) };
}

/** Expand placeholders on the operating line, then insert automatic interchange text where needed. */
export type SpokenNames = Partial<Record<'station'|'stationEn'|'terminal'|'terminalEn', string>> & {
  serviceStop?: (station: string) => string;
};
function renderAnnouncement(templates: AnnouncementParts, state: StudioState, includeTransfers: boolean, names?: SpokenNames): AnnouncementParts {
  const transfers = includeTransfers ? categorizeTransfers(state) : { inStation: [], exit: [] };
  const transfer = getTransferAnnouncement(transfers.inStation, includeTransfers && hasMaglevTransfer(state));
  const exit = formatExitTransferAnnouncement(state, transfers.exit);
  const preset = getPreset(state.presetId);
  const values = {
    terminal: names?.terminal ?? (state.terminal || state.direction),
    get terminalEn() { return names?.terminalEn ?? getTerminalEnglish(state); },
    station: names?.station || state.nextStation || '自定义车站',
    stationEn: names?.stationEn || state.nextStationEn || 'Custom station',
    door: state.doorSide === 'right' ? '右' : '左',
    doorEn: state.doorSide,
    get ring() { return preset.line === '4' ? getRingDirection(state) : ''; },
    get servicePrefix() { return preset.line === '16' ? getService16AnnouncementPrefix(state, getOrderedRouteStations(state), names?.serviceStop) : ''; },
    transfer: transfer.chinese + exit.chinese,
    transferEn: [transfer.english, exit.english].filter(Boolean).join(' '),
  };
  const substitute = (template: string) => template.trim()
    ? template.replace(/\{(terminal|terminalEn|station|stationEn|door|doorEn|ring|servicePrefix|transfer|transferEn)\}/g,
        (_match, key: keyof typeof values) => values[key])
    : '';
  const chinese = substitute(templates.chinese);
  const english = substitute(templates.english);
  const beforeDoor = transferBeforeDoor(preset);
  const doorZh = `开${values.door}边门。`;
  const doorEn = `Doors will open on the ${values.doorEn}.`;
  const separator = english.includes('.Doors will') ? '' : ' ';
  const autoZh = chinese.trim() && !templates.chinese.includes('{transfer}');
  const autoEn = english.trim() && !templates.english.includes('{transferEn}');
  const ordinaryZh = !autoZh || !transfer.chinese ? chinese : beforeDoor && chinese.includes(doorZh)
    ? chinese.replace(doorZh, transfer.chinese + doorZh) : chinese + transfer.chinese;
  const ordinaryEn = !autoEn || !transfer.english ? english : beforeDoor && english.includes(doorEn)
    ? english.replace(doorEn, transfer.english + separator + doorEn) : english + separator + transfer.english;
  return {
    chinese: ordinaryZh + (autoZh ? exit.chinese : ''),
    english: autoEn && exit.english ? ordinaryEn + separator + exit.english : ordinaryEn,
  };
}

/** Built-in wording for the current train and service mode, shown in the template editor. */
export function getOrdinaryAnnouncementTemplates(state: StudioState): Required<OrdinaryAnnouncementTemplates> {
  const preset = getPreset(state.presetId);
  const terminal = shouldShowTerminal(state) ? '本次列车终点站{terminal}。' : '';
  const door = '开{door}边门。';
  const simpleArrival = preset.line === '4' || isLegacyLine6(preset.id) || preset.id === '09A02';
  const modern = preset.ledProfile === 'modern-single' || preset.ledProfile === 'modern-dual';
  const defaults = {
    nextZh: terminal + '下一站：{station}。' + door,
    nextEn: 'Next station: {stationEn}. Doors will open on the {doorEn}.',
    arrivalZh: '{station}到了。' + (modern && !simpleArrival ? door : ''),
    arrivalEn: "We're now at {stationEn}." + (simpleArrival ? '' : ' Doors will open on the {doorEn}.'),
  };
  if (preset.line === '16') {
    if (state.serviceMode16 === 'express') defaults.nextZh = '{servicePrefix}下一站：{station}，' + door;
    else if (state.serviceMode16 === 'direct') {
      defaults.nextZh = '{servicePrefix}下一站终点站{station}。' + door;
      defaults.nextEn = 'Next stop is the terminal station:{stationEn}.Doors will open on the {doorEn}.';
    } else defaults.nextZh = terminal + '下一站{station}。' + door;
  } else if (preset.line === '4') {
    defaults.nextZh = '本次列车{ring}运行。' + defaults.nextZh;
  } else if (isLegacyLine6(preset.id)) {
    defaults.nextZh = terminal + '下一站{station}。' + door;
    defaults.nextEn = 'Next station:{stationEn}.Doors will open on the {doorEn}.';
  } else if (preset.id === '09A02') {
    defaults.nextZh = terminal + '下一站{station}。' + door;
  }
  return defaults;
}

export function buildMessageParts(state: StudioState, target: 'display' | 'speech' = 'display', names?: SpokenNames): AnnouncementParts {
  if (state.serviceHold) return SERVICE_HOLD_MESSAGE;
  if (state.customMessage.trim()) return { chinese: state.customMessage, english: '' };
  const includeTransfers = state.phase === 'next' || target === 'speech';
  if (isTerminalAnnouncement(state)) {
    if (state.phase === 'arriving') {
      return renderAnnouncement({
        chinese: state.terminalArrivalZh ?? TERMINAL_ARRIVAL_DEFAULTS.chinese,
        english: state.terminalArrivalEn ?? TERMINAL_ARRIVAL_DEFAULTS.english,
      }, state, includeTransfers, names);
    }
    let chinese = state.terminalNextZh ?? TERMINAL_NEXT_DEFAULTS.chinese;
    if (getPreset(state.presetId).line === '16' && chinese === TERMINAL_NEXT_DEFAULTS.chinese) {
      if (state.serviceMode16 === 'direct') chinese = '{servicePrefix}下一站终点站{station}。开{door}边门。';
      if (state.serviceMode16 === 'express') chinese = '{servicePrefix}下一站终点站{station}，开{door}边门。';
    }
    return renderAnnouncement({ chinese, english: state.terminalNextEn ?? TERMINAL_NEXT_DEFAULTS.english }, state, includeTransfers, names);
  }
  const defaults = getOrdinaryAnnouncementTemplates(state);
  const chosen = state.ordinaryTemplates?.[state.presetId];
  const zhKey = state.phase === 'next' ? 'nextZh' : 'arrivalZh';
  const enKey = state.phase === 'next' ? 'nextEn' : 'arrivalEn';
  return renderAnnouncement({
    chinese: chosen?.[zhKey] ?? defaults[zhKey],
    english: chosen?.[enKey] ?? defaults[enKey],
  }, state, includeTransfers, names);
}

export function buildMessage(state: StudioState): string {
  const {chinese,english} = buildMessageParts(state);
  if (!chinese || !english) return chinese || english;
  return `${chinese}${' '.repeat(state.gap)}${english}`;
}

export function getPhysicalRouteStations(state:StudioState):Station[] {
  const line = getLine(getPreset(state.presetId).line);
  const directionMatches=line.branches?.filter(b=>[b.stations[0].zh,b.stations.at(-1)!.zh].includes(state.direction.trim()))??[];
  const terminalMatches=line.branches?.filter(b=>[b.stations[0].zh,b.stations.at(-1)!.zh].includes(state.terminal.trim()))??[];
  const branch=line.branches?.find(b=>b.id===state.routeBranch) ?? (directionMatches.length===1?directionMatches[0]:undefined) ?? (terminalMatches.length===1?terminalMatches[0]:undefined) ?? directionMatches[0] ?? line.branches?.[0];
  const route=[...(branch?.stations ?? line.stations)];
  if(line.id==='4' && route.length>1 && route[0].zh===route.at(-1)!.zh)route.pop();
  return route;
}

export function getRouteStops(state:StudioState):{stations:Station[];reverse:boolean} {
  const route=getPhysicalRouteStations(state),line=getPreset(state.presetId).line;
  const reverse=line==='4'?getRingDirection(state)==='内圈':state.direction.trim()===route[0]?.zh;
  if(line!=='16')return {stations:route,reverse};
  const stops=getService16Stations(route,state.serviceMode16);
  const terminal=(state.terminal || state.direction).trim();
  const end=stops.findIndex(station=>station.zh===terminal);
  const start=reverse?stops.length-1:0;
  if(end<0 || end===start)return {stations:stops,reverse};
  return {stations:reverse?stops.slice(end):stops.slice(0,end+1),reverse};
}

/** Active service stops in physical track order, for fixed route maps. */
export function getRouteStations(state:StudioState):Station[] {
  return getRouteStops(state).stations;
}

/** Active service stops in travel order, from origin to destination. */
export function getOrderedRouteStations(state:StudioState):Station[] {
  const {stations,reverse}=getRouteStops(state);
  return reverse?stations.reverse():stations;
}

export function followsRouteTerminal(state: StudioState): boolean {
  const line = getLine(getPreset(state.presetId).line);
  if (line.id === '4') return false;
  if (state.terminalFollowsDirection !== undefined) return state.terminalFollowsDirection;
  const terminal = state.terminal.trim();
  if (!terminal || terminal === state.direction.trim()) return true;
  // Old scenes could retain the original endpoint after changing direction.
  // A separately edited name or translation is kept as a manual terminal.
  const initial = (line.branches?.find(branch => branch.id === state.routeBranch)?.stations ?? line.stations).at(-1)?.zh;
  return terminal === initial && !state.terminalEn?.trim() &&
    getPhysicalRouteStations(state).some(station => station.zh === state.direction.trim());
}

export function selectRouteDirection(state: StudioState, direction: string): StudioState {
  const line = getLine(getPreset(state.presetId).line);
  const name = direction.trim();
  const branches = line.branches?.filter(branch => branch.stations[0].zh === name || branch.stations.at(-1)?.zh === name);
  const next = {...state, direction};
  if (branches?.length === 1) next.routeBranch = branches[0].id;
  if (line.id === '4' && (name === '内圈' || name === '外圈'))
    next.ringDirection = name === '内圈' ? 'inner' : 'outer';
  const follow = followsRouteTerminal(state);
  if (line.id !== '4') next.terminalFollowsDirection = follow;
  if (follow && getPhysicalRouteStations(next).some(station => station.zh === name) &&
      (state.terminal.trim() !== name || state.direction !== direction)) {
    next.terminal = direction;
    if (state.terminal.trim() !== name) next.terminalEn = '';
  }
  return next;
}

export function getAdjacentStations(state:StudioState):{previous:Station|null;following:Station|null} {
  const route=getOrderedRouteStations(state),index=route.findIndex(s=>s.zh===state.nextStation.trim());
  if(index<0)return {previous:null,following:null};
  if(getPreset(state.presetId).line==='4')return {previous:route[(index-1+route.length)%route.length],following:route[(index+1)%route.length]};
  return {previous:route[index-1]??null,following:route[index+1]??null};
}

export function getVisibleStations(state: StudioState): Station[] {
  const route=getOrderedRouteStations(state),index=route.findIndex(s=>s.zh===state.nextStation.trim());
  if(state.neighborMode==='custom'||index<0)return [
    {zh:state.previousStation || '上一站',en:state.previousStationEn || 'Previous station'},
    {zh:state.nextStation || '自定义车站',en:state.nextStationEn || 'Custom station'},
    {zh:state.followingStation || '下一站',en:state.followingStationEn || 'Following station'}
  ];
  route[index]={...route[index],zh:state.nextStation,en:state.nextStationEn||'Custom station'};
  if(getPreset(state.presetId).line==='4')return Array.from({length:Math.min(7,route.length)},(_,i)=>route[(index-2+i+route.length)%route.length]);
  const start = Math.max(0, Math.min(index - 2, route.length - 7));
  return route.slice(start, start + 7);
}

export function selectDisplayPreset(state: StudioState, displayPresetId?: string): StudioState {
  const previous = getDisplayPreset(state);
  const next = getPreset(displayPresetId ?? state.presetId);
  const arrowPosition = state.arrowPosition === (previous.defaultArrowPosition ?? 'right')
    ? next.defaultArrowPosition ?? 'right'
    : state.arrowPosition;
  return { ...state, displayPresetId, arrowPosition };
}

export function selectPreset(state: StudioState, presetId: string): StudioState {
  const next = getPreset(presetId);
  const previousLine = getPreset(state.presetId).line;
  const arrowPosition = state.displayPresetId || next.id === state.presetId
    ? state.arrowPosition
    : next.defaultArrowPosition ?? 'right';
  if (previousLine === next.line) return { ...state, presetId: next.id, arrowPosition };
  const drafts = { ...state.customMessageDrafts };
  const customMessage = drafts[next.line] ?? '';
  delete drafts[next.line];
  if (state.customMessage) drafts[previousLine] = state.customMessage;
  else delete drafts[previousLine];
  const line = getLine(next.line);
  const route=next.line==='16'?getService16Stations(line.stations,state.serviceMode16):line.stations;
  const station = route[Math.floor(route.length / 2)];
  const terminal = next.line==='4'?'宜山路':line.stations.at(-1)!.zh;
  return { ...state, presetId: next.id, nextStation: station.zh, nextStationEn: station.en, direction: next.line === '4' ? '外圈' : terminal, terminal, terminalEn:'', terminalFollowsDirection:next.line!=='4', customMessage, customMessageDrafts: Object.keys(drafts).length ? drafts : undefined, arrowPosition,routeBranch:line.branches?.[0]?.id??'',neighborMode:'auto',previousStation:'',previousStationEn:'',followingStation:'',followingStationEn:'',ringDirection:'outer',showTerminal:next.line!=='4' };
}

export function displayState(state: StudioState): StudioState {
  // Resolve before adding display placeholders, so a blank input cannot become a terminal match only in rendered frames.
  return { ...state, terminalArrivalMode:isTerminalAnnouncement(state)?'on':'off', nextStation: state.nextStation || '自定义车站', nextStationEn: state.nextStationEn || 'Custom station', terminal: state.terminal || state.direction };
}

export function getTerminalEnglish(state:StudioState):string {
  if (state.terminalEn !== undefined && state.terminalEn !== '') return state.terminalEn;
  const name = state.terminal || state.direction;
  const line=getLine(getPreset(state.presetId).line);
  const match = (line.branches?.flatMap(b=>b.stations)??line.stations).find(s=>s.zh === name.trim());
  return match ? `${name.match(/^\s*/)?.[0] ?? ''}${match.en}${name.match(/\s*$/)?.[0] ?? ''}` : name;
}

function parseAnnouncementFields(value: unknown, label: string, presetId?: string): OrdinaryAnnouncementTemplates {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error(`项目的${label}${presetId ? '车型或' : ''}格式无效。`);
  const entry = value as Record<string, unknown>;
  const fields: OrdinaryAnnouncementTemplates = {};
  for (const key of ['nextZh', 'nextEn', 'arrivalZh', 'arrivalEn'] as const) {
    const field = entry[key];
    if (field === undefined) continue;
    if (typeof field !== 'string' || field.length > 2000)
      throw new Error(`项目的${label}文字无效或过长${presetId ? `（${presetId}）` : ''}。`);
    fields[key] = field;
  }
  return fields;
}

function parseAnnouncementTemplates(value: unknown, label: string): Record<string, OrdinaryAnnouncementTemplates> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error(`项目的${label}格式无效。`);
  const parsed: Record<string, OrdinaryAnnouncementTemplates> = {};
  for (const [presetId, entry] of Object.entries(value)) {
    if (!PRESETS.some(preset => preset.id === presetId))
      throw new Error(`项目的${label}车型或格式无效。`);
    parsed[presetId] = parseAnnouncementFields(entry, label, presetId);
  }
  return parsed;
}

export function parseProject(json: string): StudioState {
  let value: unknown;
  try { value = JSON.parse(json); } catch { throw new Error('项目文件不是有效的 JSON。'); }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('项目格式不正确。');
  const s = value as Record<string, unknown>;
  if (s.version !== 1 || !PRESETS.some(p => p.id === s.presetId)) throw new Error('项目版本或车型不受支持。');
  if (s.displayPresetId !== undefined && !PRESETS.some(p => p.id === s.displayPresetId))
    throw new Error('项目中的 PIS 屏幕样式车型不受支持。');
  for (const [key, max] of [['nextStation',100],['nextStationEn',160],['direction',100],['terminal',100],['customMessage',2000]] as const) {
    if (typeof s[key] !== 'string' || (s[key] as string).length > max) throw new Error(`项目的 ${key} 文字无效或过长。`);
  }
  for (const [key, min, max] of [['duration',3,120],['speed',1,800],['fontScale',.6,1.6],['gap',0,20],['volume',0,1]] as const) {
    if (typeof s[key] !== 'number' || !Number.isFinite(s[key]) || (s[key] as number) < min || (s[key] as number) > max) throw new Error(`项目的 ${key} 数值超出范围。`);
  }
  if (!Number.isInteger(s.gap) || typeof s.sound !== 'boolean' || typeof s.loop !== 'boolean' || !['left','right'].includes(s.doorSide as string) || !['left','right','both','hidden','none'].includes(s.arrowPosition as string) || !['next','arriving'].includes(s.phase as string)) throw new Error('项目的播放或开门设置无效。');
  const timelineCooldown = s.timelineCooldownSeconds;
  if (timelineCooldown !== undefined && (typeof timelineCooldown !== 'number' || !Number.isFinite(timelineCooldown) ||
      timelineCooldown < 0 || timelineCooldown > 1200)) throw new Error('项目的连续报站冷却时长无效。');
  for (const key of ['tvSpeed', 'backToBackSpeed']) {
    const speed = s[key];
    if (speed !== undefined && (typeof speed !== 'number' || !Number.isFinite(speed) || speed < 1 || speed > 800))
      throw new Error('项目滚动速度须在 1–800 px/s 之间。');
  }
  for (const [scope, range] of Object.entries(LED_WIDTHS)) {
    const width = s[scope + 'Width'];
    if (width !== undefined && (typeof width !== 'number' || !Number.isInteger(width) || width % 2 !== 0 || width < range.min || width > range.max))
      throw new Error('项目的 LED 屏幕宽度无效。');
  }
  for (const [key, max] of Object.entries(ARROW_DIMENSION_LIMITS)) {
    const dots = s[key];
    if (dots !== undefined && (typeof dots !== 'number' || !Number.isInteger(dots) || dots < 1 || dots > max))
      throw new Error('项目的箭头点阵尺寸无效。');
  }
  for (const [key, label] of [['ledTextColor', 'LED 文字颜色'], ['arrowColor', '箭头颜色'],
      ['serviceHoldTextColor', '停留提示文字颜色'], ['serviceHoldBackground', '停留提示背景颜色']] as const) {
    const color = s[key];
    if (color === '') delete s[key];
    else if (color !== undefined && (typeof color !== 'string' || !/^#[0-9a-f]{6}$/i.test(color)))
      throw new Error(`项目的${label}无效。`);
  }
  if (s.scrollStart !== undefined && s.scrollStart !== 'text' && s.scrollStart !== 'blank')
    throw new Error('项目的滚动开始位置无效。');
  const startPercent = s.scrollStartPercent;
  if (startPercent !== undefined && (typeof startPercent !== 'number' || !Number.isInteger(startPercent) || startPercent < 0 || startPercent > 100))
    throw new Error('文字起始位置须在 0%–100% 之间。');
  for (const key of ['ledTextBrightness', 'ledTextContrast', 'arrowBrightness', 'arrowContrast']) {
    const level = s[key];
    if (level !== undefined && (typeof level !== 'number' || !Number.isInteger(level) || level < LED_LEVEL.min || level > LED_LEVEL.max))
      throw new Error(`LED 亮度与对比度须在 ${LED_LEVEL.min}%–${LED_LEVEL.max}% 之间。`);
  }
  const pauseSeconds = s.marqueePauseSeconds;
  if (pauseSeconds !== undefined && pauseSeconds !== 0 &&
      (typeof pauseSeconds !== 'number' || !Number.isFinite(pauseSeconds) || pauseSeconds < .1 || pauseSeconds > 10))
    throw new Error('项目的滚动段间停顿时间无效。');
  for (const key of ['terminalEn','stationLabel','stationLabelEn','terminalLabel','terminalLabelEn','previousStation','previousStationEn','followingStation','followingStationEn','routeBranch'] as const) {
    if (s[key] !== undefined && (typeof s[key] !== 'string' || (s[key] as string).length > 160)) throw new Error(`项目的 ${key} 文字无效或过长。`);
  }
  for(const key of ['backToBackMessageZh','backToBackMessageEn','terminalArrivalZh','terminalArrivalEn','terminalNextZh','terminalNextEn'])if(s[key]!==undefined&&(typeof s[key]!=='string'||(s[key] as string).length>2000))throw new Error(`项目的 ${key} 文字无效或过长。`);
  if(s.transferLines!==undefined&&(typeof s.transferLines!=='string'||s.transferLines.length>160))throw new Error('项目的 transferLines 文字无效或过长。');
  for(const key of ['arrowOnDuration','arrowOffDuration'])if(s[key]!==undefined&&(typeof s[key]!=='number'||!Number.isFinite(s[key])||s[key]<.1||s[key]>30))throw new Error(`项目的 ${key} 数值超出范围。`);
  for (const key of ['showTerminal','backToBackEnabled','marqueePauseEnabled','thinChineseLed',
      'terminalFollowsDirection','legacyAnnouncement','legacyEnglish','serviceHold']) {
    if (s[key] !== undefined && typeof s[key] !== 'boolean') throw new Error(`项目的 ${key} 设置无效。`);
  }
  const holdSize = s.serviceHoldFontSize;
  if (holdSize !== undefined && (typeof holdSize !== 'number' || !Number.isFinite(holdSize) ||
      holdSize < HOLD_TEXT_STYLE.minFontSize || holdSize > HOLD_TEXT_STYLE.maxFontSize))
    throw new Error('项目的停留提示字号无效。');
  for (const key of ['legacyTerminalGap', 'legacyNextGap']) {
    const gap = s[key];
    if (gap !== undefined && (typeof gap !== 'number' || !Number.isInteger(gap) ||
        gap < LEGACY_LED_LIMITS.gap.min || gap > LEGACY_LED_LIMITS.gap.max))
      throw new Error('项目的老老八报站间距无效。');
  }
  if (s.legacyStageSeconds !== undefined) {
    const durations = s.legacyStageSeconds;
    if (!durations || typeof durations !== 'object' || Array.isArray(durations) ||
        Object.entries(durations).some(([stage, seconds]) =>
          !Object.hasOwn(LEGACY_STAGE_LABELS, stage) || typeof seconds !== 'number' || !Number.isFinite(seconds) ||
          seconds < LEGACY_LED_LIMITS.seconds.min || seconds > LEGACY_LED_LIMITS.seconds.max))
      throw new Error('项目的老老八分段时长无效。');
  }
  for (const [key, allowed] of [['backToBackStyle', Object.keys(BACK_SCREEN_STYLES)],
      ['gangwayLanguage', ['both','zh','en']], ['serviceHoldFont', ['sans','serif','mono']]] as const) {
    if (s[key] !== undefined && !allowed.includes(s[key] as never)) throw new Error(`项目的 ${key} 设置无效。`);
  }
  for(const [key,allowed] of [['neighborMode',['auto','custom']],['ringDirection',['inner','outer']],['displayMode',['normal','zh-static-en-scroll','bilingual-static','bilingual-scroll']],['singleLineSequence',['separate','follow']],['serviceMode16',['local','express','direct']],['terminalArrivalMode',['auto','on','off']],['transferMode',['auto','custom','off']],['arrowMode',['auto','steady','blink','off']]] as const)if(s[key]!==undefined&&!allowed.includes(s[key] as never))throw new Error(`项目的 ${key} 设置无效。`);
  const read=Object.fromEntries(Object.entries(DEFAULT_STATE).map(([key,fallback]) => [key,s[key] === undefined ? fallback : s[key]])) as unknown as StudioState;
  const drafts = s.customMessageDrafts;
  if (drafts !== undefined) {
    if (!drafts || typeof drafts !== 'object' || Array.isArray(drafts) ||
        Object.entries(drafts).some(([lineId, message]) =>
          !LINES.some(line => line.id === lineId) || typeof message !== 'string' || message.length > 2000)) {
      throw new Error('项目的分线路滚动文案草稿无效或过长。');
    }
    read.customMessageDrafts = drafts as Record<string, string>;
  }
  if (s.ordinaryTemplates !== undefined) read.ordinaryTemplates = parseAnnouncementTemplates(s.ordinaryTemplates, '普通报站模板');
  if (s.aiSpeechText !== undefined) read.aiSpeechText = parseAnnouncementFields(s.aiSpeechText, 'AI 播报文案');
  if (s.pronunciations !== undefined) read.pronunciations = parsePronunciations(s.pronunciations);
  if (s.aiSpeechTemplates !== undefined) read.aiSpeechTemplates = parseAnnouncementTemplates(s.aiSpeechTemplates, 'AI 普通报站模板');
  if (s.tvSpeed === undefined) read.tvSpeed = read.speed;
  if (s.backToBackSpeed === undefined) read.backToBackSpeed = read.speed;
  if(s.ringDirection===undefined)read.ringDirection=read.direction.trim()==='内圈'?'inner':'outer';
  if(s.showTerminal===undefined)read.showTerminal=getPreset(read.presetId).line!=='4';
  if(read.terminalArrivalEn===TERMINAL_ARRIVAL_DEFAULTS.english.slice(0,-1))read.terminalArrivalEn=TERMINAL_ARRIVAL_DEFAULTS.english;
  if (followsRouteTerminal(read) && read.terminal.trim() !== read.direction.trim() &&
      getPhysicalRouteStations(read).some(station => station.zh === read.direction.trim())) {
    read.terminal = read.direction;
    read.terminalEn = '';
  }
  return read;
}
