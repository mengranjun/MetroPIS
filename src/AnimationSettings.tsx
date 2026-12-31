import { memo, type Dispatch, type RefObject, type SetStateAction } from 'react';
import { Clock3, FileUp, Layers3, Minus, Plus, RotateCcw, Signpost, Type } from 'lucide-react';
import {
  DEFAULT_STATE,
  LINES,
  PRESETS,
  getLine,
  getPreset,
  getDisplayPreset,
  isLegacyLine6,
  selectDisplayPreset,
} from './data';
import {
  ARROW_DIMENSION_LIMITS,
  LED_LEVEL,
  LED_WIDTHS,
  LEGACY_LED_LIMITS,
  LEGACY_STAGE_LABELS,
  type ArrowDimension,
  type LegacyLedStageKind,
  type StudioState,
} from './model';
import { getLedArrowDefaults, getLedTextColor } from './renderer';
import { hasNativeDualLed } from './display-profiles';
import { getLegacyLedGaps } from './led-sequence';
import { getMarqueePause } from './marquee';
import { LedColorInput } from './LedColorInput';
import { Field, NumericInput, Toggle } from './FormFields';

const arrowDimensionLabels: Record<ArrowDimension, string> = {
  arrowShaftLength: '箭杆长度',
  arrowShaftThickness: '箭杆粗细',
  arrowHeadLength: '箭头三角形高度',
  arrowHeadWidth: '箭头三角形底边',
};

function PercentSlider({ label, value, max, initial, onChange }: {
  label: string; value: number; max: number; initial: number; onChange: (value: number) => void;
}) {
  return (
    <div className="percent-control">
      <div className="led-size-heading">
        <span className="field-label">{label} · <output>{value}%</output></span>
        <button type="button" className="text-button" aria-label={`重置${label}`}
          disabled={value === initial} onClick={() => onChange(initial)}>恢复默认</button>
      </div>
      <input type="range" aria-label={label} aria-valuetext={`${value}%`} min={0} max={max} step={1}
        value={value} onChange={event => onChange(event.currentTarget.valueAsNumber)} />
    </div>
  );
}

function LightControls({ target, state, update }: {
  target: 'ledText' | 'arrow'; state: StudioState; update: (patch: Partial<StudioState>) => void;
}) {
  const label = target === 'ledText' ? 'LED 文字' : '箭头';
  const brightness = `${target}Brightness` as const;
  const contrast = `${target}Contrast` as const;
  return (
    <>
      <PercentSlider label={label + '亮度'} value={state[brightness] ?? LED_LEVEL.default}
        max={LED_LEVEL.max} initial={LED_LEVEL.default} onChange={value => update({ [brightness]: value })} />
      <PercentSlider label={label + '对比度'} value={state[contrast] ?? LED_LEVEL.default}
        max={LED_LEVEL.max} initial={LED_LEVEL.default} onChange={value => update({ [contrast]: value })} />
    </>
  );
}

function LedFontSize({ value, onChange }: { value: number; onChange: (value: number) => void }) {
  const min = 60,
    max = 160,
    step = 5,
    defaultSize = DEFAULT_STATE.fontScale;
  const percent = Math.round(value * 100);
  const adjust = (delta: number) => {
    onChange(Math.min(max, Math.max(min, percent + delta)) / 100);
  };
  return (
    <div className="field led-size-control">
      <div className="led-size-heading">
        <span className="field-label">
          LED 文字大小 · <output>{percent}%</output>
        </span>
        <button
          type="button"
          className="text-button led-size-reset"
          aria-label="恢复 LED 默认字号"
          disabled={value === defaultSize}
          onClick={() => onChange(defaultSize)}
        >
          恢复默认
        </button>
      </div>
      <input
        aria-label="文字大小"
        aria-valuetext={`${percent}%`}
        type="range"
        min={min / 100}
        max={max / 100}
        step={step / 100}
        value={value}
        onChange={(e) => onChange(e.currentTarget.valueAsNumber)}
      />
      <div className="led-size-stepper">
        <button
          type="button"
          className="button secondary"
          aria-label="缩小 LED 字号"
          disabled={value <= min / 100}
          onClick={() => adjust(-step)}
        >
          <Minus size={16} />
          缩小
        </button>
        <button
          type="button"
          className="button secondary"
          aria-label="放大 LED 字号"
          disabled={value >= max / 100}
          onClick={() => adjust(step)}
        >
          <Plus size={16} />
          放大
        </button>
      </div>
    </div>
  );
}

