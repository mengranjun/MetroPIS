import { getOrderedRouteStations, getPreset } from './data';
import type { StudioState } from './model';

export type TimelineSegment = {
  id: string;
  station: string;
  stationEn: string;
  phase: StudioState['phase'];
  duration: number;
} & Partial<Pick<StudioState, 'doorSide' | 'customMessage' | 'sound' | 'volume' | 'transferMode' | 'transferLines'
  | 'speed' | 'terminalArrivalMode'>>;

export const MAX_TIMELINE_SECONDS = 1200;
export const MAX_TIMELINE_SEGMENTS = 240;

export function newSegmentId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `seg-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export function buildTimelineSegments(state: StudioState, firstStation?: string, lastStation?: string): TimelineSegment[] {
  const route = getOrderedRouteStations(state);
  if (!route.length) return [];
  const ring = getPreset(state.presetId).line === '4';
  let start = route.findIndex(s => s.zh === (firstStation ?? state.nextStation).trim());
  if (start < 0 && firstStation !== undefined) return [];
  if (start < 0) start = 0;
  if (!ring && firstStation === undefined && lastStation === undefined && start > 0 && start === route.length - 1) start--;
  const ordered = ring ? [...route.slice(start), ...route.slice(0, start)] : route.slice(start);
  const end = lastStation === undefined ? 1 : ordered.findIndex(s => s.zh === lastStation.trim());
  if (end < 0) return [];
  const stops = ordered.slice(0, end + 1);
  return stops.flatMap(({ zh, en }) => (['next', 'arriving'] as const).map(phase => ({
    id: newSegmentId(), station: zh, stationEn: en, phase, duration: 0.1,
  })));
}

export function getTimelineScene(base: StudioState, segment: TimelineSegment): StudioState {
  return {
    ...base, nextStation: segment.station, nextStationEn: segment.stationEn,
    duration: segment.duration, phase: segment.phase,
    doorSide: segment.doorSide ?? base.doorSide, customMessage: segment.customMessage ?? base.customMessage,
    sound: segment.sound ?? base.sound, volume: segment.volume ?? base.volume,
    transferMode: segment.transferMode ?? base.transferMode, transferLines: segment.transferLines ?? base.transferLines,
    terminalArrivalMode: segment.terminalArrivalMode ?? base.terminalArrivalMode,
    speed: segment.speed ?? base.speed, tvSpeed: segment.speed ?? base.tvSpeed, backToBackSpeed: segment.speed ?? base.backToBackSpeed,
  };
}

// Normalise floating point noise from fractional seconds and the looping playback clock.
const seconds = (time: number) => Math.round(time * 1e9) / 1e9;

export function getTimelineDuration(segments: readonly TimelineSegment[]): number {
  return seconds(segments.reduce((sum, segment) => sum + segment.duration, 0));
}

export function scheduleTimeline(
  segments: readonly TimelineSegment[], visualSeconds: readonly number[], audioSeconds: readonly number[], cooldown: number,
) {
  const contentSeconds = segments.map((segment, index) =>
    seconds(Math.max(segment.duration, visualSeconds[index] ?? 0, audioSeconds[index] ?? 0)));
  return {
    contentSeconds,
    segments: segments.map((segment, index) => ({ ...segment, duration: seconds(contentSeconds[index] + cooldown) })),
  };
}

export function getTimelinePosition(segments: readonly TimelineSegment[], time: number) {
  const position = seconds(Math.max(0, time));
  let start = 0;
  for (const [index, segment] of segments.entries()) {
    const end = start + segment.duration;
    if (position < seconds(end) || index === segments.length - 1) {
      return { segment, index, time: Math.max(0, Math.min(segment.duration, seconds(position - start))) };
    }
    start = end;
  }
  return null;
}

const validText = (value: unknown, max: number): value is string => typeof value === 'string' && value.length <= max;
const validNumber = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;

export function parseTimeline(value: unknown): TimelineSegment[] {
  if (!Array.isArray(value) || value.length > MAX_TIMELINE_SEGMENTS) throw new Error('连续报站片段列表无效或数量过多。');
  const ids = new Set<string>();
  const result: TimelineSegment[] = [];
  for (const item of value) {
    const invalid = new Error(`连续报站第 ${result.length + 1} 段的内容无效。`);
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw invalid;
    const { id, station, stationEn, phase, duration, doorSide, customMessage, sound, volume, transferMode, transferLines, speed, terminalArrivalMode } =
      item as Record<string, unknown>;
    if (!validText(id, 128) || !id.trim() || ids.has(id) || !validText(station, 100) || !validText(stationEn, 160)
      || (phase !== 'next' && phase !== 'arriving') || !validNumber(duration, 0.1, MAX_TIMELINE_SECONDS)
      || (doorSide !== undefined && doorSide !== 'left' && doorSide !== 'right')
      || (customMessage !== undefined && !validText(customMessage, 2000))
      || (sound !== undefined && typeof sound !== 'boolean') || (volume !== undefined && !validNumber(volume, 0, 1))
      || (speed !== undefined && !validNumber(speed, 1, 800))
      || (terminalArrivalMode !== undefined && terminalArrivalMode !== 'auto' && terminalArrivalMode !== 'on' && terminalArrivalMode !== 'off')
      || (transferMode !== undefined && transferMode !== 'auto' && transferMode !== 'custom' && transferMode !== 'off')
      || (transferLines !== undefined && !validText(transferLines, 160))) throw invalid;
    ids.add(id);
    result.push({ id, station, stationEn, phase, duration, doorSide, customMessage, sound, volume, transferMode, transferLines, speed, terminalArrivalMode });
  }
  if (getTimelineDuration(result) > MAX_TIMELINE_SECONDS) throw new Error('连续报站总时长不能超过 1200 秒。');
  return result;
}
