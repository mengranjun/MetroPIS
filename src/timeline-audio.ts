/** 将连续报站的分段音源拼成一条可供预览和导出共用的立体声轨。 */
import { renderAudioQueue, resolveAudioQueue, type AudioLibraryState, type AudioQueueContext } from './audio-library';
import { buildMessageParts } from './data';
import type { StudioState } from './model';
import { getTimelineDuration, getTimelineScene, MAX_TIMELINE_SECONDS, type TimelineSegment } from './timeline';

const RATE = 24_000;
const BYTES_PER_FRAME = 4; // 16-bit PCM × 2 channels
const HEADER_BYTES = 44;

export function getSceneAudioContext(state: StudioState): AudioQueueContext {
  const parts = buildMessageParts(state);
  return {
    phase: state.phase, station: state.nextStation, stationEn: state.nextStationEn,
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

export async function prepareTimelineAudio(
  state: StudioState, segments: readonly TimelineSegment[],
  { audioFile, library, segmentFiles }: {
    audioFile: File | null; library: AudioLibraryState | null; segmentFiles?: readonly (File | null)[];
  },
  signal?: AbortSignal, onProgress?: (message: string) => void,
): Promise<File | null> {
  signal?.throwIfAborted();
  if (!audioFile && !library && !segmentFiles?.some(Boolean)) return null;
  const duration = getTimelineDuration(segments);
  if (!Number.isFinite(duration) || duration > MAX_TIMELINE_SECONDS ||
      segments.some(segment => !Number.isFinite(segment.duration) || segment.duration <= 0))
    throw new Error('连续报站音轨时长无效或超过上限。');
  const frames = Math.round(duration * RATE);
  let output: DataView<ArrayBuffer> | undefined;
  let decoder: AudioContext | undefined;
  let direct: AudioBuffer | undefined;
  const recent = new Map<string, AudioBuffer>();
  let elapsed = 0, framesSinceYield = 0;
  try {
    for (const [index, segment] of segments.entries()) {
      signal?.throwIfAborted();
      // 对累计时间取整，避免逐段舍入造成声画逐渐错位。
      const start = Math.round(elapsed * RATE);
      elapsed += segment.duration;
      const end = Math.min(frames, Math.round(elapsed * RATE));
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
        buffer = await decode(decoder, segmentFile, signal);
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
      output ??= stereoWav(frames);
      const left = buffer.getChannelData(0);
      const right = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : left;
      const count = Math.min(buffer.length, end - start);
      for (let i = 0; i < count; i++) {
        const offset = HEADER_BYTES + (start + i) * BYTES_PER_FRAME;
        output.setInt16(offset, pcm(left[i] * scene.volume), true);
        output.setInt16(offset + 2, pcm(right[i] * scene.volume), true);
        if (++framesSinceYield >= RATE * 20) {
          framesSinceYield = 0;
          await new Promise<void>(resolve => setTimeout(resolve, 0));
          signal?.throwIfAborted();
        }
      }
    }
    return output ? new File([output.buffer], 'PIS-连续报站.wav', { type: 'audio/wav' }) : null;
  } finally {
    if (decoder && decoder.state !== 'closed') await decoder.close().catch(() => undefined);
  }
}
