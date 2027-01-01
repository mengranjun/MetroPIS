import { describe, expect, it } from 'vitest';
import { type AudioLibraryState, MAX_AUDIO_FILE_BYTES } from '../src/audio-library';
import { DEFAULT_STATE } from '../src/data';
import { DEFAULT_EXPORT_SETTINGS } from '../src/export';
import { createProjectPackage, readProjectPackage } from '../src/project-package';

const audioFile = new File([new Uint8Array([255, 0, 42])], '报站🎵.wav', { type: 'audio/wav', lastModified: 1234 });
const videoFile = new File(['video'], '车厢.mp4', { type: 'video/mp4', lastModified: 5678 });
const library: AudioLibraryState = {
  assets: [{
    id: 'a', name: '进站.ogg', blob: new Blob(['station'], { type: 'audio/ogg' }),
    importedAt: 2345, lastModified: 123, duration: 2.5,
    metadata: { line: '6', preset: '06C02', language: '中文', recordedAt: '2026-01-01', note: '短音' },
  }],
  queue: [
    { id: 'q1', assetId: 'a', phase: 'next', enabled: true, delayBefore: 0.25, volume: 0.5,
      station: '世纪大道', mismatch: 'speak', fallbackText: '{station}', fallbackLanguage: 'zh-CN' },
    { id: 'q2', assetId: 'a', phase: 'arriving', enabled: false, delayBefore: 0, volume: 2, terminalTag: true },
  ],
};

// Independently encode v1 input so malformed files do not depend on the writer accepting them.
function fixture(overrides: Record<string, unknown>, payload = '') {
  const manifest = new TextEncoder().encode(JSON.stringify({
    version: 1, state: DEFAULT_STATE, audioFile: null, videoFile: null, library: null, queueApplied: false, ...overrides,
  }));
  const length = new DataView(new ArrayBuffer(4));
  length.setUint32(0, manifest.length, true);
  return new Blob(['PISP', length, manifest, payload]);
}

describe('portable PIS projects', () => {
  it('restores media bytes, names, timestamps, queue references and both conditional phases', async () => {
    const timeline = [{ id: 'stop', station: '世纪大道', stationEn: 'Century Avenue', phase: 'arriving', duration: 2.5 }];
    const exportSettings = { durationMode: 'custom' as const, fps: 25, bitrateMbps: 4.5 };
    const file = createProjectPackage({ state: DEFAULT_STATE, audioFile, videoFile, library, queueApplied: true,
      mode: 'timeline', timeline, exportSettings });
    const result = await readProjectPackage(file);
    expect(result).toMatchObject({ state: DEFAULT_STATE, queueApplied: true, mode: 'timeline', timeline, exportSettings });
    for (const [restored, source] of [[result.audioFile, audioFile], [result.videoFile, videoFile]] as const) {
      expect(restored).toBeInstanceOf(File);
      expect(restored).toMatchObject({ name: source.name, type: source.type, lastModified: source.lastModified });
      expect(await restored!.arrayBuffer()).toEqual(await source.arrayBuffer());
    }
    expect(result.library!.queue).toEqual(library.queue);
    const { blob, ...details } = result.library!.assets[0];
    expect(result.library!.assets).toHaveLength(1);
    const { blob: sourceBlob, ...sourceDetails } = library.assets[0];
    expect(details).toEqual(sourceDetails);
    expect(blob.size).toBe(sourceBlob.size);
    expect(blob.type).toBe('audio/ogg');
    expect(await blob.text()).toBe('station');
  });

  it('migrates legacy scene fields and leaves absent media empty', async () => {
    const state = { ...DEFAULT_STATE, tvSpeed: undefined, backToBackSpeed: undefined, speed: 77 };
    expect(await readProjectPackage(createProjectPackage({ state }))).toMatchObject({
      state: { tvSpeed: 77, backToBackSpeed: 77 }, queueApplied: false, audioFile: null, videoFile: null, library: null,
    });
  });

  it('uses safe export defaults for invalid values', async () => {
    const result = await readProjectPackage(fixture({ exportSettings: { durationMode: 'other', fps: 1.2, bitrateMbps: 200,
      aiVideo:{ separateWav:true, includeVoice:'false', language:'de-DE' } } }));
    expect(result.exportSettings).toEqual(DEFAULT_EXPORT_SETTINGS);
  });

  it('keeps AI timing separate from the last manual duration', async () => {
    const exportSettings = { ...DEFAULT_EXPORT_SETTINGS, durationMode: 'ai' as const,
      aiVideo:{ separateWav:true, includeVoice:false, language:'zh-CN' as const } };
    const packed = createProjectPackage({ state: { ...DEFAULT_STATE, duration: 17 }, exportSettings });
    expect(await readProjectPackage(packed)).toMatchObject({ state: { duration: 17 }, exportSettings });
  });

  it('rejects truncated headers, damaged manifests, missing payload and unexpected trailing bytes', async () => {
    const file = createProjectPackage({ state: DEFAULT_STATE, audioFile });
    for (const broken of [new Blob(['????', file.slice(4)]), file.slice(0, 7), file.slice(0, 20),
      file.slice(0, -1), new Blob([file, 'x']), new Blob(['PISP', new Uint8Array([255, 255, 255, 255])])]) {
      await expect(readProjectPackage(broken)).rejects.toThrow();
    }
  });

  it.each([0, -1, 1.2, '1', MAX_AUDIO_FILE_BYTES + 1])('rejects invalid audio size %s', async size => {
    const descriptor = { name: 'a.wav', lastModified: 123, type: 'audio/wav', size };
    await expect(readProjectPackage(fixture({ audioFile: descriptor }, 'x'))).rejects.toThrow();
  });

  it.each([
    { version: 2 }, { state: { ...DEFAULT_STATE, speed: 0 } }, { queueApplied: true }, { mode: 'unknown' },
    { library: { assets: [], queue: library.queue } },
  ])('rejects invalid project or queue metadata %#', async data => {
    await expect(readProjectPackage(fixture(data))).rejects.toThrow();
  });

  it('rejects invalid conditions even when their audio reference is present', async () => {
    const assets = [{ ...library.assets[0], blob: { type: 'audio/ogg', size: 7 } }];
    const queue = [{ ...library.queue[0], phase: 'unknown' }];
    await expect(readProjectPackage(fixture({ library: { assets, queue } }, 'station'))).rejects.toThrow(/队列/);
  });

  it('keeps an unapplied queue and all assets supplied by the caller', async () => {
    const extra = { ...library.assets[0], id: 'unused', blob: new Blob(['other']) };
    const result = await readProjectPackage(createProjectPackage({
      state: DEFAULT_STATE, library: { assets: [...library.assets, extra], queue: library.queue },
    }));
    expect(result.queueApplied).toBe(false);
    expect(result.library!.assets.map(asset => asset.id)).toEqual(['a', 'unused']);
    expect(await result.library!.assets[1].blob.text()).toBe('other');
  });

  it('prevents saving a package that could never be loaded', () => {
    expect(() => createProjectPackage({ state: { ...DEFAULT_STATE, speed: 0 } })).toThrow();
  });
});
