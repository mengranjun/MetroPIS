import { ArrowRight, CircleCheck, RotateCcw, X } from 'lucide-react';
import { getLine, getOrderedRouteStations, getPreset } from './data';
import type { StudioState } from './model';
import type { TimelineSegment } from './timeline';
import { getRouteMismatches } from './route-review';

export function RouteChangeDialog({ state, segments, panelRef, onCancel, onKeep, onRebuild }: {
  state: StudioState; segments: readonly TimelineSegment[]; panelRef: React.Ref<HTMLElement>;
  onCancel: () => void; onKeep: () => void; onRebuild: () => void;
}) {
  const line = getLine(getPreset(state.presetId).line);
  const stops = getOrderedRouteStations(state);
  const mismatches = getRouteMismatches(state, segments);
  return <div className="modal-backdrop" onClick={onCancel}>
    <section ref={panelRef} className="export-modal tl-switch" role="dialog" aria-modal="true"
      aria-label="切换运营线路" aria-describedby="route-switch-explanation" onClick={event => event.stopPropagation()}>
      <div className="modal-heading"><h2><i style={{background: line.color}} aria-hidden="true"/>切换到{line.name}</h2>
        <button className="icon-button" type="button" aria-label="取消" title="取消" onClick={onCancel}><X size={19}/></button>
      </div>
      <p id="route-switch-explanation">已有 {segments.length} 个分镜。保留后可继续使用原文案、音量和时长。</p>
      {mismatches.length > 0 ? <details className="tl-switch-stops">
        <summary>有 {mismatches.length} 段不在新线路停靠表内</summary>
        <ul>{mismatches.map(i => <li key={segments[i].id}>第 {i + 1} 段 · {segments[i].station || '未命名'}</li>)}</ul>
      </details> : <p className="tl-switch-match"><CircleCheck size={16} aria-hidden="true"/>全部分镜的站名均在新线路停靠表内。</p>}
      <div className="tl-switch-plan" id="route-switch-plan">
        <strong>{stops[0]?.zh}<ArrowRight aria-hidden="true" size={15}/>{stops.at(-1)?.zh}</strong>
        <p>重建将替换全部原有分镜。按新线路的 {stops.length} 站生成预告和到站，共 {stops.length * 2} 段。</p>
      </div>
      <div className="modal-actions"><button className="button secondary" type="button" onClick={onRebuild} aria-describedby="route-switch-plan">
        <RotateCcw size={15} aria-hidden="true"/>按新线路重建</button>
        <button className="button primary" type="button" onClick={onKeep}>保留原有分镜</button></div>
    </section>
  </div>;
}


