/** Stores a browser's reference recordings and independent language selections. */
export type VoiceLanguage = 'zh-CN' | 'en-US';

export type VoiceProfile = {
  id: string;
  language: VoiceLanguage;
  name: string;
  note: string;
  transcript: string;
  file: File;
  updatedAt: number;
};

export type VoiceProfiles = Partial<Record<VoiceLanguage, VoiceProfile>>;
export type VoiceProfileLibrary = {
  profiles: VoiceProfile[];
  selectedIds: Partial<Record<VoiceLanguage, string>>;
};

export const MIN_VOICE_REFERENCE_SECONDS = 3;
export const MAX_VOICE_REFERENCE_SECONDS = 20;
export const MAX_VOICE_REFERENCE_TEXT = 500;
export const MAX_VOICE_REFERENCE_MB = 20;

const DATABASE = 'sh-pis-voice-profiles-v1';
const STORE = 'library';
const RECORD = 'current';
const RATE = 24_000;
const HEADER_BYTES = 44;
const subscribers = new Set<(library: VoiceProfileLibrary) => void>();
let changeChannel: BroadcastChannel | undefined;
let libraryRevision = 0;

function openChangeChannel() {
  if (typeof BroadcastChannel === 'undefined') return;
  try { return new BroadcastChannel(DATABASE); }
  catch { return; }
}

function publishLibrary(library: VoiceProfileLibrary) {
  ++libraryRevision;
  subscribers.forEach(subscriber => subscriber(library));
}

function broadcastChange() {
  const channel = changeChannel ?? openChangeChannel();
  if (!channel) return;
  try { channel.postMessage('changed'); }
  catch { /* The committed write is still available through IndexedDB. */ }
  finally { if (channel !== changeChannel) channel.close(); }
}

function storageError(cause?: unknown) {
  return new Error('无法访问本地音色资料，请检查浏览器存储权限与空间。', { cause });
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!globalThis.indexedDB) {
      reject(storageError());
      return;
    }
    const request = indexedDB.open(DATABASE, 1);
    let blocked = false;
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onblocked = () => {
      blocked = true;
      reject(new Error('本地音色资料被其他页面占用，请关闭旧页面后重试。'));
    };
    request.onerror = () => reject(storageError(request.error));
    request.onsuccess = () => {
      const database = request.result;
      if (blocked) database.close();
      else {
        database.onversionchange = () => database.close();
        resolve(database);
      }
    };
  });
}

// Read and update the latest stored library inside a single transaction.
async function accessLibrary(update?: (library: VoiceProfileLibrary) => VoiceProfileLibrary): Promise<VoiceProfileLibrary> {
  const database = await openDatabase();
  try {
    const library = await new Promise<VoiceProfileLibrary>((resolve, reject) => {
      const transaction = database.transaction(STORE, update ? 'readwrite' : 'readonly');
      const store = transaction.objectStore(STORE);
      const request = store.get(RECORD);
      let result: VoiceProfileLibrary = { profiles: [], selectedIds: {} };
      let updateError: unknown;
      request.onsuccess = () => {
        result = request.result ?? result;
        if (!update) return;
        try {
          result = update(result);
          store.put(result, RECORD);
        } catch (error) {
          updateError = error;
          transaction.abort();
        }
      };
      transaction.oncomplete = () => resolve(result);
      transaction.onabort = () => reject(updateError ?? storageError(transaction.error));
    });
    if (update) {
      publishLibrary(library);
      broadcastChange();
    }
    return library;
  } finally {
    database.close();
  }
}

export function loadVoiceProfiles() {
  return accessLibrary();
}

export function subscribeToVoiceProfiles(subscriber: (library: VoiceProfileLibrary) => void) {
  subscribers.add(subscriber);
  if (!changeChannel) {
    const channel = openChangeChannel();
    if (channel) {
      changeChannel = channel;
      channel.onmessage = event => {
        if (event.data !== 'changed') return;
        const revision = ++libraryRevision;
        // Notifications carry no profile data. Read the committed transaction locally.
        void loadVoiceProfiles().then(library => {
          if (changeChannel === channel && libraryRevision === revision) publishLibrary(library);
        }, () => {});
      };
    }
  }
  return () => {
    subscribers.delete(subscriber);
    if (subscribers.size === 0) {
      changeChannel?.close();
      changeChannel = undefined;
    }
  };
}

