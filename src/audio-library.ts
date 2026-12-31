/** 在 IndexedDB 保存音频素材和队列，并解码、选取及混合适用片段。 */
import { LINES, PRESETS } from './data';
import { IS_PAGES_BUILD } from './deployment';
import type { VoiceLanguage } from './voice-profiles';

export type AudioMetadata = {
  line: string;
  preset: string;
  language: string;
  recordedAt: string;
  note: string;
};

export type AudioAsset = {
  id: string;
  name: string;
  blob: Blob;
  importedAt: number;
  lastModified: number;
  metadata: AudioMetadata;
  duration?: number;
  /** An adopted queue take can also be reused as an ordinary recording. */
  queueGenerated?: true;
};

const QUEUE_ANNOUNCEMENT_ROLES = [
  'station-prefix', 'station-suffix', 'terminal-prefix', 'terminal-marker', 'station-complete', 'terminal-complete',
  'transfer-prefix', 'transfer-complete', 'door-left', 'door-right',
] as const;
export type QueueAnnouncementRole = typeof QUEUE_ANNOUNCEMENT_ROLES[number];

export type AudioQueueItem = {
  id: string;
  assetId: string;
  enabled: boolean;
  /** Silence before this item, in seconds. */
  delayBefore: number;
  /** Linear gain: 0 is silent, 1 is the original volume, 2 is double. */
  volume: number;
  /** Legacy entries without a phase belong to the next-station queue. */
  phase?: 'next' | 'arriving';
  terminalTag?: boolean;
  station?: string;
  mismatch?: 'skip' | 'speak';
  fallbackText?: string;
  fallbackLanguage?: string;
  note?: string;
  announcementRole?: QueueAnnouncementRole | 'none';
  announcementLanguage?: VoiceLanguage;
  aiTakes?: { key: string; assetId: string }[];
};

export type AudioQueueContext = {
  lineId?: string;
  pronunciation?: import('./station-pronunciation').ScenePronunciation;
  phase: 'next' | 'arriving';
  station: string;
  stationEn: string;
  messageZh: string;
  messageEn: string;
  terminal?: string;
  terminalEn?: string;
  isTerminal?: boolean;
  transfer?: {
    afterPrefix: { chinese: string; english: string };
    full: { chinese: string; english: string };
    beforeDoor?: boolean;
  };
  doorSide?: 'left' | 'right';
};

export type AudioLibraryState = {
  assets: AudioAsset[];
  queue: AudioQueueItem[];
  aiSupplement?: Partial<Record<AudioQueueContext['phase'], boolean>>;
};
export type AudioAssetSort = 'name-asc' | 'name-desc' | 'imported-asc' | 'imported-desc' | 'modified-asc' | 'modified-desc';
export type AudioAssetMatch = { line?: string; preset?: string; prioritizeMatches?: boolean };

export const AUDIO_LIBRARY_DATABASE = 'sh-pis-audio-library-v1';
export const MAX_AUDIO_FILE_BYTES = 100 * 1024 * 1024;
export const MAX_AUDIO_QUEUE_SECONDS = 600;
const OUTPUT_SAMPLE_RATE = 24_000;
const SPEECH_REQUEST_TIMEOUT_MS = 35_000;
const STORE = 'library';
const RECORD = 'current';
const blankMetadata = (): AudioMetadata => ({ line: '', preset: '', language: '', recordedAt: '', note: '' });
const newId = () => globalThis.crypto.randomUUID();
const abortError = () => new DOMException('音频合成已取消。', 'AbortError');
const checkAbort = (signal?: AbortSignal) => { if (signal?.aborted) throw abortError(); };

function storageError(error: unknown): Error {
  return new Error(`本地音频存储失败，请检查浏览器存储空间与权限。${error instanceof Error ? ` ${error.message}` : ''}`);
}

