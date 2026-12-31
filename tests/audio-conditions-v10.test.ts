/** 校验队列条件、替代语音语种、请求取消和兼容行为。 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as engine from '../src/audio-library';
import { IS_PAGES_BUILD } from '../src/deployment';
import type { AudioAsset, AudioQueueContext, AudioQueueItem } from '../src/audio-library';

const scene: AudioQueueContext = {
  phase: 'next', station: '世纪大道', stationEn: 'Century Avenue', messageZh: '下一站，世纪大道。', messageEn: 'Next station, Century Avenue.',
};
const item = (id: string, overrides: Partial<AudioQueueItem> = {}): AudioQueueItem => ({
  id, assetId: id, enabled: true, delayBefore: 0, volume: 1, ...overrides,
});
const asset: AudioAsset = {
  id: 'recorded', name: 'old-station.wav', blob: new Blob(['unusable recording']), importedAt: 1, lastModified: 1,
  metadata: { line: '', preset: '', language: '', recordedAt: '', note: '' },
};

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('phase and station queue selection', () => {
  it('treats legacy items as next while keeping arrival independent', () => {
    const queue = [item('legacy'), item('next', { phase: 'next' }), item('arrival', { phase: 'arriving' })];
    expect(engine.resolveAudioQueue(queue, scene).map(entry => entry.id)).toEqual(['legacy', 'next']);
    expect(engine.resolveAudioQueue(queue, { ...scene, phase: 'arriving' }).map(entry => entry.id)).toEqual(['arrival']);
  });

  it('trims Chinese station conditions and omits disabled and mismatched skipped waits', () => {
    const queue = [item('global'), item('blank', { station: '  ' }), item('same', { station: ' 世纪大道 ' }),
      item('wrong', { station: '陆家嘴', delayBefore: 600 }), item('disabled', { enabled: false, delayBefore: 600 }),
      item('english-is-not-chinese', { station: 'Century Avenue' })];
    expect(engine.resolveAudioQueue(queue, { ...scene, station: ' 世纪大道 ' }).map(entry => entry.id)).toEqual(['global', 'blank', 'same']);
  });

  it('keeps mismatched speak items only when system speech is available and treats terminalTag as an inert label', () => {
    const queue = [item('tag', { terminalTag: true }), item('plain', { terminalTag: false }),
      item('speak', { station: '陆家嘴', mismatch: 'speak', terminalTag: true }), item('skip', { station: '陆家嘴', mismatch: 'skip' })];
    expect(engine.resolveAudioQueue(queue, scene).map(entry => entry.id))
      .toEqual(IS_PAGES_BUILD ? ['tag', 'plain'] : ['tag', 'plain', 'speak']);
  });

  it('does not mutate the source queue or default legacy fields in place', () => {
    const legacy = Object.freeze(item('legacy'));
    const queue = Object.freeze([legacy, Object.freeze(item('arrive', { phase: 'arriving' }))]);
    const resolved = engine.resolveAudioQueue(queue, scene);
    expect(resolved).toEqual([legacy]);
    expect(resolved).not.toBe(queue);
    expect(legacy).not.toHaveProperty('phase');
  });
});

describe('optional queue field validation', () => {
  it.each([
    ['phase', 'departing'], ['terminalTag', 'true'], ['station', 123], ['mismatch', 'recorded'],
    ['fallbackText', {}], ['fallbackLanguage', 123],
  ])('rejects invalid %s before any storage write', async (key, value) => {
    const invalid = { ...item('recorded'), [key]: value } as AudioQueueItem;
    await expect(engine.saveAudioLibrary({ assets: [asset], queue: [invalid] })).rejects.toThrow(/队列数据无效/);
  });

  it('accepts legacy fields and all valid new fields without requiring a schema rewrite', async () => {
    await expect(engine.saveAudioLibrary({ assets: [asset], queue: [item('legacy'), item('recorded', {
      phase: 'arriving', terminalTag: true, station: '世纪大道', mismatch: 'speak',
      fallbackText: '{stationEn}: {messageEn}', fallbackLanguage: 'en-US',
    })] })).rejects.toThrow(/IndexedDB|存储/);
  });
});

describe('resolved fallback language shared with the workbench', () => {
  const english: AudioAsset = { ...asset, metadata: { ...asset.metadata, language: '英语' } };

  it('resolves an English recording without an explicit fallback to English', () => {
    expect(engine.getAudioFallbackLanguage(item('recorded'), english)).toBe('en-US');
  });

  it('honors an explicitly selected Chinese fallback over English recording metadata', () => {
    expect(engine.getAudioFallbackLanguage(item('recorded', { fallbackLanguage: 'zh-CN' }), english)).toBe('zh-CN');
  });
});

describe('speech request lifecycle', () => {
  const installWaitingSpeech = () => {
    let requestSignal: AbortSignal | undefined;
    const contexts: Array<{ state: string }> = [];
    class Decoder {
      state = 'running';
      constructor() { contexts.push(this); }
      async close() { this.state = 'closed'; }
    }
    vi.stubGlobal('AudioContext', Decoder);
    vi.stubGlobal('fetch', (_input: RequestInfo | URL, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
      requestSignal = init?.signal ?? undefined;
      requestSignal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')), { once: true });
    }));
    return { contexts, requestSignal: () => requestSignal };
  };
  const speechItem = item('recorded', { station: '陆家嘴', mismatch: 'speak' });

  it.runIf(IS_PAGES_BUILD)('does not open a decoder or send a speech request for a mismatched recording on Pages', async () => {
    const waiting = installWaitingSpeech();
    await expect(engine.renderAudioQueue([asset], [speechItem], undefined, undefined, scene)).rejects.toThrow(/启用至少一个音频片段/);
    expect(waiting.requestSignal()).toBeUndefined();
    expect(waiting.contexts).toHaveLength(0);
  });

  it.skipIf(IS_PAGES_BUILD)('aborts the pending speech HTTP request and closes its decoder when cancelled', async () => {
    const waiting = installWaitingSpeech(), controller = new AbortController();
    const rendering = engine.renderAudioQueue([asset], [speechItem], controller.signal, undefined, scene);
    const assertion = expect(rendering).rejects.toMatchObject({ name: 'AbortError' });
    controller.abort();
    await assertion;
    expect(waiting.requestSignal()?.aborted).toBe(true);
    expect(waiting.contexts.every(context => context.state === 'closed')).toBe(true);
  });

  it.skipIf(IS_PAGES_BUILD)('times out stalled speech HTTP requests without falling back to the wrong station recording', async () => {
    vi.useFakeTimers();
    const waiting = installWaitingSpeech();
    const rendering = engine.renderAudioQueue([asset], [speechItem], undefined, undefined, scene);
    const outcome = rendering.catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(36_000);
    expect(await outcome).toMatchObject({ message: expect.stringMatching(/系统语音.*超时/) });
    expect(waiting.requestSignal()?.aborted).toBe(true);
    expect(waiting.contexts.every(context => context.state === 'closed')).toBe(true);
  });
});
