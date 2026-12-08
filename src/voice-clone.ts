/** Adapter for the local Qwen endpoint and the workbench's WAV audio pipeline. */
import { renderAudioQueue, type AudioAsset, type AudioQueueItem } from './audio-library';
import { getAiSpeechTexts } from './ai-speech';
import type { AiGenerationProgress } from './AiGenerationStatus';
import type { StudioState } from './model';
import { getTimelineScene, type TimelineSegment } from './timeline';
import type { VoiceLanguage, VoiceProfile, VoiceProfiles } from './voice-profiles';

export type VoiceEngineStatus = {
  configured: boolean;
  status: 'unavailable' | 'ready' | 'starting' | 'busy' | 'error';
  message?: string;
};

const endpoint = '/api/voice-clone';
const languages: readonly VoiceLanguage[] = ['zh-CN', 'en-US'];
const CACHE_SIZE = 32;
const CACHE_BYTES = 64 * 1024 * 1024;
const cache = new Map<string, VoiceClip>();
let cacheBytes = 0;
type VoiceClip = { file: File; seconds: number };
type VoiceJob = { profile: VoiceProfile; text: string; gap: number };
type VoicePlan = { key: string; jobs: VoiceJob[]; label: string };
type ReportGeneration = (progress: AiGenerationProgress) => void;
type Timing = { length: number; seconds: number };
const timings: Partial<Record<VoiceLanguage, Timing[]>> = {};
let workerWarm = false;

export async function readVoiceStatus(signal?: AbortSignal): Promise<VoiceEngineStatus> {
  const response = await fetch(endpoint + '/status', { signal, cache: 'no-store' });
  if (!response.ok) throw new Error('无法读取本地 AI 语音状态。');
  const result = await response.json() as VoiceEngineStatus;
  if (typeof result.configured !== 'boolean') throw new Error('本地 AI 语音服务返回了无效状态。');
  return result;
}

const references = new WeakMap<File, Promise<string>>();
function encodeReference(file: File): Promise<string> {
  const found = references.get(file);
  if (found) return found;
  const encoded = new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('无法读取参考录音，请重新选择音频。'));
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.readAsDataURL(file);
  });
  references.set(file, encoded);
  void encoded.catch(() => references.delete(file));
  return encoded;
}

export async function readWavSeconds(file: Blob): Promise<number> {
  // PCM audio may contain extra RIFF chunks before the data chunk.
  const view = new DataView(await file.arrayBuffer());
  const fourCC = (offset: number) => view.getUint32(offset, false);
  if (view.byteLength < 44 || fourCC(0) !== 0x52494646 || fourCC(8) !== 0x57415645) {
    throw new Error('AI 语音没有返回有效的 WAV 音频。');
  }
  let byteRate = 0, dataSize = 0;
  for (let offset = 12; offset + 8 <= view.byteLength;) {
    const tag = fourCC(offset);
    const length = view.getUint32(offset + 4, true);
    const start = offset + 8;
    if (start + length > view.byteLength) break;
    if (tag === 0x666d7420 && length >= 16) byteRate = view.getUint32(start + 8, true);
    if (tag === 0x64617461) dataSize = length;
    if (byteRate && dataSize) return dataSize / byteRate;
    offset = start + length + (length % 2);
  }
  throw new Error('AI 语音返回了无法读取时长的 WAV 音频。');
}

function remember(key: string, clip: VoiceClip): VoiceClip {
  cacheBytes -= cache.get(key)?.file.size ?? 0;
  cache.delete(key);
  cache.set(key, clip);
  cacheBytes += clip.file.size;
  for (const [oldKey, oldest] of cache) {
    if (cache.size <= CACHE_SIZE && cacheBytes <= CACHE_BYTES) break;
    cacheBytes -= oldest.file.size;
    cache.delete(oldKey);
  }
  return clip;
}

/** Break a long custom announcement into short estimates of phrase length. */
export function splitSpeechText(text: string): string[] {
  const max = 320;
  const characters = [...text.trim()];
  const chunks: string[] = [];
  for (let start = 0; start < characters.length;) {
    let end = Math.min(start + max, characters.length);
    if (end < characters.length) {
      const lastBoundary = (pattern: RegExp) => {
        for (let index = end - 1; index >= start + max / 2; index--) {
          if (pattern.test(characters[index])) return index + 1;
        }
      };
      end = lastBoundary(/[。！？!?；;\n]/u) ?? lastBoundary(/[，、,\s]/u) ?? end;
    }
    const chunk = characters.slice(start, end).join('').trim();
    if (chunk) chunks.push(chunk);
    start = end;
  }
  return chunks;
}

async function synthesize(text: string, profile: VoiceProfile, signal: AbortSignal): Promise<File> {
  const referenceAudio = await encodeReference(profile.file);
  signal.throwIfAborted();
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, language: profile.language, referenceAudio, referenceText: profile.transcript }),
    signal,
  });
  if (!response.ok) {
    const failure = await response.json().catch(() => null) as { error?: string } | null;
    throw new Error(failure?.error || 'AI 报站生成失败，请检查本地语音服务。');
  }
  return new File([await response.blob()], `PIS-${profile.language}.wav`, { type: 'audio/wav' });
}