function openLibrary(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!globalThis.indexedDB) { reject(new Error('此浏览器无法使用 IndexedDB 本地音频存储。')); return; }
    let settled = false;
    let request: IDBOpenDBRequest;
    try { request = indexedDB.open(AUDIO_LIBRARY_DATABASE, 1); }
    catch (error) { reject(storageError(error)); return; }
    request.onupgradeneeded = () => { if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE); };
    request.onblocked = () => { settled = true; reject(new Error('本地音频存储被其他页面占用，请关闭旧页面后重试。')); };
    request.onerror = () => { settled = true; reject(storageError(request.error)); };
    request.onsuccess = () => {
      const database = request.result;
      if (settled) { database.close(); return; }
      database.onversionchange = () => database.close();
      resolve(database);
    };
  });
}

export function validateAudioLibrary(state: AudioLibraryState): void {
  if (!state || !Array.isArray(state.assets) || !Array.isArray(state.queue)) throw new Error('本地音频库格式无效。');
  const supplement = state.aiSupplement;
  if (supplement !== undefined && (!supplement || typeof supplement !== 'object' || Array.isArray(supplement) ||
      Object.entries(supplement).some(([phase, value]) => (phase !== 'next' && phase !== 'arriving') || typeof value !== 'boolean')))
    throw new Error('本地音频库的 AI 补词设置无效。');
  const ids = new Set<string>();
  for (const asset of state.assets) {
    if (!asset.id || ids.has(asset.id) || typeof asset.name !== 'string' || !(asset.blob instanceof Blob) ||
      !Number.isFinite(asset.importedAt) || !Number.isFinite(asset.lastModified) ||
      !asset.metadata || Object.keys(blankMetadata()).some(key => typeof asset.metadata[key as keyof AudioMetadata] !== 'string')) {
      throw new Error('本地音频素材数据无效，请重新导入。');
    }
    ids.add(asset.id);
  }
  const queueIds = new Set<string>();
  for (const item of state.queue) {
    if (!item.id || queueIds.has(item.id) || typeof item.assetId !== 'string' || typeof item.enabled !== 'boolean' ||
      !Number.isFinite(item.delayBefore) || item.delayBefore < 0 || item.delayBefore > MAX_AUDIO_QUEUE_SECONDS ||
      !Number.isFinite(item.volume) || item.volume < 0 || item.volume > 2 ||
      (item.phase !== undefined && item.phase !== 'next' && item.phase !== 'arriving') ||
      (item.terminalTag !== undefined && typeof item.terminalTag !== 'boolean') ||
      (item.station !== undefined && typeof item.station !== 'string') ||
      (item.mismatch !== undefined && item.mismatch !== 'skip' && item.mismatch !== 'speak') ||
      (item.fallbackText !== undefined && typeof item.fallbackText !== 'string') ||
      (item.fallbackLanguage !== undefined && typeof item.fallbackLanguage !== 'string') ||
      (item.note !== undefined && typeof item.note !== 'string') ||
      (item.announcementRole !== undefined && item.announcementRole !== 'none' && !QUEUE_ANNOUNCEMENT_ROLES.includes(item.announcementRole)) ||
      (item.announcementLanguage !== undefined && item.announcementLanguage !== 'zh-CN' && item.announcementLanguage !== 'en-US'))
      throw new Error('本地音频队列数据无效。');
    queueIds.add(item.id);
    if (item.aiTakes !== undefined && (!Array.isArray(item.aiTakes) || item.aiTakes.some(take =>
      !take || typeof take.key !== 'string' || !take.key || typeof take.assetId !== 'string' || !ids.has(take.assetId))
      || new Set(item.aiTakes.map(take => take.key)).size !== item.aiTakes.length)) {
      throw new Error('队列采用的 AI 片段信息无效或素材已丢失。');
    }
  }
}

/** Blobs, editable metadata and queue order are committed in one IndexedDB transaction. */
export async function saveAudioLibrary(state: AudioLibraryState): Promise<void> {
  validateAudioLibrary(state);
  const database = await openLibrary();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(STORE, 'readwrite');
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(storageError(transaction.error));
      transaction.onerror = () => reject(storageError(transaction.error));
      transaction.objectStore(STORE).put(state, RECORD);
    });
  } catch (error) { throw storageError(error); }
  finally { database.close(); }
}

