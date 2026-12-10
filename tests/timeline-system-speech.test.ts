import { afterEach, expect, test, vi } from 'vitest';
import { DEFAULT_STATE } from '../src/data';
import type { TimelineSegment } from '../src/timeline';
import { prepareSystemTimelineSpeech } from '../src/timeline-system-speech';

const state = { ...DEFAULT_STATE, sound: true, volume: 0.5 };
const segment: TimelineSegment = { id: '1', station: '世纪大道', stationEn: 'Century Avenue', phase: 'next', duration: .1 };
afterEach(() => vi.unstubAllGlobals());

function installSpeech(failure?: 'english-unavailable' | 'english-corrupt' | 'offline') {
  const calls: { language: string; text: string }[] = [];
  vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
    const request = JSON.parse(String(init.body));
    calls.push(request);
    if (failure === 'offline') throw new Error('服务离线');
    if (failure === 'english-unavailable' && request.language === 'en-US') return Response.json({ error: '英语语音包不可用' }, { status: 503 });
    return new Response(Uint8Array.of(request.language === 'zh-CN' ? 1 : 2));
  });
  vi.stubGlobal('AudioContext', class {
    async close() {}
    async decodeAudioData(bytes: ArrayBuffer) {
      const value = new Uint8Array(bytes)[0] / 4;
      if (failure === 'english-corrupt' && value === .5) throw new Error('音频损坏');
      return { numberOfChannels: 1, length: 2400, duration: .1, sampleRate: 24000, getChannelData: () => new Float32Array(2400).fill(value) };
    }
  });
  return calls;
}

test('prepares audible clips in Chinese then English, without duplicate requests or applying gain twice', async () => {
  const calls = installSpeech();
  const { files, missing } = await prepareSystemTimelineSpeech(state, [
    segment, { ...segment, id: '2' }, { ...segment, id: '3', sound: false },
    { ...segment, id: '4', volume: 0 }, { ...segment, id: '5', customMessage: '临时提示' },
  ], new AbortController().signal);
  expect(calls).toEqual([
    { language: 'zh-CN', text: expect.stringContaining('世纪大道') },
    { language: 'en-US', text: expect.stringContaining('Century Avenue') },
    { language: 'zh-CN', text: '临时提示' },
  ]);
  expect(missing).toEqual([]);
  expect(files[1]).toBe(files[0]);
  expect(files.slice(2, 4)).toEqual([null, null]);
  const pcm = new Int16Array(await files[0]!.arrayBuffer(), 44);
  expect([pcm.length, pcm[0], pcm[2400]]).toEqual([4800, 8192, 16384]);
});

test('retains the successful language and reports the failed voice', async () => {
  installSpeech('english-unavailable');
  const { files, missing } = await prepareSystemTimelineSpeech(state, [segment], new AbortController().signal);
  expect(files[0]?.size).toBe(44 + 4800);
  expect(missing).toEqual([expect.stringMatching(/第 1 段.*英文.*英语语音包不可用/)]);
});

test('an undecodable response skips only that language without requesting either recording twice', async () => {
  const calls = installSpeech('english-corrupt');
  const { files, missing } = await prepareSystemTimelineSpeech(state, [segment], new AbortController().signal);
  expect(calls).toHaveLength(2);
  expect(files[0]?.size).toBe(44 + 4800);
  expect(missing).toEqual([expect.stringMatching(/英文.*音频损坏/)]);
});

test('keeps silent segment positions when both languages fail', async () => {
  const calls = installSpeech('offline');
  const { files, missing } = await prepareSystemTimelineSpeech(state, [segment, { ...segment, id: '2' }], new AbortController().signal);
  expect(calls).toHaveLength(2);
  expect(files).toEqual([null, null]);
  expect(missing).toHaveLength(4);
  expect(missing[3]).toMatch(/第 2 段.*英文.*服务离线/);
});

test('cancelling a system voice job stops the request and subsequent languages', async () => {
  const controller = new AbortController();
  const fetch = vi.fn(() => new Promise(() => {}));
  vi.stubGlobal('fetch', fetch);
  const job = prepareSystemTimelineSpeech(state, [segment], controller.signal);
  controller.abort();
  await expect(job).rejects.toMatchObject({ name: 'AbortError' });
  expect(fetch).toHaveBeenCalledTimes(1);
});
