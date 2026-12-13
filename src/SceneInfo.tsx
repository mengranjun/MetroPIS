import { memo, useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  FilePenLine,
  MapPin,
  Radio,
} from 'lucide-react';
import {
  LINES,
  buildMessage,
  getAdjacentStations,
  getDisplayPreset,
  getInStationTransferLines,
  getLine,
  getOrderedRouteStations,
  getPreset,
} from './data';
import { lineText } from './TrainIcon';
import type { Station, StudioState } from './model';

type Props = {
  state: StudioState;
  timeline: boolean;
  duration: number;
  sound: string;
  onStation: (station: Station) => void;
  onEdit: () => void;
  notify: (message: string) => void;
};

function Announcement({
  text,
  timeline,
  onEdit,
  notify,
}: Pick<Props, 'timeline' | 'onEdit' | 'notify'> & { text: string }) {
  const [copied, setCopied] = useState('');
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(''), 2000);
    return () => clearTimeout(timer);
  }, [copied]);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(text);
      notify('已复制当前滚动文案');
    } catch {
      notify('无法访问剪贴板，请选中文案后手动复制。');
    }
  }
  return (
    <section className="current-copy">
      <h3>
        <Radio size={17} />
        当前滚动文案
        <button className="icon-button" aria-label="复制当前文案" title="复制当前文案" disabled={!text} onClick={copy}>
          {copied === text && text ? <Check size={16} /> : <Copy size={16} />}
        </button>
      </h3>
      <p className="message-preview" tabIndex={0}>
        {text}
      </p>
      <button className="inspector-link text-button" onClick={onEdit}>
        <FilePenLine size={15} />
        {timeline ? '编辑分镜' : '编辑完整文案'}
      </button>
    </section>
  );
}

export const SceneInfo = memo(function SceneInfo({ state, timeline, duration, sound, onStation, onEdit, notify }: Props) {
  const preset = getPreset(state.presetId);
  const display = getDisplayPreset(state);
  const line = getLine(preset.line);
  const stops = getOrderedRouteStations(state);
  const index = stops.findIndex((stop) => stop.zh === state.nextStation.trim());
  const { previous, following } = getAdjacentStations(state);
  const adjacent =
    state.neighborMode === 'custom'
      ? { before: state.previousStation, after: state.followingStation }
      : { before: previous?.zh, after: following?.zh };
  const transfers = getInStationTransferLines(state);
  return (
    <aside
      className="inspector"
      id="scene-info"
      tabIndex={-1}
      aria-label="场景信息"
      style={{ '--route': line.color } as React.CSSProperties}
    >
      <section className="current-route">
        <h3>
          <MapPin size={17} />
          场景信息
          <button
            className="text-button info-return"
            onClick={() => {
              document.getElementById('preview-tools')?.scrollIntoView({ block: 'start' });
              document.querySelector<HTMLButtonElement>('.info-jump')?.focus({ preventScroll: true });
            }}
          >
            <ArrowUp size={14} />
            返回预览
          </button>
        </h3>
        <div className="inspector-train">
          <span className="line-pill" style={{ color: lineText(line.color) }}>
            {line.name}
          </span>
          <h2 title={preset.alias}>{preset.line === '22' ? preset.name : preset.id}</h2>
          <span title={preset.alias}>{preset.nicknames?.join(' / ') || preset.alias}</span>
        </div>
        <div className="station-run">
          <div className="route-stop">{adjacent.before || (index === 0 ? '始发站' : '上一站未设置')}</div>
          <div className="route-stop current-stop" aria-live="polite" aria-atomic="true">
            <strong>{state.nextStation || '未命名站'}</strong>
            <small>{state.serviceHold ? '因故停留' : state.phase === 'arriving' ? '已到站' : '下一站'}</small>
            <span>{state.nextStationEn}</span>
            {transfers.length > 0 && (
              <div className="transfer-badges">
                站内换乘
                {transfers.map((id) => {
                  const color = LINES.find((item) => item.id === id)?.color ?? '#555d72';
                  return (
                    <b key={id} style={{ background: color, color: lineText(color) }}>
                      {id}
                    </b>
                  );
                })}
              </div>
            )}
          </div>
          <div className="route-stop">{adjacent.after || (index === stops.length - 1 ? '终点站' : '后一站未设置')}</div>
        </div>
        {!timeline && (
          <div className="station-actions" role="group" aria-label="沿线切站">
            <button
              className="icon-button"
              aria-label="切到线路前一站"
              title={previous?.zh}
              disabled={!previous}
              onClick={() => previous && onStation(previous)}
            >
              <ChevronLeft size={17} />
            </button>
            <label>
              切换车站
              <ChevronDown size={14} />
              <select aria-label="沿行车方向切换车站" value={index} onChange={(e) => onStation(stops[+e.target.value])}>
                {index === -1 && (
                  <option value={-1} disabled>
                    自定义站名
                  </option>
                )}
                {stops.map((stop, i) => (
                  <option key={i} value={i}>
                    {i + 1}. {stop.zh}
                  </option>
                ))}
              </select>
            </label>
            <button
              className="icon-button"
              aria-label="切到线路后一站"
              title={following?.zh}
              disabled={!following}
              onClick={() => following && onStation(following)}
            >
              <ChevronRight size={17} />
            </button>
          </div>
        )}
        <dl className="info-list">
          {state.displayPresetId && (
            <div>
              <dt>屏幕样式</dt>
              <dd>
                {getLine(display.line).name} · {display.name}
              </dd>
            </div>
          )}
          <div>
            <dt>行车方向</dt>
            <dd>{state.direction || '—'}</dd>
          </div>
          <div>
            <dt>开门方向</dt>
            <dd>
              {state.doorSide === 'right' ? (
                <>
                  右侧 <ArrowRight size={14} />
                </>
              ) : (
                <>
                  左侧 <ArrowLeft size={14} />
                </>
              )}
            </dd>
          </div>
          <div>
            <dt>动画时长</dt>
            <dd>{Number(duration.toFixed(2))} 秒</dd>
          </div>
          <div>
            <dt>音源</dt>
            <dd>{sound}</dd>
          </div>
        </dl>
      </section>
      <Announcement text={buildMessage(state)} timeline={timeline} onEdit={onEdit} notify={notify} />
    </aside>
  );
});
