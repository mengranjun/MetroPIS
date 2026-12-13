import { ChevronDown, CheckCheck, Folder } from 'lucide-react';
import { useMemo } from 'react';
import type { TimelineSegment } from './timeline';

export function ScenePicker({
  segments,
  active,
  frameId,
  station,
  saved,
  onSelect,
}: {
  segments: readonly TimelineSegment[];
  active: boolean;
  frameId?: string;
  station: string;
  saved: boolean;
  onSelect: (mode: 'scene' | 'timeline', segmentId?: string) => void;
}) {
  const options = useMemo(
    () =>
      segments.map((segment, index) => (
        <option key={segment.id} value={'clip:' + segment.id}>
          {index + 1}. {segment.station || '未命名站'} · {segment.phase === 'arriving' ? '到站' : '下一站'}
        </option>
      )),
    [segments]
  );
  const index = active ? segments.findIndex((segment) => segment.id === frameId) : -1;
  return (
    <div className="scene-picker">
      <label className="scene-picker-control">
        <Folder size={17} aria-hidden="true" />
        <span className="scene-picker-wide">
          {active ? (index < 0 ? '连续报站' : `分镜 ${index + 1} / ${segments.length}`) : '我的报站场景'}
        </span>
        <span className="scene-picker-short">{active ? '分镜' : '场景'}</span>
        <ChevronDown size={15} aria-hidden="true" />
        <select
          aria-label="切换报站场景"
          title="切换单场景或跳到指定分镜"
          value={active ? (frameId ? 'clip:' + frameId : 'timeline') : 'scene'}
          onChange={(e) => {
            const value = e.currentTarget.value;
            onSelect(value === 'scene' ? 'scene' : 'timeline', value.startsWith('clip:') ? value.slice(5) : undefined);
          }}
        >
          <option value="scene">单场景 · {station || '未命名站'}</option>
          <option value="timeline">连续报站 · 从头预览</option>
          {options.length > 0 && <optgroup label="跳到分镜">{options}</optgroup>}
        </select>
      </label>
      {saved && (
        <span className="saved" title="场景设置已保存到此浏览器，媒体和屏幕宽度请手动保存">
          <CheckCheck size={15} />
          本地自动保存
        </span>
      )}
    </div>
  );
}
