/** 校验素材元数据、排序、删除和队列输入规则。 */
import { describe, expect, it } from 'vitest';
import {
  createAudioQueueItem, importAudioFiles, inferAudioMetadata, loadAudioLibrary,
  removeAudioAsset, renderAudioQueue, sortAudioAssets,
  type AudioAsset, type AudioLibraryState,
} from '../src/audio-library';

const asset = (id: string, name: string, importedAt = 100, lastModified = 200): AudioAsset => ({
  id, name, blob: new Blob(['audio'], { type: 'audio/wav' }), importedAt, lastModified,
  metadata: { line: '', preset: '', language: '', recordedAt: '', note: '' },
});

describe('audio asset metadata', () => {
  it('recognizes line, nickname, language and date while keeping the remaining filename as a note', () => {
    expect(inferAudioMetadata('6号线_纸花木兰_中文_2025-11-01_世纪大道.wav')).toEqual({
      line: '6', preset: '06C02', language: '中文', recordedAt: '2025-11-01', note: '世纪大道',
    });
  });

  it('uses the longest vehicle nickname and canonical model code', () => {
    expect(inferAudioMetadata('一号线_钢铁侠二世_en.mp3')).toMatchObject({ line: '1', preset: '01A07', language: '英语' });
    expect(inferAudioMetadata('06c03_沪语.wav')).toMatchObject({ line: '6', preset: '06C03', language: '沪语' });
    expect(inferAudioMetadata('4号线_包公.wav').preset).toBe('04A02');
  });

  it('keeps unknown filenames readable and avoids inventing a recording date', () => {
    expect(inferAudioMetadata('unknown-file_2025-99-99.wav')).toEqual({
      line: '', preset: '', language: '', recordedAt: '', note: 'unknown-file 2025-99-99',
    });
  });

  it('imports duplicate files independently and lets nonblank batch metadata override inference', async () => {
    const file = new File(['audio'], '6号线_纸花木兰_中文.wav', { type: 'audio/wav', lastModified: 123 });
    const assets = await importAudioFiles([file, file], { line: '8', preset: '', language: '英语', note: '实录' });
    expect(assets).toHaveLength(2);
    expect(assets[0].id).not.toBe(assets[1].id);
    expect(assets[0].metadata).toMatchObject({ line: '8', preset: '06C02', language: '英语', note: '实录' });
    expect(assets[0].lastModified).toBe(123);
    expect(await assets[0].blob.text()).toBe('audio');
  });

  it('rejects nonaudio and oversized files before importing a partial batch', async () => {
    await expect(importAudioFiles([new File(['text'], 'notes.txt', { type: 'text/plain' })])).rejects.toThrow(/音频/);
    const file = new File(['a'], 'large.wav', { type: 'audio/wav' });
    Object.defineProperty(file, 'size', { value: 100 * 1024 * 1024 + 1 });
    await expect(importAudioFiles([file])).rejects.toThrow(/100 MB/);
  });
});

describe('audio library organization', () => {
  it('sorts Chinese names in pinyin order, including numeric track names', () => {
    const assets = [asset('1', '中山.wav'), asset('2', '北京.wav'), asset('3', '阿尔.wav')];
    expect(sortAudioAssets(assets, 'name-asc').map(a => a.id)).toEqual(['3', '2', '1']);
    expect(sortAudioAssets(assets, 'name-desc').map(a => a.id)).toEqual(['1', '2', '3']);
    expect(assets.map(a => a.id)).toEqual(['1', '2', '3']);
    expect(sortAudioAssets([asset('10', '片段10.wav'), asset('2', '片段2.wav')], 'name-asc').map(a => a.id)).toEqual(['2', '10']);
  });

  it('sorts timestamps and optionally puts the current vehicle and line first', () => {
    const assets = [asset('a', '阿.wav', 3, 1), asset('b', '波.wav', 1, 3), asset('c', '从.wav', 2, 2)];
    assets[1].metadata.line = '6';
    assets[2].metadata = { ...assets[2].metadata, line: '6', preset: '06C02' };
    expect(sortAudioAssets(assets, 'imported-asc').map(a => a.id)).toEqual(['b', 'c', 'a']);
    expect(sortAudioAssets(assets, 'modified-desc').map(a => a.id)).toEqual(['b', 'c', 'a']);
    expect(sortAudioAssets(assets, 'name-asc', { line: '6', preset: '06C02', prioritizeMatches: true }).map(a => a.id)).toEqual(['c', 'b', 'a']);
  });

  it('creates independent queue entries and removes all dangling references when deleting an asset', () => {
    const first = createAudioQueueItem('a'), duplicate = createAudioQueueItem('a');
    expect(first).toMatchObject({ assetId: 'a', enabled: true, delayBefore: 0, volume: 1 });
    expect(first.id).not.toBe(duplicate.id);
    const state: AudioLibraryState = { assets: [asset('a', 'a.wav'), asset('b', 'b.wav')], queue: [first, duplicate, createAudioQueueItem('b')] };
    const next = removeAudioAsset(state, 'a');
    expect(next.assets.map(a => a.id)).toEqual(['b']);
    expect(next.queue.map(a => a.assetId)).toEqual(['b']);
    expect(state.assets).toHaveLength(2);
  });

  it('surfaces storage unavailability instead of pretending the library was loaded', async () => {
    await expect(loadAudioLibrary()).rejects.toThrow(/存储|IndexedDB/);
  });
});

describe('audio queue validation', () => {
  it('honors cancellation before looking up any audio resources', async () => {
    const controller = new AbortController(); controller.abort();
    await expect(renderAudioQueue([], [], controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('reports empty queues, missing enabled assets, and invalid per-item values', async () => {
    await expect(renderAudioQueue([], [])).rejects.toThrow(/启用/);
    await expect(renderAudioQueue([], [createAudioQueueItem('missing')])).rejects.toThrow(/不存在|缺失/);
    await expect(renderAudioQueue([asset('a', 'a.wav')], [{ ...createAudioQueueItem('a'), delayBefore: -1 }])).rejects.toThrow(/等待/);
    await expect(renderAudioQueue([asset('a', 'a.wav')], [{ ...createAudioQueueItem('a'), volume: Number.NaN }])).rejects.toThrow(/音量/);
  });
});
