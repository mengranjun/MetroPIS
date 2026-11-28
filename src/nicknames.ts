/** 保存车型别称、原始来源和核验状态。 */
/**
 * Researched 2026-11-14; see docs/nickname-verification-2026-11-14.md.
 * These are informal names, never official vehicle model designations.
 * verified: a manufacturer/operator also uses the name for this vehicle batch.
 * community: an original railfan record or identified community source uses it.
 * unverified: no sufficiently supported batch-specific nickname found.
 * The first name is the preferred short label; nicknames need not be unique.
 */
export type TrainNickname = {
  names: string[];
  status: 'verified' | 'community' | 'unverified';
  source: string;
  note?: string;
};

const departures = 'https://www.bilibili.com/video/BV1sW411P72s/';
const arrivals = 'https://www.bilibili.com/video/BV1hm4y1978C/';
const crrc = 'https://www.crrcgc.cc/crrcgc/2018-07/23/article_0CCA8E4BD69C4C21A80B664531A07030.html';

export const TRAIN_NICKNAMES: Record<string, TrainNickname> = {
  '01A01': { names: ['老老八'], status: 'community', source: 'https://www.bilibili.com/video/BV14CsNejETe/', note: '八节改造后的称呼；原六节DC01的“老老六”不作为本型号主名。' },
  '01A02': { names: ['伪八二世'], status: 'community', source: 'https://www.bilibili.com/video/BV1JR4y177zG/' },
  '01A03': { names: ['老八'], status: 'community', source: 'https://www.bilibili.com/video/BV1uiuTz5EkD/', note: '早期六节AC01的“老六”与当前八节型号分开。' },
  '01A04': { names: ['伪八'], status: 'community', source: 'https://www.bilibili.com/video/BV1Wa4y1N7bE/' },
  '01A05': { names: ['胖头鱼'], status: 'community', source: departures },
  '01A06': { names: ['钢铁侠', '辐射眼'], status: 'verified', source: crrc, note: '“钢铁侠”有制造商文章佐证；“辐射眼”为早期车迷称呼，另见核验文档。两者均为民间昵称。' },
  '01A07': { names: ['钢铁侠二世'], status: 'community', source: departures, note: '不能将01A06批次直接并入。' },
  '01A08': { names: [], status: 'unverified', source: 'https://zh.wikipedia.org/wiki/上海轨道交通1号线', note: '无统一别称；未找到可核实的独立昵称记录，不按批次序号推造“钢铁侠三世”。' },

  '02A01': { names: ['西瓜'], status: 'community', source: departures },
  '02A02': { names: ['青鱼'], status: 'community', source: departures, note: '“黑鱼”曾用于0243号车特定涂装，不能套用全型号。' },
  '02A03': { names: ['鲶鱼', '大青鲶鱼'], status: 'community', source: arrivals, note: '“鲶鱼”另见原创出站合集；同一型号存在两种常用写法。' },
  '02A04': { names: ['扩编鲶鱼', '小青鲶鱼'], status: 'community', source: 'https://www.bilibili.com/read/cv5598356/', note: '扩编后优先称“扩编鲶鱼”；“小青鲶鱼”常指原四节状态。原始实拍交叉核验见文档。' },
  '02A05': { names: ['绿灯侠'], status: 'verified', source: crrc, note: '制造商明确说明这是网友所取的民间昵称；非正式型号名。' },

  '03A01': { names: ['黄鱼'], status: 'community', source: departures },
  '03A02': { names: ['包公'], status: 'community', source: departures, note: '与04A02共享此昵称；不强行要求每个型号有独有别称。' },
  '04A01': { names: ['奶嘴'], status: 'community', source: departures },
  '04A02': { names: ['包公'], status: 'community', source: departures, note: '借调3号线的部分车辆另被称为“叛徒包公”；这是调配范围称呼，不代表所有04A02。' },

  '05C01': { names: ['番茄炒蛋'], status: 'community', source: departures },
  '05C02': { names: ['紫罗兰'], status: 'community', source: departures, note: '六节增购车，不能沿用05C01的“番茄炒蛋”。' },

  '06C01': { names: ['Kitty', 'Hello Kitty'], status: 'community', source: 'https://zh.wikipedia.org/wiki/上海轨道交通6号线', note: 'Kitty另有原创出站合集佐证；大小写变体不重复列出。' },
  '06C02': { names: ['纸花木兰', '花木兰'], status: 'community', source: departures, note: '“纸”区分早期纸图配置；短称“花木兰”另见原始实拍记录。' },
  '06C03': { names: ['电花木兰', '花木兰二世'], status: 'community', source: departures, note: '第二个名称另见原创进站合集；不能与06C02纸图批次混称。' },
  '06C04': { names: ['花木兰三世'], status: 'community', source: 'https://www.bilibili.com/video/BV1XJ411a7i9/' },

  '07A01': { names: ['芬达'], status: 'community', source: departures },
  '07A02': { names: ['邦迪'], status: 'community', source: departures },
  '07A03': { names: ['邦迪二世'], status: 'community', source: 'https://www.bilibili.com/video/BV1Sg4y1M7nu/' },

  '08C01': { names: ['蓝精灵'], status: 'community', source: departures },
  '08C02': { names: ['纸泥鳅', '泥鳅'], status: 'community', source: departures, note: '“泥鳅”另见原创进站合集；借调6号线不改变原车型身份。' },
  '08C03': { names: ['电泥鳅', '泥鳅二世'], status: 'community', source: departures, note: '第二个名称另见原创进站合集。' },
  '08C04': { names: ['泥鳅三世'], status: 'community', source: 'https://www.bilibili.com/video/BV1Vt411A75o/' },

  '09A01': { names: ['蚕宝宝'], status: 'community', source: departures },
  '09A02': { names: ['坂田'], status: 'community', source: departures, note: '“坂”为此民间称呼的常见写法，保留原始实拍用字。' },
  '09A03': { names: ['创可贴'], status: 'community', source: departures },
  '09A04': { names: ['创可贴二世'], status: 'community', source: 'https://www.bilibili.com/video/BV1BC411h7gR/' },
  '09ASY': { names: ['电气男孩'], status: 'community', source: 'https://www.bilibili.com/video/BV1YE421N7hS/', note: '0952号历史实验车，亦见SH09/09ASH写法；“电器男孩”为部分整理页异写，不作为首选。' },

  '10A01': { names: ['热带鱼'], status: 'community', source: departures },
  '10A02': { names: ['热带鱼二世'], status: 'community', source: 'https://www.bilibili.com/video/BV1kf4y1X7sR/' },
  '11A01': { names: ['奶咖'], status: 'community', source: departures },
  '11A02': { names: ['伪咖'], status: 'community', source: 'https://www.bilibili.com/video/av46462246/', note: '原始实拍区分11A02“伪咖”与11A03“奶咖二世”。' },
  '11A03': { names: ['奶咖二世'], status: 'community', source: 'https://www.bilibili.com/video/BV11Z4y1s7ED/' },

  '12A01': { names: ['雪碧'], status: 'community', source: departures },
  '12A02': { names: ['雪碧二世'], status: 'community', source: departures },
  '12A03': { names: ['雪碧三世'], status: 'community', source: arrivals },
  '12A04': { names: [], status: 'unverified', source: 'https://zh.wikipedia.org/wiki/上海轨道交通12号线', note: '无统一别称；社区车型表昵称栏为空，未按序号自行命名“雪碧四世”。' },

  '13A01': { names: ['奶粉'], status: 'community', source: departures },
  '13A02': { names: ['奶粉二世'], status: 'community', source: departures },
  '13A03': { names: ['奶粉三世'], status: 'community', source: 'https://v.youku.com/v_show/id_XNjU2Mzk1MzM1Ng==.html', note: '证据较弱：Leolele189视频标题使用“奶粉三世13063”，13063属13A03；仅核对到搜索收录标题，未能打开视频。镜像昵称栏与原站空栏存在差异，不算独立佐证。' },
  '14A01': { names: ['高达'], status: 'community', source: 'https://www.bilibili.com/video/BV1nM4y1F7oA/' },
  '15A01': { names: ['长鼻猴'], status: 'community', source: departures },

  '16A01': { names: ['抹茶'], status: 'community', source: departures, note: '原三节车及后续扩编/重联历史不等于16A02纯六节增购批次。' },
  '16A02': { names: ['抹茶二世'], status: 'community', source: 'https://www.bilibili.com/video/BV1AE411c7Lj/' },
  '16A03': { names: [], status: 'unverified', source: 'https://zh.wikipedia.org/wiki/上海轨道交通16号线', note: '无统一别称；本轮未找到可核实的型号昵称记录，不自行命名“抹茶三世”。' },
  '17A01': { names: ['西柚'], status: 'community', source: departures },
  '17A02': { names: ['西柚二世'], status: 'community', source: 'https://www.bilibili.com/video/BV1rf421Q76x/' },
  '18A01': { names: ['闪电侠'], status: 'community', source: 'https://www.bilibili.com/video/BV1Yv4y1o7Hd/', note: '用户给出的名称已获独立原始实拍及政务媒体收录佐证。' },
  '18A02': { names: ['闪电侠二世'], status: 'community', source: 'https://www.bilibili.com/video/BV1WE411c7b8/', note: '原作者持续更新的亲自拍摄合集将18A01、18A02分列；合集初发日期不代表此分P拍摄时间。' },
};
