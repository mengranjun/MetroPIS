import { Play, RefreshCw } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { AudioQueueContext } from './audio-library';
import { hasPronunciationClips } from './pronunciation-clips';
import { queueSpeechSlotNames, queueStepUnavailable } from './mixed-queue-audio';
import type { QueueStep } from './queue-steps';
import type { VoiceProfiles } from './voice-profiles';

type Candidate = { id: string; file: Blob };
export type QueueAudition = 'current' | 'new' | 'candidate';

export function QueuePlanPanel({ steps, profiles, context, candidate, failures, onListen, onChoose }: {
  steps: QueueStep[]; profiles: VoiceProfiles; context: AudioQueueContext; candidate: Candidate | null;
  failures: Record<string,string>;
  onListen: (step: QueueStep, mode: QueueAudition) => void;
  onChoose: (step: Extract<QueueStep, {type:'ai'}>, file?: Blob) => void;
}) {
  const clipKeys = useMemo(() => JSON.stringify([...new Set(steps.flatMap(step =>
    step.type === 'ai' && !step.take && step.speech.clipId ? [step.speech.clipId] : []))].sort()), [steps]);
  const [local, setLocal] = useState<{key:string; found:Set<string>}>();
  useEffect(() => {
    if (clipKeys === '[]') return;
    let current = true;
    void hasPronunciationClips(JSON.parse(clipKeys) as string[]).catch(() => new Set<string>()).then(found => {
      if (current) setLocal({key:clipKeys,found});
    });
    return () => { current = false; };
  }, [clipKeys]);
  function storedClip(step: Extract<QueueStep, {type:'ai'}>) {
    return step.speech.clipId && !step.take && local?.key === clipKeys ? local.found.has(step.speech.clipId) : undefined;
  }
  function unavailable(step: Extract<QueueStep, {type:'ai'}>) {
    if (step.speech.clipId && !step.take && local?.key !== clipKeys) return '正在检查本机的发音卡录音';
    return queueStepUnavailable(step, profiles, false, storedClip(step));
  }
  if (!steps.length) return null;
  const dangling = new Map<string, string>();
  for (const step of steps) {
    if (step.type !== 'ai' || !(unavailable(step) || failures[step.id])) continue;
    if (step.speech.recordedPrefix) dangling.set(step.item.id, '线路名称无法补读，连同前缀跳过');
    if (step.speech.recordedSuffixId) dangling.set(step.speech.recordedSuffixId, '站名无法补读，连同到站后缀跳过');
  }
  const waited = new Set<string>();
  return <details className="aw-ordered-plan">
    <summary>分段试听与重做<span>{context.station || '当前站'} · 播放顺序（{steps.length} 段）</span></summary>
    <p>按清单从上到下播放。单独试听会略过片段前的等待。重做后可对听两版，选好的片段会随队列保存。</p>
    <ol aria-label="实际播报顺序">
      {steps.map(step => {
        const ai = step.type === 'ai';
        const missing = ai ? unavailable(step) : '';
        const reason = ai ? missing || failures[step.id] : step.reason || dangling.get(step.item.id);
        const role = ai ? 'AI' : step.type === 'system' ? '系统语音' : step.type === 'skip' || reason ? '跳过' : '实录';
        const text = ai ? step.speech.text || '未填写朗读文本' : step.label;
        const hasCandidate = ai && candidate?.id === step.id;
        const wait = !reason && !waited.has(step.item.id) ? step.item.delayBefore : 0;
        if (!reason) waited.add(step.item.id);
        return <li key={step.id} data-kind={role} data-testid="queue-plan-step">
          <div className="aw-plan-line"><span className="aw-plan-kind">{role}</span><strong>{text}</strong></div>
          {wait > 0 && <small>此段前等待 {wait} 秒</small>}
          {ai && <small>{step.speech.language === 'zh-CN' ? '中文' : '英文'} · {queueSpeechSlotNames[step.speech.kind]}
            {step.take ? ' · 已采用队列片段' : ai && storedClip(step) ? ' · 使用发音卡片段' :
              step.speech.clipId && storedClip(step) === false && !missing ? ' · 本机缺少发音卡录音，将用所选音色生成' : ''}</small>}
          {reason && <small>{ai ? '无法补读' : '跳过原因'} · {reason}</small>}
          {step.item.volume === 0 && !reason && <small>音量为零，此段播放时静音。</small>}
          {(!reason || ai && !missing) && <div className="aw-plan-actions">
            <button type="button" className="aw-text-button" onClick={() => onListen(step, 'current')}
              aria-label={`试听${role}片段 ${text}`}><Play size={13} aria-hidden="true"/>{hasCandidate ? '听当前版' : '试听此段'}</button>
            {ai && !queueStepUnavailable(step, profiles, true) && <button type="button" className="aw-text-button" onClick={() => onListen(step, 'new')}
              aria-label={`重做 AI 片段 ${text}`}><RefreshCw size={13} aria-hidden="true"/>只重做此段</button>}
            {hasCandidate && ai && candidate && <>
              <button type="button" className="aw-text-button" onClick={() => onListen(step, 'candidate')}>听新版</button>
              <button type="button" className="aw-button aw-primary" onClick={() => onChoose(step, candidate.file)}>采用新版</button>
            </>}
            {ai && step.take && <button type="button" className="aw-text-button" onClick={() => onChoose(step)}>恢复自动补读</button>}
          </div>}
        </li>;
      })}
    </ol>
  </details>;
}
