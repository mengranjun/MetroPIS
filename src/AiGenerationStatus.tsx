import { AudioLines } from 'lucide-react';
import { useEffect, useState } from 'react';
import './ai-generation-status.css';

export type AiGenerationProgress = {
  label: string;
  completed: number;
  total: number;
  estimatedSeconds?: number;
  /** `performance.now()` at operation start and the latest progress update. */
  startedAt?: number;
  updatedAt?: number;
};

const title = '正在生成 AI 语音';

function formatSeconds(seconds: number): string {
  return seconds < 60 ? `${seconds} 秒` : `${Math.floor(seconds / 60)} 分 ${seconds % 60} 秒`;
}

export function AiGenerationStatus({ progress, onCancel }: {
  progress: AiGenerationProgress;
  onCancel: () => void;
}) {
  const { label, completed, total, estimatedSeconds, startedAt, updatedAt } = progress;
  const [mountedAt] = useState(() => performance.now());
  const [now, setNow] = useState(mountedAt);
  const [receivedAt, setReceivedAt] = useState(mountedAt);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(performance.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (updatedAt === undefined) setReceivedAt(performance.now());
  }, [label, completed, total, estimatedSeconds, updatedAt]);

  let estimate = '正在估算剩余时间';
  if (total > 0 && completed === total) {
    estimate = '';
  } else if (estimatedSeconds !== undefined && Number.isFinite(estimatedSeconds) && estimatedSeconds > 0) {
    const elapsedSinceEstimate = Math.max(0, now - (updatedAt ?? receivedAt)) / 1000;
    const remainingSeconds = Math.ceil(estimatedSeconds - elapsedSinceEstimate);
    estimate = remainingSeconds > 0 ? `预计剩余约 ${formatSeconds(remainingSeconds)}` : '仍在生成，正在重新估算';
  }

  const count = total > 0 ? `已完成 ${completed} / ${total} 段` : '';
  const elapsedSeconds = Math.floor(Math.max(0, now - (startedAt ?? mountedAt)) / 1000);
  return <div className="ai-generation-status">
    <div className="ai-generation-heading">
      <span className="ai-generation-symbol" aria-hidden="true"><AudioLines size={19}/></span>
      <div className="ai-generation-stage" role="status" aria-atomic="true">
        <strong>{title}</strong>
        <div className="ai-generation-details">
          {label !== title && <span>{label}</span>}
          {count && <span>{count}</span>}
        </div>
      </div>
    </div>
    <button className="ai-generation-cancel" type="button" onClick={onCancel}>取消生成</button>
    <div className="ai-generation-track" role="progressbar" aria-label="AI 语音生成进度"
      aria-valuemin={0} aria-valuemax={total || undefined} aria-valuenow={completed || undefined}
      aria-valuetext={completed > 0 ? count : undefined}>
      <span style={completed > 0 ? { width: `${completed / total * 100}%` } : undefined}/>
    </div>
    <div className="ai-generation-timing">
      <span>已用时 {formatSeconds(elapsedSeconds)}</span>
      {estimate && <span>{estimate}</span>}
    </div>
  </div>;
}
