/** 校验浏览器录制、音源、上传、失败清理和取消的生命周期。 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { StudioState } from '../src/model';
import { DEFAULT_STATE } from '../src/data';
import { IS_PAGES_BUILD } from '../src/deployment';

const render = vi.hoisted(() => vi.fn());
const loadVideo = vi.hoisted(() => vi.fn());
const visualDuration = vi.hoisted(() => vi.fn(() => 0));
vi.mock('../src/renderer', () => ({
  renderScreen: render, getScreenSize: () => ({ width: 640, height: 360 }),
  getAdaptiveVisualDuration: visualDuration,
}));
vi.mock('../src/video', () => ({ createVideoSource: loadVideo }));
import { estimateExportDuration, exportVideo } from '../src/export';

const state: StudioState = { ...DEFAULT_STATE, presetId: '06C02', duration: 0.01, sound: false, volume: 0.5, loop: false };
const healthChecks = IS_PAGES_BUILD ? 0 : 1;
let canvas: any;
let track: any;
let fetchMock: ReturnType<typeof vi.fn>;
let recorder: FakeRecorder | undefined;
let documentEvents: EventTarget;
let video: any;
let disposeVideo: ReturnType<typeof vi.fn>;

class FakeRecorder extends EventTarget {
  static isTypeSupported(type: string) { return type.startsWith('video/webm'); }
  state = 'inactive';
  mimeType = 'video/webm';
  constructor(_stream: unknown, _options?: unknown) { super(); recorder = this; }
  start = vi.fn(() => { this.state = 'recording'; });
  stop() {
    if (this.state === 'inactive') return;
    this.state = 'inactive';
    const data = Object.assign(new Event('dataavailable'), { data: new Blob(['recorded'], { type: this.mimeType }) });
    this.dispatchEvent(data);
    this.dispatchEvent(new Event('stop'));
  }
}

beforeEach(() => {
  vi.useFakeTimers();
  render.mockClear();
  visualDuration.mockReset().mockReturnValue(0);
  video = { currentTime: 5, play: vi.fn(() => Promise.resolve()), captureStream: vi.fn() };
  disposeVideo = vi.fn();
  loadVideo.mockReset().mockResolvedValue({ element: video, dispose: disposeVideo });
  recorder = undefined;
  track = { stop: vi.fn() };
  canvas = {
    width: 0, height: 0, style: {}, setAttribute: vi.fn(), remove: vi.fn(),
    captureStream: vi.fn(() => ({ getTracks: () => [track], addTrack: vi.fn() })),
  };
  documentEvents = new EventTarget();
  vi.stubGlobal('document', {
    hidden: false, createElement: vi.fn(() => canvas), body: { appendChild: vi.fn() },
    addEventListener: documentEvents.addEventListener.bind(documentEvents),
    removeEventListener: documentEvents.removeEventListener.bind(documentEvents),
  });
  vi.stubGlobal('MediaRecorder', FakeRecorder);
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => setTimeout(() => callback(performance.now()), 16));
  vi.stubGlobal('cancelAnimationFrame', (id: ReturnType<typeof setTimeout>) => clearTimeout(id));
  fetchMock = vi.fn()
    .mockResolvedValueOnce(new Response(JSON.stringify({ ok: true, ffmpeg: true }), { headers: { 'Content-Type': 'application/json' } }))
    .mockResolvedValueOnce(new Response(new Blob(['mp4'], { type: 'video/mp4' }), { headers: { 'Content-Type': 'video/mp4' } }));
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('browser export lifecycle', () => {
  it('follows the complete AI take, including very short clips, and does not wait for the display', () => {
    visualDuration.mockReturnValue(82);
    const settings = { durationMode:'ai' as const, fps:25, bitrateMbps:4 };
    const duration = (s: number) => estimateExportDuration({ ...state, duration:45 }, 'gangway', settings, s);
    expect(duration(0)).toBe(0);
    expect(duration(Infinity)).toBe(0);
    expect(duration(.12)).toBe(.12);
    expect(duration(2.401)).toBe(2.44);
    expect(duration(126.8)).toBe(126.8);
    expect(visualDuration).not.toHaveBeenCalled();
  });

  it('does not silently fall back to manual seconds when the generated clip is missing', async () => {
    await expect(exportVideo({ state, scope:'gangway', settings:{durationMode:'ai', fps:25, bitrateMbps:4},
      onProgress() {} })).rejects.toThrow(/AI 报站音频/);
    expect(canvas.captureStream).not.toHaveBeenCalled();
  });

  it('retains AI timing even when the paired video has no audio stream', async () => {
    visualDuration.mockReturnValue(.4);
    const exporting = exportVideo({
      state:{ ...state, sound:true }, scope:'gangway', aiAudioSeconds:1.12,
      settings:{durationMode:'adaptive', fps:25, bitrateMbps:4}, onProgress() {},
    });
    await vi.advanceTimersByTimeAsync(1200);
    await exporting;
    expect(render.mock.calls.at(-1)![2]).toBe(1.12);
    expect(canvas.captureStream.mock.results[0].value.addTrack).not.toHaveBeenCalled();
  });
  it('honors an already cancelled signal before contacting the server', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(exportVideo({ state, scope: 'all', signal: controller.signal, onProgress() {} })).rejects.toMatchObject({ name: 'AbortError' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('requires FFmpeg only for the local MP4 export', async () => {
    fetchMock.mockReset().mockResolvedValue(new Response(JSON.stringify({ ok: true, ffmpeg: false })));
    const exporting = exportVideo({ state, scope: 'all', onProgress() {} });
    if (IS_PAGES_BUILD) {
      await vi.advanceTimersByTimeAsync(3100);
      expect((await exporting).type).toBe('video/webm');
      expect(fetchMock).not.toHaveBeenCalled();
    } else {
      await expect(exporting).rejects.toThrow(/FFmpeg/);
      expect(canvas.captureStream).not.toHaveBeenCalled();
    }
  });

  it('records at least three seconds and returns the video in the selected build format', async () => {
    const progress = vi.fn();
    const exporting = exportVideo({ state, scope: 'tv', onProgress: progress });
    await vi.advanceTimersByTimeAsync(3100);
    const result = await exporting;
    expect(result.type).toBe(IS_PAGES_BUILD ? 'video/webm' : 'video/mp4');
    expect(render.mock.calls[0][2]).toBe(0);
    expect(render.mock.calls.some((call) => call[2] >= 3)).toBe(true);
    if (IS_PAGES_BUILD) {
      expect(fetchMock).not.toHaveBeenCalled();
      expect(await result.text()).toBe('recorded');
    } else {
      expect(fetchMock.mock.calls[1][0]).toBe('/api/export');
      expect(fetchMock.mock.calls[1][1].body).toBeInstanceOf(Blob);
    }
    expect(track.stop).toHaveBeenCalledOnce();
    expect(canvas.remove).toHaveBeenCalledOnce();
    expect(progress).toHaveBeenLastCalledWith(1, expect.any(String));
    expect(loadVideo).toHaveBeenCalledOnce();
    expect(video.currentTime).toBe(0);
    expect(video.play).toHaveBeenCalledOnce();
    expect(render.mock.calls.every((call) => call[4]?.video === video)).toBe(true);
    expect(disposeVideo).toHaveBeenCalledOnce();
    expect(video.captureStream).not.toHaveBeenCalled();
  });

  it('records one pass at the selected frame rate and sends the bitrate and rounded duration to FFmpeg', async () => {
    visualDuration.mockReturnValue(1.11);
    const exporting = exportVideo({
      state: {...state, duration:30, loop:true}, scope:'gangway',
      settings:{durationMode:'adaptive', fps:60, bitrateMbps:24}, onProgress() {},
    });
    await vi.advanceTimersByTimeAsync(1200);
    await exporting;
    expect(canvas.captureStream).toHaveBeenCalledWith(60);
    expect(render.mock.calls.every(call => call[4]?.singlePass === true)).toBe(true);
    if (IS_PAGES_BUILD) expect(fetchMock).not.toHaveBeenCalled();
    else expect(fetchMock.mock.calls[1][0]).toBe('/api/export?fps=60&bitrate=24000000&duration=1.116667');
  });

  it.each(['overdoor', 'gangway'] as const)('does not load any video for the %s screen', async (scope) => {
    const exporting = exportVideo({ state, scope, videoFile: new File(['video'], 'clip.mp4'), onProgress() {} });
    await vi.advanceTimersByTimeAsync(3100);
    await exporting;
    expect(loadVideo).not.toHaveBeenCalled();
    expect(disposeVideo).not.toHaveBeenCalled();
    expect(render.mock.calls.every((call) => !call[4]?.video)).toBe(true);
  });

  it.each(['tv', 'all'] as const)('includes the shared default TV video for 14A01 %s exports', async (scope) => {
    const exporting = exportVideo({ state: { ...state, presetId: '14A01' }, scope, onProgress() {} });
    await vi.advanceTimersByTimeAsync(3100);
    await exporting;
    expect(loadVideo).toHaveBeenCalledExactlyOnceWith(undefined,undefined);
    expect(render.mock.calls.every((call) => call[4]?.video === video)).toBe(true);
  });

  it.each(['tv', 'all'] as const)('uses an explicitly imported video for 14A01 %s exports', async (scope) => {
    const file = new File(['video'], 'selected.mp4', { type: 'video/mp4' });
    const exporting = exportVideo({ state: { ...state, presetId: '14A01' }, scope, videoFile: file, onProgress() {} });
    await vi.advanceTimersByTimeAsync(3100);
    await exporting;
    expect(loadVideo).toHaveBeenCalledExactlyOnceWith(file, undefined);
    expect(render.mock.calls.every((call) => call[4]?.video === video)).toBe(true);
    expect(disposeVideo).toHaveBeenCalledOnce();
  });

  it('passes an imported clip to the full-screen export without its audio stream', async () => {
    const file = new File(['video'], 'clip-with-audio.mp4', { type: 'video/mp4' });
    const controller = new AbortController();
    const exporting = exportVideo({ state: { ...state, sound: true }, scope: 'all', videoFile: file, signal: controller.signal, onProgress() {} });
    await vi.advanceTimersByTimeAsync(3100);
    await exporting;
    expect(loadVideo).toHaveBeenCalledExactlyOnceWith(file, controller.signal);
    expect(video.captureStream).not.toHaveBeenCalled();
    expect(disposeVideo).toHaveBeenCalledOnce();
  });

  it('reports video loading failures before starting a recording', async () => {
    loadVideo.mockRejectedValueOnce(new Error('视频无法读取'));
    await expect(exportVideo({ state, scope: 'tv', onProgress() {} })).rejects.toThrow(/视频/);
    expect(canvas.captureStream).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(healthChecks);
  });

  it('releases the loaded video when silent playback cannot start', async () => {
    video.play.mockRejectedValueOnce(new Error('playback blocked'));
    await expect(exportVideo({ state, scope: 'tv', onProgress() {} })).rejects.toThrow(/视频/);
    expect(disposeVideo).toHaveBeenCalledOnce();
    expect(track.stop).toHaveBeenCalledOnce();
    expect(canvas.remove).toHaveBeenCalledOnce();
    expect(fetchMock).toHaveBeenCalledTimes(healthChecks);
  });

  it('stops tracks and removes the canvas when cancelled during recording', async () => {
    const controller = new AbortController();
    const exporting = exportVideo({ state, scope: 'all', signal: controller.signal, onProgress() {} });
    const rejected = expect(exporting).rejects.toMatchObject({ name: 'AbortError' });
    await vi.advanceTimersByTimeAsync(100);
    controller.abort();
    await rejected;
    expect(recorder?.state).toBe('inactive');
    expect(track.stop).toHaveBeenCalledOnce();
    expect(canvas.remove).toHaveBeenCalledOnce();
    expect(fetchMock).toHaveBeenCalledTimes(healthChecks);
    expect(disposeVideo).toHaveBeenCalledOnce();
  });

  it('cleans up and reports when MediaRecorder fails', async () => {
    const exporting = exportVideo({ state, scope: 'all', onProgress() {} });
    const rejected = expect(exporting).rejects.toThrow(/录制/);
    await vi.advanceTimersByTimeAsync(100);
    recorder?.dispatchEvent(new Event('error'));
    await rejected;
    expect(track.stop).toHaveBeenCalledOnce();
    expect(canvas.remove).toHaveBeenCalledOnce();
    expect(fetchMock).toHaveBeenCalledTimes(healthChecks);
    expect(disposeVideo).toHaveBeenCalledOnce();
  });

  it('cancels a backgrounded recording instead of exporting frozen frames', async () => {
    const exporting = exportVideo({ state, scope: 'all', onProgress() {} });
    const rejected = expect(exporting).rejects.toThrow(/前台/);
    await vi.advanceTimersByTimeAsync(100);
    document.hidden = true;
    documentEvents.dispatchEvent(new Event('visibilitychange'));
    await rejected;
    expect(track.stop).toHaveBeenCalledOnce();
    expect(canvas.remove).toHaveBeenCalledOnce();
    expect(fetchMock).toHaveBeenCalledTimes(healthChecks);
  });

  it('does not start recording when the page becomes hidden while video is loading', async () => {
    loadVideo.mockImplementationOnce(async () => {
      await Promise.resolve();
      document.hidden = true;
      documentEvents.dispatchEvent(new Event('visibilitychange'));
      return { element: video, dispose: disposeVideo };
    });
    const exporting = exportVideo({ state, scope: 'tv', onProgress() {} });
    const rejected = expect(exporting).rejects.toThrow(/前台/);
    await vi.advanceTimersByTimeAsync(3100);
    await rejected;
    expect(recorder?.start).not.toHaveBeenCalled();
    expect(track.stop).toHaveBeenCalledOnce();
    expect(canvas.remove).toHaveBeenCalledOnce();
    expect(disposeVideo).toHaveBeenCalledOnce();
    expect(fetchMock).toHaveBeenCalledTimes(healthChecks);
  });

  it('caps long recordings at 120 seconds', async () => {
    const progress = vi.fn();
    const exporting = exportVideo({ state: { ...state, duration: 1000 }, scope: 'all', onProgress: progress });
    await vi.advanceTimersByTimeAsync(120100);
    await exporting;
    expect(Math.max(...render.mock.calls.map((call) => call[2]))).toBe(120);
    expect(progress.mock.calls.every((call) => call[0] >= 0 && call[0] <= 1)).toBe(true);
  });

  it.each([
    { loopAudio: undefined, expectedLoop: true },
    { loopAudio: false, expectedLoop: false },
  ])('mixes audio at the chosen volume and honors loopAudio=$loopAudio', async ({ loopAudio, expectedLoop }) => {
    const audioTrack = { stop: vi.fn() };
    const tracks = [track];
    const addTrack = vi.fn((added) => tracks.push(added));
    canvas.captureStream.mockReturnValue({ getTracks: () => tracks, addTrack });
    const destination = { stream: { getAudioTracks: () => [audioTrack], getTracks: () => [audioTrack] }, disconnect: vi.fn() };
    const gain = { gain: { value: 1 }, connect: vi.fn(), disconnect: vi.fn() };
    const source = { buffer: null, loop: false, connect: vi.fn(), disconnect: vi.fn(), start: vi.fn(), stop: vi.fn() };
    const speakers = {};
    let context: any;
    vi.stubGlobal('AudioContext', class {
      state = 'running';
      destination = speakers;
      constructor() { context = this; }
      decodeAudioData() { return Promise.resolve({}); }
      createMediaStreamDestination() { return destination; }
      createGain() { return gain; }
      createBufferSource() { return source; }
      resume() { return Promise.resolve(); }
      close = vi.fn(() => { this.state = 'closed'; return Promise.resolve(); });
    });
    const imported = new File(['audio'], 'recording.wav', { type: 'audio/wav' });
    const exporting = exportVideo({
      state: { ...state, sound: true, volume: 0.3, loop: true }, scope: 'all',
      audioFile: imported, loopAudio, onProgress() {},
    });
    await vi.advanceTimersByTimeAsync(3100);
    await exporting;
    expect(source.loop).toBe(expectedLoop);
    expect(gain.gain.value).toBe(0.3);
    expect(source.connect).toHaveBeenCalledWith(gain);
    expect(gain.connect).toHaveBeenCalledWith(destination);
    expect(gain.connect).not.toHaveBeenCalledWith(speakers);
    expect(addTrack).toHaveBeenCalledWith(audioTrack);
    expect(source.stop).toHaveBeenCalledOnce();
    expect(audioTrack.stop).toHaveBeenCalledOnce();
    expect(context.close).toHaveBeenCalledOnce();
  });

  it('cancels decoding before creating a capture stream and closes the audio context', async () => {
    let context: any;
    vi.stubGlobal('AudioContext', class {
      state = 'running';
      constructor() { context = this; }
      decodeAudioData() { return new Promise(() => {}); }
      close = vi.fn(() => { this.state = 'closed'; return Promise.resolve(); });
    });
    const controller = new AbortController();
    const exporting = exportVideo({
      state: { ...state, sound: true }, scope: 'all', audioFile: new File(['audio'], 'audio.wav'),
      signal: controller.signal, onProgress() {},
    });
    const rejected = expect(exporting).rejects.toMatchObject({ name: 'AbortError' });
    await vi.advanceTimersByTimeAsync(10);
    controller.abort();
    await rejected;
    expect(context.close).toHaveBeenCalledOnce();
    expect(canvas.captureStream).not.toHaveBeenCalled();
    expect(canvas.remove).toHaveBeenCalledOnce();
    expect(disposeVideo).toHaveBeenCalledOnce();
    expect(fetchMock).toHaveBeenCalledTimes(healthChecks);
  });
});
