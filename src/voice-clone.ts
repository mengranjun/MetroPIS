/** Adapter for the local Qwen endpoint and the workbench's WAV audio pipeline. */
import { renderAudioQueue, type AudioAsset, type AudioQueueItem } from './audio-library';
import { getAiSpeechRuns } from './ai-speech';
import { loadPronunciationClip } from './pronunciation-clips';
import { IS_PAGES_BUILD } from './deployment';
import type { AiGenerationProgress } from './AiGenerationStatus';
import type { StudioState } from './model';
import { pronunciationRun, type PronunciationRun } from './station-pronunciation';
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
type VoiceJob = PronunciationRun & { profile: VoiceProfile; gap: number; trimBefore?: boolean };
type VoiceFragment = Pick<VoiceJob, 'gap' | 'trimBefore'> & { file: File };
type VoicePlan = { key: string; jobs: VoiceJob[]; label: string };
export type VoicePhrase = Pick<VoiceJob, 'profile' | 'text' | 'parts'> & { label: string };
type VoicePhraseResult = { file: File | null; error?: string };
type ReportGeneration = (progress: AiGenerationProgress) => void;
type Timing = { length: number; seconds: number };
const timings: Partial<Record<VoiceLanguage, Timing[]>> = {};
let workerWarm = false;
let speechTail = Promise.resolve();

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

function inspectWav(view: DataView) {
  // PCM audio may contain extra RIFF chunks before the data chunk.
  const fourCC = (offset: number) => view.getUint32(offset, false);
  if (view.byteLength < 44 || fourCC(0) !== 0x52494646 || fourCC(8) !== 0x57415645) {
    throw new Error('AI 语音没有返回有效的 WAV 音频。');
  }
  let byteRate = 0, dataSize = 0, dataStart = 0, monoPcm16 = false;
  for (let offset = 12; offset + 8 <= view.byteLength;) {
    const tag = fourCC(offset);
    const length = view.getUint32(offset + 4, true);
    const start = offset + 8;
    if (start + length > view.byteLength) break;
    if (tag === 0x666d7420 && length >= 16) {
      byteRate = view.getUint32(start + 8, true);
      monoPcm16 = view.getUint16(start, true) === 1 && view.getUint16(start + 2, true) === 1 &&
        view.getUint16(start + 14, true) === 16 && view.getUint32(start + 4, true) * 2 === byteRate;
    }
    if (tag === 0x64617461) {
      dataStart = start;
      dataSize = length;
    }
    if (byteRate && dataSize) return { byteRate, dataStart, dataSize, monoPcm16 };
    offset = start + length + (length % 2);
  }
  throw new Error('AI 语音返回了无法读取时长的 WAV 音频。');
}

export async function readWavSeconds(file: Blob): Promise<number> {
  const { byteRate, dataSize } = inspectWav(new DataView(await file.arrayBuffer()));
  return dataSize / byteRate;
}

/** Find a pause between two readings, excluding leading/trailing silence and short gaps within a name. */
function firstReadingFrames(pcm: DataView, rate: number, syllables: number): number | null {
  const block = Math.round(rate / 100);
  const levels: number[] = [];
  let peak = 0;
  for (let offset = 0; offset + block * 2 <= pcm.byteLength; offset += block * 2) {
    let energy = 0;
    for (let i = 0; i < block; i++) energy += pcm.getInt16(offset + 2 * i, true) ** 2;
    levels.push(Math.sqrt(energy / block));
    peak = Math.max(peak, levels[levels.length - 1]);
  }
  const threshold = Math.max(32, peak * .04);
  const voiced = levels.flatMap((level, i) => level > threshold ? [i] : []);
  const first = voiced[0], last = voiced[voiced.length - 1];
  let longest = 0, cut = 0;
  for (let i = 1; i < voiced.length; i++) {
    const gapStart = voiced[i - 1] + 1, gap = voiced[i] - gapStart;
    if (gap < 14 || gap <= longest) continue;
    const left = gapStart - first, right = last + 1 - voiced[i];
    // A lone reading or two very different spans are unsafe to split.
    if (Math.min(left, right) < Math.max(9 * syllables, .6 * Math.max(left, right))) continue;
    longest = gap;
    cut = gapStart + Math.min(20, Math.floor(gap / 2));
  }
  return cut ? cut * block : null;
}

