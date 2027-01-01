import type { Dispatch, SetStateAction } from 'react';
import { AudioLines } from 'lucide-react';
import type { ScreenScope } from './model';
import type { AiAudioLanguageMode } from './ai-audio-export';
import { IS_PAGES_BUILD } from './deployment';
import { EXPORT_LIMITS, type AiVideoOptions, type ExportSettings } from './export-settings';
import { Field, NumericInput, Toggle } from './FormFields';

export default function VideoExportOptions({
  busy, scope, setScope, scopeNames, timelineActive, exportSettings, setExportSettings, duration, onDuration,
  ai,
}: {
  busy:boolean; scope:ScreenScope; setScope:(scope:ScreenScope)=>void; scopeNames:Record<ScreenScope,string>;
  timelineActive:boolean; exportSettings:ExportSettings; setExportSettings:Dispatch<SetStateAction<ExportSettings>>;
  duration:number; onDuration:(seconds:number)=>void;
  ai:AiVideoOptions;
}) {
  const { durationMode } = exportSettings;
  const followAi = !timelineActive && durationMode === 'ai';
  function setMode(mode: ExportSettings['durationMode']) {
    setExportSettings(current => ({...current, durationMode:mode}));
  }
  function changeAi(patch: Partial<AiVideoOptions>) {
    setExportSettings(current => ({ ...current, aiVideo:{ ...ai, ...patch } }));
  }

  return <fieldset className="export-options" disabled={busy}>
    {!IS_PAGES_BUILD && <label className="setting-row export-pair-toggle">
      <AudioLines size={18} aria-hidden="true"/>
      <span>分别导出视频和 AI 音频<small>下载同名 MP4 和 WAV，方便单独剪辑报站声。</small></span>
      <Toggle label="分别导出视频和 AI 音频" checked={ai.separateWav}
        onChange={() => changeAi(ai.separateWav ? { separateWav:false } : { separateWav:true, includeVoice:false })}/>
    </label>}
    <Field label="导出画面">
      <select aria-label="导出画面" value={scope} onChange={e => setScope(e.target.value as ScreenScope)}>
        {Object.entries(scopeNames).map(([key,name]) => <option value={key} key={key}>{name}</option>)}
      </select>
    </Field>
    {timelineActive ? <p className="export-note">按分镜时长导出</p> : <Field label="导出时长模式">
      <select aria-label="导出时长模式" value={followAi ? 'custom' : durationMode}
        onChange={e => setMode(e.target.value as ExportSettings['durationMode'])}>
        <option value="adaptive">自适应</option>
        <option value="custom">自定义</option>
      </select>
    </Field>}
    {!timelineActive && durationMode !== 'adaptive' && <div className="export-duration">
      {!IS_PAGES_BUILD && <div className="segmented" role="group" aria-label="自定义时长来源">
        <button type="button" className={followAi ? '' : 'active'} aria-pressed={!followAi}
          onClick={() => setMode('custom')}>手动输入秒数</button>
        <button type="button" className={followAi ? 'active' : ''} aria-pressed={followAi}
          onClick={() => setMode('ai')}>跟随 AI 报站</button>
      </div>}
      {followAi ? <p className="export-note">按实际朗读时长向上取整到一帧，报站结束即停止画面。文字可能未滚完。</p>
        : <Field label="自定义导出时长（秒）">
          <NumericInput label="自定义导出时长" min={EXPORT_LIMITS.customDuration.min} max={EXPORT_LIMITS.customDuration.max}
            value={duration} onChange={onDuration}/>
        </Field>}
    </div>}
    {(ai.separateWav || followAi) && <div className="export-quality export-voice-options">
      <Field label="AI 报站语种">
        <select aria-label="AI 报站语种" value={ai.language}
          onChange={e => changeAi({ language:e.target.value as AiAudioLanguageMode })}>
          <option value="both">所有已选音色</option>
          <option value="zh-CN">仅中文</option>
          <option value="en-US">仅英文</option>
        </select>
      </Field>
      <Field label="视频声音">
        <select aria-label="视频声音" value={ai.includeVoice ? 'ai' : 'mute'}
          onChange={e => changeAi({ includeVoice:e.target.value === 'ai' })}>
          <option value="mute">静音（无音轨）</option>
          <option value="ai">保留 AI 报站声</option>
        </select>
      </Field>
    </div>}
    <div className="export-quality">
      <Field label="导出帧率（FPS）">
        <NumericInput label="导出帧率" min={EXPORT_LIMITS.fps.min} max={EXPORT_LIMITS.fps.max} step={1}
          value={exportSettings.fps} onChange={fps => setExportSettings(current => ({...current, fps}))}/>
      </Field>
      <Field label="视频码率（Mbps）">
        <NumericInput label="视频码率" min={EXPORT_LIMITS.bitrate.min} max={EXPORT_LIMITS.bitrate.max}
          value={exportSettings.bitrateMbps} onChange={bitrateMbps => setExportSettings(current => ({...current, bitrateMbps}))}/>
      </Field>
    </div>
  </fieldset>;
}
