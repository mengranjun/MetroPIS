import { useEffect, useRef, useState } from 'react';
import { Pause, Play, RotateCcw, Volume2 } from 'lucide-react';

/** Play the decoded sample to its natural end. The output stays open until the player is dismissed. */
export function StationSamplePlayer({ file }: { file: File }) {
  const [duration, setDuration] = useState(0);
  const [position, setPosition] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [fallback, setFallback] = useState('');
  const controls = useRef<{ play: (offset: number) => void; pause: () => void; gain: GainNode } | null>(null);

  useEffect(() => {
    let context: AudioContext | undefined;
    let source: AudioBufferSourceNode | undefined;
    let frame = 0, url = '', disposed = false;
    function stop() {
      cancelAnimationFrame(frame);
      if (source) {
        source.onended = null;
        source.stop();
        source.disconnect();
        source = undefined;
      }
    }
    async function load() {
      const data = await file.arrayBuffer();
      if (disposed) return;
      const audio = context = new AudioContext();
      const gain = audio.createGain();
      gain.connect(audio.destination);
      const buffer = await audio.decodeAudioData(data);
      if (disposed) return;
      setDuration(buffer.duration);
      function play(offset: number) {
        stop();
        const node = source = audio.createBufferSource();
        node.buffer = buffer;
        node.connect(gain);
        const start = audio.currentTime + .05;
        node.onended = () => {
          if (source !== node) return;
          cancelAnimationFrame(frame);
          node.disconnect();
          source = undefined;
          setPosition(buffer.duration);
          setPlaying(false);
        };
        const update = () => {
          setPosition(Math.min(buffer.duration, offset + Math.max(0, audio.currentTime - start)));
          frame = requestAnimationFrame(update);
        };
        void audio.resume().catch(() => { if (source === node) pause(); });
        node.start(start, offset);
        setPlaying(true);
        update();
      }
      function pause() {
        stop();
        setPlaying(false);
      }
      controls.current = { play, pause, gain };
      play(0);
    }
    void load().catch(() => {
      if (!disposed) setFallback(url = URL.createObjectURL(file));
    });
    return () => {
      disposed = true;
      controls.current = null;
      stop();
      if (context) void context.close();
      if (url) URL.revokeObjectURL(url);
    };
  }, [file]);

  if (fallback) return <audio src={fallback} controls autoPlay aria-label="发音样本播放器"/>;
  const ended = duration > 0 && !playing && position >= duration;
  return <div className="pron-playback" role="group" aria-label="发音样本播放器">
    <button type="button" className="text-button" disabled={!duration}
      aria-label={playing ? '暂停样本' : ended ? '重播样本' : '播放样本'}
      onClick={() => playing ? controls.current?.pause() : controls.current?.play(ended ? 0 : position)}>
      {playing ? <Pause size={16}/> : ended ? <RotateCcw size={16}/> : <Play size={16}/>}
    </button>
    <input type="range" aria-label="样本播放进度" value={position} min={0} max={duration} step="any"
      onChange={e => {
        const offset = e.currentTarget.valueAsNumber;
        setPosition(offset);
        if (playing) controls.current?.play(offset);
      }}/>
    <span>{position.toFixed(2)} / {duration.toFixed(2)} 秒</span>
    <label><Volume2 size={15}/><input type="range" aria-label="样本音量" min={0} max={1} step={.01} defaultValue={1}
      onChange={e => { if (controls.current) controls.current.gain.gain.value = e.currentTarget.valueAsNumber; }}/></label>
  </div>;
}
