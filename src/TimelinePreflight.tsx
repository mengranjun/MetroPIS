import { memo, useEffect, useId, useMemo, useState } from 'react';
import { ChevronDown, CircleAlert, CircleCheck, ClipboardCheck } from 'lucide-react';
import { getPreset } from './data';
import { hasPronunciationClips } from './pronunciation-clips';

import type { StudioState } from './model';
import type { TimelineSegment } from './timeline';
import { checkTimeline, type CheckSource } from './timeline-preflight';
import { getRouteMismatches } from './route-review';

export const TimelinePreflight = memo(function TimelinePreflight({ state, segments, source, onJump, exporting = false, busy = false }: {
  state: StudioState; segments: readonly TimelineSegment[]; source: CheckSource; onJump: (index: number) => void;
  exporting?: boolean; busy?: boolean;
}) {
  const bodyId = useId();
  const [open, setOpen] = useState(exporting);
  const [clipLookup, setClipLookup] = useState<{ids: string[]; found: Set<string>}>();
  const ids = useMemo(() => {
    if (!open || source.kind !== 'queue' || !state.pronunciations?.length) return [];
    const stations = new Set([...segments.map(s => s.station.trim()), (state.terminal || state.direction).trim()]);
    const line = getPreset(state.presetId).line;
    return state.pronunciations.filter(card => card.line === line && stations.has(card.station))
      .flatMap(card => Object.values(card.readings).flatMap(reading => reading?.clipId ? [reading.clipId] : []));
  }, [open, source.kind, state.pronunciations, state.presetId, state.terminal, state.direction, segments]);
  useEffect(() => {
    if (!ids.length) return;
    let active = true;
    void hasPronunciationClips(ids).catch(() => new Set<string>()).then(found => {
      if (active) setClipLookup({ids, found});
    });
    return () => {active = false;};
  }, [ids]);
  const checking = ids.length > 0 && clipLookup?.ids !== ids;
  const count = useMemo(() => getRouteMismatches(state, segments).length, [state, segments]);
  const issues = useMemo(() => open && !checking ? checkTimeline(state, segments, source, clipLookup?.found) : [],
    [open, checking, state, segments, source, clipLookup]);
  const warning = count > 0 || issues.length > 0;
  const Icon = warning ? CircleAlert : open && segments.length && !checking ? CircleCheck : ClipboardCheck;
  return <div className="tl-preflight" data-warning={warning}>
    <button type="button" className="tl-check-toggle" aria-expanded={open} aria-controls={bodyId} onClick={() => setOpen(!open)}>
      <Icon aria-hidden="true" size={17}/>
      <span>整线分镜检查{count > 0 ? ` · ${count} 段不在本次停靠表内` : ''}</span>
      <span>{open ? '收起' : '查看'}<ChevronDown size={15} aria-hidden="true"/></span>
    </button>
    <div className="tl-check-body" hidden={!open} id={bodyId}>
      {open && (!segments.length ? <p role="status">添加片段后即可检查站名和播报设置。</p>
        : checking ? <p role="status">正在核对本机采用的站名录音…</p>
        : !issues.length ? <p role="status">已检查 {segments.length} 段，未发现站表、英文站名、音色或换乘录音设置问题。</p>
        : <><p role="status">发现 {issues.length} 类提醒。点击段号前往编辑，也可保留自定义设置继续导出。</p>
          <ul aria-label="分镜提醒">{issues.map(issue => <li key={issue.code + issue.title}><strong>{issue.title}</strong>
            <div>{issue.indices.map(index => <button type="button" key={index} disabled={busy}
              onClick={() => onJump(index)}>第 {index + 1} 段 · {segments[index].station || '未命名'}</button>)}</div>
          </li>)}</ul></>)}
    </div>
  </div>;
});


