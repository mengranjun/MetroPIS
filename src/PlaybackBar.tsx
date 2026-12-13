import { Pause, Play, Repeat2, RotateCcw, StopCircle, Volume2, VolumeX } from 'lucide-react';

type Props = {
  playing: boolean;
  preparing: boolean;
  position: number;
  duration: number;
  sound: boolean;
  loop: boolean;
  timeline: boolean;
  onSeek: (value: number) => void;
  onTogglePlay: () => void;
  onToggleLoop: () => void;
  onToggleSound: () => void;
};

function formatTime(t: number) {
  return `${Math.floor(t / 60)
    .toString()
    .padStart(2, '0')}:${Math.floor(t % 60)
    .toString()
    .padStart(2, '0')}`;
}

export function PlaybackBar({
  playing,
  preparing,
  position,
  duration,
  sound,
  loop,
  timeline,
  onSeek,
  onTogglePlay,
  onToggleLoop,
  onToggleSound,
}: Props) {
  const current = formatTime(position);
  const total = formatTime(duration);
  const label = playing ? '暂停' : preparing ? '取消准备声音' : '播放';
  return (
    <div className="transport" role="group" aria-label="播放控制">
      <div className="playback-buttons">
        <button className="icon-button" aria-label="回到开头" title="回到开头" onClick={() => onSeek(0)}>
          <RotateCcw size={17} />
        </button>
        <button
          className="play-button"
          title={label + '（空格）'}
          aria-keyshortcuts="Space"
          aria-label={label}
          disabled={!duration}
          onClick={onTogglePlay}
        >
          {playing ? (
            <Pause size={18} fill="currentColor" />
          ) : preparing ? (
            <StopCircle size={20} />
          ) : (
            <Play size={18} fill="currentColor" />
          )}
        </button>
        <button
          className={`icon-button ${loop ? 'active' : ''}`}
          aria-label="切换循环播放"
          aria-pressed={loop}
          title={loop ? '关闭循环播放' : '开启循环播放'}
          onClick={onToggleLoop}
        >
          <Repeat2 size={18} />
        </button>
      </div>
      <span className="timecode">
        {current}
        <span className="compact-duration"> / {total}</span>
      </span>
      <div className="timeline">
        <input
          aria-label="播放进度"
          aria-valuetext={`${current} / ${total}`}
          type="range"
          min={0}
          max={duration}
          step={0.01}
          value={position}
          disabled={!duration}
          onChange={(e) => onSeek(+e.target.value)}
          style={{ '--progress': `${duration ? (position / duration) * 100 : 0}%` } as React.CSSProperties}
        />
      </div>
      <span className="end-time">{total}</span>
      <button
        className="icon-button sound-control"
        aria-label={sound ? '关闭声音' : '开启声音'}
        title={timeline ? '仅切换预览声音，导出使用分镜音量' : sound ? '关闭声音' : '开启声音'}
        onClick={onToggleSound}
      >
        {sound ? <Volume2 size={19} /> : <VolumeX size={19} />}
      </button>
    </div>
  );
}