type AnimationSettingsProps = {
  state: StudioState;
  setState: Dispatch<SetStateAction<StudioState>>;
  seek: (position: number) => void;
  timelineActive: boolean;
  previewDuration: number;
  videoFile: File | null;
  setVideoFile: (file: File | null) => void;
  videoInput: RefObject<HTMLInputElement | null>;
};
export const AnimationSettings = memo(function AnimationSettings({
  state,
  setState,
  seek,
  timelineActive,
  previewDuration,
  videoFile,
  setVideoFile,
  videoInput,
}: AnimationSettingsProps) {
  const preset = getPreset(state.presetId);
  const line = getLine(preset.line);
  const update = (patch: Partial<StudioState>) => setState((s) => ({ ...s, ...patch }));
  const displayPreset = getDisplayPreset(state);
  const nativeDual = hasNativeDualLed(displayPreset);
  const thinLabel = nativeDual ? '中文细字' : '中文细字（试用版）';
  const arrowDefaults = getLedArrowDefaults(state);
  const customArrow = state.arrowColor || (state.arrowBrightness ?? LED_LEVEL.default) !== LED_LEVEL.default
    || (state.arrowContrast ?? LED_LEVEL.default) !== LED_LEVEL.default
    || (Object.keys(arrowDimensionLabels) as ArrowDimension[]).some(key => state[key] !== undefined);
  const ledTextColor = getLedTextColor(state, displayPreset.gangwayDisplay === 'none' ? 'backToBack' : 'gangway');
  const legacyGaps = getLegacyLedGaps(state);
  const marqueePause = getMarqueePause(state);
  function updateLegacyDuration(kind: LegacyLedStageKind, seconds: number | undefined) {
    setState((current) => {
      const durations = { ...current.legacyStageSeconds };
      if (seconds === undefined) delete durations[kind];
      else durations[kind] = seconds;
      return { ...current, legacyStageSeconds: Object.keys(durations).length ? durations : undefined };
    });
  }
  function changeDisplayLine(lineId: string) {
    const source = lineId === line.id ? preset : PRESETS.find((p) => p.line === lineId);
    setState((s) => selectDisplayPreset(s, source?.id));
  }

  return (
    <>
      <div id="setting-style" className="section-title" tabIndex={-1}>
        <Layers3 size={17} aria-hidden="true" />
        <h3>PIS 屏幕样式</h3>
      </div>
      <Field label="样式线路" hint="可借用其他车型的车内屏幕。站名、方向、换乘和报站音频跟随运营线路。">
        <select
          aria-label="样式线路"
          value={state.displayPresetId ? displayPreset.line : ''}
          onChange={(e) => changeDisplayLine(e.target.value)}
        >
          <option value="">跟随当前车型</option>
          {LINES.map((source) => (
            <option key={source.id} value={source.id}>
              {source.name}
            </option>
          ))}
        </select>
      </Field>
      {state.displayPresetId && (
        <Field label="样式车型">
          <select
            aria-label="样式车型"
            value={displayPreset.id}
            onChange={(e) => {
              const id = e.target.value;
              setState((s) => selectDisplayPreset(s, id));
            }}
          >
            {PRESETS.filter((p) => p.line === displayPreset.line).map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
                {p.nicknames?.[0] ? ' · ' + p.nicknames[0] : ''}
              </option>
            ))}
          </select>
        </Field>
      )}
      <div className="section-divider" />
      <div id="setting-timing" className="section-title" tabIndex={-1}>
        <Clock3 size={17} aria-hidden="true" />
        <h3>动画与时间</h3>
      </div>
      <Field
        label={`动画时长 · ${state.duration} 秒`}
        hint={
          timelineActive
            ? '该设置用于单场景。连续报站按各分镜的画面、声音与冷却时间计时。'
            : previewDuration > state.duration
              ? `预览已延长至 ${previewDuration} 秒，以播完当前内容。自定义导出使用上方时长。`
              : '用于预览时间轴和自定义导出。'
        }
      >
        <input
          aria-label="动画时长"
          type="range"
          min={3}
          max={120}
          value={state.duration}
          onChange={(e) => update({ duration: +e.target.value })}
        />
        <div className="range-ends">
          <span>3 秒</span>
          <span>120 秒</span>
        </div>
      </Field>
      <Field label="连接处滚动速度（px/s）">
        <NumericInput label="滚动速度" value={state.speed} min={1} max={800} onChange={(speed) => update({ speed })} />
      </Field>
      <Field label="电视滚动速度（px/s）">
        <NumericInput
          label="电视滚动速度"
          value={state.tvSpeed ?? state.speed}
          min={1}
          max={800}
          onChange={(tvSpeed) => update({ tvSpeed })}
        />
      </Field>
      <Field label="背靠背滚动速度（px/s）">
        <NumericInput
          label="背靠背滚动速度"
          value={state.backToBackSpeed ?? state.speed}
          min={1}
          max={800}
          onChange={(backToBackSpeed) => update({ backToBackSpeed })}
        />
      </Field>
      <button className="text-button" onClick={() => update({ speed: 354, tvSpeed: 354, backToBackSpeed: 354 })}>
        <RotateCcw size={13} />
        恢复三屏速度为 354 px/s
      </button>
      <Field label="滚动开始位置" hint={state.scrollStart === 'blank'
        ? '首帧留空，文字立即从右侧屏外滚入。音频从第 0 秒开始。'
        : '拖动滑块可预览首字在各屏滚动区内的起点。静止文字保持原位。'}>
        <select
          aria-label="滚动开始位置"
          value={state.scrollStart ?? 'text'}
          onChange={(e) => {
            update({ scrollStart: e.target.value as StudioState['scrollStart'] });
            seek(0);
          }}
        >
          <option value="text">文字开始</option>
          <option value="blank">空白开始</option>
        </select>
      </Field>
      {state.scrollStart !== 'blank' && (
        <div className="scroll-entry">
          <PercentSlider label="文字起始位置" value={state.scrollStartPercent ?? 0} max={100} initial={0}
            onChange={scrollStartPercent => {
              update({ scrollStartPercent });
              seek(0);
            }} />
          <div className="range-ends"><span>左端</span><span>中间</span><span>右端</span></div>
        </div>
      )}
      <details className="advanced-panel display-options">
        <summary>屏幕宽度</summary>
        <p className="inline-note">宽度包含外框，按 2 px 调整。刷新后恢复默认；手动保存项目会记录宽度。</p>
        <Field label="连接处屏幕宽度（px）">
          <NumericInput
            label="连接处屏幕宽度"
            value={state.gangwayWidth ?? LED_WIDTHS.gangway.default}
            min={LED_WIDTHS.gangway.min}
            max={LED_WIDTHS.gangway.max}
            step={2}
            onChange={(gangwayWidth) => update({ gangwayWidth })}
          />
        </Field>
        <Field label="背靠背屏幕宽度（px）">
          <NumericInput
            label="背靠背屏幕宽度"
            value={state.backToBackWidth ?? LED_WIDTHS.backToBack.default}
            min={LED_WIDTHS.backToBack.min}
            max={LED_WIDTHS.backToBack.max}
            step={2}
            onChange={(backToBackWidth) => update({ backToBackWidth })}
          />
        </Field>
        <button
          className="text-button"
          onClick={() =>
            update({ gangwayWidth: LED_WIDTHS.gangway.default, backToBackWidth: LED_WIDTHS.backToBack.default })
          }
        >
          <RotateCcw size={13} />
          恢复默认宽度
        </button>
      </details>
      <Field label="单行中英文衔接" hint="只影响单行屏；跟随模式保留所设空格间隔。">
        <select
          aria-label="单行中英文衔接"
          value={state.singleLineSequence ?? 'separate'}
          onChange={(e) => {
            update({ singleLineSequence: e.target.value as StudioState['singleLineSequence'] });
            seek(0);
          }}
        >
          <option value="separate">中文完全出屏后再显示英文</option>
          <option value="follow">英文紧跟在中文后面</option>
        </select>
      </Field>
      <div className="section-divider" />
      <div id="setting-led" className="section-title" tabIndex={-1}>
        <Type size={17} aria-hidden="true" />
        <h3>LED 文字与滚动</h3>
      </div>
      <Field label="分开播报" hint="仅影响连接处自动文案。只显示英文时，老老八模式也会播放英文。完整覆盖文案保持原样。">
        <select
          aria-label="分开播报"
          value={state.gangwayLanguage ?? 'both'}
          onChange={(e) => {
            update({ gangwayLanguage: e.target.value as StudioState['gangwayLanguage'] });
            seek(0);
          }}
        >
          <option value="both">全部显示</option>
          <option value="zh">只显示中文</option>
          <option value="en">只显示英文</option>
        </select>
      </Field>
      <div className="setting-row">
        <span>
          老老八模式<small>连接处和背靠背屏依次显示终点、站名、换乘和英文。</small>
        </span>
        <Toggle
          checked={state.legacyAnnouncement === true}
          label="老老八模式"
          onChange={() => {
            update({ legacyAnnouncement: !state.legacyAnnouncement });
            seek(0);
          }}
        />
      </div>
      {state.legacyAnnouncement && (
        <div className="display-options">
          <div className="setting-row">
            <span>老老八模式英文滚动</span>
            <Toggle
              checked={state.legacyEnglish !== false}
              label="老老八模式英文滚动"
              onChange={() => {
                update({ legacyEnglish: state.legacyEnglish === false });
                seek(0);
              }}
            />
          </div>
          <div className="legacy-fields">
            <Field label="终点提示间距（空格）">
              <NumericInput
                allowEmpty
                label="终点提示间距"
                step={1}
                {...LEGACY_LED_LIMITS.gap}
                value={state.legacyTerminalGap}
                placeholder={String(legacyGaps.terminal)}
                onChange={(legacyTerminalGap) => update({ legacyTerminalGap })}
              />
            </Field>
            <Field label="下一站提示间距（空格）">
              <NumericInput
                allowEmpty
                label="下一站提示间距"
                step={1}
                {...LEGACY_LED_LIMITS.gap}
                value={state.legacyNextGap}
                placeholder={String(legacyGaps.next)}
                onChange={(legacyNextGap) => update({ legacyNextGap })}
              />
            </Field>
          </div>
          <p className="inline-note">
            时长可设为 0.1–120 秒。留空时，静止段停留 2.5
            秒，滚动段沿用屏幕速度。填写时长后，滚动段会调整速度，完整显示一遍。
          </p>
          <div className="legacy-fields">
            {(Object.entries(LEGACY_STAGE_LABELS) as [LegacyLedStageKind, string][]).map(([kind, label]) => (
              <Field key={kind} label={label + '（秒）'}>
                <NumericInput
                  allowEmpty
                  label={label}
                  {...LEGACY_LED_LIMITS.seconds}
                  value={state.legacyStageSeconds?.[kind]}
                  placeholder="自动"
                  onChange={(seconds) => updateLegacyDuration(kind, seconds)}
                />
              </Field>
            ))}
          </div>
          <button
            className="text-button"
            onClick={() => {
              update({ legacyTerminalGap: undefined, legacyNextGap: undefined, legacyStageSeconds: undefined });
              seek(0);
            }}
          >
            <RotateCcw size={13} />
            恢复老老八默认设置
          </button>
        </div>
      )}
      <div className="setting-row">
        <span>
          LED 段间停顿<small>单行每段出屏后留白。双行等两行都出屏再停顿。</small>
        </span>
        <Toggle
          checked={marqueePause.enabled}
          label="LED 段间停顿"
          onChange={() => {
            const enabled = !marqueePause.enabled;
            update({
              marqueePauseEnabled: enabled,
              ...(enabled && marqueePause.seconds === 0 ? { marqueePauseSeconds: 1 } : {}),
            });
            seek(0);
          }}
        />
      </div>
      {marqueePause.enabled && (
        <Field label="段间停顿时长（秒）">
          <NumericInput
            label="段间停顿时长"
            min={0.1}
            max={10}
            value={marqueePause.seconds}
            onChange={(marqueePauseSeconds) => update({ marqueePauseSeconds })}
          />
        </Field>
      )}
      <Field label="LED显示模式" hint={
        displayPreset.id === '10A02'
          ? '10A02 连接处保留实拍单行布局。双行选项可用于双行背靠背屏。'
          : '两行同速滚动，短句先出屏后等待下一轮。单行背靠背屏保留单行布局。'
      }>
        <select
          aria-label="LED显示模式"
          value={state.displayMode ?? 'normal'}
          onChange={(e) => {
            update({ displayMode: e.target.value as StudioState['displayMode'] });
            seek(0);
          }}
        >
          <option value="normal">普通模式（车型默认）</option>
          <option value="zh-static-en-scroll">中文静止、英文滚动同时显示</option>
          <option value="bilingual-static">中文、英文同时静止显示</option>
          <option value="bilingual-scroll">中文滚动、英文滚动上下显示</option>
        </select>
      </Field>
      <LedFontSize value={state.fontScale} onChange={(fontScale) => update({ fontScale })} />
      {(nativeDual || isLegacyLine6(displayPreset.id)) && (
        <div className="setting-row">
          <span>
            {thinLabel}<small>{nativeDual ? '连接处上排使用细笔画点阵，可用上方的滑块调整大小。' : '字顶、字底对齐到中文区上下各第 2 排。LED 文字大小可调字宽。'}</small>
          </span>
          <Toggle
            checked={state.thinChineseLed === true}
            label={thinLabel}
            onChange={() => update({ thinChineseLed: !state.thinChineseLed })}
          />
        </div>
      )}
      <div className="display-options">
        <Field label="LED 文字颜色" hint="同时调整连接处和背靠背屏的中英文。调亮灯点可保留原色，效果会随视频导出。">
          <LedColorInput
            label="LED 文字颜色"
            field="ledTextColor"
            value={ledTextColor}
            onCommit={(ledTextColor) => update({ ledTextColor })}
          />
        </Field>
        <LightControls target="ledText" state={state} update={update} />
        {state.ledTextColor ? (
          <button className="text-button" onClick={() => update({ ledTextColor: undefined })}>
            <RotateCcw size={13} />
            恢复默认文字颜色
          </button>
        ) : (
          <button className="text-button" onClick={() => update({ ledTextColor })}>
            两屏使用当前颜色
          </button>
        )}
      </div>
      <div className="section-divider" />
      <div id="setting-arrows" className="section-title" tabIndex={-1}>
        <Signpost size={17} aria-hidden="true" />
        <h3>开门箭头</h3>
        {customArrow && (
          <button className="text-button" type="button" onClick={() => update({
            arrowColor: undefined, arrowShaftLength: undefined, arrowShaftThickness: undefined,
            arrowHeadLength: undefined, arrowHeadWidth: undefined,
            arrowBrightness: LED_LEVEL.default, arrowContrast: LED_LEVEL.default,
          })}>
            <RotateCcw size={13} />
            恢复车型默认箭头
          </button>
        )}
      </div>
      <Field label="开门箭头位置" hint={nativeDual
        ? '滚动文字紧邻箭尾。隐藏时保留两侧箭头位置，选“无”可用整行。'
        : '选择“无”时文字使用整行。其他位置均在两端预留箭头空间。'}>
        <select
          aria-label="开门箭头位置"
          value={state.arrowPosition}
          onChange={(e) => update({ arrowPosition: e.target.value as StudioState['arrowPosition'] })}
        >
          <option value="left">屏幕左侧</option>
          <option value="right">屏幕右侧</option>
          <option value="both">屏幕两侧</option>
          <option value="hidden">隐藏箭头（保留位置）</option>
          <option value="none">无（文字占满全宽）</option>
        </select>
      </Field>
      <div className="display-options">
        <Field label="箭头颜色" hint="将箭头显示方式设为“常亮”，即可预览调整效果。">
          <LedColorInput
            label="箭头颜色"
            field="arrowColor"
            value={state.arrowColor || arrowDefaults.arrowColor}
            onCommit={(arrowColor) => update({ arrowColor })}
          />
        </Field>
        <LightControls target="arrow" state={state} update={update} />
      </div>
      <details className="advanced-panel display-options">
        <summary>箭头外观</summary>
        <div className="arrow-dimensions">
          {(Object.keys(arrowDimensionLabels) as ArrowDimension[]).map((key) => (
            <Field key={key} label={arrowDimensionLabels[key] + '（点）'}>
              <NumericInput
                label={arrowDimensionLabels[key]}
                min={1}
                max={ARROW_DIMENSION_LIMITS[key]}
                step={1}
                value={state[key] ?? arrowDefaults[key]}
                onChange={(n) => update({ [key]: n })}
              />
            </Field>
          ))}
        </div>
        <p className="inline-note">底边最多 {ARROW_DIMENSION_LIMITS.arrowHeadWidth} 点，实际宽度受点阵行数或可用空间限制。箭杆粗细最多等于底边。向下箭头过长时会按比例缩短。</p>
      </details>
      <Field label="箭头显示方式" hint="常亮、闪烁和关闭均独立于报站阶段；隐藏位置优先隐藏箭头。">
        <select
          aria-label="箭头显示方式"
          value={state.arrowMode ?? 'auto'}
          onChange={(e) => update({ arrowMode: e.target.value as StudioState['arrowMode'] })}
        >
          <option value="auto">车型默认（09A03/04常亮，其余到站闪烁）</option>
          <option value="steady">常亮</option>
          <option value="blink">闪烁</option>
          <option value="off">关闭</option>
        </select>
      </Field>
      {(state.arrowMode === 'blink' || !state.arrowMode || state.arrowMode === 'auto') && (
        <>
          <Field label="箭头亮起时长（秒）" hint="输入0.1–30秒，默认1.5秒。">
            <NumericInput
              label="箭头亮起时长"
              value={state.arrowOnDuration ?? 1.5}
              min={0.1}
              max={30}
              onChange={(arrowOnDuration) => update({ arrowOnDuration })}
            />
          </Field>
          <Field label="箭头熄灭时长（秒）">
            <NumericInput
              label="箭头熄灭时长"
              value={state.arrowOffDuration ?? 1.5}
              min={0.1}
              max={30}
              onChange={(arrowOffDuration) => update({ arrowOffDuration })}
            />
          </Field>
        </>
      )}
      <div className="setting-row">
        <span>
          连续循环<small>预览连续运行，自定义导出中的音频可循环</small>
        </span>
        <Toggle checked={state.loop} label="循环播放" onChange={() => update({ loop: !state.loop })} />
      </div>
      <p className="inline-note">
        车型默认：09A03/04绿色箭头常亮；其他车型到站时按设定亮灭循环。也可主动选择任意显示方式。
      </p>
      <div className="section-divider" />
      <div id="setting-pillar" className="section-title" tabIndex={-1}>
        <Layers3 size={17} aria-hidden="true" />
        <h3>背靠背显示屏</h3>
      </div>
      <div className="setting-row">
        <span>
          显示背靠背屏<small>单独放大、导出，整组画面同步包含</small>
        </span>
        <Toggle
          checked={state.backToBackEnabled !== false}
          label="显示背靠背屏"
          onChange={() => update({ backToBackEnabled: state.backToBackEnabled === false })}
        />
      </div>
      <Field label="背靠背中文覆盖" hint="留空时同步当前报站文案。">
        <textarea
          aria-label="背靠背中文覆盖"
          rows={2}
          maxLength={2000}
          value={state.backToBackMessageZh ?? ''}
          onChange={(e) => update({ backToBackMessageZh: e.target.value })}
        />
      </Field>
      <Field label="背靠背英文覆盖">
        <textarea
          aria-label="背靠背英文覆盖"
          rows={2}
          maxLength={2000}
          value={state.backToBackMessageEn ?? ''}
          onChange={(e) => update({ backToBackMessageEn: e.target.value })}
        />
      </Field>
      <div className="section-divider" />
      <div id="setting-video" className="section-title" tabIndex={-1}>
        <FileUp size={17} aria-hidden="true" />
        <h3>电视节目视频</h3>
      </div>
      <button className="button secondary full-width" onClick={() => videoInput.current?.click()}>
        <FileUp size={15} />
        替换电视视频
      </button>
      <p className="video-file-note">
        {videoFile ? videoFile.name : '使用内置动态占位视频'}
        <br />
        视频静音循环，支持本地 MP4 / WebM，最大 100 MB。
      </p>
      {videoFile && (
        <button className="text-button" onClick={() => setVideoFile(null)}>
          <RotateCcw size={13} />
          恢复占位视频
        </button>
      )}
    </>
  );
});