export async function loadAudioLibrary(): Promise<AudioLibraryState> {
  const database = await openLibrary();
  try {
    const state = await new Promise<AudioLibraryState | undefined>((resolve, reject) => {
      const transaction = database.transaction(STORE, 'readonly');
      const request = transaction.objectStore(STORE).get(RECORD);
      let result: AudioLibraryState | undefined;
      request.onsuccess = () => { result = request.result as AudioLibraryState | undefined; };
      transaction.oncomplete = () => resolve(result);
      transaction.onabort = () => reject(storageError(transaction.error));
      transaction.onerror = () => reject(storageError(transaction.error));
    });
    if (!state) return { assets: [], queue: [] };
    validateAudioLibrary(state);
    return state;
  } finally { database.close(); }
}

const chineseDigits: Record<string, number> = {
  一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9,
};

/** 解析「十一」「二十」「二十二」等中文数字；失败返回 NaN。 */
function parseChineseNumber(value: string): number {
  if (/^\d+$/.test(value)) return Number(value);
  if (!value) return NaN;
  const tenIndex = value.indexOf('十');
  if (tenIndex < 0) {
    const digit = chineseDigits[value];
    return digit === undefined ? NaN : digit;
  }
  const tens = tenIndex === 0 ? 1 : chineseDigits[value.slice(0, tenIndex)];
  const ones = tenIndex === value.length - 1 ? 0 : chineseDigits[value.slice(tenIndex + 1)];
  if (tens === undefined || ones === undefined) return NaN;
  return tens * 10 + ones;
}

/** Filename guesses remain editable; model IDs and known nicknames resolve to the same canonical preset. */
export function inferAudioMetadata(filename: string): AudioMetadata {
  const metadata = blankMetadata();
  let rest = filename.replace(/\.[^.]+$/, '').normalize('NFKC');
  const line = rest.match(/(?:第\s*)?(\d{1,2}|[一二三四五六七八九十]{1,3})\s*号?线/i) ??
    rest.match(/(?:^|[\s_\-])(?:line\s*|L)(\d{1,2})(?=$|[\s_\-])/i);
  if (line) {
    const parsed = parseChineseNumber(line[1]);
    const number = String(parsed);
    if (Number.isInteger(parsed) && LINES.some(candidate => candidate.id === number)) {
      metadata.line = number;
      rest = rest.replace(line[0], ' ');
    }
  }
  const code = [...PRESETS].sort((a, b) => b.id.length - a.id.length)
    .find(preset => rest.toLocaleLowerCase().includes(preset.id.toLocaleLowerCase()));
  if (code) {
    metadata.preset = code.id;
    metadata.line ||= code.line;
    rest = rest.replace(new RegExp(code.id, 'i'), ' ');
  } else {
    const candidates = PRESETS.filter(preset => !metadata.line || preset.line === metadata.line)
      .flatMap(preset => [preset.alias, ...(preset.nicknames ?? [])].filter(alias => alias.length >= 2).map(alias => ({ preset, alias })))
      .sort((a, b) => b.alias.length - a.alias.length);
    const match = candidates.find(({ alias }) => rest.toLocaleLowerCase().includes(alias.toLocaleLowerCase()));
    if (match) {
      metadata.preset = match.preset.id;
      metadata.line ||= match.preset.line;
      const at = rest.toLocaleLowerCase().indexOf(match.alias.toLocaleLowerCase());
      rest = rest.slice(0, at) + ' ' + rest.slice(at + match.alias.length);
    }
  }
  const languages: Array<[RegExp, string]> = [
    [/中英(?:文)?双语|中英文|双语|bilingual/i, '中英双语'],
    [/普通话|国语|中文|汉语|(?:^|[\s_.-])(?:zh(?:-cn)?|cn|chinese)(?=$|[\s_.-])/i, '中文'],
    [/英语|英文|(?:^|[\s_.-])(?:en(?:-us|-gb)?|english)(?=$|[\s_.-])/i, '英语'],
    [/上海话|沪语|shanghainese/i, '沪语'],
    [/日语|日文|(?:^|[\s_.-])(?:ja|jp|japanese)(?=$|[\s_.-])/i, '日语'],
    [/粤语|广东话|cantonese/i, '粤语'],
    [/韩语|韩文|(?:^|[\s_.-])(?:ko|kr|korean)(?=$|[\s_.-])/i, '韩语'],
  ];
  for (const [pattern, language] of languages) {
    const match = rest.match(pattern);
    if (match) { metadata.language = language; rest = rest.replace(match[0], ' '); break; }
  }
  const date = rest.match(/(20\d{2})[-.年](\d{1,2})[-.月](\d{1,2})日?/);
  if (date) {
    const normalized = `${date[1]}-${date[2].padStart(2, '0')}-${date[3].padStart(2, '0')}`;
    const parsed = new Date(`${normalized}T00:00:00Z`);
    if (!Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === normalized) {
      metadata.recordedAt = normalized;
      rest = rest.replace(date[0], ' ');
    }
  }
  metadata.note = rest.replace(/[\s_·|]+/g, ' ').replace(/^[\s\-—–.,]+|[\s\-—–.,]+$/g, '').trim();
  return metadata;
}

