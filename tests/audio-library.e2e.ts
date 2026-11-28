/** 用浏览器验证 IndexedDB 持久化和 Web Audio 混音、取消及错误。 */
import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  // Exercise the real browser engine without React's library autosave competing
  // with direct IndexedDB writes. Source modules still come from the Vite server.
  await page.route('**/', route => route.fulfill({
    contentType: 'text/html',
    body: '<!doctype html><html><head><meta charset="utf-8"></head><body></body></html>',
  }));
});

test('IndexedDB keeps source bytes, edited metadata and queue order through reload', async ({ page }) => {
  await page.goto('/');
  const original = await page.evaluate(async () => {
    const engine = await import('/src/audio-library.ts');
    const files = [new File(['recording one'], '6号线_纸花木兰_中文.wav', { type: 'audio/wav', lastModified: 1234 }),
      new File(['recording two'], '06C03_英语.wav', { type: 'audio/wav', lastModified: 5678 })];
    const assets = await engine.importAudioFiles(files);
    assets[0].metadata.note = '编辑后的备注'; assets[0].metadata.recordedAt = '2024-12-01';
    const queue = [engine.createAudioQueueItem(assets[1].id), engine.createAudioQueueItem(assets[0].id)];
    queue[0].delayBefore = 1.25; queue[0].volume = 0.6; queue[1].enabled = false;
    await engine.saveAudioLibrary({ assets, queue });
    return { ids: assets.map(asset => asset.id), queueIds: queue.map(item => item.id) };
  });
  await page.reload();
  const restored = await page.evaluate(async () => {
    const { loadAudioLibrary } = await import('/src/audio-library.ts');
    const state = await loadAudioLibrary();
    return {
      assets: await Promise.all(state.assets.map(async asset => ({ ...asset, blob: await asset.blob.text() }))), queue: state.queue,
    };
  });
  expect(restored.assets.map(asset => asset.id)).toEqual(original.ids);
  expect(restored.assets[0]).toMatchObject({ blob: 'recording one', lastModified: 1234, metadata: { preset: '06C02', note: '编辑后的备注', recordedAt: '2024-12-01' } });
  expect(restored.assets[1].blob).toBe('recording two');
  expect(restored.queue.map(item => item.id)).toEqual(original.queueIds);
  expect(restored.queue[0]).toMatchObject({ assetId: original.ids[1], delayBefore: 1.25, volume: 0.6 });
  expect(restored.queue[1].enabled).toBe(false);
});

test('real Web Audio composition preserves waits, applies gain and ignores disabled sources', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const engine = await import('/src/audio-library.ts');
    const frames = 4800, bytes = new ArrayBuffer(44 + frames * 2), view = new DataView(bytes);
    const text = (at: number, text: string) => [...text].forEach((char, index) => view.setUint8(at + index, char.charCodeAt(0)));
    text(0, 'RIFF'); view.setUint32(4, 36 + frames * 2, true); text(8, 'WAVE'); text(12, 'fmt ');
    view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
    view.setUint32(24, 24000, true); view.setUint32(28, 48000, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
    text(36, 'data'); view.setUint32(40, frames * 2, true);
    for (let i = 0; i < frames; i++) view.setInt16(44 + i * 2, Math.round(Math.sin(2 * Math.PI * 1000 * i / 24000) * 0.4 * 32767), true);
    const [asset] = await engine.importAudioFiles([new File([bytes], '6号线_纸花木兰_中文.wav', { type: 'audio/wav' })]);
    const first = { ...engine.createAudioQueueItem(asset.id), delayBefore: 0.1, volume: 0.5 };
    const skipped = { ...engine.createAudioQueueItem('missing-but-disabled'), enabled: false, delayBefore: 500 };
    const second = { ...engine.createAudioQueueItem(asset.id), delayBefore: 0.05, volume: 1 };
    const progress: number[] = [];
    const output = await engine.renderAudioQueue([asset], [first, skipped, second], undefined, value => progress.push(value));
    const encoded = new DataView(await output.arrayBuffer());
    const rms = (start: number, end: number) => {
      let sum = 0;
      for (let frame = start; frame < end; frame++) sum += (encoded.getInt16(44 + frame * 2, true) / 32768) ** 2;
      return Math.sqrt(sum / (end - start));
    };
    const decoder = new AudioContext();
    const decoded = await decoder.decodeAudioData(await output.arrayBuffer());
    await decoder.close();
    return { size: output.size, type: output.type, duration: decoded.duration, importDuration: asset.duration,
      channels: encoded.getUint16(22, true), sampleRate: encoded.getUint32(24, true),
      firstWait: rms(0, 2400), secondWait: rms(7200, 8400), quiet: rms(3000, 6000), full: rms(9000, 12000), progress };
  });
  expect(result.size).toBe(26444);
  expect(result.type).toBe('audio/wav');
  expect(result.duration).toBeCloseTo(0.55, 4);
  expect(result.importDuration).toBeCloseTo(0.2, 4);
  expect(result.channels).toBe(1); expect(result.sampleRate).toBe(24000);
  expect(result.firstWait).toBe(0); expect(result.secondWait).toBe(0);
  expect(result.quiet).toBeCloseTo(0.1414, 3); expect(result.full).toBeCloseTo(0.2828, 3);
  expect(result.progress[0]).toBe(0); expect(result.progress.at(-1)).toBe(1);
  expect(result.progress.every((value, index) => index === 0 || value >= result.progress[index - 1])).toBe(true);
});