async function finishStationTake(file: File, repeatedSyllables = 0): Promise<File | null> {
  const buffer = await file.arrayBuffer();
  const view = new DataView(buffer);
  const { byteRate, dataStart, dataSize, monoPcm16 } = inspectWav(view);
  const rate = byteRate / 2;
  if (!monoPcm16 || dataSize % 2 || rate < 8000 || rate > 96000) return repeatedSyllables ? null : file;
  const frames = repeatedSyllables
    ? firstReadingFrames(new DataView(buffer, dataStart, dataSize), rate, repeatedSyllables)
    : dataSize / 2;
  if (!frames) return null;
  const end = dataStart + frames * 2;
  const sampleFromEnd = (i: number) => view.getInt16(end - 2 * (i + 1), true);

  // Check the final 12 ms at -40 dBFS RMS, before adding any playback margin.
  const window = Math.min(frames, Math.round(rate * .012));
  let energy = 0;
  for (let i = 0; i < window; i++) energy += sampleFromEnd(i) ** 2;
  if (energy / window > (32768 * .01) ** 2) return null;

  // Preserve natural decay in the selected take and count existing quiet frames towards the tail.
  const target = Math.round(rate * .18);
  let quiet = 0;
  while (quiet < Math.min(target, frames) && Math.abs(sampleFromEnd(quiet)) <= 100) quiet++;
  if (quiet === target && !repeatedSyllables) return file;
  const padding = new Uint8Array((target - quiet) * 2);
  const rest = new Uint8Array(buffer, dataStart + dataSize);
  view.setUint32(4, end + padding.length + rest.length - 8, true);
  view.setUint32(dataStart - 4, frames * 2 + padding.length, true);
  return new File([new Uint8Array(buffer, 0, end), padding, rest], file.name, { type: file.type });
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

function planSpeechJobs(profile: VoiceProfile, run: PronunciationRun): VoiceJob[] {
  if (run.clipId) return [{ ...run, profile, gap: 0 }];
  const parts = run.parts;
  if (parts) {
    // Keep the same speaker and reference transcript. Only the target language changes.
    return parts.map((text, index) => ({
      profile: { ...profile, language: /\p{Script=Han}/u.test(text) ? 'zh-CN' : 'en-US' },
      text, gap: 0,
      // Preserve the pause after a terminal prefix, which ends in a comma.
      trimBefore: index > 0 && (parts[index - 1] === 'Road' || (text === 'Road' && !/[,，]$/.test(parts[index - 1]))),
    }));
  }
  return splitSpeechText(run.text).map((text, index) => ({ profile, text, gap: index ? .12 : 0 }));
}

function planScene(state: StudioState, profiles: VoiceProfiles, label = ''): VoicePlan | null {
  const runs = getAiSpeechRuns(state);
  const jobs: VoiceJob[] = [];
  for (const language of languages) {
    const profile = profiles[language];
    if (!profile) continue;
    const start = jobs.length;
    for (const part of runs[language]) {
      if (!part.clipId && runs[language].length > 1 && !/[\p{L}\p{N}]/u.test(part.text)) continue;
      const chunks = planSpeechJobs(profile, part);
      if (start && start === jobs.length && chunks.length) chunks[0].gap = .35;
      jobs.push(...chunks);
    }
  }
  if (!jobs.length) return null;
  const key = JSON.stringify(jobs.map(({ profile, text, clipId, parts, gap, trimBefore }) =>
    [profile.id, profile.language, profile.updatedAt, text, clipId, parts, gap, trimBefore]));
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

async function measureSpeechJob(job: VoiceJob, signal: AbortSignal): Promise<File> {
  signal.throwIfAborted();
  const started = performance.now();
  try {
    const file = await synthesize(job.text, job.profile, signal);
    signal.throwIfAborted();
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

function runSpeechJob(job: VoiceJob, signal: AbortSignal): Promise<File> {
  signal.throwIfAborted();
  // The local worker accepts one POST at a time. An aborted queued job never reaches it.
  const request = speechTail.then(() => measureSpeechJob(job, signal));
  speechTail = request.then(() => {}, () => {});
  return new Promise<File>((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
    void request.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
  });
}

function fragment(job: VoiceJob, file: File): VoiceFragment {
  return { file, gap: job.gap, trimBefore: job.trimBefore };
}

async function mixScene(files: VoiceFragment[], signal: AbortSignal): Promise<VoiceClip> {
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
    const trimBefore = new Set(files.flatMap((part, index) => part.trimBefore ? [index] : []));
    const combined = await renderAudioQueue(assets, queue, signal, undefined, undefined, trimBefore);
    file = new File([combined], 'PIS-AI-双语播报.wav', { type: 'audio/wav' });
  }
  const seconds = await readWavSeconds(file);
  signal.throwIfAborted();
  return { file, seconds };
}

/** Fresh candidates do not replace any approved sample until the user selects one. */
export async function generatePronunciationSample(text: string, profile: VoiceProfile, signal: AbortSignal, splitRoad = false) {
  if (IS_PAGES_BUILD) throw new Error('生成新样本需要本地版 AI 语音服务。');
  const jobs = planSpeechJobs(profile, pronunciationRun({ text, splitRoad }));
  if (!jobs.length) throw new Error('请输入朗读名。');
  if (jobs.length === 1 && profile.language === 'zh-CN' && /\p{Script=Han}/u.test(jobs[0].text)) {
    // Give a standalone name a sentence ending without changing the saved reading or a Road join.
    const job = jobs[0];
    const sentence = /\p{Script=Han}$/u.test(job.text) ? job.text + '。' : job.text;
    // Keep 路 away from the model's end-of-generation boundary. If there is no
    // clear pause, discard the entire double take and synthesize the name once.
    const repeat = /^[\p{Script=Han}\s]*路。$/u.test(sentence);
    const syllables = repeat ? [...sentence.replace(/[。\s]/g, '')].length : 0;
    const prompts = repeat ? [sentence.repeat(2), sentence] : [sentence, sentence.replace(/。$/, '……')];
    for (const [index, prompt] of prompts.entries()) {
      const raw = await runSpeechJob({ ...job, text: prompt }, signal);
      const file = await finishStationTake(raw, index === 0 ? syllables : 0);
      signal.throwIfAborted();
      if (file) return file;
    }
    throw new Error('站名尾音可能被截断，已自动重试一次。请重新生成或换一段参考录音。');
  }
  const files = [];
  for (const job of jobs) files.push(fragment(job, await runSpeechJob(job, signal)));
  return (await mixScene(files, signal)).file;
}

export async function prepareStationPronunciation(clipId: string, text: string, prefix: string | undefined,
  profile: VoiceProfile | undefined, signal: AbortSignal, parts?: string[]): Promise<File> {
  signal.throwIfAborted();
  const file = await loadPronunciationClip(clipId);
  signal.throwIfAborted();
  if (file && !prefix) return file;
  if (!profile || IS_PAGES_BUILD) throw new Error(file ?
    '终点前缀需要本地版和对应语种的参考音色' : '本机缺少已采用的站名录音，请导入完整项目包或重新生成');
  const phrase = { profile, text: file ? prefix! : text, parts: file ? undefined : parts, label: '站名发音' };
  const [result] = await prepareClonedPhrases([phrase], signal);
  if (!result.file) throw new Error(result.error || '站名语音生成失败。');
  return file ? (await mixScene([{file:result.file,gap:0},{file,gap:0}],signal)).file : result.file;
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
    const files: VoiceFragment[] = [];
    const hasAdoptedClip = plan.jobs.some(item => item.clipId);
    let missingClip = false;
    for (const job of plan.jobs) {
      signal.throwIfAborted();
      const language = job.profile.language === 'zh-CN' ? '中文' : '英语';
      progress?.({ label: `${plan.label}${language}播报`, completed, total: jobs.length,
        estimatedSeconds: estimateRemaining(jobs.slice(completed)) });
      let file = job.clipId ? await loadPronunciationClip(job.clipId) : undefined;
      if (!file) {
        if (job.clipId) missingClip = true;
        // When adopting another station take, the unchanged fragments around it stay usable.
        if (hasAdoptedClip) {
          const phrase = { profile: job.profile, text: job.text, parts: job.parts, label: plan.label };
          const [clip] = await prepareClonedPhrases([phrase], signal);
          if (!clip.file) throw new Error(clip.error || 'AI 语音生成失败。');
          file = clip.file;
        } else file = await runSpeechJob(job, signal);
      }
      files.push(fragment(job, file));
      completed++;
    }
    progress?.({ label: `${plan.label}正在整理音轨`, completed, total: jobs.length });
    // A later project import can restore the adopted recording under this same ID.
    const clip = await mixScene(files, signal);
    results.set(plan.key, missingClip ? clip : remember(plan.key, clip));
  }
  return plans.map(plan => plan ? results.get(plan.key) ?? null : null);
}

/** Prepare independently reusable phrases for insertion between existing recordings. */
export async function prepareClonedPhrases(
  phrases: readonly VoicePhrase[], signal: AbortSignal, progress?: ReportGeneration,
  { fresh = false }: { fresh?: boolean } = {},
): Promise<VoicePhraseResult[]> {
  signal.throwIfAborted();
  const keys = phrases.map(({ profile, text, parts }) =>
    JSON.stringify(['phrase', profile.id, profile.language, profile.updatedAt, text.trim(), parts]));
  const results = new Map<string, VoicePhraseResult>();
  const pending = new Map<string, VoicePlan>();
  for (const [index, { profile, text, parts, label }] of phrases.entries()) {
    const key = keys[index];
    if (results.has(key) || pending.has(key)) continue;
    const cached = fresh ? undefined : cache.get(key);
    if (cached) {
      results.set(key, { file: remember(key, cached).file });
    } else {
      const jobs = planSpeechJobs(profile, { text, parts });
      if (jobs.length) pending.set(key, { key, jobs, label });
      else results.set(key, { file: null, error: '朗读文本为空' });
    }
  }

  let unavailable: string | undefined;
  if (pending.size) {
    try {
      const status = await readVoiceStatus(signal);
      if (!status.configured) unavailable = status.message || '本地 AI 语音服务尚未就绪';
    } catch (error) {
      signal.throwIfAborted();
      unavailable = error instanceof Error ? error.message : '无法连接本地 AI 语音服务';
    }
  }
  const remaining = [...pending.values()].flatMap(plan => plan.jobs);
  let completed = 0;
  for (const [key, plan] of pending) {
    if (unavailable) {
      results.set(key, { file: null, error: unavailable });
      continue;
    }
    const files: VoiceFragment[] = [];
    try {
      for (const job of plan.jobs) {
        signal.throwIfAborted();
        progress?.({ label: plan.label, completed, total: completed + remaining.length,
          estimatedSeconds: estimateRemaining(remaining) });
        remaining.shift();
        completed++;
        files.push(fragment(job, await runSpeechJob(job, signal)));
      }
      const clip = await mixScene(files, signal);
      // A new audition is a candidate until the editor explicitly adopts it.
      results.set(key, { file: (fresh ? clip : remember(key, clip)).file });
    } catch (error) {
      signal.throwIfAborted();
      // A phrase with a missing part cannot be inserted. Keep the other phrases and recordings.
      if (files.length < plan.jobs.length) remaining.splice(0, plan.jobs.length - files.length - 1);
      results.set(key, { file: null, error: error instanceof Error ? error.message : 'AI 语音生成失败' });
    }
  }
  signal.throwIfAborted();
  if (completed) progress?.({ label: '正在整理可用音轨', completed, total: completed });
  return keys.map(key => results.get(key)!);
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
