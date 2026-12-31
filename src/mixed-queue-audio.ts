import { renderAudioQueue, type AudioAsset, type AudioLibraryState, type AudioQueueContext, type AudioQueueItem } from './audio-library';
import type { AiGenerationProgress } from './AiGenerationStatus';
import { IS_PAGES_BUILD } from './deployment';
import type { QueueSpeechInsertion } from './queue-speech-plan';
import { buildQueueSteps, type QueueStep } from './queue-steps';
import { prepareClonedPhrases, prepareStationPronunciation, type VoicePhrase } from './voice-clone';
import type { VoiceProfiles } from './voice-profiles';

export type QueueAudioOptions = {
  profiles: VoiceProfiles;
  signal?: AbortSignal;
  onVoiceProgress?: (progress: AiGenerationProgress) => void;
  onMixProgress?: (fraction: number) => void;
};

export type QueueAudioResult = { file: File | null; missing: string[]; retryable?: boolean; failedSteps?: Record<string, string> };

export const queueSpeechSlotNames: Record<QueueSpeechInsertion['kind'], string> = {
  station: '站名', terminal: '终点站名', door: '开门提示', transfer: '换乘提示',
};

function describeSpeech({ language, kind, text }: QueueSpeechInsertion): string {
  return `${language === 'zh-CN' ? '中文' : '英文'}${queueSpeechSlotNames[kind]}${text ? `「${text}」` : ''}`;
}

type AiStep = Extract<QueueStep, { type: 'ai' }>;
type Prepared = { file: Blob | null; error?: string };

export function queueStepUnavailable({ speech, take }: AiStep, profiles: VoiceProfiles, fresh = false, storedClip?: boolean) {
  if (!fresh && take) return '';
  if (!fresh && speech.clipId) {
    // The workbench checks the key without decoding it. At render time queueStepTake loads the actual bytes.
    if (storedClip !== false && !speech.clipPrefix) return '';
    if (storedClip === false && (IS_PAGES_BUILD || !profiles[speech.language]))
      return IS_PAGES_BUILD ? '本机缺少发音卡录音，请导入完整项目包' : '本机缺少发音卡录音，请导入完整项目包或选择对应语种的参考音色';
  }
  if (!speech.text) return '场景未填写对应名称';
  if (IS_PAGES_BUILD) return '需本地版 AI 语音服务';
  return profiles[speech.language] ? '' : '未选择对应语种的参考音色';
}

export async function queueStepTake(step: AiStep, { profiles, signal = new AbortController().signal, onVoiceProgress }: QueueAudioOptions, fresh = false): Promise<Blob> {
  signal.throwIfAborted();
  const unavailable = queueStepUnavailable(step, profiles, fresh);
  if (unavailable) throw new Error(unavailable);
  const { speech, take } = step;
  if (take && !fresh) return take.blob;
  const profile = profiles[speech.language];
  if (speech.clipId && !fresh) {
    return prepareStationPronunciation(speech.clipId, speech.text, speech.clipPrefix, profile, signal, speech.parts);
  }
  const phrase = { profile: profile!, text: speech.text, parts: speech.parts, label: describeSpeech(speech) };
  const [result] = await prepareClonedPhrases([phrase], signal, onVoiceProgress, { fresh });
  if (!result.file) throw new Error(result.error ?? 'AI 语音生成失败');
  return result.file;
}

/** A single click previews only the selected content at its configured gain, omitting the leading queue wait. */
export async function auditionQueueStep(step: QueueStep, context: AudioQueueContext, options: QueueAudioOptions, sample?: Blob): Promise<Blob> {
  if (step.type === 'skip') throw new Error(step.reason || '此段在当前场景跳过');
  if (step.type !== 'ai') {
    if (!step.asset) throw new Error('队列素材已丢失');
    return renderAudioQueue([step.asset], [{ ...step.item, delayBefore: 0 }], options.signal, undefined, context);
  }
  const blob = sample ?? await queueStepTake(step, options);
  if (step.speech.volume === 1) return blob;
  const asset: AudioAsset = {id:'ai', name: step.speech.text, blob, importedAt: 0, lastModified: 0,
    metadata: {line:'', preset:'', language:step.speech.language, recordedAt:'', note:''}};
  return renderAudioQueue([asset], [{ id: 'ai', assetId:'ai', enabled:true, volume:step.speech.volume, delayBefore:0 }], options.signal);
}

