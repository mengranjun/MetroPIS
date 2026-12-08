/** 音频工作台界面，负责素材导入、编排、试听和应用阶段队列。 */
import { useEffect, useId, useImperativeHandle, useMemo, useRef, useState, type DragEvent, type KeyboardEvent as ReactKeyboardEvent, type Ref } from 'react';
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
  stationOptions: readonly { zh: string }[];
  onApply: (file: File | null, library: AudioLibraryState) => void;
  onNotice?: (message: string) => void;
  ref?: Ref<AudioWorkbenchHandle>;
}

export interface AudioWorkbenchHandle {
  snapshot: () => Promise<AudioLibraryState>;
  restoreProjectQueue: (incoming: AudioLibraryState) => Promise<void>;
}

const emptyMetadata = (): AudioMetadata => ({ line: '', preset: '', language: '', recordedAt: '', note: '' });
const preferenceKey = 'sh-pis-audio-workbench-v1';
const audioAccept = 'audio/*,.wav,.mp3,.ogg,.m4a,.flac,.aac,.opus,.webm,.aiff,.aif';
const compactWorkbench = '(max-width: 700px), (max-width: 950px) and (max-height: 520px) and (orientation: landscape) and (pointer: coarse)';
const phases = ['next', 'arriving'] as const;
const queuePhase = (item: AudioQueueItem) => item.phase ?? 'next';
const phaseLabel = (phase: AudioQueueContext['phase']) => phase === 'arriving' ? '到站播报队列' : '预备播报队列';
// Shared across tab mounts so reopening waits for the last edit to reach IndexedDB.
let libraryWriteChain: Promise<void> = Promise.resolve();
const sortOptions: [AudioAssetSort, string][] = [['name-asc', '文件名 · 拼音 A → Z'], ['name-desc', '文件名 · 拼音 Z → A'], ['imported-desc', '导入时间 · 最新优先'], ['imported-asc', '导入时间 · 最早优先'], ['modified-desc', '文件修改时间 · 最新优先'], ['modified-asc', '文件修改时间 · 最早优先']];
interface Preferences { selectedId: string; search: string; sort: AudioAssetSort; prioritize: boolean; batch: AudioMetadata }
interface ImportBatch { files: File[]; metadata: AudioMetadata }
interface RemovedEntry<T> { item: T; index: number }
interface Removal {
  message: string;
  asset?: RemovedEntry<AudioAsset>;
  queue: RemovedEntry<AudioQueueItem>[];
}

function restoreEntries<T>(entries: T[], removed: RemovedEntry<T>[]) {
  const restored = [...entries];
  for (const { item, index } of removed) restored.splice(index, 0, item);
  return restored;
}

function mergeProjectQueue(previous: AudioLibraryState, project: AudioLibraryState): AudioLibraryState {
  const assets = new Map(previous.assets.map(asset => [asset.id, asset]));
  for (const asset of project.assets) assets.set(asset.id, asset);
  return { assets: [...assets.values()], queue: project.queue };
}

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

