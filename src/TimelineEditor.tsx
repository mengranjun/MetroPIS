import { memo, useEffect, useId, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, ArrowUp, AudioLines, Check, ChevronLeft, ChevronRight, Copy, ListVideo, Plus, Trash2, Undo2 } from 'lucide-react';
import { getOrderedRouteStations, getPreset } from './data';
import type { Station, StudioState } from './model';
import {
  buildTimelineSegments, getTimelineDuration, MAX_TIMELINE_SECONDS, MAX_TIMELINE_SEGMENTS, newSegmentId, type TimelineSegment,
} from './timeline';
import './timeline.css';

type EditorProps = {
  state: StudioState;
  segments: TimelineSegment[];
  playbackSegments: readonly TimelineSegment[];
  activeIndex: number;
  playing?: boolean;
  cooldown: number;
  onCooldownChange: (seconds: number) => void;
  onChange: (segments: TimelineSegment[]) => void;
  onSeek: (seconds: number) => void;
  onExportAiAudio?: () => void;
};

const phases = { next: '下一站', arriving: '到站' };
const durationFormat = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2, useGrouping: false });

function returnToPreview() {
  const preview = document.getElementById('workbench-preview');
  preview?.querySelector<HTMLElement>('.preview-toolbar')?.scrollIntoView({block: 'start'});
  preview?.querySelector<HTMLButtonElement>('.preview-edit-timeline')?.focus({preventScroll: true});
}

function RouteRange({ state, route, onGenerate }: {
  state: StudioState;
  route: Station[];
  onGenerate: (next: TimelineSegment[]) => void;
}) {
  const [range, setRange] = useState(() => {
    const seed = buildTimelineSegments(state);
    return { first: seed[0]?.station, last: seed.at(-1)?.station };
  });
  const ring = getPreset(state.presetId).line === '4';
  const remaining = useMemo(() => {
    const start = route.findIndex(s => s.zh === range.first);
    return ring ? [...route.slice(start), ...route.slice(0, start)] : route.slice(start);
  }, [range.first, ring, route]);
  const count = remaining.findIndex(s => s.zh === range.last) + 1;
  const origins = useMemo(() => route.map(s => <option key={s.zh}>{s.zh}</option>), [route]);
  const destinations = useMemo(() => remaining.map(s => <option key={s.zh}>{s.zh}</option>), [remaining]);
  return <div className="tl-range" role="group" aria-label="按区间生成分镜">
    <label>起站<select aria-label="时间轴起站" value={range.first} onChange={e => {
      const first = e.target.value;
      const index = route.findIndex(s => s.zh === first);
      const last = route[index + 1]?.zh ?? (ring ? route[0].zh : first);
      setRange({ first, last });
    }}>{origins}</select></label>
    <ArrowRight size={16} aria-hidden="true"/>
    <label>末站<select aria-label="时间轴末站" value={range.last} onChange={e => setRange({ ...range, last: e.target.value })}>
      {destinations}
    </select></label>
    <button className="button primary" disabled={!count} aria-describedby="timeline-range-hint"
      onClick={() => onGenerate(buildTimelineSegments(state, range.first, range.last))}>
      生成分镜
    </button>
    <div className="tl-range-summary">
      <p className="tl-hint" id="timeline-range-hint" aria-live="polite">
        {count} 站，共 {count * 2} 段。每站生成下一站和到站两段。
      </p>
      <button className="text-button" disabled={!route.length}
        onClick={() => setRange({first: route[0].zh, last: route.at(-1)!.zh})}>选择全程</button>
    </div>
  </div>;
}