export function getActiveVoiceProfiles(library: VoiceProfileLibrary): VoiceProfiles {
  const active: VoiceProfiles = {};
  for (const profile of library.profiles) {
    if (library.selectedIds[profile.language] === profile.id) active[profile.language] = profile;
  }
  return active;
}

export function saveVoiceProfile(profile: VoiceProfile, editing: boolean) {
  return accessLibrary(library => {
    if (editing && !library.profiles.some(existing => existing.id === profile.id)) {
      throw new Error('此音色已被删除，请重新添加。');
    }
    return { ...library, profiles: [...library.profiles.filter(existing => existing.id !== profile.id), profile] };
  });
}

export function selectVoiceProfile(language: VoiceLanguage, id: string) {
  return accessLibrary(library => {
    if (id && !library.profiles.some(profile => profile.id === id && profile.language === language)) {
      throw new Error('此音色已被删除，请重新选择。');
    }
    const selectedIds = { ...library.selectedIds };
    if (id) selectedIds[language] = id;
    else delete selectedIds[language];
    return { ...library, selectedIds };
  });
}

export function deleteVoiceProfile(profile: VoiceProfile) {
  return accessLibrary(library => {
    const selectedIds = { ...library.selectedIds };
    if (selectedIds[profile.language] === profile.id) delete selectedIds[profile.language];
    return { profiles: library.profiles.filter(existing => existing.id !== profile.id), selectedIds };
  });
}

function encodeReferenceWave(samples: Float32Array<ArrayBufferLike>) {
  const length = samples.length * 2;
  const bytes = new ArrayBuffer(HEADER_BYTES + length);
  const view = new DataView(bytes);
  const writeText = (at: number, value: string) => new Uint8Array(bytes, at, value.length).set(new TextEncoder().encode(value));
  writeText(0, 'RIFF');
  view.setUint32(4, 36 + length, true);
  writeText(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // integer PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, RATE, true);
  view.setUint32(28, RATE * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeText(36, 'data');
  view.setUint32(40, length, true);
  let audible = false;
  for (let index = 0; index < samples.length; index++) {
    const sample = Math.max(-1, Math.min(1, samples[index]));
    const pcm = Math.round(sample * (sample < 0 ? 32768 : 32767));
    view.setInt16(HEADER_BYTES + index * 2, pcm, true);
    if (pcm) audible = true;
  }
  if (!audible) throw new Error('参考录音没有声音，请重新选择。');
  return bytes;
}

/** Decodes browser-supported audio and produces the local engine's WAV format. */
export async function prepareVoiceReference(file: File): Promise<File> {
  if (!file.size) throw new Error('参考录音为空，请重新选择。');
  if (file.size > MAX_VOICE_REFERENCE_MB * 1024 * 1024) {
    throw new Error(`参考录音文件须小于或等于 ${MAX_VOICE_REFERENCE_MB} MB。`);
  }
  if (typeof OfflineAudioContext === 'undefined') throw new Error('此浏览器无法处理参考录音，请尝试新版 Chrome 或 Edge。');

  let audio: AudioBuffer;
  try {
    const decoder = new OfflineAudioContext(1, 1, RATE);
    audio = await decoder.decodeAudioData(await file.arrayBuffer());
  } catch (cause) {
    throw new Error('无法解码参考录音，请尝试 WAV、MP3 或 M4A 文件。', { cause });
  }
  if (audio.duration < MIN_VOICE_REFERENCE_SECONDS || audio.duration > MAX_VOICE_REFERENCE_SECONDS) {
    throw new Error(`参考录音须为 ${MIN_VOICE_REFERENCE_SECONDS}–${MAX_VOICE_REFERENCE_SECONDS} 秒。`);
  }

  if (audio.numberOfChannels > 1) {
    const mixer = new OfflineAudioContext(1, audio.length, RATE);
    const source = mixer.createBufferSource();
    source.buffer = audio;
    source.connect(mixer.destination);
    source.start();
    audio = await mixer.startRendering();
  }
  const name = file.name.replace(/\.[^.]*$/, '') || '参考录音';
  return new File([encodeReferenceWave(audio.getChannelData(0))], `${name}.wav`, { type: 'audio/wav', lastModified: file.lastModified });
}