test('composition errors on corrupt enabled audio and rejects an oversized timeline', async ({ page }) => {
  await page.goto('/');
  const errors = await page.evaluate(async () => {
    const engine = await import('/src/audio-library.ts');
    const [asset] = await engine.importAudioFiles([new File(['broken'], 'damaged.wav', { type: 'audio/wav' })]);
    const queue = [engine.createAudioQueueItem(asset.id)];
    const messages: string[] = [];
    try { await engine.renderAudioQueue([asset], queue); } catch (error) { messages.push((error as Error).message); }
    queue.push({ ...engine.createAudioQueueItem(asset.id), delayBefore: 400 }); queue[0].delayBefore = 400;
    try { await engine.renderAudioQueue([asset], queue); } catch (error) { messages.push((error as Error).message); }
    return messages;
  });
  expect(errors[0]).toMatch(/damaged\.wav.*损坏|无法解码/);
  expect(errors[1]).toMatch(/600 秒/);
});

test('cancellation during composition closes its decoder and exposes AbortError', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const engine = await import('/src/audio-library.ts');
    const nativeContext = window.AudioContext, contexts: AudioContext[] = [];
    window.AudioContext = class extends nativeContext { constructor(options?: AudioContextOptions) { super(options); contexts.push(this); } };
    try {
      const frames = 24000, bytes = new ArrayBuffer(44 + frames * 2), view = new DataView(bytes);
      const text = (at: number, text: string) => [...text].forEach((char, index) => view.setUint8(at + index, char.charCodeAt(0)));
      text(0, 'RIFF'); view.setUint32(4, 36 + frames * 2, true); text(8, 'WAVEfmt '); view.setUint32(16, 16, true);
      view.setUint16(20, 1, true); view.setUint16(22, 1, true); view.setUint32(24, 24000, true); view.setUint32(28, 48000, true);
      view.setUint16(32, 2, true); view.setUint16(34, 16, true); text(36, 'data'); view.setUint32(40, frames * 2, true);
      const [asset] = await engine.importAudioFiles([new File([bytes], 'tone.wav', { type: 'audio/wav' })]);
      const signal = new AbortController();
      let name = '';
      try { await engine.renderAudioQueue([asset], [engine.createAudioQueueItem(asset.id)], signal.signal, progress => { if (progress > 0.6) signal.abort(); }); }
      catch (error) { name = (error as Error).name; }
      return { name, states: contexts.map(context => context.state) };
    } finally { window.AudioContext = nativeContext; }
  });
  expect(result.name).toBe('AbortError');
  expect(result.states.length).toBeGreaterThanOrEqual(2);
  expect(result.states.every(state => state === 'closed')).toBe(true);
});

test('storage write failures reach the caller and preserve the prior library', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const engine = await import('/src/audio-library.ts');
    const assets = await engine.importAudioFiles([new File(['original'], 'original.wav', { type: 'audio/wav' })]);
    await engine.saveAudioLibrary({ assets, queue: [] });
    const nativePut = IDBObjectStore.prototype.put;
    let message = '';
    IDBObjectStore.prototype.put = function () { throw new DOMException('Storage full', 'QuotaExceededError'); };
    try { await engine.saveAudioLibrary({ assets: [], queue: [] }); }
    catch (error) { message = (error as Error).message; }
    finally { IDBObjectStore.prototype.put = nativePut; }
    return { message, count: (await engine.loadAudioLibrary()).assets.length };
  });
  expect(result.message).toMatch(/存储/); expect(result.count).toBe(1);
});
