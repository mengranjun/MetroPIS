import { useRef, useState, type KeyboardEvent, type Ref } from 'react';
import { BookOpen, Check, ExternalLink, Search, X } from 'lucide-react';
import { getLine, LINES, PRESETS } from './data';
import { IS_PAGES_BUILD } from './deployment';
import type { TrainPreset } from './model';
import { TRAIN_NICKNAMES } from './nicknames';
import './reference-library.css';

const pages = [['current', '当前车型'], ['catalog', '车型目录'], ['guide', '使用说明']] as const;
type Page = typeof pages[number][0];
type LibraryProps = {
  preset: TrainPreset;
  panelRef: Ref<HTMLElement>;
  onClose: () => void;
  onSelect: (id: string) => void;
  initialPage?: Page;
};

function SourceLink({ href, children }: { href: string; children: string }) {
  return <a href={href} target="_blank" rel="noreferrer">
    {children}<ExternalLink size={13} aria-hidden="true" />
  </a>;
}

function ModelNotes({ preset }: { preset: TrainPreset }) {
  const line = getLine(preset.line);
  const nickname = TRAIN_NICKNAMES[preset.id];
  const status = preset.nicknameStatus === 'verified' ? '制造商或运营方曾采用'
    : preset.nicknameStatus === 'community' ? '民间常用称呼' : '待核实';
  return <div className="ref-notes">
    <section className="ref-current">
      <h3><span className="ref-line"><i style={{ background: line.color }}/>{line.name}</span>{preset.id}</h3>
      <p>{preset.description}</p>
      <p className="source-confidence">{preset.fidelity}</p>
      <SourceLink href={preset.source}>{`打开 ${line.name} 车辆资料`}</SourceLink>
    </section>
    <section>
      <h3>车型别称</h3>
      <p>{preset.nicknames?.join(' / ') || '暂无已核实别称'}（{status}）</p>
      {nickname?.note && <p>{nickname.note}</p>}
      {preset.nicknameSource && <SourceLink href={preset.nicknameSource}>查看本车型别称来源</SourceLink>}
    </section>
    <section>
      <h3>模拟范围</h3>
      <p>屏幕结构参考公开资料。06C02 和 06C03 的黄色细点阵、绿色向下箭头，以及电视左侧视频、右侧白底站名的布局，均根据两张车厢实拍校正。右侧站名完整显示，省略拍摄时屏幕刷新造成的缺字。</p>
      <p>共享模板参考实车照片，按车型选用浅色嵌入式、黑框或黑玻璃端屏。门窗上方按设备显示双语纸图、闪灯图或 LCD。03A02 采用两排线路，10A02 采用斜排站名。借用屏幕样式时，站名、线路色和行车方向跟随运营线路。</p>
      <div className="ref-links">
        <SourceLink href="https://sghexport.shobserver.com/html/baijiahao/2023/06/28/1061528.html">上海交通 · 三类线路图</SourceLink>
        <SourceLink href="https://commons.wikimedia.org/wiki/File:LED_Screen_inside_the_new_trains_of_Shmetro_Line_8.jpg">8 号线端屏</SourceLink>
        <SourceLink href="https://commons.wikimedia.org/wiki/File:LCD_Route_Map_of_02A05-02115_train,_SHM.jpg">02A05 窗上屏</SourceLink>
        <SourceLink href="https://commons.wikimedia.org/wiki/File:LCD_screen_inside_Shanghai_Metro_10A02-10054.jpg">10A02 窗上屏</SourceLink>
      </div>
      <p>其他车型沿用同一电视模板。实车设备和画面时序可能因车型、批次或改造而异。部分车型采用通用示意，目录也包含历史车型，无法据此判断列车是否在役。</p>
      <p>逐车型核验记录见项目文件 <code>docs/pis-audit-lines-1-9.md</code> 和 <code>docs/pis-audit-lines-10-18.md</code>。</p>
    </section>
    <section>
      <h3>6 号线的四种配置</h3>
      <dl className="ref-comparison">
        <dt>06C01</dt><dd>早期列车无车内 LED 或闪灯线路图。</dd>
        <dt>06C02</dt><dd>纸质线路图，贯通道显示细笔画黄色点阵和绿色向下箭头。</dd>
        <dt>06C03</dt><dd>单点闪灯线路图，贯通道配黄色 LED。</dd>
        <dt>06C04</dt><dd>LCD 动态线路图，黑玻璃内有红色双行 LED 和绿色水平箭头，立柱另设背靠背屏。</dd>
      </dl>
      <div className="ref-links">
        <SourceLink href="https://2427junction.com/chinashanghai06.html">AC14 车内实拍参考</SourceLink>
        <SourceLink href="https://jtw.sh.gov.cn/xydt/20211022/c097055c569547889c743e9a944f29e9.html">上海交委移动电视报站文字说明</SourceLink>
      </div>
    </section>
    <section>
      <h3>18 号线站序</h3>
      <p>预设依据 2026 年 1 月 19 日的市政府资料，北端为康文路。计入通南路、长江西路、爱辉路、呼兰路、康文路五座新增车站后，共 31 站。江杨南路未列入此次开通站序。</p>
      <div className="ref-links">
        <SourceLink href="https://www.shanghai.gov.cn/nw17239/20260119/3d0f7925181544e589f8894a94b787f7.html">政府线路说明</SourceLink>
        <SourceLink href="https://touch.shio.gov.cn/jsp/zfxw_detail.jsp?id=20251229191716154">市新闻办英文站名</SourceLink>
      </div>
    </section>
  </div>;
}

