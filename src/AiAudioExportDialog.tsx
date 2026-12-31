import { useEffect, useMemo, useRef, useState } from 'react';
import { AudioLines, Download, RefreshCw, Settings2, X } from 'lucide-react';
import { AiGenerationStatus, type AiGenerationProgress } from './AiGenerationStatus';
import {
  countAudibleAiItems,
  DEFAULT_AI_AUDIO_GAP_SECONDS,
  estimateAlignedAiDuration,
  exportStandaloneAiAudio,
  filterVoiceProfiles,
  getAiAudioNaming,
  getAiAudioPreview,
  MAX_AI_AUDIO_GAP_SECONDS,
  resolveEffectiveLanguageMode,
  type AiAudioExportResult,
  type AiAudioLanguageMode,
  type AiAudioScope,
  type AiAudioTimingMode,
} from './ai-audio-export';
import { IS_PAGES_BUILD } from './deployment';
import { saveBlob } from './download';
import { formatExportFilename, type ExportNamingConfig } from './export-naming';
import { ExportNamingEditor } from './ExportNamingEditor';
import { Field, NumericInput } from './FormFields';
import type { StudioState } from './model';
import { MAX_TIMELINE_SECONDS, type TimelineSegment } from './timeline';
import type { VoiceEngineStatus } from './voice-clone';
import type { VoiceProfiles } from './voice-profiles';

const secondsFormat = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2, useGrouping: false });

type Props = {
  state: StudioState;
  naming: ExportNamingConfig;
  onNamingChange: (next: ExportNamingConfig) => void;
  now: Date;
  segments: readonly TimelineSegment[];
  initialScope: AiAudioScope;
  cooldown: number;
  voiceProfiles: VoiceProfiles;
  voiceStatus: VoiceEngineStatus;
  panelRef: React.Ref<HTMLElement>;
  onClose: () => void;
  onOpenVoiceSettings: () => void;
  onRefreshVoiceStatus: () => Promise<void>;
  onVoiceStatusUpdate: (status: VoiceEngineStatus) => void;
  onBusyChange: (busy: boolean) => void;
  onNotice: (message: string) => void;
};

