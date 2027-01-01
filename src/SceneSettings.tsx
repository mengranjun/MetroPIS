import { memo, type Dispatch, type Ref, type SetStateAction } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronRight,
  FileText,
  Flag,
  MapPin,
  Route,
  Settings2,
  TrainFront,
} from 'lucide-react';
import {
  LINES,
  PRESETS,
  TERMINAL_ARRIVAL_DEFAULTS,
  TERMINAL_NEXT_DEFAULTS,
  getLine,
  getPreset,
  getOrdinaryAnnouncementTemplates,
  isTerminalAnnouncement,
  getInStationTransferLines,
  getExitTransferLines,
  getTerminalEnglish,
  getRouteStations,
  getAdjacentStations,
  getRingDirection,
  shouldShowTerminal,
  followsRouteTerminal,
  selectRouteDirection,
  getOrderedRouteStations,
} from './data';
import { HOLD_TEXT_STYLE, type OrdinaryAnnouncementTemplates, type Station, type StudioState } from './model';
import { Field, NumericInput, Toggle } from './FormFields';
import { AnnouncementTemplateEditor } from './AnnouncementTemplateEditor';
import { TrainIcon, lineText } from './TrainIcon';

const TERMINAL_TEMPLATE_KEYS = {
  nextZh: 'terminalNextZh',
  nextEn: 'terminalNextEn',
  arrivalZh: 'terminalArrivalZh',
  arrivalEn: 'terminalArrivalEn',
} as const;
const TERMINAL_TEMPLATES = {
  nextZh: TERMINAL_NEXT_DEFAULTS.chinese,
  nextEn: TERMINAL_NEXT_DEFAULTS.english,
  arrivalZh: TERMINAL_ARRIVAL_DEFAULTS.chinese,
  arrivalEn: TERMINAL_ARRIVAL_DEFAULTS.english,
};

type SceneSettingsProps = {
  state: StudioState;
  setState: Dispatch<SetStateAction<StudioState>>;
  stationOptions: Station[];
  stationSuggestions: Station[];
  changePreset: (id: string) => void;
  seek: (position: number) => void;
  advanced: boolean;
  setAdvanced: (enabled: boolean) => void;
  messageEditor: Ref<HTMLTextAreaElement>;
  showSources: () => void;
};