function audioContext(): AudioContext | undefined {
  if (typeof AudioContext === 'undefined') return undefined;
  try { return new AudioContext({ sampleRate: OUTPUT_SAMPLE_RATE }); }
  catch { return new AudioContext(); }
}

/** Duplicate files intentionally receive new IDs so repeated recordings can be organized independently. */
export async function importAudioFiles(files: Iterable<File>, metadataOverrides: Partial<AudioMetadata> = {}, signal?: AbortSignal): Promise<AudioAsset[]> {
  checkAbort(signal);
  const entries = Array.from(files);
  for (const file of entries) {
    if (file.size > MAX_AUDIO_FILE_BYTES) throw new Error(`“${file.name}”超过单文件 100 MB 限制。`);
    if (file.size === 0) throw new Error(`“${file.name}”是空音频文件。`);
    if (!file.type.startsWith('audio/') && !/\.(wav|mp3|m4a|aac|ogg|oga|opus|flac|webm|aif|aiff)$/i.test(file.name)) {
      throw new Error(`“${file.name}”不是支持的音频文件。`);
    }
  }
  if (!entries.length) return [];
  const context = audioContext();
  const importedAt = Date.now();
  try {
    const assets: AudioAsset[] = [];
    for (const file of entries) {
      checkAbort(signal);
      const metadata = inferAudioMetadata(file.name);
      for (const key of Object.keys(metadata) as Array<keyof AudioMetadata>) {
        const override = metadataOverrides[key]?.trim();
        if (override) metadata[key] = override;
      }
      let duration: number | undefined;
      if (context) {
        try { duration = (await abortable(context.decodeAudioData(await abortable(file.arrayBuffer(), signal)), signal)).duration; }
        catch (error) { checkAbort(signal); if (error instanceof DOMException && error.name === 'AbortError') throw error; }
      }
      assets.push({ id: newId(), name: file.name, blob: file, importedAt, lastModified: file.lastModified, metadata, ...(duration === undefined ? {} : { duration }) });
    }
    return assets;
  } finally { if (context && context.state !== 'closed') await context.close().catch(() => undefined); }
}

const pinyin = new Intl.Collator('zh-CN-u-co-pinyin', { numeric: true, sensitivity: 'base' });

export function sortAudioAssets(assets: readonly AudioAsset[], sort: AudioAssetSort = 'name-asc', match: AudioAssetMatch = {}): AudioAsset[] {
  const priority = (asset: AudioAsset) => (match.preset && asset.metadata.preset === match.preset ? 2 : 0) +
    (match.line && asset.metadata.line === match.line ? 1 : 0);
  const direction = sort.endsWith('-desc') ? -1 : 1;
  return [...assets].sort((a, b) => {
    if (match.prioritizeMatches) {
      const difference = priority(b) - priority(a);
      if (difference) return difference;
    }
    const difference = sort.startsWith('imported-') ? a.importedAt - b.importedAt :
      sort.startsWith('modified-') ? a.lastModified - b.lastModified : pinyin.compare(a.name, b.name);
    return direction * difference || pinyin.compare(a.name, b.name) || a.id.localeCompare(b.id);
  });
}

export function createAudioQueueItem(assetId: string): AudioQueueItem {
  return { id: newId(), assetId, enabled: true, delayBefore: 0, volume: 1 };
}