const catalog = [...LINES].sort((a, b) => Number(a.id) - Number(b.id)).map(line => ({
  line,
  models: PRESETS.filter(p => p.line === line.id).sort((a, b) => a.id.localeCompare(b.id)),
}));

function ModelCatalog({ preset, onSelect }: Pick<LibraryProps, 'preset' | 'onSelect'>) {
  const [query, setQuery] = useState('');
  const [lineId, setLineId] = useState('');
  const search = useRef<HTMLInputElement>(null);
  const term = query.trim().normalize('NFKC').toLowerCase();
  const results = catalog.filter(({ line }) => !lineId || lineId === line.id)
    .map(({ line, models }) => ({
      line,
      models: models.filter(model => line.name === term || [model.id, model.name, model.alias, ...(model.nicknames ?? [])]
        .some(name => name.toLowerCase().includes(term))),
    })).filter(group => group.models.length);
  const count = results.reduce((sum, group) => sum + group.models.length, 0);

  return <div className="ref-directory">
    <div className="ref-filters">
      <label><Search size={16} aria-hidden="true"/>
        <input ref={search} type="search" aria-label="搜索车型或别称" placeholder="搜索车型或别称"
          value={query} onChange={e => setQuery(e.target.value)}
          onKeyDown={event => {
            if (event.key !== 'Escape' || !query || event.nativeEvent.isComposing) return;
            event.stopPropagation();
            event.preventDefault();
            setQuery('');
          }}/>
      </label>
      <select aria-label="按线路筛选车型" value={lineId} onChange={e => setLineId(e.target.value)}>
        <option value="">全部线路</option>
        {catalog.map(({ line }) => <option key={line.id} value={line.id}>{line.name}</option>)}
      </select>
    </div>
    <p role="status">{count ? `共 ${count} 款，选择后应用到当前场景。` : '未找到匹配车型，请更换关键词或线路。'}</p>
    <div className="ref-results" key={lineId + '/' + query}>
      {!count && <button type="button" className="button secondary" onClick={() => {
        setQuery(''); setLineId(''); search.current?.focus();
      }}>清除筛选</button>}
      {results.map(({ line, models }) => <section key={line.id}>
        <h3 className="ref-line"><i style={{ background: line.color }}/>{line.name}</h3>
        <div className="source-preset-list">
          {models.map(model => <button type="button" key={model.id}
            className={model.id === preset.id ? 'selected' : ''}
            aria-current={model.id === preset.id ? 'true' : undefined}
            onClick={() => onSelect(model.id)}>
            <strong>{model.id}{model.id === preset.id && <Check size={16} aria-hidden="true"/>}</strong>
            <span>{model.nicknames?.find(name => name.toLowerCase().includes(term)) || model.nicknames?.[0] || model.alias}</span>
          </button>)}
        </div>
      </section>)}
    </div>
  </div>;
}

