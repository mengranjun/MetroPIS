import { renderAudioQueue, requestSystemSpeech, type AudioAsset } from './audio-library';
import { buildMessageParts } from './data';
import type { StudioState } from './model';
import { getTimelineScene, type TimelineSegment } from './timeline';

type SpeechResult = { asset: AudioAsset } | { error: string };
const reason = (error: unknown) => error instanceof Error ? error.message : '系统语音不可用';

/** Prepare one measurable WAV per audible segment. Never add synthesized files to the user's library. */
export async function prepareSystemTimelineSpeech(
  state: StudioState, segments: readonly TimelineSegment[], signal: AbortSignal, onProgress?: (label: string) => void,
): Promise<{ files: (File | null)[]; missing: string[] }> {
  signal.throwIfAborted();
  const files: (File | null)[] = [];
  const missing: string[] = [];
  const requests = new Map<string, SpeechResult>();
  const mixes = new Map<string, File>();

  async function mix(assets: AudioAsset[]) {
    const key = JSON.stringify(assets.map(asset => asset.id));
    const cached = mixes.get(key);
    if (cached) return cached;
    // Per-segment volume is applied later, when the full timeline is assembled.
    const file = await renderAudioQueue(assets, assets.map(({ id }) => ({
      id, assetId: id, enabled: true, delayBefore: 0, volume: 1,
    })), signal);
    mixes.set(key, file);
    return file;
  }

  for (const [index, segment] of segments.entries()) {
    signal.throwIfAborted();
    const scene = getTimelineScene(state, segment);
    if (!scene.sound || scene.volume <= 0) { files.push(null); continue; }
    const { chinese, english } = buildMessageParts(scene);
    const assets: AudioAsset[] = [];
    const prefix = `第 ${index + 1} 段 · ${segment.station}`;
    for (const [language, label, text] of [['zh-CN', '中文', chinese.trim()], ['en-US', '英文', english.trim()]] as const) {
      if (!text) continue;
      const key = JSON.stringify([language, text]);
      let result = requests.get(key);
      if (!result) {
        onProgress?.(`正在准备第 ${index + 1}/${segments.length} 段系统语音 · ${segment.station} · ${label}`);
        try {
          const bytes = await requestSystemSpeech(text, language, signal);
          result = { asset: {
            id: String(requests.size), name: `${label}系统语音.wav`, blob: new Blob([bytes], { type: 'audio/wav' }),
            importedAt: 0, lastModified: 0, metadata: { line: '', preset: '', language: label, recordedAt: '', note: '' },
          } };
        } catch (error) {
          signal.throwIfAborted();
          result = { error: reason(error) };
        }
        requests.set(key, result);
      }
      if ('asset' in result) assets.push(result.asset);
      else missing.push(`${prefix} · ${label}未播放（${result.error}）`);
    }
    try {
      files.push(assets.length ? await mix(assets) : null);
    } catch (error) {
      signal.throwIfAborted();
      // A corrupt response in either language must not discard a playable sibling.
      if (assets.length === 1) {
        missing.push(`${prefix} · ${assets[0].metadata.language}未播放（${reason(error)}）`);
        files.push(null);
        continue;
      }
      const playable: File[] = [];
      for (const asset of assets) {
        try { playable.push(await mix([asset])); }
        catch (failure) {
          signal.throwIfAborted();
          missing.push(`${prefix} · ${asset.metadata.language}未播放（${reason(failure)}）`);
        }
      }
      if (playable.length === assets.length) throw error;
      files.push(playable[0] ?? null);
    }
  }
  signal.throwIfAborted();
  return { files, missing };
}
