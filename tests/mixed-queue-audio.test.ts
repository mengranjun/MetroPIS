import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { AudioAsset, AudioLibraryState, AudioQueueContext, AudioQueueItem } from '../src/audio-library';
import { IS_PAGES_BUILD } from '../src/deployment';
import { DEFAULT_STATE } from '../src/data';
import { prepareQueueAudio, prepareQueueAudioBatch } from '../src/mixed-queue-audio';
import * as stationClips from '../src/pronunciation-clips';
import { getSceneAudioContext } from '../src/timeline-audio';
import { generatePronunciationSample, prepareClonedScene, readWavSeconds } from '../src/voice-clone';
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
  view.setUint32(4, data.length - 8, true);
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, 24000, true);
  view.setUint32(28, 48000, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  view.setUint32(40, 480, true);
  new Int16Array(data.buffer, 44).fill(sample);
  return data;
}

// One value per 10 ms block. Keep a small noise floor like the local model's WAV output.
function paddedTone(sample: number, before: number, after: number) {
  const bytes = new Uint8Array(44 + (before + 1 + after) * 480);
  bytes.set(tone(sample).subarray(0, 44));
  new DataView(bytes.buffer).setUint32(4, bytes.length - 8, true);
  new DataView(bytes.buffer).setUint32(40, bytes.length - 44, true);
  const pcm = new Int16Array(bytes.buffer, 44);
  pcm.fill(2);
  pcm.fill(sample, before * 240, (before + 1) * 240);
  return bytes;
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

describe.skipIf(IS_PAGES_BUILD)('中文站名收尾', () => {
  const generate = (text: string) => generatePronunciationSample(text, profile, new AbortController().signal);

  test('高宝路取句间停顿前的一遍，保留微弱尾音，不带入下一遍', async () => {
    const twice = paddedTone(2, 0, 169);
    const pcm = new Int16Array(twice.buffer, 44);
    pcm.fill(3000, 5 * 240, 42 * 240);
    pcm.fill(1800, 50 * 240, 65 * 240);
    pcm.fill(85, 65 * 240, 71 * 240);
    pcm.fill(5000, 100 * 240, 159 * 240);
    const request = vi.fn(async (_url: string, _init: RequestInit) => new Response(twice));
    vi.stubGlobal('fetch', request);
    const file = await generate('高宝路');
    expect(request).toHaveBeenCalledOnce();
    expect(JSON.parse(String(request.mock.calls[0][1].body)).text).toBe('高宝路。高宝路。');
    const samples = await readSamples(file);
    expect(samples.slice(0, 71)).toEqual(Array.from({length: 71}, (_, i) => pcm[i * 240]));
    expect(samples.slice(71).every(value => value < 10)).toBe(true);
    expect(await readWavSeconds(file)).toBeCloseTo(.83);
  });

  test('高宝路没有可靠停顿时改为单读，保留重试录音的全部采样并补足尾部静音', async () => {
    const clipped = paddedTone(5000, 0, 0);
    const complete = paddedTone(2000, 0, 3);
    const calls: string[] = [];
    vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
      calls.push(JSON.parse(String(init.body)).text);
      return new Response(calls.length === 1 ? clipped : complete);
    });
    const file = await generate('高宝路');
    expect(calls).toEqual(['高宝路。高宝路。', '高宝路。']);
    const bytes = new Uint8Array(await file.arrayBuffer());
    expect(bytes.subarray(44, complete.length)).toEqual(complete.subarray(44));
    expect(bytes.subarray(complete.length).every(value => value === 0)).toBe(true);
    expect(new DataView(bytes.buffer).getUint32(4, true)).toBe(bytes.length - 8);
    expect(await readWavSeconds(file)).toBeCloseTo(.19);
  });

  test('有句号且自然停顿足够时不重复添加标点和静音', async () => {
    const complete = paddedTone(4000, 0, 25);
    const request = vi.fn(async (_url: string, _init: RequestInit) => new Response(complete));
    vi.stubGlobal('fetch', request);
    const file = await generate('世纪大道。');
    expect(request).toHaveBeenCalledOnce();
    expect(JSON.parse(String(request.mock.calls[0][1].body)).text).toBe('世纪大道。');
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(complete);
  });

  test('连续两次截断时停止重试并提示，不把截断的录音作为正常结果', async () => {
    const request = vi.fn(async () => new Response(tone(5000)));
    vi.stubGlobal('fetch', request);
    await expect(generate('高宝路')).rejects.toThrow('尾音');
    expect(request).toHaveBeenCalledTimes(2);
  });
});

