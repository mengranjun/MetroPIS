/** 按场景绘制并录制画面，在浏览器混入音源后提交后端转码。 */
import type { ScreenScope, StudioState } from './model';
import { getScreenSize, overdoorFrameTime, renderScreen, type RenderMedia } from './renderer';
import { createVideoSource } from './video';
import { IS_PAGES_BUILD } from './deployment';
import { getTimelineDuration, getTimelinePosition, getTimelineScene, type TimelineSegment } from './timeline';

export interface ExportOptions {
  state: StudioState;
  timeline?: readonly TimelineSegment[];
  scope: ScreenScope;
  audioFile?: File | null;
  /** Duration of the actual generated WAV, even when no audio stream is embedded. */
  aiAudioSeconds?: number;
  loopAudio?: boolean;
  videoFile?: File | null;
  settings?: ExportSettings;
  onProgress: (progress: number, stage: string) => void;
  signal?: AbortSignal;
}

export { DEFAULT_EXPORT_SETTINGS, EXPORT_LIMITS, estimateExportDuration, type ExportSettings } from './export-settings';
import { EXPORT_LIMITS, estimateExportDuration, type ExportSettings } from './export-settings';

const maximumRecordingBytes = 512 * 1024 * 1024;
const cancelled = () => new DOMException('已取消导出。', 'AbortError');
const checkCancelled = (signal?: AbortSignal) => { if (signal?.aborted) throw cancelled(); };

function abortable<T>(operation: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return operation;
  return new Promise<T>((resolveOperation, rejectOperation) => {
    const onAbort = () => { signal.removeEventListener('abort', onAbort); rejectOperation(cancelled()); };
    signal.addEventListener('abort', onAbort, { once: true });
    operation.then((value) => {
      signal.removeEventListener('abort', onAbort); resolveOperation(value);
    }, (error: unknown) => {
      signal.removeEventListener('abort', onAbort); rejectOperation(error);
    });
    if (signal.aborted) onAbort();
  });
}

async function responseError(response: Response): Promise<Error> {
  try {
    const body: unknown = await response.json();
    if (body && typeof body === 'object' && 'error' in body && typeof body.error === 'string') return new Error(body.error);
  } catch { /* A proxy/server can return an HTML error instead of JSON. */ }
  return new Error(`导出服务响应异常（${response.status}），请确认本地服务正在运行。`);
}