export function stationMismatch(item: AudioQueueItem, context: AudioQueueContext): boolean {
  const station = item.station?.trim();
  return Boolean(station && station !== context.station.trim());
}

/** Select a scene without rewriting legacy items or mutating the persisted queue. */
export function resolveAudioQueue(queue: readonly AudioQueueItem[], context: AudioQueueContext): AudioQueueItem[] {
  return queue.filter(item => item.enabled && (item.phase ?? 'next') === context.phase &&
    (!stationMismatch(item, context) || !IS_PAGES_BUILD && item.mismatch === 'speak'));
}

export function removeAudioAsset(state: AudioLibraryState, assetId: string): AudioLibraryState {
  return { ...state, assets: state.assets.filter(asset => asset.id !== assetId), queue: state.queue.filter(item => item.assetId !== assetId)
    .map(item => item.aiTakes?.some(take => take.assetId === assetId) ? { ...item, aiTakes: item.aiTakes.filter(take => take.assetId !== assetId) } : item) };
}

export function referencedAudioAssetIds(queue: readonly AudioQueueItem[]): Set<string> {
  return new Set(queue.flatMap(item => [item.assetId, ...(item.aiTakes ?? []).map(take => take.assetId)]));
}

function abortable<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(abortError());
  return new Promise((resolve, reject) => {
    const aborted = () => { signal.removeEventListener('abort', aborted); reject(abortError()); };
    signal.addEventListener('abort', aborted, { once: true });
    promise.then(value => { signal.removeEventListener('abort', aborted); resolve(value); }, error => {
      signal.removeEventListener('abort', aborted); reject(error);
    });
  });
}

function wavHeader(frames: number): ArrayBuffer {
  const header = new ArrayBuffer(44), view = new DataView(header);
  const text = (at: number, value: string) => { for (let i = 0; i < value.length; i++) view.setUint8(at + i, value.charCodeAt(i)); };
  text(0, 'RIFF'); view.setUint32(4, 36 + frames * 2, true); text(8, 'WAVE'); text(12, 'fmt ');
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, OUTPUT_SAMPLE_RATE, true); view.setUint32(28, OUTPUT_SAMPLE_RATE * 2, true);
  view.setUint16(32, 2, true); view.setUint16(34, 16, true); text(36, 'data'); view.setUint32(40, frames * 2, true);
  return header;
}

/** Resolve the actual voice language for synthesis and workbench controls alike. */
export function getAudioFallbackLanguage(item: AudioQueueItem, asset: AudioAsset): string {
  const explicit = item.fallbackLanguage?.trim();
  const language = explicit || asset.metadata.language.trim();
  if (/^(?:英语|英文|english|en)$/i.test(language)) return 'en-US';
  if (/^(?:中文|汉语|普通话|国语|chinese|zh)$/i.test(language)) return 'zh-CN';
  if (explicit) {
    try {
      const [canonical] = Intl.getCanonicalLocales(explicit);
      if (canonical) return canonical;
    } catch { /* Surface invalid explicit choices instead of choosing another voice. */ }
    throw new Error('系统语音语言无效，请使用中文、英语或有效的语言代码。');
  }
  return /^en(?:-|$)/i.test(language) ? 'en-US' : 'zh-CN';
}

async function synthesizeQueueSpeech(item: AudioQueueItem, asset: AudioAsset, context: AudioQueueContext, signal?: AbortSignal): Promise<ArrayBuffer> {
  checkAbort(signal);
  return requestSystemSpeech(queueFallbackText(item, context), getAudioFallbackLanguage(item, asset), signal);
}

export function queueFallbackText(item: AudioQueueItem, context: AudioQueueContext): string {
  const template = item.fallbackText?.trim() || '{station}';
  return template.replace(/\{(station|stationEn|messageZh|messageEn)\}/g,
    (_match, field: 'station' | 'stationEn' | 'messageZh' | 'messageEn') => context[field]);
}

