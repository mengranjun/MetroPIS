/** 音频工作台界面，负责素材导入、编排、试听和应用阶段队列。 */
import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { createPortal } from 'react-dom';
import { ArrowDown, ArrowUp, Download, FolderOpen, Headphones, LoaderCircle, Music2, Play, Plus, Trash2, Upload, X } from 'lucide-react';
import { LINES, PRESETS } from './data';
import { IS_PAGES_BUILD } from './deployment';
import { createAudioQueueItem, getAudioFallbackLanguage, importAudioFiles, inferAudioMetadata, loadAudioLibrary, removeAudioAsset, renderAudioQueue, resolveAudioQueue, saveAudioLibrary, sortAudioAssets, type AudioAsset, type AudioAssetSort, type AudioLibraryState, type AudioMetadata, type AudioQueueContext, type AudioQueueItem } from './audio-library';
import './audio-workbench.css';

interface AudioWorkbenchProps {
  line: string;
  presetId: string;
  context: AudioQueueContext;
  phaseContexts: Record<AudioQueueContext['phase'], AudioQueueContext>;
  onApply: (file: File | null, library: AudioLibraryState) => void;
  onNotice?: (message: string) => void;
}

const emptyMetadata = (): AudioMetadata => ({ line: '', preset: '', language: '', recordedAt: '', note: '' });
const preferenceKey = 'sh-pis-audio-workbench-v1';
const audioAccept = 'audio/*,.wav,.mp3,.ogg,.m4a,.flac,.aac,.opus,.webm,.aiff,.aif';
const queuePhase = (item: AudioQueueItem) => item.phase ?? 'next';
const phaseLabel = (phase: AudioQueueContext['phase']) => phase === 'arriving' ? '到站播报队列' : '预备播报队列';
// Shared across tab mounts so reopening waits for the last edit to reach IndexedDB.
let libraryWriteChain: Promise<void> = Promise.resolve();
const sortOptions: [AudioAssetSort, string][] = [['name-asc', '文件名 · 拼音 A → Z'], ['name-desc', '文件名 · 拼音 Z → A'], ['imported-desc', '导入时间 · 最新优先'], ['imported-asc', '导入时间 · 最早优先'], ['modified-desc', '文件修改时间 · 最新优先'], ['modified-asc', '文件修改时间 · 最早优先']];
interface Preferences { selectedId: string; search: string; sort: AudioAssetSort; prioritize: boolean; batch: AudioMetadata }

function readPreferences(): Preferences {
  const fallback: Preferences = { selectedId: '', search: '', sort: 'name-asc', prioritize: true, batch: emptyMetadata() };
  try {
    const saved = JSON.parse(localStorage.getItem(preferenceKey) || '{}') as Partial<Preferences>;
    return {
      selectedId: typeof saved.selectedId === 'string' ? saved.selectedId : '',
      search: typeof saved.search === 'string' ? saved.search : '',
      sort: sortOptions.some(([value]) => value === saved.sort) ? saved.sort! : fallback.sort,
      prioritize: typeof saved.prioritize === 'boolean' ? saved.prioritize : true,
      batch: Object.fromEntries(Object.keys(fallback.batch).map(key => [key, typeof saved.batch?.[key as keyof AudioMetadata] === 'string' ? saved.batch[key as keyof AudioMetadata] : ''])) as unknown as AudioMetadata,
    };
  } catch { return fallback; }
}

function dateLabel(timestamp: number) { return new Date(timestamp).toLocaleString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }); }
function sizeLabel(bytes: number) { return bytes < 1024 * 1024 ? `${Math.ceil(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`; }
function errorMessage(error: unknown) { return error instanceof Error ? error.message : '音频操作失败，请重试。'; }
function presetLabel(id: string) { const preset = PRESETS.find(item => item.id === id); return preset ? `${id} · ${preset.nicknames?.join(' / ') || preset.alias}` : id; }
function downloadFile(file: File) {
  const url = URL.createObjectURL(file), anchor = document.createElement('a');
  anchor.href = url; anchor.download = file.name; anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 3000);
}

