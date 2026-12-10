import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Copy, ListVideo, Plus, Trash2 } from 'lucide-react';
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
};

const phases = { next: '下一站', arriving: '到站' };
const durationFormat = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2, useGrouping: false });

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
  const remaining = ring ? route : route.slice(route.findIndex(s => s.zh === range.first));
  const options = (stations: Station[]) => stations.map(s => <option key={s.zh}>{s.zh}</option>);
  return <div className="tl-range">
    <label>起站<select aria-label="时间轴起站" value={range.first} onChange={e => {
      const first = e.target.value;
      const index = route.findIndex(s => s.zh === first);
      const last = route[index + 1]?.zh ?? (ring ? route[0].zh : first);
      setRange({ first, last });
    }}>{options(route)}</select></label>
    <label>末站<select aria-label="时间轴末站" value={range.last} onChange={e => setRange({ ...range, last: e.target.value })}>
      {options(remaining)}
    </select></label>
    <button className="button primary" disabled={!route.length} onClick={() => onGenerate(buildTimelineSegments(state, range.first, range.last))}>
      生成分镜
    </button>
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
  return <input type="number" aria-label={label} aria-describedby={describedBy}
    value={draft ?? value ?? ''} placeholder={onClear ? '跟随全局' : undefined}
    inputMode="decimal" step="any" min={min} max={max} required={!onClear} onChange={e => {
      const input = e.currentTarget;
      setDraft(input.value);
      if (input.validity.valid) {
        if (input.value === '') onClear?.();
        else onChange(input.valueAsNumber);
      }
    }} onBlur={() => setDraft(undefined)} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }}/>;
}