export async function requestSystemSpeech(text: string, language: string, signal?: AbortSignal): Promise<ArrayBuffer> {
  checkAbort(signal);
  const controller = new AbortController();
  const cancelled = () => controller.abort();
  let timedOut = false;
  signal?.addEventListener('abort', cancelled, { once: true });
  const timeout = setTimeout(() => { timedOut = true; controller.abort(); }, SPEECH_REQUEST_TIMEOUT_MS);
  try {
    const response = await abortable(fetch('/api/speech', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text, language }), signal: controller.signal,
    }), controller.signal);
    if (!response.ok) {
      let detail = await abortable(response.text(), controller.signal);
      try {
        const payload = JSON.parse(detail) as { error?: unknown };
        if (typeof payload.error === 'string') detail = payload.error;
      } catch { /* Plain-text server failures remain visible. */ }
      throw new Error(`系统语音合成失败（${response.status}）。${detail.slice(0, 500)}`);
    }
    const bytes = await abortable(response.arrayBuffer(), controller.signal);
    if (bytes.byteLength > MAX_AUDIO_FILE_BYTES) throw new Error('系统语音返回的音频超过 100 MB 限制。');
    return bytes;
  } catch (error) {
    checkAbort(signal);
    if (timedOut) throw new Error('系统语音合成超时，请稍后重试。');
    throw new Error(`系统语音合成失败。${error instanceof Error ? ` ${error.message}` : ''}`);
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', cancelled);
  }
}

/** Remove only prolonged near-silence on a requested edge of a synthesized mono fragment. */
function quietEdgeCut(buffer: AudioBuffer, end: boolean): number {
  if (buffer.numberOfChannels !== 1) return 0;
  const samples = buffer.getChannelData(0);
  let quiet = 0;
  // Stop at the first sample above -60 dBFS, retaining 40 ms for quiet consonants.
  while (quiet < samples.length && Math.abs(samples[end ? samples.length - 1 - quiet : quiet]) <= .001) quiet++;
  if (quiet === samples.length || quiet <= buffer.sampleRate * .08) return 0;
  return quiet - Math.round(buffer.sampleRate * .04);
}