describe.skipIf(IS_PAGES_BUILD)('Road pronunciation across audio paths', () => {
  const english = { ...profile, id: 'road-test', language: 'en-US' as const, transcript: 'English reference.' };
  const profiles = { 'en-US': english };
  const scene = (splitRoad: boolean) => ({ ...DEFAULT_STATE, transferMode: 'off' as const,
    aiSpeechTemplates: { [DEFAULT_STATE.presetId]: { nextEn: 'Next station, {stationEn}.' } },
    pronunciations: [{ line: '6', station: '世纪大道', readings: { 'en-US': { text: '申ROAD', splitRoad } } }],
  });
  function voiceService() {
    const calls: [string, string, string][] = [];
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      if (url.endsWith('/status')) return Response.json({ configured: true, status: 'ready' });
      const { text, language, referenceText } = JSON.parse(String(init.body));
      calls.push([text, language, referenceText]);
      return new Response(tone(calls.length * 1000));
    });
    return calls;
  }

  test('fresh samples and automatic announcements join consecutive PCM with one speaker and language per part', async () => {
    const calls = voiceService();
    const signal = new AbortController().signal;
    const take = await generatePronunciationSample('申ROAD', english, signal, true);
    expect(await readSamples(take)).toEqual([1000, 2000]);
    const plain = await generatePronunciationSample('申ROAD', english, signal);
    expect(await readSamples(plain)).toEqual([3000]);
    const rendered = await prepareClonedScene(scene(true), profiles, signal);
    expect(await readSamples(rendered!.file)).toEqual([4000, 5000, 6000]);
    expect((await prepareClonedScene(scene(true), profiles, signal))!.file).toBe(rendered!.file);
    expect(calls).toEqual([
      ['申', 'zh-CN', english.transcript], ['Road', 'en-US', english.transcript],
      ['申ROAD', 'en-US', english.transcript], ['Next station,', 'en-US', english.transcript],
      ['申', 'zh-CN', english.transcript], ['Road', 'en-US', english.transcript],
    ]);
  });

  test('only excess silence inside a split station is shortened across takes, announcements and mixed queues', async () => {
    const speaker = { ...english, id: 'road-padding' };
    const selected = { 'en-US': speaker };
    const signal = new AbortController().signal;
    const silence = (blocks: number) => Array(blocks).fill(2);
    const name = paddedTone(500, 10, 12);
    const road = paddedTone(1000, 65, 11);
    // Include a very quiet onset 30 ms before the voiced sound.
    new Int16Array(road.buffer, 44).fill(16, 62 * 240, 63 * 240);
    const expected = [...silence(10), 500, ...silence(5), 16, 2, 2, 1000, ...silence(11)];
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      if (url.endsWith('/status')) return Response.json({ configured: true, status: 'ready' });
      const { text } = JSON.parse(String(init.body));
      return new Response(text === '申' ? name : text === 'Road' ? road : paddedTone(1500, 0, 12));
    });
    const sample = await generatePronunciationSample('申 Road', speaker, signal, true);
    expect(await readSamples(sample)).toEqual(expected);
    const rendered = await prepareClonedScene(scene(true), selected, signal);
    expect(await readSamples(rendered!.file)).toEqual([1500, ...silence(12), ...expected]);
    const audio = { ...library, queue: [{ ...prefix, note: 'Next station', delayBefore: 0, volume: 1 }] };
    const context = { ...getSceneAudioContext(scene(true)), doorSide: undefined, isTerminal: true };
    const mixed = await prepareQueueAudio(audio, context, { profiles: selected });
    expect(await readSamples(mixed.file)).toEqual([8192, 1500, ...silence(12), ...expected]);
  });

  test('short and entirely quiet Road edges remain untouched', async () => {
    const clips = [paddedTone(500, 0, 5), paddedTone(1000, 6, 0), paddedTone(2, 10, 10), tone(500)];
    vi.stubGlobal('fetch', async () => new Response(clips.shift()));
    const signal = new AbortController().signal;
    const sample = await generatePronunciationSample('申 Road', english, signal, true);
    expect(await readSamples(sample)).toEqual([500, ...Array(11).fill(2), 1000]);
    const quiet = await generatePronunciationSample('申 Road', english, signal, true);
    expect(await readSamples(quiet)).toEqual([...Array(21).fill(2), 500]);
  });

  test('a queue keeps its English terminal prefix separate and caches split and unsplit names independently', async () => {
    const calls = voiceService();
    const audio = { ...library, queue: [{ ...prefix, note: 'Next station' }, suffix] };
    const contextFor = (split: boolean) => ({ ...getSceneAudioContext(scene(split)), doorSide: undefined, isTerminal: true });
    const one = contextFor(false), split = contextFor(true);
    const plainStep = buildQueueSteps(audio, one).steps.find(step => step.type === 'ai')!;
    const withTake = setQueueTake(audio, prefix.id, queueTakeKey(one, plainStep.speech), recording('whole-name', 12500));
    expect(buildQueueSteps(withTake, split).steps.find(step => step.type === 'ai')!.take).toBeUndefined();
    const results = await prepareQueueAudioBatch(audio, [one, split, split], { profiles });
    expect(await readSamples(results[0].file)).toEqual([0, 4096, 500, 4096]);
    for (const result of results.slice(1)) {
      expect(result.missing).toEqual([]);
      expect(await readSamples(result.file)).toEqual([0, 4096, 1000, 1500, 2000, 4096]);
    }
    expect(calls.map(([text, language]) => [text, language])).toEqual([
      ['the terminal station, 申ROAD', 'en-US'], ['the terminal station,', 'en-US'], ['申', 'zh-CN'], ['Road', 'en-US'],
    ]);
  });

  test('cancelling the name prevents the separate Road request', async () => {
    const controller = new AbortController();
    const fetch = vi.fn(async () => { controller.abort(); return new Response(tone(1000)); });
    vi.stubGlobal('fetch', fetch);
    await expect(generatePronunciationSample('申 Road', english, controller.signal, true)).rejects.toMatchObject({ name: 'AbortError' });
    expect(fetch).toHaveBeenCalledOnce();
  });

  test('a missing adopted clip uses split synthesis only until its original recording is restored', async () => {
    const calls = voiceService();
    const signal = new AbortController().signal;
    const state = { ...scene(true), aiSpeechTemplates: { [DEFAULT_STATE.presetId]: { nextEn: '{stationEn}' } },
      pronunciations: [{ line: '6', station: '世纪大道', readings: {
        'en-US': { text: '申 Road', splitRoad: true, clipId: crypto.randomUUID() },
      } }] };
    const recording = new File([tone(7000)], 'saved.wav');
    const load = vi.spyOn(stationClips, 'loadPronunciationClip').mockResolvedValueOnce(undefined).mockResolvedValue(recording);
    try {
      const fallback = await prepareClonedScene(state, profiles, signal);
      expect(await readSamples(fallback!.file)).toEqual([1000, 2000]);
      expect((await prepareClonedScene(state, profiles, signal))!.file).toBe(recording);
      expect(calls.map(([text]) => text)).toEqual(['申', 'Road']);
    } finally {
      load.mockRestore();
    }
  });
});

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
