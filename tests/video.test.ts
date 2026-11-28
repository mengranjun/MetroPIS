/** 校验电视视频的加载、静音回放、取消和释放过程。 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createVideoSource, PLACEHOLDER_VIDEO_URL } from '../src/video';

class FakeVideo extends EventTarget {
  src = '';
  readyState = 0;
  videoWidth = 0;
  videoHeight = 0;
  muted = false;
  defaultMuted = false;
  volume = 1;
  playsInline = false;
  loop = false;
  preload = '';
  pause = vi.fn();
  load = vi.fn();
  remove = vi.fn();
  removeAttribute = vi.fn((attribute: string) => { if (attribute === 'src') this.src = ''; });
  ready() {
    this.readyState = 3;
    this.videoWidth = 640;
    this.videoHeight = 360;
    this.dispatchEvent(new Event('canplay'));
  }
}

let video: FakeVideo;
let objectUrl: ReturnType<typeof vi.fn>;
let revokeUrl: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.useFakeTimers();
  video = new FakeVideo();
  vi.stubGlobal('document', { createElement: vi.fn(() => video) });
  objectUrl = vi.fn(() => 'blob:imported-video');
  revokeUrl = vi.fn();
  vi.stubGlobal('URL', { createObjectURL: objectUrl, revokeObjectURL: revokeUrl });
});

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('silent video source lifecycle', () => {
  it('loads the bundled clip with a decoded frame and silent looping settings', async () => {
    const loading = createVideoSource();
    expect(video.src).toBe(PLACEHOLDER_VIDEO_URL);
    expect(video.muted && video.defaultMuted && video.playsInline && video.loop).toBe(true);
    expect(video.volume).toBe(0);
    expect(video.preload).toBe('auto');
    video.dispatchEvent(new Event('loadedmetadata'));
    let ready = false;
    void loading.then(() => { ready = true; });
    await Promise.resolve();
    expect(ready).toBe(false);
    video.ready();
    const source = await loading;
    expect(source.element).toBe(video);
    source.dispose();
    expect(video.pause).toHaveBeenCalledOnce();
    expect(video.src).toBe('');
    expect(revokeUrl).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('releases an imported file exactly once after disposal', async () => {
    const file = new File(['video'], 'metro.mp4', { type: 'video/mp4' });
    const loading = createVideoSource(file);
    expect(objectUrl).toHaveBeenCalledWith(file);
    expect(video.src).toBe('blob:imported-video');
    video.ready();
    const source = await loading;
    source.dispose();
    source.dispose();
    expect(revokeUrl).toHaveBeenCalledExactlyOnceWith('blob:imported-video');
    expect(video.pause).toHaveBeenCalledOnce();
    expect(video.remove).toHaveBeenCalledOnce();
  });

  it('rejects unsupported video and revokes its imported URL', async () => {
    const loading = createVideoSource(new File(['invalid'], 'broken.mp4'));
    const rejected = expect(loading).rejects.toThrow(/视频/);
    video.dispatchEvent(new Event('error'));
    await rejected;
    expect(revokeUrl).toHaveBeenCalledOnce();
    expect(video.pause).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('bounds loading when the browser never decodes a frame', async () => {
    const loading = createVideoSource();
    const rejected = expect(loading).rejects.toThrow(/超时/);
    await vi.advanceTimersByTimeAsync(15001);
    await rejected;
    expect(video.pause).toHaveBeenCalledOnce();
    expect(video.src).toBe('');
  });

  it('cancels loading promptly and cleans up the imported clip', async () => {
    const controller = new AbortController();
    const loading = createVideoSource(new File(['video'], 'metro.mp4'), controller.signal);
    const rejected = expect(loading).rejects.toMatchObject({ name: 'AbortError' });
    controller.abort();
    await rejected;
    expect(revokeUrl).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('does not create an object URL for an already cancelled request', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(createVideoSource(new File(['video'], 'metro.mp4'), controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
    expect(objectUrl).not.toHaveBeenCalled();
  });
});