/** Decode every enabled source, then concatenate PCM with silence and gain. No media plays during rendering. */
export async function renderAudioQueue(
  assets: readonly AudioAsset[], queue: readonly AudioQueueItem[], signal?: AbortSignal,
  onProgress?: (fraction: number) => void,
  queueContext?: AudioQueueContext,
  /** Trim the two facing edges at these enabled item indices. Never change configured delays. */
  trimBefore?: ReadonlySet<number>,
): Promise<File> {
  checkAbort(signal);
  const enabled = queueContext ? resolveAudioQueue(queue, queueContext) : queue.filter(item => item.enabled);
  if (!enabled.length) throw new Error('请先在合成队列中启用至少一个音频片段。');
  const library = new Map(assets.map(asset => [asset.id, asset]));
  for (const item of enabled) {
    if (!library.has(item.assetId)) throw new Error('队列中的音频素材已缺失或不存在，请删除该项后重新添加。');
    if (!Number.isFinite(item.delayBefore) || item.delayBefore < 0 || item.delayBefore > MAX_AUDIO_QUEUE_SECONDS) throw new Error('片段播放前等待时间必须在 0 至 600 秒之间。');
    if (!Number.isFinite(item.volume) || item.volume < 0 || item.volume > 2) throw new Error('片段音量必须在 0 至 2 之间。');
  }
  if (enabled.reduce((sum, item) => sum + item.delayBefore, 0) > MAX_AUDIO_QUEUE_SECONDS) throw new Error('合成音频总时长不能超过 600 秒。');
  const context = audioContext();
  if (!context) throw new Error('此浏览器不支持音频解码，请使用新版 Chrome 或 Edge。');
  const cancelled = () => { if (context.state !== 'closed') void context.close().catch(() => undefined); };
  signal?.addEventListener('abort', cancelled, { once: true });
  try {
    onProgress?.(0);
    const decoded = new Map<string, AudioBuffer>();
    const buffers: { buffer: AudioBuffer; first: number; frames: number }[] = [];
    let totalFrames = 0;
    for (let index = 0; index < enabled.length; index++) {
      checkAbort(signal);
      const item = enabled[index], asset = library.get(item.assetId)!;
      const speak = queueContext && stationMismatch(item, queueContext) && item.mismatch === 'speak';
      let buffer = speak ? undefined : decoded.get(asset.id);
      if (!buffer) {
        try {
          if (!speak && asset.blob.size > MAX_AUDIO_FILE_BYTES) throw new Error('文件超过 100 MB');
          const bytes = speak ? await synthesizeQueueSpeech(item, asset, queueContext!, signal) : await abortable(asset.blob.arrayBuffer(), signal);
          buffer = await abortable(context.decodeAudioData(bytes), signal);
        } catch (error) {
          checkAbort(signal);
          if (speak) throw new Error(`队列第 ${queue.indexOf(item) + 1} 项：系统语音合成失败。${error instanceof Error ? ` ${error.message}` : ''}`);
          throw new Error(`队列第 ${queue.indexOf(item) + 1} 项：无法解码“${asset.name}”，文件可能损坏或浏览器不支持其格式。${error instanceof Error ? ` ${error.message}` : ''}`);
        }
        if (!Number.isFinite(buffer.duration) || buffer.duration <= 0 || !buffer.numberOfChannels) throw new Error(`“${asset.name}”没有可用的音频内容。`);
        if (!speak) decoded.set(asset.id, buffer);
      }
      const first = trimBefore?.has(index) ? quietEdgeCut(buffer, false) : 0;
      const tail = trimBefore?.has(index + 1) ? quietEdgeCut(buffer, true) : 0;
      const duration = first || tail ? (buffer.length - first - tail) / buffer.sampleRate : buffer.duration;
      const frames = Math.round(duration * OUTPUT_SAMPLE_RATE);
      buffers.push({ buffer, first, frames });
      totalFrames += Math.round(item.delayBefore * OUTPUT_SAMPLE_RATE) + frames;
      if (totalFrames > MAX_AUDIO_QUEUE_SECONDS * OUTPUT_SAMPLE_RATE) throw new Error('合成音频总时长不能超过 600 秒，请缩短片段或等待时间。');
      onProgress?.((index + 1) / enabled.length * 0.6);
    }
    const pcm = new ArrayBuffer(totalFrames * 2), view = new DataView(pcm);
    let offset = 0, yieldedAt = 0;
    for (const [index, item] of enabled.entries()) {
      const { buffer, first, frames } = buffers[index];
      const channels = Array.from({ length: buffer.numberOfChannels }, (_, channel) => buffer.getChannelData(channel));
      offset += Math.round(item.delayBefore * OUTPUT_SAMPLE_RATE);
      const ratio = buffer.sampleRate / OUTPUT_SAMPLE_RATE;
      for (let start = 0; start < frames; start += OUTPUT_SAMPLE_RATE) {
        checkAbort(signal);
        const end = Math.min(start + OUTPUT_SAMPLE_RATE, frames);
        for (let frame = start; frame < end; frame++) {
          const position = first + frame * ratio, lower = Math.min(Math.floor(position), buffer.length - 1), upper = Math.min(lower + 1, buffer.length - 1);
          const fraction = position - lower;
          let sample = 0;
          for (const channel of channels) sample += channel[lower] + (channel[upper] - channel[lower]) * fraction;
          sample = Math.max(-1, Math.min(1, sample / channels.length * item.volume));
          view.setInt16((offset + frame) * 2, Math.round(sample * (sample < 0 ? 32768 : 32767)), true);
        }
        onProgress?.(0.6 + (offset + end) / totalFrames * 0.4);
        if (offset + end - yieldedAt >= OUTPUT_SAMPLE_RATE * 4) {
          yieldedAt = offset + end;
          await new Promise<void>(resolve => setTimeout(resolve, 0));
        }
      }
      offset += frames;
    }
    checkAbort(signal);
    const file = new File([wavHeader(totalFrames), pcm], 'PIS-音频队列.wav', { type: 'audio/wav', lastModified: Date.now() });
    onProgress?.(1);
    return file;
  } finally {
    signal?.removeEventListener('abort', cancelled);
    if (context.state !== 'closed') await context.close().catch(() => undefined);
  }
}
