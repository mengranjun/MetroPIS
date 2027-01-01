/** PISP v1 = "PISP" + uint32 LE 清单字节数 + UTF-8 JSON + 单独音源、视频、队列素材的原始字节。 */
import { MAX_AUDIO_FILE_BYTES, validateAudioLibrary, type AudioAsset, type AudioLibraryState } from './audio-library';
import { parseProject } from './data';
import { DEFAULT_EXPORT_SETTINGS, EXPORT_LIMITS, type ExportSettings } from './export-settings';
import type { StudioState } from './model';
import { hasPronunciationClips, loadPronunciationClip, MAX_STATION_CLIP_BYTES, referencedPronunciationIds, savePronunciationClips, type PronunciationClip } from './pronunciation-clips';

export const PROJECT_PACKAGE_EXTENSION = '.pisp';
const MAGIC = 'PISP';
const HEADER_BYTES = 8;
const MAX_MANIFEST_BYTES = 8 * 1024 * 1024;
const MAX_PACKAGE_BYTES = 8 * 1024 ** 3;

type Project = {
  state: StudioState;
  timeline?: unknown;
  mode?: 'scene' | 'timeline';
  exportSettings?: ExportSettings;
};
type Media = {
  audioFile: File | null;
  videoFile: File | null;
  library: AudioLibraryState | null;
  queueApplied: boolean;
  pronunciationClips?: PronunciationClip[];
};
type Chunk = Pick<Blob, 'type' | 'size'>;
type PackedFile = Chunk & Pick<File, 'name' | 'lastModified'>;
type Manifest = Project & {
  version: 1;
  audioFile: PackedFile | null;
  videoFile: PackedFile | null;
  library: (Omit<AudioLibraryState, 'assets'> & { assets: (Omit<AudioAsset, 'blob'> & { blob: Chunk })[] }) | null;
  queueApplied: boolean;
  pronunciationClips?: { id: string; blob: Chunk }[];
};

export async function createPortableProjectPackage(input: Project & Partial<Media>): Promise<Blob> {
  const ids = referencedPronunciationIds(input.state.pronunciations);
  const pronunciationClips: PronunciationClip[] = [];
  for (const id of ids) {
    const blob = await loadPronunciationClip(id);
    if (!blob) throw new Error('本机缺少已采用的站名录音。请导入原项目包，或在发音卡中重新采用样本后再打包。');
    pronunciationClips.push({ id, blob });
  }
  return createProjectPackage({ ...input, pronunciationClips });
}

export async function restorePronunciationClips(project: Pick<Media, 'pronunciationClips'> & Pick<Project,'state'>) {
  const clips = project.pronunciationClips ?? [];
  const stored = await hasPronunciationClips(clips.map(c=>c.id));
  const remap = new Map<string,string>();
  const imported: PronunciationClip[] = [];
  for (const {id,blob} of clips) {
    const bytes = new DataView(await blob.slice(0,12).arrayBuffer());
    if (bytes.byteLength < 12 || bytes.getUint32(0) !== 0x52494646 || bytes.getUint32(8) !== 0x57415645)
      throw new Error('项目中的站名样本不是有效的 WAV 录音。');
    let nextId = id;
    if (stored.has(id)) {
      const existing = await loadPronunciationClip(id);
      if (existing?.size === blob.size) {
        const a = new Uint8Array(await existing.arrayBuffer()), b = new Uint8Array(await blob.arrayBuffer());
        if (a.every((byte,index)=>byte===b[index])) continue;
      }
      nextId = crypto.randomUUID(); remap.set(id,nextId);
    }
    imported.push({id:nextId,blob});
  }
  await savePronunciationClips(imported);
  // Importing an older/external project cannot overwrite a different take in another saved scene.
  if (remap.size) for (const card of project.state.pronunciations ?? []) for (const r of Object.values(card.readings)) {
    if (r.clipId && remap.has(r.clipId)) r.clipId = remap.get(r.clipId);
  }
}

