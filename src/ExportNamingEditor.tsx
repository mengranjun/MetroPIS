import { useRef } from 'react';
import { RotateCcw } from 'lucide-react';
import {
  applyNamingPreset,
  DEFAULT_EXPORT_NAMING,
  detectNamingPreset,
  EXPORT_NAMING_PRESETS,
  EXPORT_NAMING_TOKENS,
  formatExportFilename,
  formatPronunciationFilename,
  getNamingTemplateKey,
  MAX_NAMING_LABEL_LENGTH,
  MAX_NAMING_TEMPLATE_LENGTH,
  pairedWavFilename,
  PRONUNCIATION_TOKENS,
  type ExportNamingConfig,
  type ExportNamingPreset,
  type FormatExportFilenameInput,
} from './export-naming';
import { Field } from './FormFields';
import './export-naming.css';

type Props = FormatExportFilenameInput & {
  onChange: (next: ExportNamingConfig) => void;
  disabled?: boolean;
  paired?: boolean;
};

function TemplateInput({ label, mode, value, placeholder, tokens, onChange }: {
  label: string;
  mode: 'scene' | 'timeline' | 'pronunciation';
  value: string;
  placeholder: string;
  tokens: ReadonlyArray<{ token: string; label: string }>;
  onChange: (value: string) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  function insertToken(token: string) {
    const input = inputRef.current;
    const start = input?.selectionStart ?? value.length;
    const end = input?.selectionEnd ?? value.length;
    const next = value.slice(0, start) + token + value.slice(end);
    if (next.length > MAX_NAMING_TEMPLATE_LENGTH) {
      input?.focus();
      input?.setCustomValidity(`模板最多 ${MAX_NAMING_TEMPLATE_LENGTH} 个字符，请先缩短模板。`);
      input?.reportValidity();
      input?.setCustomValidity('');
      return;
    }
    onChange(next);
    requestAnimationFrame(() => {
      if (!input) return;
      input.focus();
      const caret = start + token.length;
      input.setSelectionRange(caret, caret);
    });
  }
  return <>
    <Field label={label} hint="输入文字或点击插入字段，自动添加扩展名。">
      <input ref={inputRef} type="text" aria-label={mode === 'pronunciation' ? label : '导出命名模板'}
        maxLength={MAX_NAMING_TEMPLATE_LENGTH} spellCheck={false} value={value} placeholder={placeholder}
        onChange={event => onChange(event.target.value)}/>
    </Field>
    <div className="export-naming-tokens" data-mode={mode} role="group" aria-label="插入命名占位符">
      {tokens.map(({ token, label }) => (
        <button key={token} type="button" className="export-token-chip" onClick={() => insertToken(token)}
          title={`插入 ${token}`}>{label}</button>
      ))}
    </div>
  </>;
}

export function PronunciationNamingEditor({ station, lineName, template, onChange }: {
  station: string; lineName: string; template: string; onChange: (template: string) => void;
}) {
  const example = { station, lineName, template };
  const fallback = DEFAULT_EXPORT_NAMING.pronunciationTemplate;
  return <details className="pron-naming">
    <summary>自定义站名 WAV 命名</summary>
    <div className="export-naming-fields">
      <TemplateInput mode="pronunciation" label="站名 WAV 命名模板" value={template}
        placeholder={fallback} tokens={PRONUNCIATION_TOKENS} onChange={onChange}/>
      <div className="export-naming-preview" aria-live="polite">
        <p><b>直接</b><span>{formatPronunciationFilename({ ...example, language: 'zh-CN' })}</span></p>
        <p><b>样本</b><span>{formatPronunciationFilename({ ...example, language: 'en-US', version: 'A' })}</span></p>
      </div>
      <button type="button" className="text-button" onClick={() => onChange(fallback)}>
        <RotateCcw size={13} aria-hidden="true"/>恢复站名 WAV 默认命名
      </button>
    </div>
  </details>;
}

export function ExportNamingEditor({ onChange, disabled = false, paired = false, ...preview }: Props) {
  const { config, kind, mode, phase } = preview;
  const templateKey = getNamingTemplateKey(kind, mode);
  const presetValue = detectNamingPreset(config);
  const template = config[templateKey].trim() || DEFAULT_EXPORT_NAMING[templateKey];
  const showPhase = mode === 'scene' && template.includes('{phase}');
  const showType = !paired && template.includes('{type}');
  const tokens = EXPORT_NAMING_TOKENS.filter(item =>
    (!item.kind || item.kind === kind) && (!item.mode || item.mode === mode));
  const currentFilename = formatExportFilename(preview);
  const nextFilename = phase === 'next' ? currentFilename : formatExportFilename({ ...preview, phase: 'next' });
  const arrivalFilename = phase === 'arriving' ? currentFilename : formatExportFilename({ ...preview, phase: 'arriving' });

  function updateField(key: keyof ExportNamingConfig, value: string) {
    onChange({ ...config, [key]: value });
  }

  const modeLabel = mode === 'timeline' ? '连续报站' : '单场景';
  const kindLabel = paired ? '视频与 WAV 共用' : kind === 'audio' ? 'AI 音频' : '视频';

  return <details className="advanced-panel export-naming-panel">
    <summary>
      <span>自定义导出命名</span>
      <small className="export-naming-summary-preview" title={currentFilename}>
        {currentFilename}{paired && <><br/>{pairedWavFilename(currentFilename)}</>}
      </small>
    </summary>
    <fieldset className="export-naming-fields" disabled={disabled}>
      <Field label="通用方案（视频和 AI 音频）"
        hint={presetValue === 'custom' ? '切换方案会替换单场景和连续报站的所有命名模板。' : undefined}>
        <select aria-label="导出命名方案" value={presetValue} onChange={event => {
          const selected = event.target.value;
          if (selected === 'custom') return;
          onChange(applyNamingPreset(config, selected as ExportNamingPreset['id']));
        }}>
          {EXPORT_NAMING_PRESETS.map(preset => (
            <option key={preset.id} value={preset.id}>
              {mode === 'timeline' ? preset.timelineLabel ?? preset.label : preset.label}
            </option>
          ))}
          {presetValue === 'custom' && <option value="custom">自定义模板</option>}
        </select>
      </Field>
      <TemplateInput label={`${modeLabel} · ${kindLabel}命名模板`} mode={mode} value={config[templateKey]}
        placeholder={DEFAULT_EXPORT_NAMING[templateKey]} tokens={tokens} onChange={value => updateField(templateKey, value)}/>
      {paired && <p className="export-note">两份文件共用视频模板，「类型」显示为「报站」。单独导出音频的模板保持不变。</p>}
      {(showPhase || showType) && <div className="export-naming-labels">
        {showPhase && <Field label="下一站文字">
          <input type="text" aria-label="下一站命名文字" maxLength={MAX_NAMING_LABEL_LENGTH}
            value={config.nextPhaseLabel}
            onChange={event => updateField('nextPhaseLabel', event.target.value)}/>
        </Field>}
        {showPhase && <Field label="到站文字">
          <input type="text" aria-label="到站命名文字" maxLength={MAX_NAMING_LABEL_LENGTH}
            value={config.arrivalPhaseLabel}
            onChange={event => updateField('arrivalPhaseLabel', event.target.value)}/>
        </Field>}
        {showType && <Field label="视频类型文字">
          <input type="text" aria-label="视频类型命名文字" maxLength={MAX_NAMING_LABEL_LENGTH}
            value={config.videoTypeLabel}
            onChange={event => updateField('videoTypeLabel', event.target.value)}/>
        </Field>}
        {showType && <Field label="AI 音频文字">
          <input type="text" aria-label="AI 音频类型命名文字" maxLength={MAX_NAMING_LABEL_LENGTH}
            value={config.audioTypeLabel}
            onChange={event => updateField('audioTypeLabel', event.target.value)}/>
        </Field>}
      </div>}
      <div className="export-naming-preview" aria-live="polite">
        {paired ? <>
          <p><b>视频</b><span>{currentFilename}</span></p>
          <p><b>音频</b><span>{pairedWavFilename(currentFilename)}</span></p>
        </> : mode === 'scene' ? <>
          <p data-current={phase === 'next'}><b>下一站</b><span>{nextFilename}</span></p>
          <p data-current={phase === 'arriving'}><b>到站</b><span>{arrivalFilename}</span></p>
          {nextFilename === arrivalFilename && <small>两个阶段的文件名相同。可插入「阶段」并设置不同文字。</small>}
        </> : <p><b>文件名</b><span>{currentFilename}</span></p>}
      </div>
      <button type="button" className="text-button"
        onClick={() => onChange({ ...DEFAULT_EXPORT_NAMING, pronunciationTemplate: config.pronunciationTemplate })}>
        <RotateCcw size={13} aria-hidden="true"/>恢复默认命名
      </button>
    </fieldset>
  </details>;
}