function StudioGuide() {
  return <ol className="ref-guide">
    <li><h3>选择线路和车型</h3>
      <p>在「场景信息」中可沿行车方向切换车站，也可在「线路车型」中输入任意站名。已收录的站名会自动补全英文。5、10、11 号线支持选择支线，4 号线可切换内外圈和终点站显示。</p>
      <p>站表收录 1 至 18 号线的基础站序，不含历史英文拼写和实时运营时刻。22 号线使用临时样式。</p></li>
    <li><h3>预览屏幕和动画</h3>
      <p>在预览区按空格播放或暂停。选择屏幕右上角的放大按钮，可单独查看和拖动播放进度。在「动画」里调整速度、时长、箭头位置和四种文字模式。普通单行按屏宽分隔中英文，双行中英文同速滚动并同时开始下一轮。</p>
      <p>各车型均可在「动画」中启用「中文细字」，套用 09A02 的点阵字形。没有连接处 LED 的车型会在背靠背屏上显示细字。</p>
      <p>箭头可用车型默认、常亮、闪烁或关闭。闪烁时可以分别设置亮灭时长。09A03 和 09A04 默认采用橙色双行文字和绿色常亮箭头。</p></li>
    <li><h3>编排声音和连续报站</h3>
      <p>单场景的「声音 → AI 朗读文本」可直接编辑。未修改的语种跟随普通报站模板，手动改过的全文只影响 AI。点「恢复自动文案」可重新跟随。</p>
      <p>在「声音」里分别编排预备和到站队列，按站点设置播放条件。制作多站视频时，切换到连续报站，按分镜调整顺序、时长和音量。</p>
      <p>{IS_PAGES_BUILD
        ? '实录可随视频导出，系统语音仅供试听。队列中的系统替代语音需要本地版。'
        : '实录、队列中的系统替代语音和连续报站的系统语音可随视频导出。单场景的独立系统语音仅供试听。'}</p></li>
    <li><h3>导出视频</h3>
      <p>选择整组屏幕或单个屏幕，导出 {IS_PAGES_BUILD ? 'WebM' : 'MP4'}。连接处、背靠背屏和门窗上方单屏优先逐帧生成。含电视视频或浏览器不支持时使用实时录制，请保持页面在前台。</p>
      {!IS_PAGES_BUILD && <p>单场景可在「自定义」中选择「手动输入秒数」或「跟随 AI 报站」。开启「分别导出视频和 AI 音频」会生成同名 MP4 与 WAV。视频默认静音，可选择保留 AI 报站声。</p>}
      <div className="ref-links">
        <SourceLink href="https://www.npmjs.com/package/mediabunny/v/1.66.7">逐帧导出组件 Mediabunny 1.66.7</SourceLink>
        <SourceLink href={import.meta.env.BASE_URL + 'licenses/mediabunny-mpl-2.0.txt'}>MPL 2.0</SourceLink>
      </div></li>
    <li><h3>保存项目和素材</h3>
      <p>浏览器自动保存场景参数，屏幕宽度需要手动保存。JSON 文件只记录设置和素材引用。</p>
      <p>换电脑时选择「保存项目包」。完整项目包（.pisp）可带走使用中的音频、视频、播报队列和已采用的站名录音。</p></li>
  </ol>;
}

export function ReferenceLibrary({ preset, panelRef, onClose, onSelect, initialPage = 'current' }: LibraryProps) {
  const [page, setPage] = useState<Page>(initialPage);
  function moveTab(event: KeyboardEvent<HTMLDivElement>) {
    const index = pages.findIndex(([id]) => id === page);
    const next = {
      ArrowRight: (index + 1) % pages.length,
      ArrowLeft: (index + pages.length - 1) % pages.length,
      Home: 0, End: pages.length - 1,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    setPage(pages[next][0]);
    event.currentTarget.querySelectorAll('button')[next].focus();
  }

  return <div className="modal-backdrop" onClick={onClose}>
    <section ref={panelRef} role="dialog" aria-modal="true" aria-labelledby="reference-title"
      className="sources-modal" onClick={e => e.stopPropagation()}>
      <div className="modal-heading">
        <h2 id="reference-title"><BookOpen size={20} aria-hidden="true"/>车型资料与使用说明</h2>
        <button type="button" className="icon-button" aria-label="关闭资料" onClick={onClose}><X size={20}/></button>
      </div>
      <div className="ref-tabs" role="tablist" aria-label="资料分类" onKeyDown={moveTab}>
        {pages.map(([id, title]) => <button type="button" role="tab" key={id} id={`ref-tab-${id}`}
          aria-controls={`ref-pane-${id}`} aria-selected={id === page} tabIndex={id === page ? 0 : -1}
          onClick={() => setPage(id)}>{title}</button>)}
      </div>
      {pages.map(([id]) => <div key={id} role="tabpanel" id={`ref-pane-${id}`} aria-labelledby={`ref-tab-${id}`}
        hidden={page !== id} tabIndex={id === 'catalog' ? -1 : 0} className="sources-body">
        {id === 'current' && <ModelNotes preset={preset}/>}
        {id === 'catalog' && <ModelCatalog preset={preset} onSelect={onSelect}/>}
        {id === 'guide' && <StudioGuide/>}
      </div>)}
    </section>
  </div>;
}
