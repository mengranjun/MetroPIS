/** Ordered instructions shared by the workbench and the WAV mixer. */
import { queueFallbackText, referencedAudioAssetIds, stationMismatch, type AudioAsset, type AudioLibraryState, type AudioQueueContext, type AudioQueueItem } from './audio-library';
import { insertionAnchor, planQueueSpeech, type QueueSpeechInsertion } from './queue-speech-plan';

export type QueueStep =
  | { type: 'recording' | 'system' | 'skip'; id: string; item: AudioQueueItem; asset?: AudioAsset; label: string; reason?: string }
  | { type: 'ai'; id: string; item: AudioQueueItem; speech: QueueSpeechInsertion; take?: AudioAsset };

export function queueTakeKey(context: AudioQueueContext, speech: QueueSpeechInsertion) {
  // Preserve existing take keys while keeping split and single-pass readings independent.
  return JSON.stringify([context.lineId ?? '', context.phase, context.station.trim(), speech.kind, speech.language, speech.text,
    ...(speech.parts ?? [])]);
}

export function buildQueueSteps(library: AudioLibraryState, context: AudioQueueContext) {
  const reasons = new Map<string, string>();
  const plan = planQueueSpeech(library, context, reasons);
  const selected = new Set(plan.queue.map(item => item.id));
  const assets = new Map(library.assets.map(asset => [asset.id, asset]));
  const before = new Map<string, QueueSpeechInsertion[]>();
  const after = new Map<string, QueueSpeechInsertion[]>();
  for (const speech of plan.insertions) {
    const bucket = speech.beforeId !== undefined ? before : after;
    const anchor = insertionAnchor(speech);
    const entries = bucket.get(anchor) ?? [];
    entries.push(speech);
    bucket.set(anchor, entries);
  }
  const steps: QueueStep[] = [];
  function appendSpeech(item: AudioQueueItem, entries?: QueueSpeechInsertion[]) {
    for (const speech of entries ?? []) {
      const key = queueTakeKey(context, speech);
      const takeId = item.aiTakes?.find(take => take.key === key)?.assetId;
      steps.push({ type: 'ai', id: JSON.stringify([item.id, key]), item, speech, take: takeId ? assets.get(takeId) : undefined });
    }
  }
  for (const item of library.queue) {
    if ((item.phase ?? 'next') !== context.phase) continue;
    const asset = assets.get(item.assetId);
    const matched = selected.has(item.id);
    const isFallback = matched && stationMismatch(item, context);
    const reason = !item.enabled ? '已停用' : reasons.get(item.id) ??
      (!matched && stationMismatch(item, context) ? `仅适用${item.station?.trim()}` : undefined);
    appendSpeech(item, before.get(item.id));
    steps.push({ id: 'row-' + item.id, type: !matched ? 'skip' : isFallback ? 'system' : 'recording', item, asset, reason,
      label: isFallback ? queueFallbackText(item, context) : item.note?.trim() || asset?.metadata.note || asset?.name || '素材已丢失' });
    appendSpeech(item, after.get(item.id));
  }
  return { ...plan, steps };
}

/** Only change the chosen row, language, text and station. Other uses of this recording stay untouched. */
export function setQueueTake(library: AudioLibraryState, rowId: string, key: string, asset?: AudioAsset): AudioLibraryState {
  const row = library.queue.find(item => item.id === rowId);
  if (!row) return library;
  const old = row.aiTakes?.find(take => take.key === key)?.assetId;
  const takes = (row.aiTakes ?? []).filter(take => take.key !== key);
  if (asset) takes.push({ key, assetId: asset.id });
  const queue = library.queue.map(item => item === row ? { ...item, aiTakes: takes.length ? takes : undefined } : item);
  const used = referencedAudioAssetIds(queue);
  const assets = library.assets.filter(item => item.id !== old || !item.queueGenerated || used.has(item.id));
  if (asset) assets.push(asset);
  return { ...library, queue, assets };
}