export function AudioWorkbench({ line, presetId, context, phaseContexts, stationOptions, onApply, onNotice, ref }: AudioWorkbenchProps) {
  const [open, setOpen] = useState(false);
  const [compactView, setCompactView] = useState<'assets' | 'queue'>('assets');
  const [batchExpanded, setBatchExpanded] = useState(false);
  const [library, setLibrary] = useState<AudioLibraryState>({ assets: [], queue: [] });
  const [removal, setRemoval] = useState<Removal | null>(null);
  const [preferences, setPreferences] = useState(readPreferences);
  const [loaded, setLoaded] = useState(false), [loadAttempt, setLoadAttempt] = useState(0);
  const [error, setError] = useState(''), [importError, setImportError] = useState('');
  const [storageError, setStorageError] = useState(''), [preferenceError, setPreferenceError] = useState('');
  const [status, setStatus] = useState(''), [saveStatus, setSaveStatus] = useState('正在读取音频库…');
  const [importing, setImporting] = useState(false), [dragging, setDragging] = useState(false);
  const [waitingFiles, setWaitingFiles] = useState(0);
  const [busy, setBusy] = useState(false), [progress, setProgress] = useState(0);
  const [preview, setPreview] = useState<{ url: string; name: string } | null>(null);
  const [activePhase, setActivePhase] = useState<AudioQueueContext['phase']>(context.phase);
  const id = useId();
  const stationListId = `${id}-stations`;
  const phasePanelId = `${id}-phase`;
  const bodyRef = useRef<HTMLDivElement>(null), assetsViewRef = useRef<HTMLButtonElement>(null), undoRef = useRef<HTMLButtonElement>(null);
  const cancelCompileRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null), launcherRef = useRef<HTMLButtonElement>(null), dialogRef = useRef<HTMLElement>(null), audioRef = useRef<HTMLAudioElement>(null);
  const controllerRef = useRef<AbortController | null>(null), saveVersion = useRef(0), importLock = useRef(false);
  const pendingBatches = useRef<ImportBatch[]>([]);
  const projectRestore = useRef<Promise<AudioLibraryState> | null>(null);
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
  const resolvedQueue = resolveAudioQueue(library.queue, previewContext);
  const resolvedPreviewCount = resolvedQueue.length;
  const feedbackError = [storageError, error, importError, preferenceError].filter(Boolean).join(' ');

  useImperativeHandle(ref, () => ({
    snapshot: async () => {
      if (loaded) return library;
      await libraryWriteChain.catch(() => {});
      return loadAudioLibrary();
    },
    restoreProjectQueue: async incoming => {
      const write = libraryWriteChain.catch(() => {}).then(async () => {
        const previous = await loadAudioLibrary();
        const restored = mergeProjectQueue(previous, incoming);
        await saveAudioLibrary(restored);
        return restored;
      });
      projectRestore.current = write;
      libraryWriteChain = write.then(() => {}, () => {});
      try {
        const restored = await write;
        setLibrary(previous => mergeProjectQueue(previous, restored));
        setRemoval(null);
        setLoaded(true);
      } finally {
        projectRestore.current = null;
      }
    },
  }), [library, loaded]);

  useEffect(() => { setActivePhase(context.phase); }, [context.phase]);

  useEffect(() => {
    controllerRef.current?.abort();
    setPreview(null);
  }, [activePhase, context.phase, context.station, context.stationEn, context.messageZh, context.messageEn, previewContext.messageZh, previewContext.messageEn]);

  useEffect(() => {
    let active = true;
    setLoaded(false); setSaveStatus('正在读取音频库…'); setStorageError('');
    libraryWriteChain.catch(() => {}).then(() => loadAudioLibrary()).then(next => {
      if (!active) return;
      setLibrary(next); setLoaded(true); setSaveStatus('已保存到此浏览器');
      setPreferences(previous => ({ ...previous, selectedId: next.assets.some(asset => asset.id === previous.selectedId) ? previous.selectedId : next.assets[0]?.id || '' }));
    }).catch(reason => { if (active) { setStorageError(`音频库读取失败：${errorMessage(reason)}`); setSaveStatus('读取失败'); } });
    return () => { active = false; };
  }, [loadAttempt]);

  useEffect(() => { if (loaded) void drainImports(); }, [loaded]);

  useEffect(() => {
    if (!loaded) return;
    const version = ++saveVersion.current;
    setSaveStatus('正在保存…');
    libraryWriteChain = libraryWriteChain.catch(() => {}).then(() => saveAudioLibrary(library));
    void libraryWriteChain.then(() => {
      if (version === saveVersion.current) { setSaveStatus('已保存到此浏览器'); setStorageError(''); }
    }).catch(reason => {
      if (version === saveVersion.current) { setSaveStatus('保存失败'); setStorageError(`音频库保存失败：${errorMessage(reason)}。请检查浏览器存储空间后重试。`); }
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
      const elements = [...(dialogRef.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled):not([hidden]), select:not(:disabled), textarea:not(:disabled), audio[controls], summary, [tabindex="0"]') || [])].filter(element => element.getAttribute('tabindex') !== '-1' && element.getClientRects().length > 0);
      const first = elements[0], last = elements.at(-1);
      const edge = event.shiftKey ? first : last;
      if (document.activeElement === edge || !dialogRef.current?.contains(document.activeElement)) {
        event.preventDefault();
        (event.shiftKey ? last : first)?.focus();
      }
    };
    document.addEventListener('keydown', keyboard);
    return () => { document.body.style.overflow = previousOverflow; document.removeEventListener('keydown', keyboard); launcherRef.current?.focus(); };
  }, [open]);

  useEffect(() => {
    if (open && busy && !dialogRef.current?.contains(document.activeElement)) {
      cancelCompileRef.current?.focus({ preventScroll: true });
    }
  }, [open, busy]);

  useEffect(() => {
    if (!preview) return;
    void audioRef.current?.play().catch(() => setStatus('音频已就绪，请使用播放器开始试听。'));
    return () => URL.revokeObjectURL(preview.url);
  }, [preview]);
  useEffect(() => () => { controllerRef.current?.abort(); }, []);
  useEffect(() => { if (removal) undoRef.current?.focus(); }, [removal]);

  function openWorkbench(view = compactView) {
    setCompactView(view);
    setBatchExpanded(!window.matchMedia(compactWorkbench).matches);
    setOpen(true);
  }
  function closeWorkbench() { controllerRef.current?.abort(); setPreview(null); setOpen(false); }
  function showCompactView(view: typeof compactView) {
    setCompactView(view);
    bodyRef.current?.scrollTo({ top: 0 });
  }
  function navigatePhase(event: ReactKeyboardEvent<HTMLDivElement>) {
    const index = phases.indexOf(activePhase);
    let target: AudioQueueContext['phase'];
    switch (event.key) {
      case 'ArrowLeft': target = phases[(index - 1 + phases.length) % phases.length]; break;
      case 'ArrowRight': target = phases[(index + 1) % phases.length]; break;
      case 'Home': target = phases[0]; break;
      case 'End': target = phases[phases.length - 1]; break;
      default: return;
    }
    event.preventDefault();
    setActivePhase(target);
    document.getElementById(`${id}-tab-${target}`)?.focus();
  }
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
  function removeQueueItems(matches: (item: AudioQueueItem) => boolean, message: string) {
    setRemoval({ message, queue: library.queue.flatMap((item, index) => matches(item) ? [{ item, index }] : []) });
    setLibrary(previous => ({ ...previous, queue: previous.queue.filter(item => !matches(item)) }));
    setStatus('');
  }
  function deleteSelectedAsset() {
    if (!selected) return;
    setRemoval({
      message: '素材及引用它的队列项已删除。',
      asset: { item: selected, index: library.assets.indexOf(selected) },
      queue: library.queue.flatMap((item, index) => item.assetId === selected.id ? [{ item, index }] : []),
    });
    setLibrary(previous => removeAudioAsset(previous, selected.id));
    setPreview(null);
    patchPreferences({ selectedId: library.assets.find(asset => asset.id !== selected.id)?.id || '' });
    setStatus('');
  }
  function undoRemoval() {
    if (!removal) return;
    const { asset, queue } = removal;
    setLibrary(previous => ({
      assets: asset ? restoreEntries(previous.assets, [asset]) : previous.assets,
      queue: restoreEntries(previous.queue, queue),
    }));
    if (asset) setPreferences(previous => previous.selectedId ? previous : { ...previous, selectedId: asset.item.id });
    setRemoval(null);
    setStatus('已撤销删除。');
    if (window.matchMedia(compactWorkbench).matches && compactView === 'assets') assetsViewRef.current?.focus();
    else document.getElementById(`${id}-tab-${activePhase}`)?.focus();
  }
  function enqueueImport(files: File[]) {
    if (!files.length) return;
    pendingBatches.current.push({ files, metadata: preferences.batch });
    setWaitingFiles(count => count + files.length);
    void drainImports();
  }
  async function drainImports() {
    if (!loaded || controllerRef.current || importLock.current || !pendingBatches.current.length) return;
    importLock.current = true;
    setImporting(true);
    setImportError('');
    const failures: string[] = [];
    let importedCount = 0, failedCount = 0;
    try {
      for (let batch = pendingBatches.current.shift(); batch; batch = pendingBatches.current.shift()) {
        const { files, metadata } = batch;
        setWaitingFiles(count => count - files.length);
        setStatus(`正在导入 ${files.length} 个音频…`);
        try {
          const imported = await importAudioFiles(files, metadata);
          await projectRestore.current?.catch(() => {});
          setLibrary(previous => ({ ...previous, assets: [...previous.assets, ...imported] }));
          if (imported[0]) patchPreferences({ selectedId: imported[0].id });
          importedCount += imported.length;
        } catch (reason) {
          failedCount += files.length;
          failures.push(errorMessage(reason));
          setImportError(failures.join(' '));
        }
      }
      setStatus(failedCount ? `已导入 ${importedCount} 个音频，${failedCount} 个未导入。` : `已导入 ${importedCount} 个音频，可加入播报队列。`);
    } finally {
      importLock.current = false;
      setImporting(false);
    }
  }
  function dragFiles(event: DragEvent) {
    if (![...event.dataTransfer.types].includes('Files')) return;
    event.preventDefault(); event.dataTransfer.dropEffect = 'copy'; setDragging(true);
  }
  function leaveFiles(event: DragEvent) {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
  }
  function dropFiles(event: DragEvent) { event.preventDefault(); event.stopPropagation(); setDragging(false); enqueueImport([...event.dataTransfer.files]); }
  function previewAsset(asset: AudioAsset) { setPreview({ url: URL.createObjectURL(asset.blob), name: asset.name }); setStatus('正在试听素材'); }
  async function compile(action: 'preview' | 'apply' | 'download') {
    if (controllerRef.current || importLock.current) return;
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
      if (controller.signal.aborted) { setStatus('已取消队列合成'); return; }
      if (action === 'preview') { setPreview({ url: URL.createObjectURL(file), name: phaseLabel(activePhase) }); setStatus('队列已合成，正在试听'); }
      else if (action === 'apply') { onApply(file, library); setStatus('队列已应用到动画'); onNotice?.('两组播报队列已应用，播放及 MP4 导出将按当前阶段和站点选择音频。'); }
      else { downloadFile(file); setStatus('队列 WAV 已生成并开始下载'); }
    } catch (reason) { if (controller.signal.aborted) setStatus('已取消队列合成'); else { setError(errorMessage(reason)); setStatus('队列合成失败'); } }
    finally {
      controllerRef.current = null;
      setBusy(false);
      void drainImports();
    }
  }

  return <>
    <section className="aw-launcher" aria-label="音频素材库入口">
      <div className="aw-launcher-heading"><Music2 size={18} /><div><strong>音频素材与播报队列</strong><small>{library.assets.length} 个素材 · {library.queue.length} 项队列</small></div></div>
      <button ref={launcherRef} type="button" className="aw-button aw-primary aw-open" aria-label="打开音频工作台" onClick={() => openWorkbench()}><FolderOpen size={16} />打开音频工作台</button>
      <div className={`aw-mini-drop ${dragging ? 'aw-dragging' : ''}`} onDragOver={dragFiles} onDragLeave={leaveFiles} onDrop={event => { openWorkbench('assets'); dropFiles(event); }}><Upload size={15} /><span>可将多个音频拖到这里</span></div>
      {feedbackError && !open && <p className="aw-error" role="alert">{feedbackError}</p>}
    </section>
    {open && createPortal(<div className="aw-backdrop">
      <section ref={dialogRef} className={`aw-dialog ${dragging ? 'aw-dialog-dragging' : ''}`} role="dialog" aria-modal="true" aria-labelledby="aw-title" onDragOver={dragFiles} onDragLeave={leaveFiles} onDrop={dropFiles}>
        <header className="aw-header"><div className="aw-title-wrap"><span className="aw-title-icon"><Headphones size={23} /></span><div><h2 id="aw-title">音频素材与播报队列</h2><p>可将音频拖入窗口任意位置</p></div></div><button type="button" className="aw-icon-button" aria-label="关闭音频工作台" onClick={closeWorkbench}><X size={22} /></button></header>
        <div className="aw-context"><span>当前场景 <strong>{line} 号线 · {presetLabel(presetId)} · {context.station || '未填写站名'} · {context.phase === 'arriving' ? '到站' : '预备播报'}</strong></span><span className={saveStatus === '保存失败' ? 'aw-error-text' : ''} role="status">{saveStatus}</span></div>
        {feedbackError && <div className="aw-error" role="alert">{feedbackError}{saveStatus === '读取失败' && <button type="button" className="aw-text-button" onClick={() => setLoadAttempt(value => value + 1)}>重新读取</button>}{saveStatus === '保存失败' && <button type="button" className="aw-text-button" onClick={() => setLibrary(previous => ({ ...previous }))}>重试保存</button>}</div>}
        <div className="aw-view-switch" role="group" aria-label="音频工作台视图">
          <button ref={assetsViewRef} type="button" aria-label="素材库" aria-pressed={compactView === 'assets'} aria-controls={`${id}-assets`} onClick={() => showCompactView('assets')}>素材库 <span>{library.assets.length}</span></button>
          <button type="button" aria-label="播报队列" aria-pressed={compactView === 'queue'} aria-controls={`${id}-queue`} onClick={() => showCompactView('queue')}>播报队列 <span>{library.queue.length}</span></button>
        </div>
        <div ref={bodyRef} className="aw-body"><fieldset className="aw-controls" disabled={busy || importing || !loaded} data-view={compactView}>
          <legend className="aw-sr-only">素材管理与队列编排</legend>
          <div className="aw-columns">
          <div id={`${id}-assets`} className="aw-asset-panel">
          <div className="aw-import-panel">
            <div data-testid="audio-import-dropzone" className={`aw-import-drop ${dragging ? 'aw-dragging' : ''}`}>
              <Upload size={22} /><strong>{importing ? '正在导入…' : '导入多个音频文件'}</strong><span>WAV / MP3 等 · 单个最大 100&nbsp;MB</span><button type="button" className="aw-button" onClick={() => inputRef.current?.click()}><Plus size={14} />选择文件</button>
              <input ref={inputRef} type="file" accept={audioAccept} multiple hidden aria-label="批量导入音频文件" onChange={event => { enqueueImport([...event.target.files || []]); event.target.value = ''; }} />
            </div>
            <details className="aw-batch" open={batchExpanded} onToggle={event => setBatchExpanded(event.currentTarget.open)}>
              <summary>导入时批量填写信息 <span>留空时从文件名识别</span></summary>
              <MetadataFields prefix="批量" value={preferences.batch} onChange={batch => patchPreferences({ batch })} />
            </details>
          </div>
            <section className="aw-assets" aria-label="素材库">
              <div className="aw-section-heading"><h3>素材库 <span>{library.assets.length}</span></h3><span className="aw-hint">原始音频保存在此浏览器</span><span className="aw-add-target">添加到{phaseLabel(activePhase)}</span></div>
              <label className="aw-search"><span className="aw-sr-only">搜索音频素材</span><input aria-label="搜索音频素材" type="search" placeholder="搜索文件名、车型、语言或备注…" value={preferences.search} onChange={event => patchPreferences({ search: event.target.value })} /></label>
              <div className="aw-list-tools"><select aria-label="素材排序" value={preferences.sort} onChange={event => patchPreferences({ sort: event.target.value as AudioAssetSort })}>{sortOptions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select><label className="aw-checkbox"><input type="checkbox" aria-label="优先当前线路和车型" checked={preferences.prioritize} onChange={event => patchPreferences({ prioritize: event.target.checked })} />优先当前线路 / 车型</label></div>
              <div className="aw-asset-list">
                {filteredAssets.length ? filteredAssets.map(asset => <div data-testid="audio-asset-row" key={asset.id} className={`aw-asset-row ${asset.id === selected?.id ? 'aw-selected' : ''}`}>
                  <button type="button" className="aw-asset-select" aria-label={`编辑素材 ${asset.name}`} aria-pressed={asset.id === selected?.id} onClick={() => patchPreferences({ selectedId: asset.id })}><span className="aw-file-icon"><Music2 size={17} /></span><span><strong>{asset.name}</strong><small>{[asset.metadata.line && `${asset.metadata.line} 号线`, asset.metadata.preset, asset.metadata.language, asset.metadata.recordedAt].filter(Boolean).join(' · ') || '待填写素材信息'}</small><small>导入 {dateLabel(asset.importedAt)} · {sizeLabel(asset.blob.size)}</small></span></button>
                  <button type="button" className="aw-icon-button aw-add" aria-label={`加入队列 ${asset.name}`} title={`加入${phaseLabel(activePhase)}，可重复添加`} onClick={() => { setLibrary(previous => ({ ...previous, queue: [...previous.queue, { ...createAudioQueueItem(asset.id), phase: activePhase, fallbackLanguage: '' }] })); setStatus(`已加入${phaseLabel(activePhase)}`); }}><Plus size={18} /><span>加入队列</span></button>
                </div>) : <div className="aw-empty"><Music2 size={27} /><strong>{preferences.search ? '没有找到匹配素材' : '从第一段实录开始'}</strong><p>{preferences.search ? '试试其他文件名或备注关键词。' : '拖入音频后，可填写车型、语言与备注。'}</p></div>}
              </div>
               {selected && <div className="aw-detail"><div className="aw-detail-heading"><div><h4 title={selected.name}>{selected.name}</h4><p>修改时间 {dateLabel(selected.lastModified)}</p></div><button type="button" className="aw-button aw-small" aria-label={`试听素材 ${selected.name}`} onClick={() => previewAsset(selected)}><Play size={13} />试听</button></div><MetadataFields prefix="素材" value={selected.metadata} onChange={updateAssetMetadata} /><div className="aw-detail-actions"><button type="button" className="aw-text-button" onClick={() => updateAssetMetadata(inferAudioMetadata(selected.name))}>重新从文件名识别</button><button type="button" className="aw-text-button aw-danger" onClick={deleteSelectedAsset}><Trash2 size={13} />删除所选素材</button></div><p className="aw-detail-note">删除素材会一并移除队列中引用它的项目。</p></div>}
            </section>
          </div>
             <section id={`${id}-queue`} className="aw-queue" aria-label="播报队列">
               <div className="aw-phase-tabs" role="tablist" aria-label="播报阶段队列" onKeyDown={navigatePhase}>
                 {phases.map(phase => <button key={phase} id={`${id}-tab-${phase}`} type="button" role="tab" aria-label={phaseLabel(phase)} aria-selected={activePhase === phase} aria-controls={phasePanelId} tabIndex={activePhase === phase ? 0 : -1} className={activePhase === phase ? 'aw-active' : ''} onClick={() => setActivePhase(phase)}>
                   {phaseLabel(phase)}<span>{library.queue.filter(item => queuePhase(item) === phase).length}</span>
                 </button>)}
               </div>
               <div id={phasePanelId} role="tabpanel" aria-labelledby={`${id}-tab-${activePhase}`}>
               <div className="aw-section-heading"><h3>{phaseLabel(activePhase)} <span>{activeQueue.length}</span></h3><button type="button" className="aw-text-button aw-danger" disabled={!activeQueue.length} onClick={() => removeQueueItems(item => queuePhase(item) === activePhase, `${phaseLabel(activePhase)}已清空。`)}>清空队列</button></div>
               <div className="aw-queue-list">
                {activeQueue.length ? activeQueue.map((item, index) => {
                  const asset = assetsById.get(item.assetId);
                  let fallbackLanguage = item.fallbackLanguage || 'zh-CN';
                  if (asset) {
                    try { fallbackLanguage = getAudioFallbackLanguage(item, asset); }
                    catch { /* 旧存档中的非法语言回退到默认，避免整块工作台白屏 */ }
                  }
                  return <div data-testid="audio-queue-row" key={item.id} className={`aw-queue-row ${!item.enabled ? 'aw-skipped' : ''}`}>
                     <div className="aw-queue-title"><label className="aw-checkbox"><input type="checkbox" aria-label={`启用第 ${index + 1} 项`} checked={item.enabled} onChange={event => updateQueue(item.id, { enabled: event.target.checked })} /><span className="aw-queue-number">{String(index + 1).padStart(2, '0')}</span></label><strong title={asset?.name}>{asset?.name || '素材已丢失'}</strong><button type="button" className="aw-icon-button" aria-label={`移除第 ${index + 1} 项`} onClick={() => removeQueueItems(entry => entry.id === item.id, `已移除第 ${index + 1} 项。`)}><X size={15} /></button></div>
                    <div className="aw-queue-controls"><label>等待 <input aria-label={`第 ${index + 1} 项等待秒数`} type="number" min={0} max={600} step={.1} value={item.delayBefore} onChange={event => updateQueue(item.id, { delayBefore: Math.max(0, Math.min(600, Number(event.target.value) || 0)) })} /> 秒</label><label>音量 <input aria-label={`第 ${index + 1} 项音量百分比`} type="number" min={0} max={200} step={5} value={Math.round(item.volume * 100)} onChange={event => updateQueue(item.id, { volume: Math.max(0, Math.min(200, Number(event.target.value) || 0)) / 100 })} /> %</label><div className="aw-reorder"><button type="button" className="aw-icon-button" disabled={index === 0} aria-label={`上移第 ${index + 1} 项`} onClick={() => moveQueue(index, -1)}><ArrowUp size={14} /></button><button type="button" className="aw-icon-button" disabled={index === activeQueue.length - 1} aria-label={`下移第 ${index + 1} 项`} onClick={() => moveQueue(index, 1)}><ArrowDown size={14} /></button></div></div>
                    <div className="aw-queue-rules">
                       <div className="aw-rule-station"><label className="aw-checkbox"><input type="checkbox" aria-label={`第 ${index + 1} 项终点标签`} checked={item.terminalTag ?? false} onChange={event => updateQueue(item.id, { terminalTag: event.target.checked })} />终点标签</label><label>适用站点<input aria-label={`第 ${index + 1} 项站点`} list={stationListId} placeholder="留空适用于所有站点" value={item.station ?? ''} onChange={event => updateQueue(item.id, { station: event.target.value })} /></label></div>
                      <label className="aw-mismatch">站点不匹配时<select aria-label={`第 ${index + 1} 项站点不匹配时`} value={item.mismatch ?? 'skip'} onChange={event => updateQueue(item.id, { mismatch: event.target.value as 'skip' | 'speak' })}><option value="skip">跳过此项（含等待）</option><option value="speak" disabled={IS_PAGES_BUILD}>{IS_PAGES_BUILD ? '系统语音替代实录（本地版）' : '系统语音替代实录'}</option></select></label>
                      {item.mismatch === 'speak' && <div className="aw-speech-fields"><label>替代文本<input aria-label={`第 ${index + 1} 项语音替代文本`} placeholder="{station}" value={item.fallbackText ?? ''} onChange={event => updateQueue(item.id, { fallbackText: event.target.value })} /></label><label>语言<select aria-label={`第 ${index + 1} 项语音替代语言`} value={fallbackLanguage} onChange={event => updateQueue(item.id, { fallbackLanguage: event.target.value })}><option value="zh-CN">中文</option><option value="en-US">英文</option>{!['zh-CN', 'en-US'].includes(fallbackLanguage) && <option value={fallbackLanguage}>{fallbackLanguage}</option>}</select></label><p>{'留空读当前站名。变量：{station} 中文站名 · {stationEn} 英文站名 · {messageZh} 中文播报 · {messageEn} 英文播报。仍保留此项等待和音量。'}</p></div>}
                    </div>
                  </div>;
                 }) : <div className="aw-empty"><Headphones size={30} /><strong>此队列还没有音频</strong><p>在素材库中添加音频，同一素材可重复加入。</p><button type="button" className="aw-button aw-back-to-assets" onClick={() => { showCompactView('assets'); assetsViewRef.current?.focus(); }}>前往素材库</button></div>}
              </div>
               <div className="aw-queue-summary"><span>{enabledCount} 项启用 · {activeQueue.length - enabledCount} 项停用 · 当前站匹配 {resolvedPreviewCount} 项</span><span>等待共 {resolvedQueue.reduce((sum, item) => sum + item.delayBefore, 0).toFixed(1)} 秒</span></div>
               <p className="aw-format-note">等待加在片段开头。取消勾选可跳过片段。终点标签仅作标记。站点按中文站名匹配，忽略两端空格。{IS_PAGES_BUILD && '网页会跳过站点不匹配的录音，系统语音替代需要本地版。'}试听和下载使用当前标签页。应用保存两组队列，并随动画阶段和站点自动选择。编排更改后需重新应用。单声道 WAV 最长 10 分钟。</p>
               </div>
             </section>
          </div>
        </fieldset></div>
        <footer className="aw-footer">
          <div className="aw-feedback">
            {busy && <div className="aw-progress"><span style={{ width: `${progress * 100}%` }} /></div>}
            <span role="status">{busy ? <><LoaderCircle size={14} className="aw-spin" />正在合成 {Math.round(progress * 100)}%</> : status || (!removal && '素材与队列自动保存，可随时关闭后继续。')}</span>
            {waitingFiles > 0 && <span role="status">{waitingFiles} 个音频等待导入</span>}
            {removal && <div className="aw-undo"><span role="status">{removal.message}</span><button ref={undoRef} type="button" className="aw-text-button" disabled={busy || importing} onClick={undoRemoval}>撤销</button></div>}
            {preview && <div className="aw-player"><span title={preview.name}>{preview.name}</span><audio ref={audioRef} controls src={preview.url} aria-label={`音频试听 ${preview.name}`} onError={() => setError('音频无法播放，请检查文件格式，或尝试重新导入 WAV / MP3。')} /><button type="button" className="aw-icon-button" aria-label="停止试听" onClick={() => setPreview(null)}><X size={14} /></button></div>}
          </div>
          <div className="aw-footer-actions">{busy ? <button ref={cancelCompileRef} type="button" className="aw-button" onClick={() => controllerRef.current?.abort()}>取消合成</button> : <><button type="button" className="aw-button" disabled={!loaded || !resolvedPreviewCount || importing} onClick={() => void compile('preview')}><Play size={14} />试听队列</button><button type="button" className="aw-button" aria-label="下载队列 WAV" disabled={!loaded || !resolvedPreviewCount || importing} onClick={() => void compile('download')}><Download size={14} />下载 WAV</button><button type="button" className="aw-button aw-primary" disabled={!loaded || importing} onClick={() => void compile('apply')}><Headphones size={15} />合成并应用到动画</button></>}</div>
        </footer>
        <datalist id="aw-lines">{LINES.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</datalist><datalist id="aw-presets">{PRESETS.map(item => <option key={item.id} value={item.id}>{presetLabel(item.id)}</option>)}</datalist><datalist id="aw-languages"><option value="中文" /><option value="英文" /><option value="双语" /></datalist>
        <datalist id={stationListId}>{stationOptions.map(station => <option key={station.zh} value={station.zh} />)}</datalist>
      </section>
    </div>, document.body)}
  </>;
}