export const SceneSettings = memo(function SceneSettings({
  state,
  setState,
  stationOptions,
  stationSuggestions,
  changePreset,
  seek,
  advanced,
  setAdvanced,
  messageEditor,
  showSources,
}: SceneSettingsProps) {
  const preset = getPreset(state.presetId);
  const line = getLine(preset.line);
  const update = (patch: Partial<StudioState>) => setState((s) => ({ ...s, ...patch }));
  const routeStations = getRouteStations(state);
  const terminalFollowsDirection = followsRouteTerminal(state);
  const transferSummary = [
    { label: '站内换乘', lines: getInStationTransferLines(state) },
    { label: '出站换乘', lines: getExitTransferLines(state) },
  ]
    .filter((group) => group.lines.length)
    .map((group) => group.label + ' ' + group.lines.map((n) => `${n} 号线`).join('、'))
    .join(' · ');
  const adjacent = getAdjacentStations(state);
  const customNeighbors =
    state.neighborMode === 'custom' || !routeStations.some((s) => s.zh === state.nextStation.trim());
  const directions =
    preset.line === '4'
      ? ['外圈', '内圈']
      : [
          ...new Set(
            (line.branches ?? [{ stations: line.stations }]).flatMap((b) => [b.stations[0].zh, b.stations.at(-1)!.zh])
          ),
        ];
  function editOrdinaryTemplate(key: keyof OrdinaryAnnouncementTemplates, value: string) {
    setState((current) => ({
      ...current,
      ordinaryTemplates: {
        ...current.ordinaryTemplates,
        [current.presetId]: { ...current.ordinaryTemplates?.[current.presetId], [key]: value },
      },
    }));
  }
  function resetOrdinaryTemplates() {
    setState((current) => {
      const templates = { ...current.ordinaryTemplates };
      delete templates[current.presetId];
      return { ...current, ordinaryTemplates: templates };
    });
  }
  function changeService16(mode: NonNullable<StudioState['serviceMode16']>) {
    const draft = { ...state, serviceMode16: mode },
      route = getOrderedRouteStations(draft);
    const valid = route.some((s) => s.zh === state.nextStation.trim());
    if (!valid && route.length) {
      const next = mode === 'direct' ? route.at(-1) : route[Math.min(1, route.length - 1)];
      if (next) Object.assign(draft, { nextStation: next.zh, nextStationEn: next.en });
    }
    setState(draft);
    seek(0);
  }
  function changeDirection(value: string) {
    setState((current) => selectRouteDirection(current, value));
  }
  function changeBranch(id: string) {
    const branch = line.branches?.find((b) => b.id === id);
    if (!branch) return;
    const ends = [branch.stations[0].zh, branch.stations.at(-1)!.zh];
    const oldEnds = routeStations.length >= 2 ? [routeStations[0].zh, routeStations.at(-1)!.zh] : [];
    const station =
      branch.stations.find((s) => s.zh === state.nextStation.trim()) ??
      branch.stations[Math.floor(branch.stations.length / 2)];
    const direction = ends.includes(state.direction.trim())
      ? state.direction
      : ends[oldEnds.indexOf(state.direction.trim()) === 0 ? 0 : 1];
    setState(
      selectRouteDirection(
        {
          ...state,
          routeBranch: id,
          terminalFollowsDirection,
          nextStation: station.zh,
          nextStationEn: station.en,
          neighborMode: 'auto',
          previousStation: '',
          previousStationEn: '',
          followingStation: '',
          followingStationEn: '',
        },
        direction
      )
    );
    seek(0);
  }
  function setNeighborMode(mode: 'auto' | 'custom') {
    update({
      neighborMode: mode,
      ...(mode === 'custom'
        ? {
            previousStation: state.previousStation || adjacent.previous?.zh || '',
            previousStationEn: state.previousStationEn || adjacent.previous?.en || '',
            followingStation: state.followingStation || adjacent.following?.zh || '',
            followingStationEn: state.followingStationEn || adjacent.following?.en || '',
          }
        : {}),
    });
  }
  function stationEnglish(value: string, oldName: string): string | undefined {
    const match = stationOptions.find((s) => s.zh === value.trim());
    if (match) return `${value.match(/^\s*/)?.[0] ?? ''}${match.en}${value.match(/\s*$/)?.[0] ?? ''}`;
    return stationOptions.some((s) => s.zh === oldName.trim()) ? '' : undefined;
  }

  const trains = PRESETS.filter((p) => p.line === line.id);
  return (
    <>
      <div id="setting-route" className="section-title" tabIndex={-1}>
        <TrainFront size={17} aria-hidden="true" />
        <h3>选择列车</h3>
        <button type="button" className="text-button" onClick={showSources}>
          车型说明
          <ChevronRight size={14} />
        </button>
      </div>
      <Field label="运营线路">
        <div className="select-wrap">
          <span className="line-square" style={{ background: line.color, color: lineText(line.color) }}>
            {line.id}
          </span>
          <select
            aria-label="运营线路"
            value={line.id}
            onChange={(e) => changePreset(PRESETS.find((p) => p.line === e.target.value)!.id)}
          >
            {[...LINES]
              .sort((a, b) => +a.id - +b.id)
              .map((l) => (
                <option value={l.id} key={l.id}>
                  上海地铁 {l.name}
                  {l.id === '22' ? '（崇明线 · 临时模拟）' : ''}
                </option>
              ))}
          </select>
          <ChevronDown size={14} />
        </div>
      </Field>

      <div className="field">
        <span className="field-label">
          列车车型<span className="count">{trains.length} 款</span>
        </span>
        <div className="train-grid" role="group" aria-label="列车车型">
          {trains.map((train, index) => {
            const selected = preset.id === train.id;
            return (
              <button
                key={train.id}
                className={selected ? 'train-option selected' : 'train-option'}
                title={[train.id, train.nicknames?.join(' / '), train.alias].filter(Boolean).join(' · ')}
                aria-pressed={selected}
                onClick={() => changePreset(train.id)}
              >
                <TrainIcon color={line.color} variant={index} />
                <span>
                  <strong>{train.name}</strong>
                  <small>{train.nicknames?.[0] || train.alias || '别称待核实'}</small>
                </span>
                {selected && (
                  <i>
                    <Check size={11} strokeWidth={3} />
                  </i>
                )}
              </button>
            );
          })}
        </div>
      </div>
      <details className="model-detail">
        <summary>
          屏幕配置与复刻说明
          <ChevronDown size={14} />
        </summary>
        <p>{preset.description}</p>
        <p>{preset.fidelity}</p>
        <button type="button" className="text-button" onClick={showSources}>
          查看资料与复刻说明
          <ChevronRight size={13} />
        </button>
      </details>
      {line.id === '16' && (
        <Field label="16号线运行模式" hint="切换后线路图和相邻站按停站表显示；不在停站表的当前站会切换到有效站。">
          <select
            aria-label="16号线运行模式"
            value={state.serviceMode16 ?? 'local'}
            onChange={(e) => changeService16(e.target.value as NonNullable<StudioState['serviceMode16']>)}
          >
            <option value="local">普通车（站站停）</option>
            <option value="express">大站车（六站）</option>
            <option value="direct">直达车（两端终点）</option>
          </select>
        </Field>
      )}
      {line.branches && (
        <Field label="运营支线" hint="选择完整支线路径，公共区段保持连通；也可自行填写方向和终点。">
          <select
            aria-label="运营支线"
            value={
              state.routeBranch ||
              line.branches.find(
                (b) => b.stations[0].zh === routeStations[0].zh && b.stations.at(-1)!.zh === routeStations.at(-1)!.zh
              )?.id ||
              line.branches[0].id
            }
            onChange={(e) => changeBranch(e.target.value)}
          >
            {line.branches.map((b) => (
              <option value={b.id} key={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </Field>
      )}
      {line.id === '4' && (
        <Field label="环线运行方向">
          <div className="segmented" role="group" aria-label="环线运行方向">
            <button
              aria-label="内圈运行"
              aria-pressed={getRingDirection(state) === '内圈'}
              className={getRingDirection(state) === '内圈' ? 'active' : ''}
              onClick={() => {
                update({ ringDirection: 'inner', direction: '内圈' });
                seek(0);
              }}
            >
              内圈运行
            </button>
            <button
              aria-label="外圈运行"
              aria-pressed={getRingDirection(state) === '外圈'}
              className={getRingDirection(state) === '外圈' ? 'active' : ''}
              onClick={() => {
                update({ ringDirection: 'outer', direction: '外圈' });
                seek(0);
              }}
            >
              外圈运行
            </button>
          </div>
        </Field>
      )}
      <Field label="行车方向" hint="可输入方向。选择线路内的站名时可联动终点。">
        <input
          aria-label="行车方向"
          list="directions"
          maxLength={100}
          value={state.direction}
          onChange={(e) => changeDirection(e.target.value)}
        />
        <datalist id="directions">
          {directions.map((d) => (
            <option key={d} value={d} />
          ))}
        </datalist>
      </Field>
      <div className="section-divider" />
      <div id="setting-station" className="section-title" tabIndex={-1}>
        <MapPin size={17} aria-hidden="true" />
        <h3>报站内容</h3>
      </div>
      <div className="segmented" role="group" aria-label="报站阶段">
        <button
          aria-pressed={state.phase === 'next'}
          className={state.phase === 'next' ? 'active' : ''}
          onClick={() => {
            update({ phase: 'next' });
            seek(0);
          }}
        >
          下一站
        </button>
        <button
          aria-pressed={state.phase === 'arriving'}
          className={state.phase === 'arriving' ? 'active' : ''}
          onClick={() => {
            update({ phase: 'arriving' });
            seek(0);
          }}
        >
          到站
        </button>
      </div>
      <Field
        label="车站名称"
        hint={
          line.id === '16'
            ? '候选仅列本次列车的停靠站，也可输入自定义站名。'
            : '可输入任意站名，开头和结尾的空格会原样保留。'
        }
      >
        <input
          aria-label="车站名称"
          list="stations"
          value={state.nextStation}
          maxLength={100}
          onChange={(e) => {
            const value = e.target.value;
            const s = stationOptions.find((s) => s.zh === value.trim());
            update({
              nextStation: value,
              ...(s
                ? { nextStationEn: `${value.match(/^\s*/)?.[0] ?? ''}${s.en}${value.match(/\s*$/)?.[0] ?? ''}` }
                : stationOptions.some((s) => s.zh === state.nextStation.trim())
                  ? { nextStationEn: '' }
                  : {}),
            });
          }}
        />
        <datalist id="stations">
          {stationSuggestions.map((s) => (
            <option value={s.zh} key={s.zh} />
          ))}
        </datalist>
      </Field>
      <Field label="英文站名">
        <input
          aria-label="英文站名"
          value={state.nextStationEn}
          maxLength={160}
          onChange={(e) => update({ nextStationEn: e.target.value })}
        />
      </Field>
      <div className="field">
        <span className="field-label">开门方向</span>
        <div className="segmented doors" role="group" aria-label="开门方向">
          <button
            className={state.doorSide === 'left' ? 'active' : ''}
            aria-pressed={state.doorSide === 'left'}
            onClick={() => update({ doorSide: 'left' })}
          >
            <ArrowLeft size={15} />
            左侧开门
          </button>
          <button
            className={state.doorSide === 'right' ? 'active' : ''}
            aria-pressed={state.doorSide === 'right'}
            onClick={() => update({ doorSide: 'right' })}
          >
            右侧开门
            <ArrowRight size={15} />
          </button>
        </div>
      </div>
      <div className="setting-row">
        <span>
          因故停留<small>在车内各屏显示双语停留提示。</small>
        </span>
        <Toggle
          checked={state.serviceHold === true}
          label="因故停留"
          onChange={() => {
            update({ serviceHold: !state.serviceHold });
            seek(0);
          }}
        />
      </div>
      {state.serviceHold && (
        <div className="display-options">
          <div className="section-title">
            <h3>电视和门上屏的停留提示</h3>
          </div>
          <Field label="停留提示字体">
            <select
              aria-label="停留提示字体"
              value={state.serviceHoldFont ?? HOLD_TEXT_STYLE.font}
              onChange={(e) => update({ serviceHoldFont: e.target.value as StudioState['serviceHoldFont'] })}
            >
              <option value="sans">黑体 / 无衬线</option>
              <option value="serif">宋体 / 衬线</option>
              <option value="mono">等宽</option>
            </select>
          </Field>
          <Field label="停留提示字号（px）" hint="屏幕会自动换行，并在需要时调整字号以容纳中英文。">
            <NumericInput
              label="停留提示字号"
              min={HOLD_TEXT_STYLE.minFontSize}
              max={HOLD_TEXT_STYLE.maxFontSize}
              step={1}
              value={state.serviceHoldFontSize ?? HOLD_TEXT_STYLE.fontSize}
              onChange={(serviceHoldFontSize) => update({ serviceHoldFontSize })}
            />
          </Field>
          <div className="hold-palette">
            <Field label="停留提示字色">
              <input
                aria-label="停留提示字色"
                type="color"
                value={state.serviceHoldTextColor ?? HOLD_TEXT_STYLE.textColor}
                onChange={(e) => update({ serviceHoldTextColor: e.target.value })}
              />
            </Field>
            <Field label="停留提示底色">
              <input
                aria-label="停留提示底色"
                type="color"
                value={state.serviceHoldBackground ?? HOLD_TEXT_STYLE.background}
                onChange={(e) => update({ serviceHoldBackground: e.target.value })}
              />
            </Field>
          </div>
        </div>
      )}
      <div className="section-divider" />
      <div id="setting-transfer" className="section-title" tabIndex={-1}>
        <Route size={17} aria-hidden="true" />
        <h3>换乘与相邻站</h3>
      </div>
      <Field
        label="换乘信息模式"
        hint="走字屏在下一站预告时显示换乘。AI 在下一站和到站时都可播报，混合队列也使用这里的线路设置。"
      >
        <select
          aria-label="换乘信息模式"
          value={state.transferMode ?? 'auto'}
          onChange={(e) => update({ transferMode: e.target.value as StudioState['transferMode'] })}
        >
          <option value="auto">按当前站自动识别</option>
          <option value="custom">手动编辑换乘线路</option>
          <option value="off">关闭换乘提示</option>
        </select>
      </Field>
      {state.transferMode === 'custom' && (
        <Field
          label="自定义换乘线路"
          hint="支持「2,4,9」「2号线、4号线」和「Line 2, Line 4」。自动排除本线路和重复编号。"
        >
          <input
            aria-label="自定义换乘线路"
            maxLength={160}
            value={state.transferLines ?? ''}
            onChange={(e) => update({ transferLines: e.target.value })}
          />
        </Field>
      )}
      {state.transferMode !== 'off' && (
        <p className="inline-note">{transferSummary || '当前站无已识别的地铁换乘线路。'}</p>
      )}
      <Field label="相邻站模式" hint="手动模式可同时修改报站车站前后两站，适用于所有线路。">
        <select
          aria-label="相邻站模式"
          value={state.neighborMode ?? 'auto'}
          onChange={(e) => setNeighborMode(e.target.value as 'auto' | 'custom')}
        >
          <option value="auto">按线路自动匹配</option>
          <option value="custom">手动编辑相邻站</option>
        </select>
      </Field>
      {customNeighbors && (
        <div className="neighbor-panel">
          <Field label="上一站名称">
            <input
              aria-label="上一站名称"
              list="stations"
              maxLength={100}
              placeholder={adjacent.previous?.zh || '上一站'}
              value={state.previousStation ?? ''}
              onChange={(e) => {
                const english = stationEnglish(e.target.value, state.previousStation ?? '');
                update({
                  neighborMode: 'custom',
                  previousStation: e.target.value,
                  ...(english !== undefined ? { previousStationEn: english } : {}),
                });
              }}
            />
          </Field>
          <Field label="上一站英文">
            <input
              aria-label="上一站英文"
              maxLength={160}
              value={state.previousStationEn ?? ''}
              onChange={(e) => update({ neighborMode: 'custom', previousStationEn: e.target.value })}
            />
          </Field>
          <Field label="后一站名称">
            <input
              aria-label="后一站名称"
              list="stations"
              maxLength={100}
              placeholder={adjacent.following?.zh || '下一站'}
              value={state.followingStation ?? ''}
              onChange={(e) => {
                const english = stationEnglish(e.target.value, state.followingStation ?? '');
                update({
                  neighborMode: 'custom',
                  followingStation: e.target.value,
                  ...(english !== undefined ? { followingStationEn: english } : {}),
                });
              }}
            />
          </Field>
          <Field label="后一站英文">
            <input
              aria-label="后一站英文"
              maxLength={160}
              value={state.followingStationEn ?? ''}
              onChange={(e) => update({ neighborMode: 'custom', followingStationEn: e.target.value })}
            />
          </Field>
        </div>
      )}
      <div className="section-divider" />
      <div id="setting-terminal" className="section-title" tabIndex={-1}>
        <Flag size={17} aria-hidden="true" />
        <h3>终点站设置</h3>
      </div>
      <div className="setting-row">
        <span>
          显示终点站
          <small>
            {line.id === '4'
              ? '关闭后电视下卡显示内外圈状态，到站报站不提示运行方向'
              : '控制常规报站和各屏的终点字段；终点到站提示单独设置'}
          </small>
        </span>
        <Toggle
          checked={shouldShowTerminal(state)}
          label="显示终点站"
          onChange={() => update({ showTerminal: !shouldShowTerminal(state) })}
        />
      </div>
      {line.id !== '4' && (
        <div className="setting-row">
          <span>
            终点站跟随行车方向<small>选择线路内的站点时自动同步。</small>
          </span>
          <Toggle
            checked={terminalFollowsDirection}
            label="终点站跟随行车方向"
            onChange={() =>
              setState((current) =>
                selectRouteDirection(
                  { ...current, terminalFollowsDirection: !terminalFollowsDirection },
                  current.direction
                )
              )
            }
          />
        </div>
      )}
      <Field label="本次终点站" hint="可单独填写任意终点，保留站名前后的空格。">
        <input
          aria-label="本次终点站"
          list="stations"
          value={state.terminal}
          maxLength={100}
          onChange={(e) => update({ terminal: e.target.value, terminalEn: '', terminalFollowsDirection: false })}
        />
      </Field>
      <Field label="终点站英文" hint="留空时按内置站表补全；也可直接输入自己的英文。">
        <input
          aria-label="终点站英文"
          value={state.terminalEn ?? ''}
          placeholder={getTerminalEnglish({ ...state, terminalEn: '' })}
          maxLength={160}
          onChange={(e) => update({ terminalEn: e.target.value })}
        />
      </Field>
      <Field
        label="终点站报站模式"
        hint={
          line.id === '4'
            ? '自动模式需开启显示终点且站名匹配自定终点；下一站与到站分别使用对应模板。'
            : '自动匹配当前支线端点或本次自定终点；下一站与到站分别使用对应模板。'
        }
      >
        <select
          aria-label="终点到站模式"
          value={state.terminalArrivalMode ?? 'auto'}
          onChange={(e) => update({ terminalArrivalMode: e.target.value as StudioState['terminalArrivalMode'] })}
        >
          <option value="auto">自动识别终点站</option>
          <option value="on">强制使用终点站报站文案</option>
          <option value="off">关闭终点站专用文案</option>
        </select>
      </Field>
      {isTerminalAnnouncement(state) && !state.customMessage.trim() && (
        <p className="inline-note" role="status">
          {state.phase === 'next' ? '当前使用终点站下一站预告' : '当前使用终点到站文案'}
        </p>
      )}
      {state.terminal !== state.direction && line.id !== '4' && (
        <p className="inline-note">当前终点文字与行车方向不同，按自定义内容显示。</p>
      )}
      <div className="section-divider" />
      <div id="setting-copy" className="section-title" tabIndex={-1}>
        <FileText size={17} aria-hidden="true" />
        <h3>报站文案</h3>
      </div>
      <AnnouncementTemplateEditor
        title={`编辑普通报站文案 · ${preset.name}`}
        prefix="普通"
          note="按运营车型自动保存。AI 朗读默认跟随这里的模板，已单独修改的内容会保留。整项留空可隐藏对应语言。"
        getValue={(key) => state.ordinaryTemplates?.[preset.id]?.[key] ?? getOrdinaryAnnouncementTemplates(state)[key]}
        onEdit={editOrdinaryTemplate}
        onReset={resetOrdinaryTemplates}
      />
      <AnnouncementTemplateEditor
        title="编辑终点站文案"
        prefix="终点"
        note="终点报站启用时使用这些模板。整项留空可隐藏对应语言。"
        getValue={(key) => state[TERMINAL_TEMPLATE_KEYS[key]] ?? TERMINAL_TEMPLATES[key]}
        onEdit={(key, value) => update({ [TERMINAL_TEMPLATE_KEYS[key]]: value })}
        onReset={() =>
          update({
            terminalNextZh: TERMINAL_TEMPLATES.nextZh,
            terminalNextEn: TERMINAL_TEMPLATES.nextEn,
            terminalArrivalZh: TERMINAL_TEMPLATES.arrivalZh,
            terminalArrivalEn: TERMINAL_TEMPLATES.arrivalEn,
          })
        }
      />
      <button className="advanced-toggle" aria-expanded={advanced} onClick={() => setAdvanced(!advanced)}>
        <Settings2 size={14} />
        高级文字设置
        <ChevronDown className={advanced ? 'rotated' : ''} size={14} />
      </button>
      {advanced && (
        <div className="advanced-panel">
          <div className="section-title">
            <h3>电视字段标题（可留空）</h3>
          </div>
          <Field label="车站字段标题">
            <input
              aria-label="车站字段标题"
              maxLength={160}
              value={state.stationLabel ?? '下一站'}
              onChange={(e) => update({ stationLabel: e.target.value })}
            />
          </Field>
          <Field label="车站字段英文标题">
            <input
              aria-label="车站字段英文标题"
              maxLength={160}
              value={state.stationLabelEn ?? 'Next station'}
              onChange={(e) => update({ stationLabelEn: e.target.value })}
            />
          </Field>
          <Field label="终点字段标题">
            <input
              aria-label="终点字段标题"
              maxLength={160}
              value={state.terminalLabel ?? '终点站'}
              onChange={(e) => update({ terminalLabel: e.target.value })}
            />
          </Field>
          <Field label="终点字段英文标题">
            <input
              aria-label="终点字段英文标题"
              maxLength={160}
              value={state.terminalLabelEn ?? 'Terminal Station'}
              onChange={(e) => update({ terminalLabelEn: e.target.value })}
            />
          </Field>
          <Field label="中英文间隔（空格）">
            <input
              aria-label="中英文间隔"
              type="number"
              min={0}
              max={20}
              value={state.gap}
              onChange={(e) => update({ gap: Math.round(Math.max(0, Math.min(20, +e.target.value))) })}
            />
          </Field>
          <Field
            label="完整滚动文案覆盖"
            hint="单行中英文可在动画页选择分段或跟随。覆盖文案按原文滚动，并随运营线路保存。"
          >
            <textarea
              ref={messageEditor}
              aria-label="完整滚动文案覆盖"
              value={state.customMessage}
              maxLength={2000}
              rows={5}
              placeholder="输入自己的中英文滚动报站…"
              onChange={(e) => update({ customMessage: e.target.value })}
            />
          </Field>
        </div>
      )}
    </>
  );
});