function MetadataFields({ value, prefix, onChange }: { value: AudioMetadata; prefix: '批量' | '素材'; onChange: (value: AudioMetadata) => void }) {
  const set = (key: keyof AudioMetadata, text: string) => onChange({ ...value, [key]: text });
  return <div className="aw-metadata-grid">
    <label><span>线路</span><input aria-label={`${prefix}线路`} placeholder="例如 6" list="aw-lines" value={value.line} onChange={event => set('line', event.target.value)} /></label>
    <label><span>车型</span><input aria-label={`${prefix}车型`} placeholder="例如 06C02" list="aw-presets" value={value.preset} onChange={event => set('preset', event.target.value)} /></label>
    <label><span>语言</span><input aria-label={`${prefix}语言`} placeholder="中文 / 英文 / 双语" list="aw-languages" value={value.language} onChange={event => set('language', event.target.value)} /></label>
    <label><span>录制日期</span><input aria-label={`${prefix}录制日期`} type="date" value={value.recordedAt} onChange={event => set('recordedAt', event.target.value)} /></label>
    <label className="aw-note-field"><span>备注</span><textarea aria-label={`${prefix}备注`} rows={2} placeholder={prefix === '批量' ? '此后导入的文件统一附加此备注' : '录制地点、方向、站名或剪辑说明'} value={value.note} onChange={event => set('note', event.target.value)} /></label>
  </div>;
}