function checkChunk(chunk: Chunk, video = false) {
  if (!chunk || !Number.isSafeInteger(chunk.size) || chunk.size <= 0 || typeof chunk.type !== 'string' ||
      /[^ -~]/.test(chunk.type)) throw new Error('项目包中的媒体信息无效。');
  if (!video && chunk.size > MAX_AUDIO_FILE_BYTES) throw new Error('项目包中的单个音源超过 100 MB。');
}

function checkLibrary(library: AudioLibraryState | null, queueApplied: boolean) {
  if (typeof queueApplied !== 'boolean' || (queueApplied && !library)) throw new Error('项目包中的音频队列状态无效。');
  if (!library) return;
  validateAudioLibrary(library);
  const ids = new Set<string>();
  for (const asset of library.assets) {
    if (typeof asset.id !== 'string' || (asset.duration !== undefined && (!Number.isFinite(asset.duration) || asset.duration < 0)))
      throw new Error('项目包中的音频素材信息无效。');
    ids.add(asset.id);
  }
  if (library.queue.some(item => typeof item.id !== 'string' || !ids.has(item.assetId)))
    throw new Error('项目包中的音频队列引用了缺失的素材。');
}

function safeSettings(value?: ExportSettings): ExportSettings | undefined {
  if (value === undefined) return;
  const { fps, bitrateMbps, durationMode, aiVideo } = value ?? {};
  const { fps: frameRate, bitrate } = EXPORT_LIMITS;
  return {
    durationMode: durationMode === 'custom' || durationMode === 'ai' ? durationMode : 'adaptive',
    ...(aiVideo && typeof aiVideo.separateWav === 'boolean' && typeof aiVideo.includeVoice === 'boolean'
      && ['both', 'zh-CN', 'en-US'].includes(aiVideo.language)
      ? { aiVideo: { separateWav:aiVideo.separateWav, includeVoice:aiVideo.includeVoice, language:aiVideo.language } } : {}),
    fps: Number.isInteger(fps) && fps >= frameRate.min && fps <= frameRate.max ? fps : DEFAULT_EXPORT_SETTINGS.fps,
    bitrateMbps: Number.isFinite(bitrateMbps) && bitrateMbps >= bitrate.min && bitrateMbps <= bitrate.max
      ? bitrateMbps : DEFAULT_EXPORT_SETTINGS.bitrateMbps,
  };
}

export function createProjectPackage(input: Project & Partial<Media>): Blob {
  const { state, timeline, mode, exportSettings, audioFile, videoFile, library = null, queueApplied = false } = input;
  parseProject(JSON.stringify(state));
  checkLibrary(library, queueApplied);
  const chunks: Blob[] = [];
  function pack(blob: Blob, video = false): Chunk {
    checkChunk(blob, video);
    chunks.push(blob);
    return { size: blob.size, type: blob.type };
  }
  function packFile(file?: File | null, video = false): PackedFile | null {
    return file ? { ...pack(file, video), name: file.name, lastModified: file.lastModified } : null;
  }
  const manifest: Manifest = {
    version: 1, state, timeline, mode, exportSettings, queueApplied,
    audioFile: packFile(audioFile), videoFile: packFile(videoFile, true),
    library: library && {
      assets: library.assets.map(({ blob, ...asset }) => ({ ...asset, blob: pack(blob) })),
      queue: library.queue,
      aiSupplement: library.aiSupplement,
    },
  };
  const references = referencedPronunciationIds(state.pronunciations);
  if (references.size || input.pronunciationClips?.length) {
    manifest.pronunciationClips = (input.pronunciationClips ?? []).map(({id,blob}) => {
      if (!references.delete(id) || blob.size > MAX_STATION_CLIP_BYTES) throw new Error('项目包中的站名音频无效。');
      return { id, blob: pack(blob) };
    });
    if (references.size) throw new Error('项目包缺少引用的站名音频。');
  }
  const bytes = new TextEncoder().encode(JSON.stringify(manifest));
  if (bytes.length > MAX_MANIFEST_BYTES) throw new Error('项目包的清单超过 8 MB。');
  const length = new DataView(new ArrayBuffer(4));
  length.setUint32(0, bytes.length, true);
  const file = new Blob([MAGIC, length, bytes, ...chunks], { type: 'application/octet-stream' });
  if (file.size > MAX_PACKAGE_BYTES) throw new Error('项目包超过 8 GB。');
  return file;
}

