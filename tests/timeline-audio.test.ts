import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_STATE } from '../src/data';
import { getSceneAudioContext, prepareTimelineAudio, prepareTimelinePlayback } from '../src/timeline-audio';
import type { TimelineSegment } from '../src/timeline';

const state = { ...DEFAULT_STATE, sound: true, loop: true, volume: 1 };
const segment: TimelineSegment = { id: '1', station: '世纪大道', stationEn: 'Century Avenue', phase: 'next', duration: 0.1 };
const audioFile = new File(['stereo'], '车站.wav');
const source = { audioFile, library: null };
afterEach(() => vi.unstubAllGlobals());

// Substitute only Web Audio's browser decoder. Queue selection and both WAV writers run normally.
class Decoder {
  async close() {}
  async decodeAudioData(bytes: ArrayBuffer) {
    const wav = new Uint8Array(bytes)[0] === 82;
    const channels = wav
      ? [Float32Array.from(new Int16Array(bytes, 44), sample => sample / 32768)]
      : [new Float32Array(3600).fill(.5), new Float32Array(3600).fill(-.25)];
    const length = channels[0].length;
    return { numberOfChannels: channels.length, length, duration: length / 24000, sampleRate: 24000,
      getChannelData: (channel: number) => channels[channel] };
  }
}

describe('timeline audio', () => {
  it('preserves stereo, applies segment volume and trims or pads each clip without looping it', async () => {
    vi.stubGlobal('AudioContext', Decoder);
    const file = await prepareTimelineAudio(state, [
      { ...segment, volume: 0.5 }, { ...segment, id: '2', sound: false }, { ...segment, id: '3', duration: 0.2 },
    ], source);
    const bytes = await file!.arrayBuffer();
    const header = new DataView(bytes);
    expect(header.getUint16(22, true)).toBe(2);
    expect(header.getUint32(24, true)).toBe(24000);
    expect(header.getUint32(40, true)).toBe(9600 * 4);
    const pcm = new Int16Array(bytes, 44);
    const frame = (i: number) => [...pcm.slice(2 * i, 2 * i + 2)];
    expect(frame(2399)).toEqual([8192, -4096]);
    expect(frame(2400)).toEqual([0, 0]);
    expect(frame(4800)).toEqual([16384, -8192]);
    expect(frame(8400)).toEqual([0, 0]);
    expect(pcm.length).toBe(19200);
  });

  it('mixes a delayed queue item only at the matching station and phase', async () => {
    vi.stubGlobal('AudioContext', Decoder);
    const segments = [segment, { ...segment, id: '2', phase: 'arriving' as const },
      { ...segment, id: '3', phase: 'arriving' as const, station: '源深体育中心' }];
    const file = await prepareTimelineAudio(state, segments, { audioFile: null, library: {
      assets: [{ id: 'a', name: audioFile.name, blob: audioFile, importedAt: 0, lastModified: 0,
        metadata: { line: '', preset: '', language: '', recordedAt: '', note: '' } }],
      queue: [{ id: 'q', assetId: 'a', phase: 'arriving', station: '世纪大道', delayBefore: .05, enabled: true, volume: 1 }],
    } });
    const pcm = new Int16Array(await file!.arrayBuffer(), 44);
    expect(pcm.slice(0, 3600 * 2).every(n => n === 0)).toBe(true);
    expect([...pcm.slice(3600 * 2, 3600 * 2 + 2)]).toEqual([4096, 4096]);
    expect(pcm.slice(4800 * 2).every(n => n === 0)).toBe(true);
  });

  it('uses both station names in the fallback speech context', () => {
    const result = getSceneAudioContext(state);
    expect(result.station).toBe('世纪大道');
    expect(result.stationEn).toBe('Century Avenue');
    expect(result.messageZh).toContain('世纪大道');
    expect(result.messageEn).toContain('Century Avenue');
  });

  it('skips decoding for silent or missing sources', async () => {
    await expect(prepareTimelineAudio(state, [{ ...segment, sound: false }], source)).resolves.toBeNull();
    await expect(prepareTimelineAudio(state, [segment], { audioFile: null, library: null })).resolves.toBeNull();
  });

  it('packs the whole first sample through the end of each clip, followed by silent cooling', async () => {
    vi.stubGlobal('AudioContext', Decoder);
    const output = await prepareTimelinePlayback(state, [segment, { ...segment, id: '2' }], source,
      { visualSeconds: [.1, .2], cooldown: .05 });
    expect(output.schedule.segments.map(scene => scene.duration)).toEqual([.2, .25]);
    expect(output.schedule.contentSeconds).toEqual([.15, .2]);
    const pcm = new Int16Array(await output.file!.arrayBuffer(), 44);
    const left = (at: number) => pcm[Math.round(at * 24000) * 2];
    expect(left(0)).toBe(16384);
    expect(left(.149)).toBe(16384);
    expect(left(.15)).toBe(0);
    expect(left(.199)).toBe(0);
    expect(left(.2)).toBe(16384);
    expect(left(.36)).toBe(0);
    expect(pcm.length / 2 / 24000).toBe(.45);
  });

  it('validates the total including LED time and cooldown before decoding', async () => {
    const decode = vi.fn();
    vi.stubGlobal('AudioContext', class { decodeAudioData = decode; });
    await expect(prepareTimelinePlayback(state, [segment], source, { visualSeconds: [1200], cooldown: 1 }))
      .rejects.toThrow('连续报站超过 20 分钟');
    expect(decode).not.toHaveBeenCalled();
  });

  it('cancels an outstanding decode without waiting for it to resolve', async () => {
    const controller = new AbortController();
    vi.stubGlobal('AudioContext', class extends Decoder {
      async decodeAudioData(): Promise<never> { queueMicrotask(() => controller.abort()); return new Promise(() => {}); }
    });
    await expect(prepareTimelineAudio(state, [segment], source, controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
  });
});