function NumberField({ label, value, min, max, onChange, onClear, describedBy }: {
  label: string;
  value?: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
  onClear?: () => void;
  describedBy?: string;
}) {
  const [draft, setDraft] = useState<string>();
  const errorId = useId();
  const invalid = draft === '' ? !onClear : draft !== undefined && (Number(draft) < min || Number(draft) > max);
  return <><input type="number" aria-label={label} aria-describedby={describedBy}
    aria-invalid={invalid} aria-errormessage={invalid ? errorId : undefined}
    value={draft ?? value ?? ''} placeholder={onClear ? '跟随全局' : undefined}
    inputMode="decimal" step="any" min={min} max={max} required={!onClear} onChange={e => {
      const input = e.currentTarget;
      setDraft(input.value);
      if (input.validity.valid) {
        if (input.value === '') onClear?.();
        else onChange(input.valueAsNumber);
      }
    }} onBlur={() => setDraft(undefined)} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }}/>
    {invalid && <span id={errorId} className="tl-invalid" role="alert">请输入 {min} 至 {max} 的数值</span>}</>;
}

function ClipButtons({ segments, effectiveSegments, activeIndex, index, onSelect }: {
  segments: TimelineSegment[]; effectiveSegments: readonly TimelineSegment[]; activeIndex: number; index: number;
  onSelect: (index: number) => void;
}) {
  return <>{segments.map((s, i) => {
    const duration = durationFormat.format(effectiveSegments[i].duration);
    const station = s.station || '自定义车站';
    return <button key={s.id} value={i} tabIndex={i === index ? 0 : -1} onClick={() => onSelect(i)} aria-pressed={i === index}
      aria-current={i === activeIndex ? 'step' : undefined} aria-description={`实际播放 ${duration} 秒`}
      aria-label={`预览第 ${i + 1} 段 ${station} ${phases[s.phase]}`}
      title={`第 ${i + 1} 段 · ${station} · ${phases[s.phase]} · ${duration} 秒`}>
      <span><b>{String(i + 1).padStart(2, '0')}</b>{phases[s.phase]}<small>{duration}s</small></span>
      <strong>{station}</strong>
    </button>;
  })}</>;
}

type StructuralEdit = {
  before: TimelineSegment[];
  after: TimelineSegment[];
  index: number;
  message: string;
};

