/** 将连续报站的分段音源拼成一条可供预览和导出共用的立体声轨。 */
import { renderAudioQueue, resolveAudioQueue, type AudioLibraryState, type AudioQueueContext } from './audio-library';
import { buildMessageParts, getPreset, getSpeechTransferParts, getTerminalEnglish, isTerminalAnnouncement } from './data';
import type { StudioState } from './model';
import { getScenePronunciation } from './ai-speech';
import { getTimelineDuration, getTimelineScene, MAX_TIMELINE_SECONDS, scheduleTimeline, type TimelineSegment } from './timeline';

const RATE = 24_000;
const BYTES_PER_FRAME = 4; // 16-bit PCM × 2 channels
const HEADER_BYTES = 44;

export function getSceneAudioContext(state: StudioState): AudioQueueContext {
  const parts = buildMessageParts(state);
  const pronunciation = getScenePronunciation(state);
  return {
    phase: state.phase, lineId: getPreset(state.presetId).line, station: state.nextStation, stationEn: state.nextStationEn,
    terminal: state.terminal || state.direction, terminalEn: getTerminalEnglish(state), doorSide: state.doorSide,
    isTerminal: !state.serviceHold && isTerminalAnnouncement(state), transfer: getSpeechTransferParts(state),
    ...(pronunciation ? { pronunciation } : {}),
    messageZh: parts.chinese, messageEn: parts.english,
  };
}

function stereoWav(frames: number) {
  const size = frames * BYTES_PER_FRAME;
  const view = new DataView(new ArrayBuffer(HEADER_BYTES + size));
  const text = (offset: number, value: string) => new Uint8Array(view.buffer, offset, value.length).set(new TextEncoder().encode(value));
  text(0, 'RIFF'); view.setUint32(4, 36 + size, true); text(8, 'WAVEfmt ');
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 2, true);
  view.setUint32(24, RATE, true); view.setUint32(28, RATE * BYTES_PER_FRAME, true);
  view.setUint16(32, BYTES_PER_FRAME, true); view.setUint16(34, 16, true);
  text(36, 'data'); view.setUint32(40, size, true);
  return view;
}

function pcm(sample: number) {
  return Math.round(Math.max(-1, Math.min(1, sample)) * (sample < 0 ? 32768 : 32767));
}

async function decode(context: AudioContext, file: File, signal?: AbortSignal) {
  const read = async () => {
    const bytes = await file.arrayBuffer();
    signal?.throwIfAborted();
    return context.decodeAudioData(bytes);
  };
  let cancel: () => void;
  const cancelled = new Promise<never>((_, reject) => {
    cancel = () => reject(signal?.reason);
    signal?.addEventListener('abort', cancel, { once: true });
  });
  try {
    signal?.throwIfAborted();
    return await Promise.race([read(), cancelled]);
  } catch {
    signal?.throwIfAborted();
    throw new Error(`无法解码“${file.name}”，请检查文件格式或重新选择音源。`);
  } finally {
    signal?.removeEventListener('abort', cancel!);
  }
}

type TimelineSource = {
  audioFile: File | null;
  library: AudioLibraryState | null;
  segmentFiles?: readonly (File | null)[];
};
type TimingOptions = { visualSeconds: readonly number[]; cooldown: number };

export async function prepareTimelineAudio(
  state: StudioState, segments: readonly TimelineSegment[], source: TimelineSource,
  signal?: AbortSignal, onProgress?: (message: string) => void,
): Promise<File | null> {
  return (await renderTimelineAudio(state, segments, source, undefined, signal, onProgress)).file;
}

export function prepareTimelinePlayback(
  state: StudioState, segments: readonly TimelineSegment[], source: TimelineSource, timing: TimingOptions,
  signal?: AbortSignal, onProgress?: (message: string) => void,
) {
  return renderTimelineAudio(state, segments, source, timing, signal, onProgress);
}