export async function prepareQueueAudioBatch(
  library: AudioLibraryState, contexts: readonly (AudioQueueContext | null)[],
  { profiles, signal = new AbortController().signal, onVoiceProgress, onMixProgress }: QueueAudioOptions = { profiles: {} },
): Promise<QueueAudioResult[]> {
  signal.throwIfAborted();
  const requested: VoicePhrase[] = [];
  const plans = contexts.map(context => {
    if (!context) return null;
    const plan = buildQueueSteps(library, context);
    const insertions = plan.steps.filter((step): step is AiStep => step.type === 'ai').map(step => {
      const { speech, take } = step;
      const label = describeSpeech(speech);
      const reason = queueStepUnavailable(step, profiles);
      if (reason || take || speech.clipId) return { step, speech, label, request: -1, reason };
      const request = requested.length;
      requested.push({ profile: profiles[speech.language]!, text: speech.text, parts: speech.parts, label });
      return { step, speech, label, request, reason: undefined };
    });
    return { ...plan, context, insertions };
  });
  const phrases = await prepareClonedPhrases(requested, signal, onVoiceProgress);
  const results: QueueAudioResult[] = [];
  const mixCount = plans.filter(Boolean).length;
  let mixed = 0;
  for (const plan of plans) {
    signal.throwIfAborted();
    if (!plan) {
      results.push({ file: null, missing: [] });
      continue;
    }
    const { context, insertions } = plan;
    const missing = new Set<string>();
    const failedSteps: Record<string, string> = {};
    let retryable = false;
    const assets: AudioAsset[] = [...library.assets];
    const usedIds = new Set([...library.assets.map(asset => asset.id), ...library.queue.map(item => item.id)]);
    const incompleteRecordings = new Set<string>();
    const additions = new Map<string, AudioQueueItem>();
    let serial = 0;
    for (const { step, speech, label, request, reason } of insertions) {
      let clip: Prepared | undefined = phrases[request];
      if (request < 0 && !reason) {
        try { clip = {file: await queueStepTake(step, { profiles, signal, onVoiceProgress })}; }
        catch (error) { signal.throwIfAborted(); clip = {file:null, error: error instanceof Error ? error.message : '无法使用采用的音频'}; retryable = true; }
      }
      if (!clip?.file) {
        if (request >= 0) retryable = true;
        const failure = reason ?? clip?.error ?? 'AI 语音生成失败';
        failedSteps[step.id] = failure;
        const skippedRecording = speech.kind === 'door' && plan.skippedWrongDoors?.includes(speech.language);
        if (speech.recordedPrefix) incompleteRecordings.add(step.item.id);
        if (speech.recordedSuffixId) incompleteRecordings.add(speech.recordedSuffixId);
        const detail = speech.recordedPrefix ? `已跳过换乘前缀，${failure}`
          : speech.recordedSuffixId ? `已跳过到站后缀，${failure}`
          : skippedRecording ? `已跳过方向不符的录音，${failure}` : failure;
        missing.add(`${label}（${detail}）`);
        continue;
      }
      let id: string;
      do { id = `generated-queue-audio-${++serial}`; } while (usedIds.has(id));
      usedIds.add(id);
      assets.push({ id, name: label, blob: clip.file, importedAt: 0, lastModified: clip.file instanceof File ? clip.file.lastModified : 0,
        metadata: { line: '', preset: '', language: speech.language, recordedAt: '', note: '' } });
      additions.set(step.id, { id, assetId: id, enabled: true, delayBefore: 0, volume: speech.volume, phase: context.phase });
    }
    const queue: AudioQueueItem[] = [];
    const playedAnchors = new Set<string>();
    for (const step of plan.steps) {
      const item = step.type === 'ai' ? additions.get(step.id)
        : step.type !== 'skip' && !incompleteRecordings.has(step.item.id) ? step.item : undefined;
      if (!item) continue;
      // If a recording was filtered, transfer its wait to the first playable replacement.
      queue.push({ ...item, delayBefore: playedAnchors.has(step.item.id) ? 0 : step.item.delayBefore });
      playedAnchors.add(step.item.id);
    }
    const file = queue.length > 0 ? await renderAudioQueue(assets, queue, signal,
      fraction => onMixProgress?.((mixed + fraction) / mixCount), context) : null;
    mixed++;
    if (!file) onMixProgress?.(mixed / mixCount);
    results.push({ file, missing: [...missing], ...(missing.size ? { failedSteps } : {}), ...(retryable ? { retryable } : {}) });
  }
  return results;
}

export async function prepareQueueAudio(
  library: AudioLibraryState, context: AudioQueueContext, options?: QueueAudioOptions,
): Promise<QueueAudioResult> {
  return (await prepareQueueAudioBatch(library, [context], options))[0];
}