export function AiAudioExportDialog({
  state,
  naming,
  onNamingChange,
  now,
  segments,
  initialScope,
  cooldown,
  voiceProfiles,
  voiceStatus,
  panelRef,
  onClose,
  onOpenVoiceSettings,
  onRefreshVoiceStatus,
  onVoiceStatusUpdate,
  onBusyChange,
  onNotice,
}: Props) {
  const [scope, setScope] = useState<AiAudioScope>(() => initialScope === 'timeline' && segments.length ? 'timeline' : 'scene');
  const [languageMode, setLanguageMode] = useState<AiAudioLanguageMode>('both');
  const [timingMode, setTimingMode] = useState<AiAudioTimingMode>('compact');
  const [gapSeconds, setGapSeconds] = useState(DEFAULT_AI_AUDIO_GAP_SECONDS);
  const [progress, setProgress] = useState<AiGenerationProgress | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<(AiAudioExportResult & { url: string }) | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const controllerRef = useRef<AbortController | null>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const mountedRef = useRef(true);
  const resultUrlRef = useRef<string | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      controllerRef.current?.abort();
      controllerRef.current = null;
      audioRef.current?.pause();
      if (resultUrlRef.current) URL.revokeObjectURL(resultUrlRef.current);
      resultUrlRef.current = null;
      onBusyChange(false);
    };
  }, [onBusyChange]);

  function clearResult() {
    audioRef.current?.pause();
    if (resultUrlRef.current) {
      URL.revokeObjectURL(resultUrlRef.current);
      resultUrlRef.current = null;
    }
    setResult(null);
  }

  const selectedProfiles = useMemo(() => filterVoiceProfiles(voiceProfiles, languageMode), [voiceProfiles, languageMode]);
  const effectiveLanguage = useMemo(() => resolveEffectiveLanguageMode(voiceProfiles, languageMode), [voiceProfiles, languageMode]);
  const audioNaming = getAiAudioNaming(state, scope, effectiveLanguage ?? languageMode, naming, now);
  const previewItems = useMemo(() => getAiAudioPreview(state, segments, scope), [state, segments, scope]);
  const audibleCount = useMemo(() => countAudibleAiItems(previewItems, selectedProfiles), [previewItems, selectedProfiles]);
  const alignedSeconds = useMemo(
    () => scope === 'timeline' && timingMode === 'aligned' ? estimateAlignedAiDuration(state, segments, cooldown) : 0,
    [state, segments, scope, timingMode, cooldown],
  );
  const alignedTooLong = alignedSeconds > MAX_TIMELINE_SECONDS;
  const missingVoiceForSelection = !effectiveLanguage;
  const missingOtherLanguage = languageMode === 'both' && effectiveLanguage !== null && effectiveLanguage !== 'both';
  const canExport = !IS_PAGES_BUILD && !busy && !missingVoiceForSelection && audibleCount > 0 && !alignedTooLong;

  async function refreshStatus() {
    if (refreshing) return;
    setRefreshing(true);
    try { await onRefreshVoiceStatus(); }
    finally { if (mountedRef.current) setRefreshing(false); }
  }

  async function handleExport() {
    if (!canExport || controllerRef.current) return;
    const controller = new AbortController();
    controllerRef.current = controller;
    setBusy(true);
    onBusyChange(true);
    setError('');
    clearResult();
    try {
      const output = await exportStandaloneAiAudio({
        state,
        naming,
        now,
        segments,
        scope,
        languageMode,
        timingMode,
        gapSeconds,
        cooldown,
        profiles: voiceProfiles,
        serviceConfigured: voiceStatus.configured,
        signal: controller.signal,
        onStatus: (configured, message) => {
          onVoiceStatusUpdate({ configured, status: configured ? 'ready' : 'unavailable', message });
        },
        onProgress: next => {
          if (!mountedRef.current || controller.signal.aborted) return;
          const now = performance.now();
          setProgress(previous => ({ ...next, startedAt: previous?.startedAt ?? now, updatedAt: now }));
        },
        onMixing: label => {
          if (!mountedRef.current || controller.signal.aborted) return;
          setProgress(previous => previous
            ? { ...previous, label, completed: previous.total, estimatedSeconds: undefined, updatedAt: performance.now() }
            : { label, completed: 0, total: 0, startedAt: performance.now(), updatedAt: performance.now() });
        },
      });
      if (!mountedRef.current || controller.signal.aborted) return;
      const url = URL.createObjectURL(output.file);
      resultUrlRef.current = url;
      setResult({ ...output, url });
      saveBlob(output.file, output.filename);
      const skipNote = output.skippedCount ? `，已跳过 ${output.skippedCount} 段静音或空文案` : '';
      onNotice(`已导出 AI 音频（${secondsFormat.format(output.seconds)} 秒${skipNote}）`);
    } catch (reason) {
      if (!mountedRef.current || controller.signal.aborted) return;
      setError(reason instanceof Error ? reason.message : 'AI 音频导出失败，请稍后重试。');
    } finally {
      if (controllerRef.current === controller) controllerRef.current = null;
      if (mountedRef.current) {
        setBusy(false);
        setProgress(null);
      }
      onBusyChange(false);
    }
  }

  function cancelGeneration() {
    controllerRef.current?.abort();
  }

  const profileSummary = [
    languageMode !== 'en-US' ? `中文：${voiceProfiles['zh-CN']?.name ?? '未选择'}` : null,
    languageMode !== 'zh-CN' ? `英语：${voiceProfiles['en-US']?.name ?? '未选择'}` : null,
  ].filter(Boolean).join(' · ');

  return <div className="modal-backdrop" onClick={() => { if (!busy) onClose(); }}>
    <section ref={panelRef} role="dialog" aria-modal="true" aria-label="导出 AI 音频" className="export-modal ai-audio-export-modal"
      onClick={event => event.stopPropagation()}>
      <div className="modal-heading">
        <h2><AudioLines size={19} aria-hidden="true"/>导出 AI 音频</h2>
        <button className="icon-button" type="button" aria-label="关闭导出 AI 音频" disabled={busy} onClick={onClose}>
          <X size={20}/>
        </button>
      </div>

      {progress && <div className="ai-generation-in-dialog">
        <AiGenerationStatus progress={progress} onCancel={cancelGeneration}/>
      </div>}

      <fieldset className="export-options" disabled={busy}>
        <Field label="导出范围">
          <select aria-label="AI 音频导出范围" value={scope} onChange={event => {
            setScope(event.target.value as AiAudioScope);
            setError('');
            clearResult();
          }}>
            <option value="scene">当前单场景（{state.nextStation || '未命名站'}）</option>
            <option value="timeline" disabled={!segments.length}>
              连续报站分镜{segments.length ? `（${segments.length} 段）` : '（暂无分镜）'}
            </option>
          </select>
        </Field>
        <Field label="导出语种">
          <select aria-label="AI 音频导出语种" value={languageMode} onChange={event => {
            setLanguageMode(event.target.value as AiAudioLanguageMode);
            setError('');
            clearResult();
          }}>
            <option value="both">中英双语</option>
            <option value="zh-CN">仅中文</option>
            <option value="en-US">仅英文</option>
          </select>
        </Field>
        {scope === 'timeline' && <>
          <Field label="时间轴模式">
            <select aria-label="AI 音频时间轴模式" value={timingMode} onChange={event => {
              setTimingMode(event.target.value as AiAudioTimingMode);
              setError('');
              clearResult();
            }}>
              <option value="compact">仅语音拼接（无滚动等待静音）</option>
              <option value="aligned">对齐分镜时间轴（含滚动等待与冷却）</option>
            </select>
          </Field>
          {timingMode === 'compact' && <Field label="段间间隔（秒）">
            <NumericInput label="段间间隔" min={0} max={MAX_AI_AUDIO_GAP_SECONDS} step={0.1}
              value={gapSeconds} onChange={value => { setGapSeconds(value); clearResult(); }}/>
          </Field>}
        </>}
      </fieldset>

      <ExportNamingEditor {...audioNaming} onChange={onNamingChange} disabled={busy}/>
      <div className="export-facts">
        <span>WAV · 纯 AI 播报</span>
        <span>{profileSummary}</span>
        <span>{scope === 'scene'
          ? (state.phase === 'next' ? '下一站' : '到站')
          : `${audibleCount}/${segments.length} 段有声`}</span>
      </div>

      <p className="export-note">
        独立使用 Qwen3-TTS 生成 WAV，不会改动当前播报引擎、已导入录音或视频设置。
        {scope === 'timeline' && (timingMode === 'aligned'
          ? ` 对齐模式至少约 ${secondsFormat.format(alignedSeconds)} 秒（含 ${cooldown} 秒冷却），适合配视频或导入网页版。`
          : ' 保留各分镜独立的静音与音量覆盖；全局播放静音不影响单独导出。')}
      </p>

      {IS_PAGES_BUILD && <p className="error-note" role="status">网页版暂不支持本地合成，请使用本地版导出 AI 音频 WAV。</p>}
      {!IS_PAGES_BUILD && (!voiceStatus.configured || voiceStatus.status === 'error') && <div className="ai-export-status-row">
        <span className="error-note">{voiceStatus.message || '本地 Qwen3-TTS 运行环境尚未就绪，导出时将再次检测。'}</span>
        <button className="text-button" type="button" disabled={busy || refreshing} onClick={() => void refreshStatus()}>
          <RefreshCw size={13} aria-hidden="true"/>{refreshing ? '检测中…' : '刷新状态'}
        </button>
      </div>}
      {!IS_PAGES_BUILD && missingVoiceForSelection && <div className="ai-export-status-row">
        <span className="error-note">
          {languageMode === 'zh-CN' ? '尚未选择中文参考音色。'
            : languageMode === 'en-US' ? '尚未选择英语参考音色。'
              : '尚未选择中文或英语参考音色。'}
        </span>
        <button className="text-button" type="button" disabled={busy} onClick={onOpenVoiceSettings}>
          <Settings2 size={13} aria-hidden="true"/>前往设置音色
        </button>
      </div>}
      {!IS_PAGES_BUILD && missingOtherLanguage && <p className="export-note">
        未选择{effectiveLanguage === 'zh-CN' ? '英语' : '中文'}参考音色，本次仅导出{effectiveLanguage === 'zh-CN' ? '中文' : '英语'}。
      </p>}
      {!IS_PAGES_BUILD && !missingVoiceForSelection && audibleCount === 0 && <p className="error-note" role="alert">
        当前所选范围和语种下没有可朗读的文案。
      </p>}
      {alignedTooLong && <p className="error-note" role="alert">
        对齐后的分镜总时长超过 20 分钟。请缩短区间或冷却时间，或改用「仅语音拼接」。
      </p>}

      <details className="advanced-panel ai-export-preview">
        <summary>预览朗读文案（{audibleCount} {scope === 'scene' ? '项' : '段'}）</summary>
        <ul>
          {previewItems.map(item => <li key={item.id} className={item.muted ? 'muted' : undefined}>
            <strong>{item.label}</strong>
            {item.muted ? <span>静音跳过</span> : <>
              {languageMode !== 'en-US' && <p><b>中</b>{item.zh || '（空）'}{!voiceProfiles['zh-CN'] && '（未选音色）'}</p>}
              {languageMode !== 'zh-CN' && <p><b>英</b>{item.en || '（空）'}{!voiceProfiles['en-US'] && '（未选音色）'}</p>}
            </>}
          </li>)}
        </ul>
      </details>

      {error && <p className="error-note" role="alert">{error}</p>}

      {result && <div className="ai-export-result" role="status">
        <div className="ai-export-result-head">
          <strong>已生成：{result.filename}</strong>
          <span>{secondsFormat.format(result.seconds)} 秒</span>
        </div>
        <audio ref={audioRef} controls preload="metadata" aria-label="试听已导出的 AI 音频" src={result.url}/>
        <button className="button secondary" type="button" onClick={() => saveBlob(result.file, formatExportFilename(audioNaming))}>
          <Download size={14} aria-hidden="true"/>重新下载 WAV
        </button>
      </div>}

      <div className="modal-actions">
        {!progress && <button className="button secondary" type="button" onClick={onClose}>返回</button>}
        <button className="button primary" type="button" disabled={!canExport} onClick={() => void handleExport()}>
          <Download size={16} aria-hidden="true"/>{busy ? '正在生成…' : '导出 AI 音频 WAV'}
        </button>
      </div>
    </section>
  </div>;
}