/** 录制 Canvas 与混入的音频。本地版再用 FFmpeg 转码。 */
export async function exportVideo({ state, timeline, scope, audioFile, aiAudioSeconds, loopAudio, videoFile, settings, onProgress, signal }: ExportOptions): Promise<Blob> {
  checkCancelled(signal);
  const snapshot = { ...state };
  const fps = settings?.fps ?? 30;
  const bitrate = settings ? Math.round(settings.bitrateMbps * 1_000_000) : undefined;
  if (!Number.isInteger(fps) || fps < EXPORT_LIMITS.fps.min || fps > EXPORT_LIMITS.fps.max ||
      (bitrate !== undefined && (!Number.isFinite(bitrate) || bitrate < 500_000 || bitrate > 80_000_000)))
    throw new Error('视频帧率或码率超出可用范围。');
  const adaptive = !timeline && settings?.durationMode === 'adaptive';
  const timelineDuration = timeline ? getTimelineDuration(timeline) : undefined;
  if (timelineDuration !== undefined && (!Number.isFinite(timelineDuration) || timelineDuration <= 0 || timelineDuration > EXPORT_LIMITS.adaptiveDuration.max)) {
    throw new Error('分镜总时长须大于 0 秒且不超过 20 分钟。');
  }
  const includeAudio = Boolean(audioFile && (timeline || snapshot.sound));
  let audioSeconds = 0;
  let canvas: HTMLCanvasElement | undefined;
  let stream: MediaStream | undefined;
  let recorder: MediaRecorder | undefined;
  let audioContext: AudioContext | undefined;
  let audioSource: AudioBufferSourceNode | undefined;
  let audioDestination: MediaStreamAudioDestinationNode | undefined;
  let gain: GainNode | undefined;
  let videoSource: Awaited<ReturnType<typeof createVideoSource>> | undefined;
  const media: RenderMedia & { video?: HTMLVideoElement } = { singlePass: adaptive };
  let lastMap: { segment?: TimelineSegment; time: number } | undefined;
  function drawScreen(target: HTMLCanvasElement, elapsed: number, reuseMap = false) {
    const frame = timeline && getTimelinePosition(timeline, elapsed);
    const scene = frame ? getTimelineScene(snapshot, frame.segment) : snapshot;
    const seconds = frame?.time ?? elapsed;
    // CanvasSource samples every frame, even when the same printed map is still on the canvas.
    if (reuseMap && scope === 'overdoor') {
      const time = overdoorFrameTime(scene, seconds);
      if (lastMap && lastMap.segment === frame?.segment && lastMap.time === time) return;
      lastMap = { segment:frame?.segment, time };
    }
    renderScreen(target, scene, seconds, scope, media);
  }
  let mediaDisposed = false;

  const disposeMedia = async () => {
    if (mediaDisposed) return;
    mediaDisposed = true;
    videoSource?.dispose();
    if (recorder && recorder.state !== 'inactive') {
      try { recorder.stop(); } catch { /* A failed recorder may already be stopping. */ }
    }
    try { audioSource?.stop(); } catch { /* A source that has not started cannot be stopped. */ }
    audioSource?.disconnect();
    gain?.disconnect();
    new Set([...(stream?.getTracks() || []), ...(audioDestination?.stream.getTracks() || [])]).forEach((track) => track.stop());
    audioDestination?.disconnect();
    if (audioContext && audioContext.state !== 'closed') await audioContext.close().catch(() => {});
    canvas?.remove();
  };

  async function finishExport(recording: Blob, duration: number) {
    await disposeMedia();
    checkCancelled(signal);
    if (IS_PAGES_BUILD) {
      onProgress(1, 'WebM 导出完成');
      return recording;
    }
    onProgress(0.8, '正在上传并转换 MP4，请稍候…');
    let converted: Response;
    try {
      const query = settings ? '?' + new URLSearchParams({
        fps: String(fps), bitrate: String(bitrate), duration: duration.toFixed(6),
      }) : '';
      converted = await fetch('/api/export' + query, {
        method: 'POST', headers: { 'Content-Type': recording.type || 'video/webm' }, body: recording, signal,
      });
    } catch (error) {
      checkCancelled(signal);
      throw new Error('无法连接 MP4 转码服务，请确认本地服务正在运行并重试。', { cause: error });
    }
    if (!converted.ok) throw await responseError(converted);
    const result = await converted.blob();
    checkCancelled(signal);
    if (!result.size || !result.type.startsWith('video/mp4')) throw new Error('导出服务没有返回有效的 MP4，请重新尝试。');
    onProgress(1, 'MP4 导出完成');
    return result;
  }

  try {
    if (!IS_PAGES_BUILD) {
      onProgress(0, '正在检查本地 FFmpeg…');
      let health: Response;
      try { health = await fetch('/api/health', { signal, cache: 'no-store' }); }
      catch (error) {
        checkCancelled(signal);
        throw new Error('无法连接本地导出服务，请通过 npm run dev 或 npm start 启动工作台。', { cause: error });
      }
      if (!health.ok) throw await responseError(health);
      const capability = await health.json() as { ffmpeg?: boolean };
      if (!capability.ffmpeg) throw new Error('未找到 FFmpeg。请安装 FFmpeg，或设置 FFMPEG_PATH 后重新启动工作台。');
      checkCancelled(signal);
    }
    if (document.hidden) throw new Error('请保持工作台页面在前台后开始导出。');

    if (scope === 'all' || scope === 'tv') {
      onProgress(0.02, '正在读取电视视频…');
      videoSource = await createVideoSource(videoFile, signal);
      media.video = videoSource.element;
      checkCancelled(signal);
    }

    canvas = document.createElement('canvas');
    const { width, height } = getScreenSize(scope, snapshot);
    canvas.width = width;
    canvas.height = height;
    canvas.setAttribute('aria-hidden', 'true');
    Object.assign(canvas.style, { position: 'fixed', left: '-100000px', top: '0', pointerEvents: 'none' });
    document.body.appendChild(canvas);
    const byFrame = !media.video && scope !== 'all' && scope !== 'tv'
      && typeof VideoEncoder !== 'undefined' && typeof VideoFrame !== 'undefined'
      && (!includeAudio || typeof AudioEncoder !== 'undefined' && typeof AudioData !== 'undefined');
    let decoded: AudioBuffer | undefined;

    if (includeAudio && audioFile) {
      onProgress(0.03, '正在读取导入音频…');
      if (audioFile.size > (timeline ? 120 : 100) * 1024 * 1024) throw new Error('音轨文件过大，请缩短导出时长后再试。');
      if (typeof AudioContext === 'undefined') throw new Error('此浏览器不支持音频混入，请使用新版 Chrome 或 Edge。');
      audioContext = new AudioContext(byFrame ? { sampleRate: 48000 } : undefined);
      try { decoded = await abortable(audioContext.decodeAudioData(await abortable(audioFile.arrayBuffer(), signal)), signal); }
      catch (error) {
        checkCancelled(signal);
        throw new Error('无法解码导入音频，请尝试 MP3、WAV 或 OGG 文件。', { cause: error });
      }
      checkCancelled(signal);
      audioSeconds = decoded.duration;
    }

    const duration = timelineDuration ?? estimateExportDuration(snapshot, scope, settings, aiAudioSeconds ?? audioSeconds);
    if (duration <= 0) throw new Error('没有可用于计时的 AI 报站音频，请检查朗读文本和参考音色。');
    if (duration > EXPORT_LIMITS.adaptiveDuration.max)
      throw new Error(settings?.durationMode === 'ai' ? 'AI 报站超过 20 分钟，请缩短朗读文本。'
        : '自适应时长超过 20 分钟，请提高滚动速度或选择自定义时长。');
    const durationLabel = Number(duration.toFixed(2));
    const volume = timeline ? 1 : Math.max(0, Math.min(1, Number.isFinite(snapshot.volume) ? snapshot.volume : 1));
    const loop = !timeline && !adaptive && settings?.durationMode !== 'ai' && (loopAudio ?? snapshot.loop);
    const videoBitsPerSecond = bitrate === undefined
      ? Math.min(12_000_000, Math.max(2_500_000, width * height * 5))
      : Math.max(4_000_000, bitrate);

    // Pure screens can be encoded offline. TV video still needs a real-time media clock.
    if (byFrame) {
      onProgress(.04, '正在准备逐帧导出…');
      const { encodeScreenFrames } = await import('./frame-export');
      checkCancelled(signal);
      const frames = await encodeScreenFrames({
        canvas, draw: (target, time) => drawScreen(target, time, true), duration, fps, bitrate: videoBitsPerSecond,
        audio: decoded, volume, loop, maxBytes: maximumRecordingBytes, onProgress, signal,
      });
      if (frames) return await finishExport(frames, duration);
      checkCancelled(signal);
    }

    if (typeof MediaRecorder === 'undefined') throw new Error('此浏览器不支持视频录制，请使用新版 Chrome 或 Edge。');
    if (typeof canvas.captureStream !== 'function') throw new Error('此浏览器不支持 Canvas 录制，请使用新版 Chrome 或 Edge。');
    drawScreen(canvas, 0);
    stream = canvas.captureStream(fps);
    if (decoded && audioContext) {
      audioDestination = audioContext.createMediaStreamDestination();
      gain = audioContext.createGain();
      gain.gain.value = volume;
      audioSource = audioContext.createBufferSource();
      audioSource.buffer = decoded;
      audioSource.loop = loop;
      audioSource.connect(gain);
      gain.connect(audioDestination);
      for (const track of audioDestination.stream.getAudioTracks()) stream.addTrack(track);
      await abortable(audioContext.resume(), signal);
      checkCancelled(signal);
    }

    const candidates = includeAudio
      ? ['video/webm;codecs=vp8,opus', 'video/webm;codecs=vp9,opus', 'video/webm']
      : ['video/webm;codecs=vp8', 'video/webm;codecs=vp9', 'video/webm'];
    const mimeType = candidates.find((type) => MediaRecorder.isTypeSupported(type));
    if (!mimeType) throw new Error('此浏览器无法录制 WebM 视频，请使用新版 Chrome 或 Edge。');
    recorder = new MediaRecorder(stream, {
      mimeType,
      videoBitsPerSecond,
      audioBitsPerSecond: 128_000,
    });
    const activeRecorder = recorder;
    const activeCanvas = canvas;
    if (media.video) {
      media.video.currentTime = 0;
      try { await abortable(media.video.play(), signal); }
      catch (error) {
        checkCancelled(signal);
        throw new Error('无法播放电视视频，请尝试其他视频文件。', { cause: error });
      }
      checkCancelled(signal);
      drawScreen(activeCanvas, 0);
    }
    onProgress(0.05, `正在录制 0.0 / ${durationLabel} 秒，请保持页面在前台`);

    const recording = await new Promise<Blob>((resolveRecording, rejectRecording) => {
      const chunks: Blob[] = [];
      let bytes = 0;
      let frame: ReturnType<typeof setTimeout> | undefined;
      let deadline: ReturnType<typeof setTimeout> | undefined;
      let stopWatchdog: ReturnType<typeof setTimeout> | undefined;
      let lastProgress = 0;
      let settled = false;
      let stopping = false;
      let start = 0;
      const frameInterval = 1000 / fps;
      const cancelFrame = () => { if (frame !== undefined) clearTimeout(frame); };
      const cleanup = () => {
        cancelFrame();
        if (deadline) clearTimeout(deadline);
        if (stopWatchdog) clearTimeout(stopWatchdog);
        signal?.removeEventListener('abort', onAbort);
        document.removeEventListener('visibilitychange', onVisibility);
        activeRecorder.removeEventListener('dataavailable', onData);
        activeRecorder.removeEventListener('error', onError);
        activeRecorder.removeEventListener('stop', onStop);
      };
      const fail = (error: Error) => {
        if (settled) return;
        settled = true;
        cleanup();
        if (activeRecorder.state !== 'inactive') {
          try { activeRecorder.stop(); } catch { /* Cleanup below still stops all media tracks. */ }
        }
        rejectRecording(error);
      };
      const onAbort = () => fail(cancelled());
      const onVisibility = () => {
        if (document.hidden) fail(new Error('导出期间页面进入后台，录制已停止。请保持页面在前台重新导出。'));
      };
      const onData = (event: BlobEvent) => {
        if (!event.data.size) return;
        bytes += event.data.size;
        if (bytes > maximumRecordingBytes) { fail(new Error('录制内容超过 512 MiB，请缩短时长、降低码率或单独导出一个屏幕。')); return; }
        chunks.push(event.data);
      };
      const onError = () => fail(new Error('浏览器视频录制失败，请缩短时长后重试。'));
      const onStop = () => {
        if (settled) return;
        settled = true;
        cleanup();
        if (chunks.length === 0) rejectRecording(new Error('浏览器没有生成录制内容，请重新导出。'));
        else resolveRecording(new Blob(chunks, { type: activeRecorder.mimeType || mimeType }));
      };
      const stop = () => {
        if (settled || stopping) return;
        stopping = true;
        cancelFrame();
        try {
          drawScreen(activeCanvas, duration);
          activeRecorder.stop();
          // 极端情况下 MediaRecorder 可能不派发 stop 事件，用看门狗避免 Promise 永久挂起。
          if (stopWatchdog) clearTimeout(stopWatchdog);
          stopWatchdog = setTimeout(() => fail(new Error('录制结束超时，请重新导出。')), 5000);
        } catch { fail(new Error('视频录制结束失败，请重新导出。')); }
      };
      const draw = () => {
        if (settled || stopping) return;
        const elapsed = Math.min(duration, (performance.now() - start) / 1000);
        try { drawScreen(activeCanvas, elapsed); }
        catch { fail(new Error('屏幕绘制失败，请检查当前项目设置。')); return; }
        if (elapsed - lastProgress >= 0.2) {
          lastProgress = elapsed;
          onProgress(0.05 + elapsed / duration * 0.7, `正在录制 ${elapsed.toFixed(1)} / ${durationLabel} 秒，请保持页面在前台`);
        }
        if (elapsed >= duration) stop();
        else scheduleFrame();
      };
      const scheduleFrame = () => {
        const elapsed = performance.now() - start;
        const next = (Math.floor(elapsed / frameInterval) + 1) * frameInterval;
        frame = setTimeout(draw, Math.max(1, Math.ceil(next - elapsed)));
      };
      activeRecorder.addEventListener('dataavailable', onData);
      activeRecorder.addEventListener('error', onError);
      activeRecorder.addEventListener('stop', onStop);
      signal?.addEventListener('abort', onAbort, { once: true });
      document.addEventListener('visibilitychange', onVisibility);
      if (signal?.aborted) { onAbort(); return; }
      if (document.hidden) { onVisibility(); return; }
      try {
        activeRecorder.start(250);
        start = performance.now();
        audioSource?.start();
        draw();
        // A wall-clock deadline also bounds recording if animation frames are delayed.
        deadline = setTimeout(stop, duration * 1000 + 30);
      } catch { fail(new Error('无法开始视频录制，请使用新版 Chrome 或 Edge。')); }
    });

    return await finishExport(recording, duration);
  } finally {
    await disposeMedia();
  }
}