function planScene(state: StudioState, profiles: VoiceProfiles, label = ''): VoicePlan | null {
  const texts = getAiSpeechTexts(state);
  const entries = languages.flatMap(language => {
    const profile = profiles[language];
    return profile && texts[language] ? [{ profile, text: texts[language] }] : [];
  });
  if (!entries.length) return null;
  const key = JSON.stringify(entries.map(({ profile, text }) => [profile.id, profile.language, profile.updatedAt, text]));
  const jobs = entries.flatMap(({ profile, text }, entry) => splitSpeechText(text).map((chunk, index) => ({
    profile, text: chunk, gap: index > 0 ? .12 : entry > 0 ? .35 : 0,
  })));
  return { key, jobs, label };
}

function estimateRemaining(jobs: VoiceJob[]): number | undefined {
  if (!workerWarm) return undefined;
  let total = 0;
  for (const job of jobs) {
    const measured = timings[job.profile.language];
    if (!measured?.length) return undefined;
    const length = [...job.text].length;
    const closest = measured.reduce((nearest, sample) => Math.abs(sample.length - length) < Math.abs(nearest.length - length) ? sample : nearest);
    const ratio = length / closest.length;
    // Different sentence lengths and punctuation can change model speed.
    if (ratio < .45 || ratio > 2.2) return undefined;
    total += closest.seconds * Math.max(.65, ratio);
  }
  return Math.ceil(total);
}

async function runSpeechJob(job: VoiceJob, signal: AbortSignal): Promise<File> {
  const started = performance.now();
  try {
    const file = await synthesize(job.text, job.profile, signal);
    const seconds = (performance.now() - started) / 1000;
    if (workerWarm && seconds >= .2) {
      const recent = timings[job.profile.language] ?? [];
      timings[job.profile.language] = [...recent.slice(-5), { length: [...job.text].length, seconds }];
    }
    workerWarm = true;
    return file;
  } catch (error) {
    workerWarm = false;
    throw error;
  }
}

async function mixScene(files: { file: File; gap: number }[], signal: AbortSignal): Promise<VoiceClip> {
  signal.throwIfAborted();
  let file = files[0].file;
  if (files.length > 1) {
    const assets: AudioAsset[] = files.map(({ file: blob }, index) => ({
      id: String(index), name: blob.name, blob,
      importedAt: 0, lastModified: blob.lastModified,
      metadata: { line: '', preset: '', language: '', recordedAt: '', note: '' },
    }));
    const queue: AudioQueueItem[] = assets.map((asset, index) => ({
      id: asset.id, assetId: asset.id, enabled: true, delayBefore: files[index].gap, volume: 1,
    }));
    const combined = await renderAudioQueue(assets, queue, signal);
    file = new File([combined], 'PIS-AI-双语播报.wav', { type: 'audio/wav' });
  }
  const seconds = await readWavSeconds(file);
  signal.throwIfAborted();
  return { file, seconds };
}

async function runPlans(plans: Array<VoicePlan | null>, signal: AbortSignal, progress?: ReportGeneration) {
  const results = new Map<string, VoiceClip>();
  const pending = new Map<string, VoicePlan>();
  for (const plan of plans) {
    if (!plan || results.has(plan.key) || pending.has(plan.key)) continue;
    const cached = cache.get(plan.key);
    if (cached) results.set(plan.key, remember(plan.key, cached));
    else pending.set(plan.key, plan);
  }
  const jobs = [...pending.values()].flatMap(plan => plan.jobs);
  let completed = 0;
  for (const plan of pending.values()) {
    const files: { file: File; gap: number }[] = [];
    for (const job of plan.jobs) {
      signal.throwIfAborted();
      const language = job.profile.language === 'zh-CN' ? '中文' : '英语';
      progress?.({ label: `${plan.label}${language}播报`, completed, total: jobs.length,
        estimatedSeconds: estimateRemaining(jobs.slice(completed)) });
      files.push({ file: await runSpeechJob(job, signal), gap: job.gap });
      completed++;
    }
    progress?.({ label: `${plan.label}正在整理音轨`, completed, total: jobs.length });
    results.set(plan.key, remember(plan.key, await mixScene(files, signal)));
  }
  return plans.map(plan => plan ? results.get(plan.key) ?? null : null);
}

export async function prepareClonedScene(
  state: StudioState, profiles: VoiceProfiles, signal: AbortSignal, onProgress?: ReportGeneration,
): Promise<VoiceClip | null> {
  signal.throwIfAborted();
  return (await runPlans([planScene(state, profiles)], signal, onProgress))[0];
}

export async function prepareClonedSegments(
  state: StudioState, segments: readonly TimelineSegment[], profiles: VoiceProfiles, signal: AbortSignal,
  onProgress?: ReportGeneration,
): Promise<Array<VoiceClip | null>> {
  const base = { ...state, aiSpeechText: undefined };
  const plans = segments.map((segment, index) => {
    const scene = getTimelineScene(base, segment);
    return scene.sound && scene.volume > 0 ? planScene(scene, profiles, `第 ${index + 1}/${segments.length} 段 · `) : null;
  });
  return runPlans(plans, signal, onProgress);
}