async function renderTimelineAudio(
  state: StudioState, segments: readonly TimelineSegment[], { audioFile, library, segmentFiles }: TimelineSource,
  timing?: TimingOptions, signal?: AbortSignal, onProgress?: (message: string) => void,
) {
  signal?.throwIfAborted();
  const silentSchedule = scheduleTimeline(segments, timing?.visualSeconds ?? [], [], timing?.cooldown ?? 0);
  let plannedSeconds = getTimelineDuration(silentSchedule.segments);
  const limitError = () => new Error('连续报站超过 20 分钟。请缩短区间或冷却时间，或提高 LED 滚动速度。');
  if (!Number.isFinite(plannedSeconds) || plannedSeconds > MAX_TIMELINE_SECONDS ||
      segments.some(segment => !Number.isFinite(segment.duration) || segment.duration <= 0))
    throw limitError();
  if (!audioFile && !library && !segmentFiles?.some(Boolean)) return { file: null, schedule: silentSchedule };
  let decoder: AudioContext | undefined;
  let direct: AudioBuffer | undefined;
  const recent = new Map<string, AudioBuffer>();
  const decodedFiles = new WeakMap<File, AudioBuffer>();
  const clips: Array<AudioBuffer | undefined> = [];
  const clipSeconds: number[] = [];
  const volumes: number[] = [];
  try {
    for (const [index, segment] of segments.entries()) {
      signal?.throwIfAborted();
      const scene = getTimelineScene(state, segment);
      if (!scene.sound || !scene.volume) continue;
      const segmentFile = segmentFiles?.[index];
      if (segmentFiles && !segmentFile) continue;
      const context = getSceneAudioContext(scene);
      const selected = library && resolveAudioQueue(library.queue, context);
      if (selected && !selected.length) continue;
      onProgress?.(`正在准备第 ${index + 1}/${segments.length} 段音源 · ${segment.station}`);
      if (typeof AudioContext === 'undefined') throw new Error('此浏览器不支持音频解码，请使用新版 Chrome 或 Edge。');
      decoder ??= new AudioContext({ sampleRate: RATE });
      let buffer: AudioBuffer;
      if (segmentFile) {
        buffer = decodedFiles.get(segmentFile) ?? await decode(decoder, segmentFile, signal);
        decodedFiles.set(segmentFile, buffer);
      } else if (library && selected) {
        // 纯录音只依赖所选队列项。替代语音还依赖站名和报站文案。
        const key = JSON.stringify(selected.some(item => item.mismatch === 'speak') ? context : selected.map(item => item.id));
        const cached = recent.get(key);
        if (cached) buffer = cached;
        else {
          const file = await renderAudioQueue(library.assets, library.queue, signal, undefined, context);
          buffer = await decode(decoder, file, signal);
          if (buffer.duration <= 60) {
            if (recent.size >= 2) recent.delete(recent.keys().next().value!);
            recent.set(key, buffer);
          }
        }
      } else {
        direct ??= await decode(decoder, audioFile!, signal);
        buffer = direct;
      }
      signal?.throwIfAborted();
      clips[index] = buffer;
      clipSeconds[index] = buffer.length / RATE;
      volumes[index] = scene.volume;
      if (timing) {
        plannedSeconds += Math.max(0, clipSeconds[index] - silentSchedule.contentSeconds[index]);
        if (plannedSeconds > MAX_TIMELINE_SECONDS + 1e-9) throw limitError();
      }
    }
    const schedule = timing ? scheduleTimeline(segments, timing.visualSeconds, clipSeconds, timing.cooldown) : silentSchedule;
    if (!clips.some(Boolean)) return { file: null, schedule };
    const frames = Math.round(getTimelineDuration(schedule.segments) * RATE);
    const output = stereoWav(frames);
    let elapsed = 0, framesSinceYield = 0;
    for (const [index, segment] of schedule.segments.entries()) {
      signal?.throwIfAborted();
      // 对累计时间取整，避免逐段舍入造成声画逐渐错位。
      const start = Math.round(elapsed * RATE);
      elapsed += segment.duration;
      const end = Math.min(frames, Math.round(elapsed * RATE));
      const buffer = clips[index];
      if (!buffer) continue;
      const left = buffer.getChannelData(0);
      const right = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : left;
      const count = Math.min(buffer.length, end - start);
      for (let i = 0; i < count; i++) {
        const offset = HEADER_BYTES + (start + i) * BYTES_PER_FRAME;
        output.setInt16(offset, pcm(left[i] * volumes[index]), true);
        output.setInt16(offset + 2, pcm(right[i] * volumes[index]), true);
        if (++framesSinceYield >= RATE * 20) {
          framesSinceYield = 0;
          await new Promise<void>(resolve => setTimeout(resolve, 0));
          signal?.throwIfAborted();
        }
      }
    }
    return { file: new File([output.buffer], 'PIS-连续报站.wav', { type: 'audio/wav' }), schedule };
  } finally {
    if (decoder && decoder.state !== 'closed') await decoder.close().catch(() => undefined);
  }
}
