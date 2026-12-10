import type { Dispatch, SetStateAction } from 'react';
import type { ScreenScope } from './model';
import { EXPORT_LIMITS, type ExportSettings } from './export-settings';
import { Field, NumericInput } from './FormFields';

export default function VideoExportOptions({ busy, scope, setScope, scopeNames, timelineActive, exportSettings, setExportSettings, duration, onDuration }:{
  busy:boolean; scope:ScreenScope; setScope:(scope:ScreenScope)=>void; scopeNames:Record<ScreenScope,string>;
  timelineActive:boolean; exportSettings:ExportSettings; setExportSettings:Dispatch<SetStateAction<ExportSettings>>;
  duration:number; onDuration:(seconds:number)=>void;
}) {
  return (
        <fieldset className="export-options" disabled={busy}>
          <Field label="导出画面">
            <select aria-label="导出画面" value={scope} onChange={e => setScope(e.target.value as ScreenScope)}>
              {Object.entries(scopeNames).map(([key,name]) => <option value={key} key={key}>{name}</option>)}
            </select>
          </Field>
          {timelineActive ? <p className="export-note">按分镜时长导出</p> : <Field label="导出时长模式">
            <select aria-label="导出时长模式" value={exportSettings.durationMode} onChange={e => {
              const durationMode = e.target.value as ExportSettings['durationMode'];
              setExportSettings(current => ({...current, durationMode}));
            }}>
              <option value="adaptive">自适应</option>
              <option value="custom">自定义</option>
            </select>
          </Field>}
          {!timelineActive && exportSettings.durationMode === 'custom' && <Field label="自定义导出时长（秒）">
            <NumericInput label="自定义导出时长" min={EXPORT_LIMITS.customDuration.min} max={EXPORT_LIMITS.customDuration.max}
              value={duration} onChange={onDuration}/>
          </Field>}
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
        </fieldset>
  );
}