export function AudioWorkbench({ line, presetId, context, phaseContexts, onApply, onNotice }: AudioWorkbenchProps) {
  const [open, setOpen] = useState(false);
  const [library, setLibrary] = useState<AudioLibraryState>({ assets: [], queue: [] });
  const [preferences, setPreferences] = useState(readPreferences);
  const [loaded, setLoaded] = useState(false), [loadAttempt, setLoadAttempt] = useState(0);
  const [error, setError] = useState(''), [preferenceError, setPreferenceError] = useState('');
  const [status, setStatus] = useState(''), [saveStatus, setSaveStatus] = useState('正在读取音频库…');
  const [importing, setImporting] = useState(false), [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false), [progress, setProgress] = useState(0);
  const [preview, setPreview] = useState<{ url: string; name: string } | null>(null);
  const [activePhase, setActivePhase] = useState<AudioQueueContext['phase']>(context.phase);
  const inputRef = useRef<HTMLInputElement>(null), launcherRef = useRef<HTMLButtonElement>(null), dialogRef = useRef<HTMLElement>(null), audioRef = useRef<HTMLAudioElement>(null);
  const controllerRef = useRef<AbortController | null>(null), saveVersion = useRef(0), importLock = useRef(false);
  const assetsById = useMemo(() => new Map(library.assets.map(asset => [asset.id, asset])), [library.assets]);
  const selected = assetsById.get(preferences.selectedId);
  const filteredAssets = useMemo(() => {
    const query = preferences.search.trim().toLocaleLowerCase();
    const filtered = library.assets.filter(asset => !query || [asset.name, ...Object.values(asset.metadata), presetLabel(asset.metadata.preset)].join(' ').toLocaleLowerCase().includes(query));
    return sortAudioAssets(filtered, preferences.sort, { line, preset: presetId, prioritizeMatches: preferences.prioritize });
  }, [library.assets, preferences.search, preferences.sort, preferences.prioritize, line, presetId]);
  const activeQueue = library.queue.filter(item => queuePhase(item) === activePhase);
  const enabledCount = activeQueue.filter(item => item.enabled).length;
  const previewContext = phaseContexts[activePhase];
  const resolvedPreviewCount = resolveAudioQueue(library.queue, previewContext).length;

  useEffect(() => { setActivePhase(context.phase); }, [context.phase]);

  useEffect(() => {
    controllerRef.current?.abort();
    setPreview(null);
  }, [context.phase, context.station, context.stationEn, context.messageZh, context.messageEn, previewContext.messageZh, previewContext.messageEn]);

  useEffect(() => {
    let active = true;
    setLoaded(false); setSaveStatus('正在读取音频库…'); setError('');
    libraryWriteChain.catch(() => {}).then(() => loadAudioLibrary()).then(next => {
      if (!active) return;
      setLibrary(next); setLoaded(true); setSaveStatus('已保存到此浏览器');
      setPreferences(previous => ({ ...previous, selectedId: next.assets.some(asset => asset.id === previous.selectedId) ? previous.selectedId : next.assets[0]?.id || '' }));
    }).catch(reason => { if (active) { setError(`音频库读取失败：${errorMessage(reason)}`); setSaveStatus('读取失败'); } });
    return () => { active = false; };
  }, [loadAttempt]);

  useEffect(() => {
    if (!loaded) return;
    const version = ++saveVersion.current;
    setSaveStatus('正在保存…');
    libraryWriteChain = libraryWriteChain.catch(() => {}).then(() => saveAudioLibrary(library));
    void libraryWriteChain.then(() => { if (version === saveVersion.current) setSaveStatus('已保存到此浏览器'); }).catch(reason => {
      if (version === saveVersion.current) { setSaveStatus('保存失败'); setError(`音频库保存失败：${errorMessage(reason)}。请检查浏览器存储空间后重试。`); }
    });
  }, [library, loaded]);

  useEffect(() => {
    try { localStorage.setItem(preferenceKey, JSON.stringify(preferences)); setPreferenceError(''); }
    catch { setPreferenceError('工作台偏好无法保存；素材和队列仍通过音频库存储。'); }
  }, [preferences]);

  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    dialogRef.current?.querySelector<HTMLButtonElement>('button')?.focus();
    const keyboard = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); closeWorkbench(); }
      if (event.key !== 'Tab') return;
      const elements = [...(dialogRef.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled):not([hidden]), select:not(:disabled), textarea:not(:disabled), audio[controls], summary, [tabindex="0"]') || [])].filter(element => element.getClientRects().length > 0);
      const first = elements[0], last = elements.at(-1);
      if (event.shiftKey && (document.activeElement === first || !dialogRef.current?.contains(document.activeElement))) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    };
    document.addEventListener('keydown', keyboard);
    return () => { document.body.style.overflow = previousOverflow; document.removeEventListener('keydown', keyboard); launcherRef.current?.focus(); };
  }, [open]);

  useEffect(() => {
    if (!preview) return;
    void audioRef.current?.play().catch(() => setStatus('音频已就绪，请使用播放器开始试听。'));
    return () => URL.revokeObjectURL(preview.url);
  }, [preview]);
  useEffect(() => () => { controllerRef.current?.abort(); }, []);

  function closeWorkbench() { controllerRef.current?.abort(); setPreview(null); setOpen(false); }
  function patchPreferences(patch: Partial<Preferences>) { setPreferences(previous => ({ ...previous, ...patch })); }
  function updateAssetMetadata(metadata: AudioMetadata) {
    if (!selected) return;
    setLibrary(previous => ({ ...previous, assets: previous.assets.map(asset => asset.id === selected.id ? { ...asset, metadata } : asset) }));
  }
  function updateQueue(id: string, patch: Partial<AudioQueueItem>) {
    setLibrary(previous => ({ ...previous, queue: previous.queue.map(item => item.id === id ? { ...item, ...patch } : item) }));
  }
  function moveQueue(index: number, direction: -1 | 1) {
    setLibrary(previous => {
      const queue = [...previous.queue], indices = queue.flatMap((item, position) => queuePhase(item) === activePhase ? [position] : []), target = index + direction;
      if (target < 0 || target >= indices.length) return previous;
      [queue[indices[index]], queue[indices[target]]] = [queue[indices[target]], queue[indices[index]]];
      return { ...previous, queue };
    });
  }
  async function importFiles(files: File[]) {
    if (!files.length || !loaded || busy || importLock.current) return;
    importLock.current = true; setImporting(true); setError(''); setStatus(`正在导入 ${files.length} 个音频…`);
    try {
      const imported = await importAudioFiles(files, preferences.batch);
      setLibrary(previous => ({ ...previous, assets: [...previous.assets, ...imported] }));
      patchPreferences({ selectedId: imported[0]?.id || preferences.selectedId });
      setStatus(`已导入 ${imported.length} 个音频，可加入播报队列。`);
    } catch (reason) { setError(errorMessage(reason)); setStatus('导入未完成，请检查文件后重试。'); }
    finally { importLock.current = false; setImporting(false); }
  }
  function dragFiles(event: DragEvent) {
    if (![...event.dataTransfer.types].includes('Files')) return;
    event.preventDefault(); event.dataTransfer.dropEffect = 'copy'; setDragging(true);
  }
  function leaveFiles(event: DragEvent) {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
  }
  function dropFiles(event: DragEvent) { event.preventDefault(); event.stopPropagation(); setDragging(false); void importFiles([...event.dataTransfer.files]); }
  function previewAsset(asset: AudioAsset) { setPreview({ url: URL.createObjectURL(asset.blob), name: asset.name }); setStatus('正在试听素材'); }
  async function compile(action: 'preview' | 'apply' | 'download') {
    if (controllerRef.current || importing) return;
    const controller = new AbortController(); controllerRef.current = controller;
    setBusy(true); setProgress(0); setError(''); setStatus('正在解码并合成队列…'); setPreview(null);
    try {
      const compileContext = action === 'apply' ? context : previewContext;
      if (!resolveAudioQueue(library.queue, compileContext).length) {
        if (action === 'apply') { onApply(null, library); setStatus('当前场景队列为空，已应用静音'); onNotice?.('播报队列已应用；当前场景没有匹配音频，将保持静音。'); }
        else setStatus('当前站点没有可播放的队列项');
        return;
      }
      const file = await renderAudioQueue(library.assets, library.queue, controller.signal, setProgress, compileContext);
      if (controller.signal.aborted) return;
      if (action === 'preview') { setPreview({ url: URL.createObjectURL(file), name: phaseLabel(activePhase) }); setStatus('队列已合成，正在试听'); }
      else if (action === 'apply') { onApply(file, library); setStatus('队列已应用到动画'); onNotice?.('两组播报队列已应用，播放及 MP4 导出将按当前阶段和站点选择音频。'); }
      else { downloadFile(file); setStatus('队列 WAV 已生成并开始下载'); }
    } catch (reason) { if (controller.signal.aborted) setStatus('已取消队列合成'); else { setError(errorMessage(reason)); setStatus('队列合成失败'); } }
    finally { if (controllerRef.current === controller) { controllerRef.current = null; setBusy(false); } }
  }

  return <>
    <section className="aw-launcher" aria-label="音频素材库入口">
      <div className="aw-launcher-heading"><Music2 size={18} /><div><strong>音频素材与播报队列</strong><small>{library.assets.length} 个素材 · {library.queue.length} 项队列</small></div></div>
      <button ref={launcherRef} type="button" className="aw-button aw-primary aw-open" aria-label="打开音频工作台" onClick={() => setOpen(true)}><FolderOpen size={16} />打开音频工作台</button>
      <div className={`aw-mini-drop ${dragging ? 'aw-dragging' : ''}`} onDragOver={dragFiles} onDragLeave={leaveFiles} onDrop={event => { setOpen(true); dropFiles(event); }}><Upload size={15} /><span>可将多个音频拖到这里</span></div>
      {(error || preferenceError) && !open && <p className="aw-error" role="alert">{error || preferenceError}</p>}
    </section>
    {open && createPortal(<div className="aw-backdrop">
      <section ref={dialogRef} className={`aw-dialog ${dragging ? 'aw-dialog-dragging' : ''}`} role="dialog" aria-modal="true" aria-labelledby="aw-title" onDragOver={dragFiles} onDragLeave={leaveFiles} onDrop={dropFiles}>
        <header className="aw-header"><div className="aw-title-wrap"><span className="aw-title-icon"><Headphones size={23} /></span><div><span className="aw-eyebrow">AUDIO WORKBENCH</span><h2 id="aw-title">音频素材与播报队列</h2><p>编排预备与到站播报 · 窗口任意位置均可拖入音频</p></div></div><button type="button" className="aw-icon-button" aria-label="关闭音频工作台" onClick={closeWorkbench}><X size={22} /></button></header>
        <div className="aw-context"><span>当前场景 <strong>{line} 号线 · {presetLabel(presetId)} · {context.station || '未填写站名'} · {context.phase === 'arriving' ? '到站' : '预备播报'}</strong></span><span className={saveStatus === '保存失败' ? 'aw-error-text' : ''} role="status">{saveStatus}</span></div>
        {(error || preferenceError) && <div className="aw-error" role="alert">{error || preferenceError}{!loaded && <button type="button" className="aw-text-button" onClick={() => setLoadAttempt(value => value + 1)}>重新读取</button>}{loaded && saveStatus === '保存失败' && <button type="button" className="aw-text-button" onClick={() => { setError(''); setLibrary(previous => ({ ...previous })); }}>重试保存</button>}</div>}
        <div className="aw-body"><fieldset className="aw-controls" disabled={busy || importing || !loaded}>
          <legend className="aw-sr-only">素材管理与队列编排</legend>
          <div className="aw-import-panel">
            <div data-testid="audio-import-dropzone" className={`aw-import-drop ${dragging ? 'aw-dragging' : ''}`}>
              <Upload size={22} /><strong>{importing ? '正在导入…' : '拖入多个音频文件'}</strong><span>MP3 / WAV / M4A / OGG 等 · 单个最大 100 MB</span><button type="button" className="aw-button" onClick={() => inputRef.current?.click()}><Plus size={14} />选择文件</button>
              <input ref={inputRef} type="file" accept={audioAccept} multiple hidden aria-label="批量导入音频文件" onChange={event => { void importFiles([...event.target.files || []]); event.target.value = ''; }} />
            </div>
            <details className="aw-batch" open><summary>导入时批量填写信息 <span>留空时从文件名识别</span></summary><MetadataFields prefix="批量" value={preferences.batch} onChange={batch => patchPreferences({ batch })} /></details>
          </div>
          <div className="aw-columns">
            <section className="aw-assets" aria-label="素材库">
              <div className="aw-section-heading"><h3>素材库 <span>{library.assets.length}</span></h3><span className="aw-hint">原始音频保存在此浏览器</span></div>
              <label className="aw-search"><span className="aw-sr-only">搜索音频素材</span><input aria-label="搜索音频素材" type="search" placeholder="搜索文件名、车型、语言或备注…" value={preferences.search} onChange={event => patchPreferences({ search: event.target.value })} /></label>
              <div className="aw-list-tools"><select aria-label="素材排序" value={preferences.sort} onChange={event => patchPreferences({ sort: event.target.value as AudioAssetSort })}>{sortOptions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select><label className="aw-checkbox"><input type="checkbox" aria-label="优先当前线路和车型" checked={preferences.prioritize} onChange={event => patchPreferences({ prioritize: event.target.checked })} />优先当前线路 / 车型</label></div>
              <div className="aw-asset-list">
                {filteredAssets.length ? filteredAssets.map(asset => <div data-testid="audio-asset-row" key={asset.id} className={`aw-asset-row ${asset.id === selected?.id ? 'aw-selected' : ''}`}>
                  <button type="button" className="aw-asset-select" aria-label={`编辑素材 ${asset.name}`} aria-pressed={asset.id === selected?.id} onClick={() => patchPreferences({ selectedId: asset.id })}><span className="aw-file-icon"><Music2 size={17} /></span><span><strong>{asset.name}</strong><small>{[asset.metadata.line && `${asset.metadata.line} 号线`, asset.metadata.preset, asset.metadata.language, asset.metadata.recordedAt].filter(Boolean).join(' · ') || '待填写素材信息'}</small><small>导入 {dateLabel(asset.importedAt)} · {sizeLabel(asset.blob.size)}</small></span></button>
                  <button type="button" className="aw-icon-button" aria-label={`加入队列 ${asset.name}`} title={`加入${phaseLabel(activePhase)}，可重复添加`} onClick={() => { setLibrary(previous => ({ ...previous, queue: [...previous.queue, { ...createAudioQueueItem(asset.id), phase: activePhase, fallbackLanguage: 'zh-CN' }] })); setStatus(`已加入${phaseLabel(activePhase)}`); }}><Plus size={18} /></button>
                </div>) : <div className="aw-empty"><Music2 size={27} /><strong>{preferences.search ? '没有找到匹配素材' : '从第一段实录开始'}</strong><p>{preferences.search ? '试试其他文件名或备注关键词。' : '拖入音频后，可填写车型、语言与备注。'}</p></div>}
              </div>
              {selected && <div className="aw-detail"><div className="aw-detail-heading"><div><h4 title={selected.name}>{selected.name}</h4><p>修改时间 {dateLabel(selected.lastModified)}</p></div><button type="button" className="aw-button aw-small" aria-label={`试听素材 ${selected.name}`} onClick={() => previewAsset(selected)}><Play size={13} />试听</button></div><MetadataFields prefix="素材" value={selected.metadata} onChange={updateAssetMetadata} /><div className="aw-detail-actions"><button type="button" className="aw-text-button" onClick={() => updateAssetMetadata(inferAudioMetadata(selected.name))}>重新从文件名识别</button><button type="button" className="aw-text-button aw-danger" onClick={() => { setLibrary(previous => removeAudioAsset(previous, selected.id)); setPreview(null); patchPreferences({ selectedId: library.assets.find(asset => asset.id !== selected.id)?.id || '' }); setStatus('素材及其队列引用已删除'); }}><Trash2 size={13} />删除所选素材</button></div><p className="aw-detail-note">删除素材会一并移除队列中引用它的项目。</p></div>}
            </section>
            <section className="aw-queue" aria-label="播报队列">
              <div className="aw-phase-tabs" role="tablist" aria-label="播报阶段队列">{(['next', 'arriving'] as const).map(phase => <button key={phase} id={`aw-tab-${phase}`} type="button" role="tab" aria-label={phaseLabel(phase)} aria-selected={activePhase === phase} aria-controls="aw-phase-panel" className={activePhase === phase ? 'aw-active' : ''} onClick={() => { setActivePhase(phase); setPreview(null); }}>{phaseLabel(phase)}<span>{library.queue.filter(item => queuePhase(item) === phase).length}</span></button>)}</div>
              <div className="aw-section-heading"><h3>{phaseLabel(activePhase)} <span>{activeQueue.length}</span></h3><button type="button" className="aw-text-button aw-danger" disabled={!activeQueue.length} onClick={() => { setLibrary(previous => ({ ...previous, queue: previous.queue.filter(item => queuePhase(item) !== activePhase) })); setStatus(`${phaseLabel(activePhase)}已清空，素材和另一队列保留`); }}>清空队列</button></div>
              <p className="aw-queue-intro">加入素材、清空和排序仅作用于此队列。等待位于每段之前，取消勾选可跳过。{IS_PAGES_BUILD && '网页会跳过站点不匹配的录音。系统语音替代需要本地版。'}</p>
              <div id="aw-phase-panel" role="tabpanel" aria-labelledby={`aw-tab-${activePhase}`} className="aw-queue-list">
                {activeQueue.length ? activeQueue.map((item, index) => {
                  const asset = assetsById.get(item.assetId);
                  const fallbackLanguage = asset ? getAudioFallbackLanguage(item, asset) : item.fallbackLanguage || 'zh-CN';
                  return <div data-testid="audio-queue-row" key={item.id} className={`aw-queue-row ${!item.enabled ? 'aw-skipped' : ''}`}>
                    <div className="aw-queue-title"><label className="aw-checkbox"><input type="checkbox" aria-label={`启用第 ${index + 1} 项`} checked={item.enabled} onChange={event => updateQueue(item.id, { enabled: event.target.checked })} /><span className="aw-queue-number">{String(index + 1).padStart(2, '0')}</span></label><strong title={asset?.name}>{asset?.name || '素材已丢失'}</strong><button type="button" className="aw-icon-button" aria-label={`移除第 ${index + 1} 项`} onClick={() => setLibrary(previous => ({ ...previous, queue: previous.queue.filter(entry => entry.id !== item.id) }))}><X size={15} /></button></div>
                    <div className="aw-queue-controls"><label>等待 <input aria-label={`第 ${index + 1} 项等待秒数`} type="number" min={0} max={600} step={.1} value={item.delayBefore} onChange={event => updateQueue(item.id, { delayBefore: Math.max(0, Math.min(600, Number(event.target.value) || 0)) })} /> 秒</label><label>音量 <input aria-label={`第 ${index + 1} 项音量百分比`} type="number" min={0} max={200} step={5} value={Math.round(item.volume * 100)} onChange={event => updateQueue(item.id, { volume: Math.max(0, Math.min(200, Number(event.target.value) || 0)) / 100 })} /> %</label><div className="aw-reorder"><button type="button" className="aw-icon-button" disabled={index === 0} aria-label={`上移第 ${index + 1} 项`} onClick={() => moveQueue(index, -1)}><ArrowUp size={14} /></button><button type="button" className="aw-icon-button" disabled={index === activeQueue.length - 1} aria-label={`下移第 ${index + 1} 项`} onClick={() => moveQueue(index, 1)}><ArrowDown size={14} /></button></div></div>
                    <div className="aw-queue-rules">
                      <div className="aw-rule-station"><label className="aw-checkbox"><input type="checkbox" aria-label={`第 ${index + 1} 项终点标签`} checked={item.terminalTag ?? false} onChange={event => updateQueue(item.id, { terminalTag: event.target.checked })} />终点标签</label><label>适用站点<input aria-label={`第 ${index + 1} 项站点`} list="stations" placeholder="留空适用于所有站点" value={item.station ?? ''} onChange={event => updateQueue(item.id, { station: event.target.value })} /></label></div>
                      <label className="aw-mismatch">站点不匹配时<select aria-label={`第 ${index + 1} 项站点不匹配时`} value={item.mismatch ?? 'skip'} onChange={event => updateQueue(item.id, { mismatch: event.target.value as 'skip' | 'speak' })}><option value="skip">跳过此项（含等待）</option><option value="speak" disabled={IS_PAGES_BUILD}>{IS_PAGES_BUILD ? '系统语音替代实录（本地版）' : '系统语音替代实录'}</option></select></label>
                      {item.mismatch === 'speak' && <div className="aw-speech-fields"><label>替代文本<input aria-label={`第 ${index + 1} 项语音替代文本`} placeholder="{station}" value={item.fallbackText ?? ''} onChange={event => updateQueue(item.id, { fallbackText: event.target.value })} /></label><label>语言<select aria-label={`第 ${index + 1} 项语音替代语言`} value={fallbackLanguage} onChange={event => updateQueue(item.id, { fallbackLanguage: event.target.value })}><option value="zh-CN">中文</option><option value="en-US">英文</option>{!['zh-CN', 'en-US'].includes(fallbackLanguage) && <option value={fallbackLanguage}>{fallbackLanguage}</option>}</select></label><p>{'留空读当前站名。变量：{station} 中文站名 · {stationEn} 英文站名 · {messageZh} 中文播报 · {messageEn} 英文播报。仍保留此项等待和音量。'}</p></div>}
                    </div>
                  </div>;
                }) : <div className="aw-empty"><Headphones size={30} /><strong>编排一段完整播报</strong><p>点击素材旁的 + 添加音频。<br />同一素材可多次使用。</p></div>}
              </div>
              <div className="aw-queue-summary"><span>{enabledCount} 项启用 · {activeQueue.length - enabledCount} 项停用 · 当前站匹配 {resolvedPreviewCount} 项</span><span>等待共 {resolveAudioQueue(library.queue, previewContext).reduce((sum, item) => sum + item.delayBefore, 0).toFixed(1)} 秒</span></div>
              <p className="aw-format-note">终点标签仅作标记。站点按中文站名匹配，忽略两端空格。试听和下载使用当前标签页；应用保存两组队列，并随动画阶段、站点自动选择。编排更改后需重新应用。单声道 WAV 最长 10 分钟。</p>
            </section>
          </div>
        </fieldset></div>
        <footer className="aw-footer">
          <div className="aw-feedback">{busy ? <><div className="aw-progress"><span style={{ width: `${progress * 100}%` }} /></div><span role="status"><LoaderCircle size={14} className="aw-spin" />正在合成 {Math.round(progress * 100)}%</span></> : <span role="status">{status || '素材与队列自动保存，可随时关闭后继续。'}</span>}{preview && <div className="aw-player"><span title={preview.name}>{preview.name}</span><audio ref={audioRef} controls src={preview.url} aria-label={`音频试听 ${preview.name}`} onError={() => setError('音频无法播放，请检查文件格式，或尝试重新导入 WAV / MP3。')} /><button type="button" className="aw-icon-button" aria-label="停止试听" onClick={() => setPreview(null)}><X size={14} /></button></div>}</div>
          <div className="aw-footer-actions">{busy ? <button type="button" className="aw-button" onClick={() => controllerRef.current?.abort()}>取消合成</button> : <><button type="button" className="aw-button" disabled={!loaded || !resolvedPreviewCount || importing} onClick={() => void compile('preview')}><Play size={14} />试听队列</button><button type="button" className="aw-button" aria-label="下载队列 WAV" disabled={!loaded || !resolvedPreviewCount || importing} onClick={() => void compile('download')}><Download size={14} />下载 WAV</button><button type="button" className="aw-button aw-primary" disabled={!loaded || importing} onClick={() => void compile('apply')}><Headphones size={15} />合成并应用到动画</button></>}</div>
        </footer>
        <datalist id="aw-lines">{LINES.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</datalist><datalist id="aw-presets">{PRESETS.map(item => <option key={item.id} value={item.id}>{presetLabel(item.id)}</option>)}</datalist><datalist id="aw-languages"><option value="中文" /><option value="英文" /><option value="双语" /></datalist>
      </section>
    </div>, document.body)}
  </>;
}
