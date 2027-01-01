import { getAiSpeechTexts } from './ai-speech';
import type { AiGenerationProgress } from './AiGenerationStatus';
import { DEFAULT_EXPORT_NAMING, formatExportFilename, getExportSubject, type ExportNamingConfig } from './export-naming';
import type { StudioState } from './model';
import { getAdaptiveVisualDuration } from './renderer';
import { getTimelineDuration, getTimelineScene, MAX_TIMELINE_SECONDS, scheduleTimeline, type TimelineSegment } from './timeline';
import { prepareTimelineAudio, prepareTimelinePlayback } from './timeline-audio';
import type { VoiceLanguage, VoiceProfiles } from './voice-profiles';

export type AiAudioScope = 'scene' | 'timeline';
export type AiAudioLanguageMode = 'both' | VoiceLanguage;
export type AiAudioTimingMode = 'compact' | 'aligned';

export type AiAudioPreviewItem = {
  id: string;
  label: string;
  station: string;
  phase: StudioState['phase'];
  muted: boolean;
  zh: string;
  en: string;
};

export type AiAudioExportResult = {
  file: File;
  filename: string;
  seconds: number;
  segmentCount: number;
  skippedCount: number;
  /** Aligned video must use these same segment boundaries, including audio extensions and cooldown. */
  timeline?: TimelineSegment[];
};

export const MAX_AI_AUDIO_GAP_SECONDS = 30;
export const DEFAULT_AI_AUDIO_GAP_SECONDS = 0.5;

export function filterVoiceProfiles(profiles: VoiceProfiles, mode: AiAudioLanguageMode): VoiceProfiles {
  if (mode === 'zh-CN') return profiles['zh-CN'] ? { 'zh-CN': profiles['zh-CN'] } : {};
  if (mode === 'en-US') return profiles['en-US'] ? { 'en-US': profiles['en-US'] } : {};
  return {
    ...(profiles['zh-CN'] ? { 'zh-CN': profiles['zh-CN'] } : {}),
    ...(profiles['en-US'] ? { 'en-US': profiles['en-US'] } : {}),
  };
}

export function resolveEffectiveLanguageMode(profiles: VoiceProfiles, mode: AiAudioLanguageMode): AiAudioLanguageMode | null {
  const filtered = filterVoiceProfiles(profiles, mode);
  const hasZh = Boolean(filtered['zh-CN']);
  const hasEn = Boolean(filtered['en-US']);
  if (hasZh && hasEn) return 'both';
  if (hasZh) return 'zh-CN';
  if (hasEn) return 'en-US';
  return null;
}

export function getAiAudioNaming(
  state: StudioState,
  scope: AiAudioScope,
  languageMode: AiAudioLanguageMode,
  config: ExportNamingConfig = DEFAULT_EXPORT_NAMING,
  now?: Date,
) {
  return {
    ...getExportSubject(state), config, mode: scope, kind: 'audio' as const, extension: 'wav', languageMode, now,
  };
}

export function getAiTimelineExportState(state: StudioState): StudioState {
  // 单独导出 AI 音频时忽略全局预览静音，仍保留各分镜自身的静音和音量覆盖。
  return { ...state, aiSpeechText: undefined, sound: true, volume: 1 };
}

export function getAiAudioPreview(
  state: StudioState,
  segments: readonly TimelineSegment[],
  scope: AiAudioScope,
): AiAudioPreviewItem[] {
  if (scope === 'scene') {
    const texts = getAiSpeechTexts(state);
    return [{
      id: 'scene',
      label: `当前场景 · ${state.phase === 'next' ? '下一站' : '到站'}`,
      station: state.nextStation || '未命名站',
      phase: state.phase,
      muted: false,
      zh: texts['zh-CN'],
      en: texts['en-US'],
    }];
  }
  const base = getAiTimelineExportState(state);
  return segments.map((segment, index) => {
    const scene = getTimelineScene(base, segment);
    const muted = !scene.sound || scene.volume <= 0;
    const texts = muted ? { 'zh-CN': '', 'en-US': '' } : getAiSpeechTexts(scene);
    return {
      id: segment.id,
      label: `第 ${index + 1} 段 · ${segment.station || '未命名站'} · ${segment.phase === 'next' ? '下一站' : '到站'}`,
      station: segment.station || '未命名站',
      phase: segment.phase,
      muted,
      zh: texts['zh-CN'],
      en: texts['en-US'],
    };
  });
}

export function countAudibleAiItems(items: readonly AiAudioPreviewItem[], profiles: VoiceProfiles): number {
  const hasZh = Boolean(profiles['zh-CN']);
  const hasEn = Boolean(profiles['en-US']);
  return items.filter(item => !item.muted && ((hasZh && item.zh.trim()) || (hasEn && item.en.trim()))).length;
}

export function getAiAudioVisualSeconds(state: StudioState, segments: readonly TimelineSegment[]): number[] {
  const base = getAiTimelineExportState(state);
  return segments.map(segment => {
    const scene = getTimelineScene(base, segment);
    return Math.max(getAdaptiveVisualDuration(scene, 'gangway'), getAdaptiveVisualDuration(scene, 'backToBack'));
  });
}

export function estimateAlignedAiDuration(state: StudioState, segments: readonly TimelineSegment[], cooldown: number): number {
  if (!segments.length) return 0;
  const visualSeconds = getAiAudioVisualSeconds(state, segments);
  return getTimelineDuration(scheduleTimeline(segments, visualSeconds, [], cooldown).segments);
}

