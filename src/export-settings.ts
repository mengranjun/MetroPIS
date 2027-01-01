import type { ScreenScope, StudioState } from './model';
import type { AiAudioLanguageMode } from './ai-audio-export';
import { getAdaptiveVisualDuration } from './renderer';

export interface AiVideoOptions {
  separateWav: boolean;
  includeVoice: boolean;
  language: AiAudioLanguageMode;
}

export interface ExportSettings {
  durationMode: 'adaptive' | 'custom' | 'ai';
  aiVideo?: AiVideoOptions;
  fps: number;
  bitrateMbps: number;
}

export const DEFAULT_EXPORT_SETTINGS: ExportSettings = { durationMode: 'adaptive', fps: 60, bitrateMbps: 16 };
export const EXPORT_LIMITS = {
  fps: { min: 1, max: 120 },
  bitrate: { min: .5, max: 80 },
  customDuration: { min: 3, max: 120 },
  adaptiveDuration: { min: .25, max: 1200 },
} as const;

export function estimateExportDuration(state: StudioState, scope: ScreenScope, settings?: ExportSettings, audioSeconds = 0): number {
  // Zero means the WAV is still pending. Never substitute the manual duration or cut the last frame short.
  if (settings?.durationMode === 'ai') {
    if (!Number.isFinite(audioSeconds) || audioSeconds <= 0) return 0;
    return Math.max(1, Math.ceil(audioSeconds * settings.fps - 1e-9)) / settings.fps;
  }
  const { min, max } = EXPORT_LIMITS.customDuration;
  const custom = Math.max(min, Math.min(max, Number.isFinite(state.duration) ? state.duration : 10));
  if (settings?.durationMode !== 'adaptive') return custom;
  const visual = getAdaptiveVisualDuration(state, scope);
  const audio = state.sound && Number.isFinite(audioSeconds) ? audioSeconds : 0;
  const duration = Math.max(visual, audio);
  if (duration <= 0) return custom;
  const minimum = Math.max(duration, EXPORT_LIMITS.adaptiveDuration.min);
  return Math.ceil((minimum - 1e-9) * settings.fps) / settings.fps;
}