export async function readProjectPackage(file: Blob): Promise<Project & Media> {
  if (file.size > MAX_PACKAGE_BYTES) throw new Error('项目包超过 8 GB。');
  const header = await file.slice(0, HEADER_BYTES).arrayBuffer();
  if (header.byteLength !== HEADER_BYTES || new TextDecoder().decode(header.slice(0, 4)) !== MAGIC)
    throw new Error('不是有效的 PIS 项目包。');
  const length = new DataView(header).getUint32(4, true);
  let offset = HEADER_BYTES + length;
  if (!length || length > MAX_MANIFEST_BYTES || offset > file.size) throw new Error('项目包清单过大或不完整。');
  let manifest: Manifest;
  try {
    const bytes = await file.slice(HEADER_BYTES, offset).arrayBuffer();
    manifest = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch { throw new Error('项目包清单损坏。'); }
  if (!manifest || manifest.version !== 1) throw new Error('不支持此项目包版本。');
  const { mode, timeline, queueApplied, library: packed } = manifest;
  if (mode !== undefined && mode !== 'scene' && mode !== 'timeline') throw new Error('项目包的播放模式无效。');
  const state = parseProject(JSON.stringify(manifest.state));
  const exportSettings = safeSettings(manifest.exportSettings);

  // 只将清单读入内存，媒体始终通过 Blob 分片引用。
  function unpack(chunk: Chunk, video = false): Blob {
    checkChunk(chunk, video);
    if (chunk.size > file.size - offset) throw new Error('项目包中的媒体文件不完整。');
    const start = offset;
    offset += chunk.size;
    return file.slice(start, offset, chunk.type);
  }
  function unpackFile(entry: PackedFile | null, video = false): File | null {
    if (entry === null) return null;
    if (!entry || typeof entry.name !== 'string' || !Number.isSafeInteger(entry.lastModified))
      throw new Error('项目包中的媒体文件信息无效。');
    return new File([unpack(entry, video)], entry.name, { type: entry.type, lastModified: entry.lastModified });
  }
  const audioFile = unpackFile(manifest.audioFile);
  const videoFile = unpackFile(manifest.videoFile, true);
  if (packed !== null && (!packed || !Array.isArray(packed.assets) || !Array.isArray(packed.queue)))
    throw new Error('项目包中的音频库无效。');
  const library = packed && {
    assets: packed.assets.map(asset => ({ ...asset, blob: unpack(asset?.blob) })),
    queue: packed.queue,
    aiSupplement: packed.aiSupplement,
  };
  const references = referencedPronunciationIds(state.pronunciations);
  if (manifest.pronunciationClips !== undefined && !Array.isArray(manifest.pronunciationClips)) throw new Error('项目包中的站名音频无效。');
  const pronunciationClips = manifest.pronunciationClips?.map(clip => {
    if (!clip || !references.delete(clip.id) || !clip.blob || clip.blob.size > MAX_STATION_CLIP_BYTES)
      throw new Error('项目包中的站名音频无效。');
    return { id: clip.id, blob: unpack(clip.blob) };
  });
  if (references.size) throw new Error('项目包缺少引用的站名音频。');
  if (offset !== file.size) throw new Error('项目包的媒体长度与清单不符。');
  checkLibrary(library, queueApplied);
  return { state, mode, timeline, exportSettings, audioFile, videoFile, library, queueApplied, ...(pronunciationClips ? { pronunciationClips } : {}) };
}
