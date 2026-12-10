import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { AudioAsset, AudioLibraryState, AudioQueueContext, AudioQueueItem } from '../src/audio-library';
import { IS_PAGES_BUILD } from '../src/deployment';
import { prepareQueueAudio, prepareQueueAudioBatch } from '../src/mixed-queue-audio';
import type { VoiceProfile } from '../src/voice-profiles';
import { buildQueueSteps, queueTakeKey, setQueueTake } from '../src/queue-steps';

const context: AudioQueueContext = {
  phase: 'next', station: '世纪大道', stationEn: 'Century Avenue', messageZh: '', messageEn: '',
};
const prefix: AudioQueueItem = { id: 'prefix', assetId: 'prefix', enabled: true, volume: .5, delayBefore: .01, note: '下一站' };
const suffix: AudioQueueItem = { id: 'suffix', assetId: 'suffix', enabled: true, volume: 1, delayBefore: 0 };
const profile: VoiceProfile = { id: 'mixed-queue-test', name: '参考录音', language: 'zh-CN', transcript: '参考原文',
  file: new File(['reference'], 'reference.wav'), updatedAt: 1, note: '' };

function tone(sample: number) {
  const data = new Uint8Array(44 + 480);
  for (const [offset, tag] of [[0, 'RIFF'], [8, 'WAVEfmt '], [36, 'data']] as const) {
    data.set(new TextEncoder().encode(tag), offset);
  }
  const view = new DataView(data.buffer);
  view.setUint32(16, 16, true);
  view.setUint32(28, 48000, true);
  view.setUint32(40, 480, true);
  new Int16Array(data.buffer, 44).fill(sample);
  return data;
}

function recording(id: string, sample: number): AudioAsset {
  return { id, name: `${id}.wav`, blob: new Blob([tone(sample)]), importedAt: 0, lastModified: 0,
    metadata: { line: '', preset: '', language: '', recordedAt: '', note: '' } };
}

const library: AudioLibraryState = {
  queue: [prefix, suffix], assets: [recording('prefix', 8192), recording('suffix', 4096)], aiSupplement: { next: true },
};

beforeEach(() => {
  // Replace the browser decoder, keeping Qwen planning, the WAV mixer and gain calculation real.
  vi.stubGlobal('AudioContext', class {
    async close() {}
    async decodeAudioData(bytes: ArrayBuffer) {
      const samples = Float32Array.from(new Int16Array(bytes, 44), sample => sample / 32768);
      return { numberOfChannels: 1, length: samples.length, duration: samples.length / 24000, sampleRate: 24000,
        getChannelData: () => samples };
    }
  });
  vi.stubGlobal('FileReader', class {
    result = 'data:audio/wav;base64,YQ==';
    onload = () => {};
    readAsDataURL() { this.onload(); }
  });
});
afterEach(() => vi.unstubAllGlobals());

async function readSamples(file: File | null): Promise<number[]> {
  const pcm = new Int16Array(await file!.arrayBuffer(), 44);
  return [...pcm.filter((_, index) => index % 240 === 0)];
}

