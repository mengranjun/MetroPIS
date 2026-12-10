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
      aria-label="切换运营线路" onClick={event => event.stopPropagation()}>
      <div className="modal-heading"><h2>切换到{line.name}</h2>
        <button className="text-button" type="button" onClick={onCancel}>取消</button></div>
      <p>已有 {segments.length} 个分镜。保留会带上原有文案、音量和时长。重建会用新线路替换这些分镜。</p>
      {mismatches.length > 0 ? <details className="tl-switch-stops">
        <summary>有 {mismatches.length} 段不在新线路停靠表内</summary>
        <ul>{mismatches.map(i => <li key={segments[i].id}>第 {i + 1} 段 · {segments[i].station || '未命名'}</li>)}</ul>
      </details> : <p>全部分镜的站名均在新线路停靠表内。</p>}
      <p>重建范围为 {stops[0]?.zh} 至 {stops.at(-1)?.zh}，每站生成预告和到站两段，共 {stops.length * 2} 段。</p>
      <div className="modal-actions"><button className="button secondary" type="button" onClick={onRebuild}>按新线路重建</button>
        <button className="button primary" type="button" onClick={onKeep}>保留原有分镜</button></div>
    </section>
  </div>;
}