type ExportAiAudioOptions = {
  state: StudioState;
  naming?: ExportNamingConfig;
  now?: Date;
  segments: readonly TimelineSegment[];
  scope: AiAudioScope;
  languageMode: AiAudioLanguageMode;
  timingMode: AiAudioTimingMode;
  gapSeconds: number;
  cooldown: number;
  profiles: VoiceProfiles;
  serviceConfigured: boolean;
  signal: AbortSignal;
  onStatus?: (configured: boolean, message?: string) => void;
  onProgress: (progress: AiGenerationProgress) => void;
  onMixing: (label: string) => void;
};

export async function exportStandaloneAiAudio({
  state,
  naming,
  now,
  segments,
  scope,
  languageMode,
  timingMode,
  gapSeconds,
  cooldown,
  profiles,
  serviceConfigured,
  signal,
  onStatus,
  onProgress,
  onMixing,
}: ExportAiAudioOptions): Promise<AiAudioExportResult> {
  const selectedProfiles = filterVoiceProfiles(profiles, languageMode);
  const effectiveLanguage = resolveEffectiveLanguageMode(profiles, languageMode);
  if (!effectiveLanguage) {
    throw new Error('请先在「声音」页为要导出的语种保存并选择参考音色。');
  }

  const filename = formatExportFilename(getAiAudioNaming(state, scope, effectiveLanguage, naming, now));
  onProgress({ label: '正在准备朗读任务', completed: 0, total: 0 });
  const voice = await import('./voice-clone');
  if (!serviceConfigured) {
    const status = await voice.readVoiceStatus(signal);
    onStatus?.(status.configured, status.message);
    if (!status.configured) throw new Error(status.message || '本地 Qwen3-TTS 运行环境尚未就绪。');
  }

  if (scope === 'scene') {
    const clip = await voice.prepareClonedScene(state, selectedProfiles, signal, onProgress);
    if (!clip) throw new Error('当前场景没有可导出的 AI 朗读文案。');
    const file = new File([clip.file], filename, { type: 'audio/wav' });
    return { file, filename, seconds: clip.seconds, segmentCount: 1, skippedCount: 0 };
  }

  if (!segments.length) throw new Error('当前没有可导出的连续报站分镜。');
  const exportState = getAiTimelineExportState(state);
  const visualSeconds = timingMode === 'aligned' ? getAiAudioVisualSeconds(state, segments) : [];
  if (timingMode === 'aligned' && getTimelineDuration(scheduleTimeline(segments, visualSeconds, [], cooldown).segments) > MAX_TIMELINE_SECONDS) {
    throw new Error('对齐后的分镜总时长超过 20 分钟。请缩短区间或冷却时间，或改用「仅语音拼接」。');
  }

  const clips = await voice.prepareClonedSegments(exportState, segments, selectedProfiles, signal, onProgress);
  const active = clips
    .map((clip, index) => ({ segment: segments[index], clip }))
    .filter((entry): entry is { segment: TimelineSegment; clip: NonNullable<typeof entry.clip> } => Boolean(entry.clip));
  if (!active.length) throw new Error('当前分镜没有可导出的 AI 播报内容。');
  const skippedCount = segments.length - active.length;

  onMixing('正在整理导出音轨');
  if (timingMode === 'aligned') {
    const rendered = await prepareTimelinePlayback(
      exportState,
      segments,
      { audioFile: null, library: null, segmentFiles: clips.map(clip => clip?.file ?? null) },
      { visualSeconds, cooldown },
      signal,
      onMixing,
    );
    if (!rendered.file) throw new Error('当前分镜没有可导出的 AI 播报内容。');
    const file = new File([rendered.file], filename, { type: 'audio/wav' });
    return { file, filename, seconds: getTimelineDuration(rendered.schedule.segments), timeline: rendered.schedule.segments,
      segmentCount: active.length, skippedCount };
  }

  const safeGap = Number.isFinite(gapSeconds) ? Math.max(0, Math.min(MAX_AI_AUDIO_GAP_SECONDS, gapSeconds)) : 0;
  if (active.length === 1 && (active[0].segment.volume ?? 1) === 1) {
    const file = new File([active[0].clip.file], filename, { type: 'audio/wav' });
    return { file, filename, seconds: active[0].clip.seconds, segmentCount: 1, skippedCount };
  }

  const compactSegments = active.map(({ segment, clip }, index) => ({
    ...segment,
    duration: clip.seconds + (index < active.length - 1 ? safeGap : 0),
  }));
  const totalSeconds = getTimelineDuration(compactSegments);
  if (!Number.isFinite(totalSeconds) || totalSeconds > MAX_TIMELINE_SECONDS) {
    throw new Error('导出音频超过 20 分钟。请减少分镜数量或缩短段间间隔。');
  }
  const merged = await prepareTimelineAudio(
    exportState,
    compactSegments,
    { audioFile: null, library: null, segmentFiles: active.map(entry => entry.clip.file) },
    signal,
    onMixing,
  );
  if (!merged) throw new Error('当前分镜没有可导出的 AI 播报内容。');
  const file = new File([merged], filename, { type: 'audio/wav' });
  return { file, filename, seconds: totalSeconds, segmentCount: active.length, skippedCount };
}