export function TimelineEditor({
  state, segments, playbackSegments, activeIndex, playing = false, cooldown, onCooldownChange, onChange, onSeek,
}: EditorProps) {
  const route = getOrderedRouteStations(state);
  const playbackMatches = playbackSegments.length === segments.length &&
    playbackSegments.every((item, index) => item.id === segments[index].id);
  const effectiveSegments = playbackMatches ? playbackSegments : segments;
  const activeId = effectiveSegments[activeIndex]?.id;
  const [selectedId, setSelectedId] = useState(activeId ?? segments[0]?.id);
  const index = Math.max(0, segments.findIndex(s => s.id === selectedId));
  const segment = segments[index];
  const total = getTimelineDuration(effectiveSegments);
  const remaining = Number((MAX_TIMELINE_SECONDS - getTimelineDuration(segments)).toFixed(9));
  const canAdd = segments.length < MAX_TIMELINE_SEGMENTS && remaining >= 0.1;
  const rail = useRef<HTMLDivElement>(null);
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
  useEffect(() => {
    const container = rail.current;
    const button = container?.children[index] as HTMLElement | undefined;
    if (!container || !button) return;
    if (button.offsetLeft < container.scrollLeft || button.offsetLeft + button.offsetWidth > container.scrollLeft + container.clientWidth) {
      container.scrollLeft = button.offsetLeft - (container.clientWidth - button.offsetWidth) / 2;
    }
  }, [index, selectedId]);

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

  function move(delta: number) {
    const next = [...segments];
    next.splice(index, 1);
    next.splice(index + delta, 0, segment);
    select(next, index + delta);
  }

  function insert(copy: boolean) {
    const next = [...segments];
    const position = copy ? index + 1 : next.length;
    const source = copy ? segment : {
      station: state.nextStation, stationEn: state.nextStationEn, phase: state.phase, duration: 0.1,
    };
    next.splice(position, 0, { ...source, id: newSegmentId() });
    select(next, position);
  }

  return <section id="timeline-editor" tabIndex={-1} className="tl-editor" aria-label="连续报站分镜">
    <div className="tl-header">
      <h2><ListVideo size={18}/>连续报站分镜</h2>
      <span>{segments.length} 段 · 播放共 {durationFormat.format(total)} 秒</span>
      <button className="button secondary" disabled={!canAdd} onClick={() => insert(false)}><Plus size={15}/>添加片段</button>
    </div>
    <RouteRange key={route.map(s => s.zh).join('|')} state={state} route={route} onGenerate={next => {
      if (next.length && (!segments.length || window.confirm('生成新分镜将替换当前全部片段，是否继续？'))) select(next, 0);
    }}/>
    <p className="tl-hint">按行车方向生成，每站含下一站和到站两段。{!canAdd && '最多 240 段，各段最短播放时长合计最多 1200 秒。'}</p>
    <div className="tl-cooldown">
      <label>切换冷却（秒）<NumberField label="切换冷却（秒）" min={0} max={MAX_TIMELINE_SECONDS}
        value={cooldown} onChange={onCooldownChange} describedBy="timeline-cooldown-help"/></label>
      <p id="timeline-cooldown-help" className="tl-hint">达到最短时长、LED 滚完一遍且播报结束后进入冷却。冷却期间 LED 继续滚动，声音保持静音。</p>
    </div>
    {!segment ? <p role="status">暂无片段。选择区间生成分镜，或从当前场景添加片段。</p> : <>
      <div ref={rail} className="tl-rail" role="group" aria-label="片段预览">
        {segments.map((s, i) => <button key={s.id} aria-pressed={i === index} aria-current={i === activeIndex ? 'step' : undefined}
          aria-description={`实际播放 ${durationFormat.format(effectiveSegments[i].duration)} 秒`}
          aria-label={`预览第 ${i + 1} 段 ${s.station || '自定义车站'} ${phases[s.phase]}`} onClick={() => select(segments, i)}>
          <span>{String(i + 1).padStart(2, '0')} · {phases[s.phase]}<small>{durationFormat.format(effectiveSegments[i].duration)}s</small></span>
          <strong>{s.station || '自定义车站'}</strong>
        </button>)}
      </div>
      <div className="tl-actions">
        <strong>编辑第 {index + 1} 段</strong>
        <button aria-label="上移片段" disabled={index === 0} onClick={() => move(-1)}><ArrowLeft size={14}/>上移</button>
        <button aria-label="下移片段" disabled={index === segments.length - 1} onClick={() => move(1)}><ArrowRight size={14}/>下移</button>
        <button aria-label="复制片段" disabled={!canAdd || remaining < segment.duration} onClick={() => insert(true)}><Copy size={14}/>复制</button>
        <button aria-label="删除片段" onClick={() => select(segments.filter(s => s.id !== segment.id), Math.max(0, Math.min(index, segments.length - 2)))}>
          <Trash2 size={14}/>删除
        </button>
      </div>
      <datalist id="tl-stations">{route.map(s => <option key={s.zh} value={s.zh}/>)}</datalist>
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
        {segment.transferMode === 'custom' && <label>换乘线路<input aria-label="片段换乘线路" maxLength={160} value={segment.transferLines ?? state.transferLines ?? ''}
          placeholder="如 2、4、9" onChange={e => edit({ transferLines: e.target.value })}/></label>}
        <label>三屏速度（px/s）<NumberField label="片段滚动速度" value={segment.speed} min={1} max={800}
          onChange={speed => edit({ speed })} onClear={() => edit({ speed: undefined })}/></label>
        <label>声音<select aria-label="片段声音" value={segment.sound === undefined ? '' : String(segment.sound)}
          onChange={e => edit({ sound: e.target.value === '' ? undefined : e.target.value === 'true' })}>
          <option value="">跟随全局</option><option value="true">开启</option><option value="false">静音</option>
        </select></label>
        <div className="tl-volume">
          <span>音量 · {Math.round((segment.volume ?? state.volume) * 100)}%</span>
          <button className="text-button" disabled={segment.volume === undefined} onClick={() => edit({ volume: undefined })}>跟随全局</button>
          <input type="range" aria-label="片段音量" min={0} max={1} step={0.01}
            value={segment.volume ?? state.volume} onChange={e => edit({ volume: e.target.valueAsNumber })}/>
        </div>
        <div className="tl-message">
          <label htmlFor="tl-text">完整滚动文案</label>
          <button className="text-button" disabled={segment.customMessage === undefined} onClick={() => edit({ customMessage: undefined })}>跟随全局</button>
          <button className="text-button" disabled={segment.customMessage === ''} onClick={() => edit({ customMessage: '' })}>自动报站</button>
          <textarea id="tl-text" aria-label="片段完整滚动文案" rows={2} maxLength={2000} value={segment.customMessage ?? ''}
            placeholder={segment.customMessage === undefined ? '跟随全局文案，输入后仅覆盖本段' : '按本段站名和阶段自动生成'}
            onChange={e => edit({ customMessage: e.target.value })}/>
        </div>
      </div>
    </>}
  </section>;
}
