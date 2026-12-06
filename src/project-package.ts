/** PISP v1 = "PISP" + uint32 LE 清单字节数 + UTF-8 JSON + 单独音源、视频、队列素材的原始字节。 */
import { MAX_AUDIO_FILE_BYTES, validateAudioLibrary, type AudioAsset, type AudioLibraryState } from './audio-library';
import { parseProject } from './data';
import { DEFAULT_EXPORT_SETTINGS, EXPORT_LIMITS, type ExportSettings } from './export';
import type { StudioState } from './model';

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
};
type Chunk = Pick<Blob, 'type' | 'size'>;
type PackedFile = Chunk & Pick<File, 'name' | 'lastModified'>;
type Manifest = Project & {
  version: 1;
  audioFile: PackedFile | null;
  videoFile: PackedFile | null;
  library: { assets: (Omit<AudioAsset, 'blob'> & { blob: Chunk })[]; queue: AudioLibraryState['queue'] } | null;
  queueApplied: boolean;
};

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
  const { fps, bitrateMbps, durationMode } = value ?? {};
  const { fps: frameRate, bitrate } = EXPORT_LIMITS;
  return {
    durationMode: durationMode === 'custom' ? 'custom' : 'adaptive',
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
    },
  };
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
  };
  if (offset !== file.size) throw new Error('项目包的媒体长度与清单不符。');
  checkLibrary(library, queueApplied);
  return { state, mode, timeline, exportSettings, audioFile, videoFile, library, queueApplied };
}
