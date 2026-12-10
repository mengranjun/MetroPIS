import type { StationPronunciation } from './model';
import { pronunciationLanguages, validClipId } from './station-pronunciation';

export const MAX_STATION_CLIP_BYTES = 10 * 1024 * 1024;
export type PronunciationClip = { id: string; blob: Blob };
const store = 'clips';
function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!globalThis.indexedDB) return reject(new Error('浏览器无法存储站名样本。'));
    const request = indexedDB.open('sh-pis-station-pronunciations-v1', 1);
    let blocked = false;
    request.onupgradeneeded = () => request.result.createObjectStore(store);
    request.onblocked = () => { blocked = true; reject(new Error('站名音频库正在其它页面使用，请重试。')); };
    request.onerror = () => reject(request.error ?? new Error('无法打开站名音频库。'));
    request.onsuccess = () => {
      const db = request.result;
      if (blocked) db.close();
      else { db.onversionchange = () => db.close(); resolve(db); }
    };
  });
}

export async function loadPronunciationClip(id: string): Promise<File | undefined> {
  if (!validClipId(id)) throw new Error('站名样本编号无效。');
  const db = await open();
  try {
    return await new Promise((resolve, reject) => {
      const request = db.transaction(store).objectStore(store).get(id);
      request.onerror = () => reject(request.error);
      request.onsuccess = () => resolve(request.result instanceof Blob ?
        new File([request.result], id+'.wav', { type: 'audio/wav' }) : undefined);
    });
  } finally { db.close(); }
}

export async function hasPronunciationClips(ids: readonly string[]): Promise<Set<string>> {
  const found = new Set<string>();
  if (!ids.length) return found;
  const db = await open();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(store);
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
      for (const id of new Set(ids)) {
        const r = tx.objectStore(store).getKey(id);
        r.onsuccess = () => { if (r.result !== undefined) found.add(id); };
      }
    });
  } finally { db.close(); }
  return found;
}

export async function savePronunciationClips(clips: readonly PronunciationClip[]) {
  if (!clips.length) return;
  if (clips.some(c => !validClipId(c.id) || !c.blob.size || c.blob.size > MAX_STATION_CLIP_BYTES)) throw new Error('站名音频大小或编号无效。');
  const db = await open();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction(store, 'readwrite');
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(transaction.error ?? new Error('站名录音未保存，请检查浏览器空间。'));
      for (const {id,blob} of clips) transaction.objectStore(store).put(blob, id);
    });
  } finally { db.close(); }
}

export function referencedPronunciationIds(cards?: StationPronunciation[]) {
  return new Set((cards ?? []).flatMap(c => pronunciationLanguages.flatMap(l => c.readings[l]?.clipId ?? [])));
}
