import { useEffect, useRef } from 'react';
import { Download } from 'lucide-react';
import { saveBlob } from './download';

export type ExportPair = {
  video: File;
  audio: File;
  videoSeconds: number;
  audioSeconds: number;
  includeVoice: boolean;
};

export function PairedDownloads({ pair, onBack, onClose }: {
  pair: ExportPair; onBack: () => void; onClose: () => void;
}) {
  const player = useRef<HTMLAudioElement>(null);
  useEffect(() => {
    const element = player.current!;
    const url = URL.createObjectURL(pair.audio);
    element.src = url;
    return () => {
      element.pause();
      element.removeAttribute('src');
      URL.revokeObjectURL(url);
    };
  }, [pair.audio]);
  return <>
    <p className="export-note" role="status">两份文件已生成并请求下载。若浏览器只保存了一份，可在这里单独下载另一份。</p>
    <div className="paired-downloads">
      <div>
        <span>{pair.video.name}<small>{pair.videoSeconds.toFixed(2)} 秒 · {pair.includeVoice ? '含 AI 报站声' : '静音视频'}</small></span>
        <button type="button" className="button secondary" onClick={() => saveBlob(pair.video, pair.video.name)}>
          <Download size={15}/>下载 MP4
        </button>
      </div>
      <div>
        <span>{pair.audio.name}<small>{pair.audioSeconds.toFixed(2)} 秒 · 完整 AI 报站</small></span>
        <button type="button" className="button secondary" onClick={() => saveBlob(pair.audio, pair.audio.name)}>
          <Download size={15}/>下载 WAV
        </button>
      </div>
      <audio ref={player} controls preload="metadata" aria-label="试听配套 AI 音频"/>
    </div>
    {pair.videoSeconds + .001 < pair.audioSeconds && <p className="export-note">
      手动设置的视频时长短于完整报站。要让画面播到最后一个字，可返回选择「跟随 AI 报站」。
    </p>}
    <div className="modal-actions">
      <button type="button" className="button secondary" onClick={onBack}>返回导出设置</button>
      <button type="button" className="button primary" autoFocus onClick={onClose}>完成</button>
    </div>
  </>;
}