// The playback clock advances every frame. The editor only needs updates at clip boundaries.
export const TimelineEditor = memo(function TimelineEditor({
  state, segments, playbackSegments, activeIndex, playing = false, cooldown, onCooldownChange, onChange, onSeek, onExportAiAudio,
}: EditorProps) {
  const route = useMemo(() => getOrderedRouteStations(state), [state]);
  const routeKey = useMemo(() => route.map(s => s.zh).join('|'), [route]);
  const stationOptions = useMemo(() => route.map(s => <option key={s.zh} value={s.zh}/>), [route]);
  const playbackMatches = useMemo(() => playbackSegments.length === segments.length &&
    playbackSegments.every((item, index) => item.id === segments[index].id), [playbackSegments, segments]);
  const effectiveSegments = playbackMatches ? playbackSegments : segments;
  const activeId = effectiveSegments[activeIndex]?.id;
  const [selectedId, setSelectedId] = useState(activeId ?? segments[0]?.id);
  const [lastEdit, setLastEdit] = useState<StructuralEdit>();
  const index = useMemo(() => Math.max(0, segments.findIndex(s => s.id === selectedId)), [segments, selectedId]);
  const segment = segments[index];
  const total = useMemo(() => getTimelineDuration(effectiveSegments), [effectiveSegments]);
  const offset = useMemo(() => getTimelineDuration(effectiveSegments.slice(0, index)), [effectiveSegments, index]);
  const remaining = useMemo(() => Number((MAX_TIMELINE_SECONDS - getTimelineDuration(segments)).toFixed(9)), [segments]);
  const canAdd = segments.length < MAX_TIMELINE_SEGMENTS && remaining >= 0.1;
  const rail = useRef<HTMLDivElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const undoButton = useRef<HTMLButtonElement>(null);
  const pendingSeek = useRef<{ segments: TimelineSegment[]; index: number } | null>(null);
  useEffect(() => {
    if (!playing && activeId && !pendingSeek.current) setSelectedId(activeId);
  }, [activeId, playing]);
  useEffect(() => {
    const pending = pendingSeek.current;
    if (!playbackMatches || pending?.segments !== segments) return;
    // Reordering or inserting a clip changes its effective start time.
    pendingSeek.current = null;
    onSeek(getTimelineDuration(effectiveSegments.slice(0, pending.index)));
  }, [effectiveSegments, onSeek, playbackMatches, segments]);
  const visibleIndex = playing && activeIndex >= 0 ? activeIndex : index;
  useEffect(() => {
    const container = rail.current;
    const button = container?.children[visibleIndex] as HTMLElement | undefined;
    if (!container || !button) return;
    if (button.offsetLeft < container.scrollLeft || button.offsetLeft + button.offsetWidth > container.scrollLeft + container.clientWidth) {
      container.scrollLeft = button.offsetLeft - (container.clientWidth - button.offsetWidth) / 2;
    }
  }, [visibleIndex, selectedId]);

  function select(next: TimelineSegment[], position: number) {
    setSelectedId(next[position]?.id);
    if (next === segments) {
      pendingSeek.current = null;
      onSeek(getTimelineDuration(effectiveSegments.slice(0, position)));
    } else {
      pendingSeek.current = { segments: next, index: position };
      onChange(next);
    }
  }

  function edit(patch: Partial<TimelineSegment>) {
    onChange(segments.map(s => s.id === segment.id ? { ...s, ...patch } : s));
  }

  function replace(next: TimelineSegment[], position: number, message: string) {
    setLastEdit({before: segments, after: next, index, message});
    select(next, position);
    if (!next.length) requestAnimationFrame(() => undoButton.current?.focus());
  }

  function undo() {
    if (lastEdit?.after !== segments) return;
    setLastEdit(undefined);
    select(lastEdit.before, lastEdit.index);
    requestAnimationFrame(() => {
      const clip = rail.current?.children[lastEdit.index] as HTMLButtonElement | undefined;
      (clip ?? addButton.current)?.focus({preventScroll: true});
    });
  }

  function move(delta: number) {
    const next = [...segments];
    next.splice(index, 1);
    next.splice(index + delta, 0, segment);
    replace(next, index + delta, `第 ${index + 1} 段已移至第 ${index + delta + 1} 段`);
  }

  function insert(copy: boolean) {
    const next = [...segments];
    const position = copy ? index + 1 : next.length;
    const source = copy ? segment : {
      station: state.nextStation, stationEn: state.nextStationEn, phase: state.phase, duration: 0.1,
    };
    next.splice(position, 0, { ...source, id: newSegmentId() });
    replace(next, position, `已${copy ? '复制到' : '添加'}第 ${position + 1} 段`);
  }

  return <section id="timeline-editor" tabIndex={-1} className="tl-editor" aria-label="连续报站分镜">
    <div className="tl-header">
      <h2><ListVideo size={19} aria-hidden="true"/>连续报站分镜</h2>
      <div className="tl-summary">
        <span>{segments.length} 段 · 播放共 {durationFormat.format(total)} 秒</span>
        <button className="text-button" onClick={returnToPreview} aria-controls="workbench-preview">
          <ArrowUp size={14} aria-hidden="true"/>返回多屏预览
        </button>
      </div>
      <div className="tl-header-actions">
        {onExportAiAudio && <button className="button secondary" type="button" disabled={!segments.length} onClick={onExportAiAudio}>
          <AudioLines size={15} aria-hidden="true"/>导出 AI 音频
        </button>}
        <button ref={addButton} className="button secondary" disabled={!canAdd} onClick={() => insert(false)}>
          <Plus size={15} aria-hidden="true"/>添加片段
        </button>
      </div>
    </div>
    <div className="tl-setup">
      <RouteRange key={routeKey} state={state} route={route} onGenerate={next => {
        if (next.length && (!segments.length || window.confirm(`将现有 ${segments.length} 段替换为新生成的 ${next.length} 段分镜，是否继续？`))) {
          replace(next, 0, `已生成 ${next.length} 段分镜`);
        }
      }}/>
      <div className="tl-cooldown">
        <label>切换冷却（秒）<NumberField label="切换冷却（秒）" min={0} max={MAX_TIMELINE_SECONDS}
          value={cooldown} onChange={onCooldownChange} describedBy="timeline-cooldown-help"/></label>
        <p id="timeline-cooldown-help" className="tl-hint">达到最短时长、LED 滚完一遍且播报结束后，静音滚动至冷却结束。</p>
      </div>
    </div>
    {!canAdd && <p className="tl-hint">最多 {MAX_TIMELINE_SEGMENTS} 段，各段最短播放时长合计最多 {MAX_TIMELINE_SECONDS} 秒。</p>}
    <div className="tl-feedback" role="status">
      {lastEdit?.after === segments && <><Check size={16} aria-hidden="true"/>{lastEdit.message}
        <button className="text-button" ref={undoButton} onClick={undo} aria-label="撤销上一步分镜操作"><Undo2 size={15} aria-hidden="true"/>撤销</button>
      </>}
    </div>
    {!segment ? <p className="tl-empty" role="status">暂无片段。选择区间生成分镜，或从当前场景添加片段。</p> : <>
      <div className="tl-strip">
        <button className="tl-arrow" aria-label="上一片段" disabled={index === 0} onClick={() => select(segments, index - 1)}>
          <ChevronLeft size={17} aria-hidden="true"/>
        </button>
        <div ref={rail} className="tl-rail" role="group" aria-label="片段预览" aria-description="使用左右方向键选择片段，Home 和 End 跳到首尾。"
          onKeyDown={e => {
            if (e.altKey || e.ctrlKey || e.metaKey || !(e.target instanceof HTMLButtonElement)) return;
            const from = Number(e.target.value);
            const last = segments.length - 1;
            const to = e.key === 'ArrowRight' ? Math.min(from + 1, last) : e.key === 'ArrowLeft' ? Math.max(from - 1, 0)
              : e.key === 'Home' ? 0 : e.key === 'End' ? last : undefined;
            if (to === undefined) return;
            e.preventDefault();
            if (from === to) return;
            select(segments, to);
            (e.currentTarget.children[to] as HTMLButtonElement)?.focus({preventScroll: true});
          }}>
          <ClipButtons segments={segments} effectiveSegments={effectiveSegments} index={index} activeIndex={activeIndex}
            onSelect={i => select(segments, i)}/>
        </div>
        <button className="tl-arrow" aria-label="下一片段" disabled={index === segments.length - 1} onClick={() => select(segments, index + 1)}>
          <ChevronRight size={17} aria-hidden="true"/>
        </button>
      </div>
      <div className="tl-actions">
        <div><strong>编辑第 {index + 1} 段</strong><span className="tl-hint">从 {durationFormat.format(offset)} 秒开始</span></div>
        <button aria-label="上移片段" disabled={index === 0} onClick={() => move(-1)}><ArrowLeft size={14}/>上移</button>
        <button aria-label="下移片段" disabled={index === segments.length - 1} onClick={() => move(1)}><ArrowRight size={14}/>下移</button>
        <button aria-label="复制片段" disabled={!canAdd || remaining < segment.duration} onClick={() => insert(true)}><Copy size={14}/>复制</button>
        <button aria-label="删除片段" onClick={() => replace(segments.filter(s => s.id !== segment.id),
          Math.max(0, Math.min(index, segments.length - 2)), `已删除第 ${index + 1} 段`)}>
          <Trash2 size={14}/>删除
        </button>
      </div>
      <datalist id="tl-stations">{stationOptions}</datalist>
      <div className="tl-fields" key={segment.id}>
        <label>站名<input aria-label="片段站名" list="tl-stations" value={segment.station} maxLength={100} onChange={e => {
          const station = e.target.value;
          const match = route.find(s => s.zh === station.trim());
          const oldStation = route.find(s => s.zh === segment.station.trim());
          const previousEnglishWasAutomatic = oldStation && segment.stationEn.trim() === oldStation.en;
          edit({ station, stationEn: match?.en ?? (previousEnglishWasAutomatic ? '' : segment.stationEn) });
        }}/></label>
        <label>英文站名<input aria-label="片段英文站名" value={segment.stationEn} maxLength={160} onChange={e => edit({ stationEn: e.target.value })}/></label>
        <label>报站阶段<select aria-label="片段阶段" value={segment.phase} onChange={e => edit({ phase: e.target.value as TimelineSegment['phase'] })}>
          <option value="next">下一站</option><option value="arriving">到站</option>
        </select></label>
        <label>最短播放时长（秒）<NumberField label="片段时长（秒）" value={segment.duration} min={0.1}
          max={Number((remaining + segment.duration).toFixed(9))} onChange={duration => edit({ duration })}/></label>
        <label>开门方向<select aria-label="片段开门方向" value={segment.doorSide ?? ''} onChange={e => edit({ doorSide: e.target.value as TimelineSegment['doorSide'] || undefined })}>
          <option value="">跟随全局</option><option value="left">左侧</option><option value="right">右侧</option>
        </select></label>
        <label>终点提示<select aria-label="片段终点提示" value={segment.terminalArrivalMode ?? ''} onChange={e => edit({ terminalArrivalMode: e.target.value as TimelineSegment['terminalArrivalMode'] || undefined })}>
          <option value="">跟随全局</option><option value="auto">自动判断</option><option value="on">强制开启</option><option value="off">关闭</option>
        </select></label>
        <label>换乘提示<select aria-label="片段换乘提示" value={segment.transferMode ?? ''} onChange={e => edit({ transferMode: e.target.value as TimelineSegment['transferMode'] || undefined })}>
          <option value="">跟随全局</option><option value="auto">自动判断</option><option value="custom">自定义</option><option value="off">关闭</option>
        </select></label>
        {segment.transferMode === 'custom' && <label className="tl-transfer-lines">换乘线路<input aria-label="片段换乘线路" maxLength={160} value={segment.transferLines ?? state.transferLines ?? ''}
          placeholder="如 2、4、9" onChange={e => edit({ transferLines: e.target.value })}/></label>}
        <label>滚动速度（px/s）<NumberField label="片段滚动速度" value={segment.speed} min={1} max={800}
          onChange={speed => edit({ speed })} onClear={() => edit({ speed: undefined })}/></label>
        <label>声音<select aria-label="片段声音" value={segment.sound === undefined ? '' : String(segment.sound)}
          onChange={e => edit({ sound: e.target.value === '' ? undefined : e.target.value === 'true' })}>
          <option value="">跟随全局</option><option value="true">开启</option><option value="false">静音</option>
        </select></label>
        <div className="tl-volume">
          <span>音量 · {Math.round((segment.volume ?? state.volume) * 100)}%</span>
          <button className="text-button" aria-label="片段音量跟随全局" disabled={segment.volume === undefined} onClick={() => edit({ volume: undefined })}>跟随全局</button>
          <input type="range" aria-label="片段音量" min={0} max={1} step={0.01}
            aria-valuetext={`${Math.round((segment.volume ?? state.volume) * 100)}%`}
            value={segment.volume ?? state.volume} onChange={e => edit({ volume: e.target.valueAsNumber })}/>
        </div>
        <div className="tl-message">
          <label htmlFor="tl-text">完整滚动文案</label>
          <button className="text-button" aria-label="片段文案跟随全局" disabled={segment.customMessage === undefined} onClick={() => edit({ customMessage: undefined })}>跟随全局</button>
          <button className="text-button" disabled={segment.customMessage === ''} onClick={() => edit({ customMessage: '' })}>自动报站</button>
          <textarea id="tl-text" aria-label="片段完整滚动文案" rows={2} maxLength={2000} value={segment.customMessage ?? ''}
            placeholder={segment.customMessage === undefined ? '跟随全局文案，输入后仅覆盖本段' : '按本段站名和阶段自动生成'}
            onChange={e => edit({ customMessage: e.target.value })}/>
        </div>
      </div>
    </>}
  </section>;
});
