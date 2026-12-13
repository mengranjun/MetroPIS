/** 按帧号导出纯画布屏幕。编码速度不影响走字位置或音频时间。 */
import {
  AudioBufferSource, BufferTarget, CanvasSource, Output, Quality, WebMOutputFormat, canEncodeAudio, canEncodeVideo,
} from 'mediabunny';

interface FrameExportOptions {
  canvas: HTMLCanvasElement;
  draw: (canvas: HTMLCanvasElement, elapsed: number) => void;
  duration: number;
  fps: number;
  bitrate: number;
  audio?: AudioBuffer;
  volume: number;
  loop: boolean;
  maxBytes: number;
  onProgress: (fraction: number, message: string) => void;
  signal?: AbortSignal;
}

// Keep audio interleaved with video. A long loop only needs one small PCM block in memory.
function audioBlock(source: AudioBuffer, offset: number, length: number, volume: number, loop: boolean) {
  const { sampleRate, numberOfChannels } = source;
  const block = new AudioBuffer({ length, sampleRate, numberOfChannels });
  for (let channel = 0; channel < numberOfChannels; channel++) {
    const from = source.getChannelData(channel);
    const to = block.getChannelData(channel);
    for (let i = 0; i < length; i++) {
      if (!loop && offset + i >= from.length) break;
      to[i] = from[(offset + i) % from.length] * volume;
    }
  }
  return block;
}

/** Return undefined before recording if this browser needs MediaRecorder instead. */
export async function encodeScreenFrames(options: FrameExportOptions): Promise<Blob | undefined> {
  const { canvas, draw, duration, fps, bitrate, audio, volume, loop, maxBytes, signal, onProgress } = options;
  const videoConfig = { codec: 'vp8' as const, quality: new Quality({ bitrate }), latencyMode: 'quality' as const };
  const audioConfig = { codec: 'opus' as const, quality: new Quality({ bitrate: 128000 }) };
  const { width, height } = canvas;
  if (!await canEncodeVideo('vp8', { ...videoConfig, width, height, frameRate: fps })) return;
  if (audio && (audio.numberOfChannels > 2 || !await canEncodeAudio('opus', {
    ...audioConfig, numberOfChannels: audio.numberOfChannels, sampleRate: audio.sampleRate,
  }))) return;

  const target = new BufferTarget();
  const output = new Output({ format: new WebMOutputFormat(), target });
  const video = new CanvasSource(canvas, videoConfig);
  const sound = audio && new AudioBufferSource(audioConfig);
  output.addVideoTrack(video, { frameRate: fps });
  if (sound) output.addAudioTrack(sound);

  let tooLarge = false;
  target.on('write', ({ end }) => { if (end > maxBytes) tooLarge = true; });
  function check() {
    if (signal?.aborted) throw new DOMException('已取消导出。', 'AbortError');
    if (tooLarge) throw new Error('录制内容超过 512 MiB，请缩短时长、降低码率或单独导出一个屏幕。');
  }
  const frames = Math.max(1, Math.ceil(duration * fps - 1e-7));
  const totalSamples = audio ? Math.round(duration * audio.sampleRate) : 0;
  let samples = 0;
  let lastProgress = -1;
  try {
    check();
    await output.start();
    for (let i = 0; i < frames; i++) {
      check();
      const time = i / fps;
      if (audio && sound && samples < totalSamples && samples < Math.round((i + 1) / fps * audio.sampleRate)) {
        const length = Math.min(totalSamples - samples, Math.ceil(audio.sampleRate * Math.max(.25, 1 / fps)));
        await sound.add(audioBlock(audio, samples, length, volume, loop));
        samples += length;
      }
      draw(canvas, time);
      await video.add(time, Math.min(duration - time, 1 / fps));
      const percent = Math.floor(100 * (i + 1) / frames);
      if (percent !== lastProgress) {
        onProgress(.05 + (i + 1) / frames * .7, `正在逐帧生成视频  ${i + 1} / ${frames} 帧`);
        lastProgress = percent;
      }
    }
    check();
    await output.finalize();
    check();
    if (!target.buffer?.byteLength) throw new Error('浏览器没有生成视频，请重新导出。');
    return new Blob([target.buffer], { type: 'video/webm' });
  } finally {
    if (output.state === 'started') await output.cancel().catch(() => {});
  }
}