describe('mixed playback queue', () => {
  test('both editions play the adopted bytes offline, even with no reference voice', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const step = buildQueueSteps(library, context).steps.find(entry => entry.type === 'ai')!;
    const chosen = setQueueTake(library, step.item.id, queueTakeKey(context, step.speech), recording('selected-AI', 12000));
    const result = await prepareQueueAudio(chosen, context);
    expect(await readSamples(result.file)).toEqual([0, 4096, 6000, 4096]);
    expect(result.missing).toEqual([]);
    expect(fetch).not.toHaveBeenCalled();
  });
  test.skipIf(IS_PAGES_BUILD)('inserts a single generated station name between the recordings in each applicable scene', async () => {
    const posts: string[] = [];
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      if (url.endsWith('/status')) return Response.json({ configured: true, status: 'ready' });
      posts.push(JSON.parse(String(init.body)).text);
      return new Response(tone(16384));
    });
    const arriving = { ...context, phase: 'arriving' as const };
    const results = await prepareQueueAudioBatch(library, [context, null, arriving, context], { profiles: { 'zh-CN': profile } });
    expect(await readSamples(results[0].file)).toEqual([0, 4096, 8192, 4096]);
    expect(results.slice(1, 3)).toEqual([{ file: null, missing: [] }, { file: null, missing: [] }]);
    expect(await readSamples(results[3].file)).toEqual([0, 4096, 8192, 4096]);
    expect(posts).toEqual(['世纪大道']);
  });

  test('retains the original recording order without a matching AI voice', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const output = await prepareQueueAudio(library, context);
    expect(await readSamples(output.file)).toEqual([0, 4096, 4096]);
    expect(output.missing).toEqual([expect.stringContaining('中文站名「世纪大道」')]);
    expect(output).not.toHaveProperty('retryable');
    expect(fetch).not.toHaveBeenCalled();
  });

  test('a missing transfer voice skips the unfinished prefix while keeping unrelated recordings', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const transfer = {
      afterPrefix: { chinese: '2号线', english: 'Line 2' },
      full: { chinese: '可换乘2号线。', english: 'You can transfer to Line 2.' },
    };
    const cue = { ...prefix, note: '可换乘' };
    const result = await prepareQueueAudio({ ...library, queue: [cue, suffix] }, { ...context, transfer });
    expect(await readSamples(result.file)).toEqual([4096]);
    expect(result.missing).toEqual([expect.stringMatching(/中文换乘提示.*2号线.*已跳过换乘前缀/)]);
    const onlyCue = await prepareQueueAudio({ ...library, queue: [cue] }, { ...context, transfer });
    expect(onlyCue.file).toBeNull();
    expect(onlyCue.missing).toEqual(result.missing);
    expect(fetch).not.toHaveBeenCalled();
  });

  test('reports an absent station name and retains its prefix without making an empty request', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const output = await prepareQueueAudio(library, { ...context, station: '' }, { profiles: { 'zh-CN': profile } });
    expect(await readSamples(output.file)).toEqual([0, 4096, 4096]);
    expect(output.missing).toEqual(['中文站名（场景未填写对应名称）']);
    expect(output.retryable).toBeUndefined();
    expect(fetch).not.toHaveBeenCalled();
  });

  test('reports an unspecified station name without asking the voice service to read it', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const output = await prepareQueueAudio(library, { ...context, station: '  ' }, { profiles: { 'zh-CN': profile } });
    expect(await readSamples(output.file)).toEqual([0, 4096, 4096]);
    expect(output.missing).toEqual([expect.stringMatching(/^中文站名（.*未填写/u)]);
    expect(output).not.toHaveProperty('retryable');
    expect(fetch).not.toHaveBeenCalled();
  });

  test.skipIf(IS_PAGES_BUILD)('keeps recordings when the local voice service is unavailable', async () => {
    const fetch = vi.fn(async () => Response.json({ configured: false, message: '本地服务未启动' }));
    vi.stubGlobal('fetch', fetch);
    const output = await prepareQueueAudio(library, context, { profiles: { 'zh-CN': { ...profile, id: 'unavailable-test' } } });
    expect(await readSamples(output.file)).toEqual([0, 4096, 4096]);
    expect(output.missing).toEqual([expect.stringContaining('本地服务未启动')]);
    expect(output.retryable).toBe(true);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  test.skipIf(IS_PAGES_BUILD)('reports when synthesis leaves a wrong-side recording without a correct replacement', async () => {
    vi.stubGlobal('fetch', async (url: string) => url.endsWith('/status')
      ? Response.json({ configured: true, status: 'ready' })
      : Response.json({ error: '暂时无法生成' }, { status: 503 }));
    const output = await prepareQueueAudio({ ...library, queue: [{ ...prefix, note: '开左边门' }, suffix] },
      { ...context, doorSide: 'right' }, { profiles: { 'zh-CN': { ...profile, id: 'failed-door-test' } } });
    expect(await readSamples(output.file)).toEqual([4096]);
    expect(output.missing).toEqual([expect.stringMatching(/中文开门提示「开右边门。」.*跳过.*方向不符.*暂时无法生成/u)]);
    expect(output.retryable).toBe(true);
  });

  test.skipIf(IS_PAGES_BUILD)('retains the delay and gain when replacing a wrong-side door recording', async () => {
    const posts: string[] = [];
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      if (url.endsWith('/status')) return Response.json({ configured: true, status: 'ready' });
      posts.push(JSON.parse(String(init.body)).text);
      return new Response(tone(16384));
    });
    const output = await prepareQueueAudio({ ...library, queue: [{ ...prefix, note: '开左边门' }, suffix] },
      { ...context, doorSide: 'right' }, { profiles: { 'zh-CN': profile } });
    expect(await readSamples(output.file)).toEqual([0, 8192, 4096]);
    expect(posts).toEqual(['开右边门。']);
  });

  test.skipIf(IS_PAGES_BUILD)('preserves the legacy system voice replacement for a station mismatch', async () => {
    const requests: { url: string; text: string; language: string }[] = [];
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      requests.push({ url, ...JSON.parse(String(init.body)) });
      return new Response(tone(16384));
    });
    const output = await prepareQueueAudio({ ...library, aiSupplement: { next: false },
      queue: [{ ...prefix, station: '陆家嘴', mismatch: 'speak', fallbackText: '{stationEn}', fallbackLanguage: 'en-US' }, suffix] }, context);
    expect(await readSamples(output.file)).toEqual([0, 8192, 4096]);
    expect(requests).toEqual([{ url: '/api/speech', text: 'Century Avenue', language: 'en-US' }]);
  });

  test.runIf(IS_PAGES_BUILD)('Pages keeps recordings and makes no local requests even with a chosen voice profile', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const output = await prepareQueueAudio(library, context, { profiles: { 'zh-CN': profile } });
    expect(await readSamples(output.file)).toEqual([0, 4096, 4096]);
    expect(output.missing).toEqual([expect.stringContaining('需本地版 AI 语音服务')]);
    expect(output).not.toHaveProperty('retryable');
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('station name before recorded arrival ending', () => {
  const arriving = { ...context, phase: 'arriving' as const };
  const ending = { ...prefix, phase: 'arriving' as const, note: '到了' };
  const clips = { ...library, aiSupplement: { arriving: true }, queue: [ending] };
  test('an adopted arrival take works offline for its station only, and disabling AI preserves raw audio', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const step = buildQueueSteps(clips, arriving).steps.find(entry => entry.type === 'ai')!;
    const chosen = setQueueTake(clips, step.item.id, queueTakeKey(arriving, step.speech), recording('chosen-arrival', 12000));
    const [here, elsewhere] = await prepareQueueAudioBatch(chosen, [arriving, { ...arriving, station: '蓝村路' }]);
    expect(await readSamples(here.file)).toEqual([0, 6000, 4096]);
    expect(elsewhere.file).toBeNull();
    const raw = await prepareQueueAudio({ ...chosen, aiSupplement: { arriving: false } }, arriving);
    expect(await readSamples(raw.file)).toEqual([0, 4096]);
    expect(fetch).not.toHaveBeenCalled();
  });
  test.skipIf(IS_PAGES_BUILD)('a failed station request suppresses its ending only until a successful retry', async () => {
    let attempts = 0;
    vi.stubGlobal('fetch', async (url: string) => {
      if (url.endsWith('/status')) return Response.json({ configured: true, status: 'ready' });
      return ++attempts === 1 ? Response.json({ error: '临时故障' }, { status: 503 }) : new Response(tone(16384));
    });
    const options = { profiles: { 'zh-CN': { ...profile, id: 'arrival-recovery' } } };
    const failed = await prepareQueueAudio(clips, arriving, options);
    expect(failed.file).toBeNull();
    expect(failed.retryable).toBe(true);
    expect(failed.missing).toEqual([expect.stringMatching(/世纪大道.*跳过到站后缀.*临时故障/)]);
    const recovered = await prepareQueueAudio(clips, arriving, options);
    expect(await readSamples(recovered.file)).toEqual([0, 8192, 4096]);
    expect(recovered.missing).toEqual([]);
  });
  test.skipIf(IS_PAGES_BUILD)('the wait is before the name and the same row gain applies to the name and ending', async () => {
    const requested: string[] = [];
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      if (url.endsWith('/status')) return Response.json({ configured: true, status: 'ready' });
      requested.push(JSON.parse(String(init.body)).text);
      return new Response(tone(16384));
    });
    const result = await prepareQueueAudioBatch(clips, [arriving, { ...arriving, station: '蓝村路' }],
      { profiles: { 'zh-CN': { ...profile, id: 'arrival-name' } } });
    expect(requested).toEqual(['世纪大道', '蓝村路']);
    for (const part of result) expect(await readSamples(part.file)).toEqual([0, 8192, 4096]);
  });
  test('missing AI never leaves an isolated 到了, with or without a terminal marker', async () => {
    const available = { ...suffix, phase: 'arriving' as const, note: '提示音' };
    const result = await prepareQueueAudio({ ...clips, queue: [ending, available] }, arriving);
    expect(await readSamples(result.file)).toEqual([4096]);
    expect(result.missing).toEqual([expect.stringMatching(/站名.*已跳过到站后缀/)]);
    const empty = await prepareQueueAudio(clips, arriving);
    expect(empty.file).toBeNull();
    const terminal = await prepareQueueAudio({ ...clips, queue: [{ ...available, note: '终点站' }, ending] }, { ...arriving, isTerminal: true });
    expect(await readSamples(terminal.file)).toEqual([4096]);
  });
});
