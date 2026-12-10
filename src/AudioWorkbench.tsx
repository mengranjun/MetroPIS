import { readWorkbenchSnapshot, writeWorkbenchSnapshot, restoreWorkbenchSnapshot, mergeProjectQueue } from './workbench-storage';
/** 音频工作台界面，负责素材导入、编排、试听和应用阶段队列。 */
import { useEffect, useId, useImperativeHandle, useMemo, useRef, useState, type DragEvent, type KeyboardEvent as ReactKeyboardEvent, type Ref } from 'react';
import { createPortal } from 'react-dom';
import { ArrowDown, ArrowUp, Download, FolderOpen, Headphones, LoaderCircle, Music2, Play, Plus, Trash2, Upload, X } from 'lucide-react';
import { LINES, PRESETS } from './data';
import { IS_PAGES_BUILD } from './deployment';
import { createAudioQueueItem, getAudioFallbackLanguage, importAudioFiles, inferAudioMetadata, removeAudioAsset, sortAudioAssets, type AudioAsset, type AudioAssetSort, type AudioLibraryState, type AudioMetadata, type AudioQueueContext, type AudioQueueItem } from './audio-library';
import { AiGenerationStatus, type AiGenerationProgress } from './AiGenerationStatus';
import { auditionQueueStep, prepareQueueAudio, queueSpeechSlotNames, queueStepTake } from './mixed-queue-audio';
import { getQueueSpeechCue, insertionAnchor } from './queue-speech-plan';
import { buildQueueSteps, queueTakeKey, setQueueTake, type QueueStep } from './queue-steps';
import { QueuePlanPanel, type QueueAudition } from './QueuePlanPanel';
import type { VoiceProfiles } from './voice-profiles';
import './audio-workbench.css';

interface AudioWorkbenchProps {
  line: string;
  presetId: string;
  context: AudioQueueContext;
  phaseContexts: Record<AudioQueueContext['phase'], AudioQueueContext>;
  stationOptions: readonly { zh: string }[];
  voiceProfiles?: VoiceProfiles;
  onOpen?: () => void;
  onApply: (file: File | null, library: AudioLibraryState, result?: { missing: string[]; retryable?: boolean }) => void;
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
const roleLabels = {
  'station-prefix': '站名前缀', 'station-suffix': '站名后缀（到了）', 'terminal-prefix': '列车目的地前缀',
  'terminal-marker': '终点站提示（仅终点）',
  'transfer-prefix': '换乘前缀', 'transfer-complete': '已含换乘线路',
  'station-complete': '已含站名', 'terminal-complete': '已含终点站名',
  'door-left': '左侧开门', 'door-right': '右侧开门', none: '不参与补读',
} satisfies Record<NonNullable<AudioQueueItem['announcementRole']>, string>;
const languageLabels = { 'zh-CN': '中文', 'en-US': '英文' };
const emptyProfiles: VoiceProfiles = {};
const sortOptions: [AudioAssetSort, string][] = [['name-asc', '文件名 · 拼音 A → Z'], ['name-desc', '文件名 · 拼音 Z → A'], ['imported-desc', '导入时间 · 最新优先'], ['imported-asc', '导入时间 · 最早优先'], ['modified-desc', '文件修改时间 · 最新优先'], ['modified-asc', '文件修改时间 · 最早优先']];
interface Preferences { selectedId: string; search: string; sort: AudioAssetSort; prioritize: boolean; batch: AudioMetadata }
interface ImportBatch { files: File[]; metadata: AudioMetadata }
interface RemovedEntry<T> { item: T; index: number }
interface Removal {
  message: string;
  asset?: RemovedEntry<AudioAsset>;
  queue: RemovedEntry<AudioQueueItem>[];
  takeLinks?: { itemId: string; key: string; assetId: string }[];
}

function restoreEntries<T>(entries: T[], removed: RemovedEntry<T>[]) {
  const restored = [...entries];
  for (const { item, index } of removed) restored.splice(index, 0, item);
  return restored;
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

export function AudioWorkbench({ line, presetId, context, phaseContexts, stationOptions, voiceProfiles = emptyProfiles, onOpen, onApply, onNotice, ref }: AudioWorkbenchProps) {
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
  const [voiceProgress, setVoiceProgress] = useState<AiGenerationProgress | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [preview, setPreview] = useState<{ url: string; name: string } | null>(null);
  const [candidate, setCandidate] = useState<{ id: string; file: Blob } | null>(null);
  const [stepFailures, setStepFailures] = useState<Record<string,string>>({});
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
  const contextSignature = useMemo(() => JSON.stringify(previewContext), [previewContext]);
  const supplement = library.aiSupplement?.[activePhase] ?? false;
  const { queue: resolvedQueue, insertions, steps } = useMemo(() => buildQueueSteps(library, previewContext), [library, previewContext]);
  const playableIds = useMemo(() => new Set(resolvedQueue.map(item => item.id)), [resolvedQueue]);
  const plannedWait = useMemo(() => {
    const anchors = new Set([...playableIds, ...insertions.map(insertionAnchor)]);
    return library.queue.reduce((total, item) => total + (anchors.has(item.id) ? item.delayBefore : 0), 0);
  }, [library.queue, playableIds, insertions]);
  const resolvedPreviewCount = resolvedQueue.length;
  const canPreview = loaded && !importing && (resolvedPreviewCount > 0 || insertions.length > 0);
  const feedbackError = [storageError, error, importError, preferenceError].filter(Boolean).join(' ');

  useImperativeHandle(ref, () => ({
    snapshot: async () => {
      if (loaded) return library;
      return readWorkbenchSnapshot();
    },
    restoreProjectQueue: async incoming => {
      const write = restoreWorkbenchSnapshot(incoming);
      projectRestore.current = write;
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
    setWarnings([]);
  }, [activePhase, context.phase, context.station, context.stationEn, context.messageZh, context.messageEn,
    context.terminal, context.terminalEn, context.doorSide, previewContext.messageZh, previewContext.messageEn, voiceProfiles]);

  useEffect(() => { setWarnings([]); }, [library]);
  useEffect(() => { setCandidate(null); setStepFailures({}); }, [open, contextSignature, voiceProfiles, library]);

  useEffect(() => {
    let active = true;
    setLoaded(false); setSaveStatus('正在读取音频库…'); setStorageError('');
    readWorkbenchSnapshot().then(next => {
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
    void writeWorkbenchSnapshot(library).then(() => {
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
      const cancel = cancelCompileRef.current ?? dialogRef.current?.querySelector<HTMLButtonElement>('.ai-generation-cancel');
      cancel?.focus({ preventScroll: true });
    }
  }, [open, busy, Boolean(voiceProgress)]);

  useEffect(() => {
    if (!preview) return;
    void audioRef.current?.play().catch(() => setStatus('音频已就绪，请使用播放器开始试听。'));
    return () => URL.revokeObjectURL(preview.url);
  }, [preview]);
  useEffect(() => () => { controllerRef.current?.abort(); }, []);
  useEffect(() => { if (removal) undoRef.current?.focus(); }, [removal]);

  function openWorkbench(view = compactView) {
    onOpen?.();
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
      takeLinks: library.queue.flatMap(item => item.aiTakes?.filter(take => take.assetId === selected.id).map(take => ({ itemId: item.id, ...take })) ?? []),
    });
    setLibrary(previous => removeAudioAsset(previous, selected.id));
    setPreview(null);
    patchPreferences({ selectedId: library.assets.find(asset => asset.id !== selected.id)?.id || '' });
    setStatus('');
  }
  function undoRemoval() {
    if (!removal) return;
    const { asset, queue, takeLinks } = removal;
    setLibrary(previous => ({
      ...previous,
      assets: asset ? restoreEntries(previous.assets, [asset]) : previous.assets,
      queue: restoreEntries(previous.queue, queue).map(item => {
        const links = takeLinks?.filter(link => link.itemId === item.id && !item.aiTakes?.some(take => take.key === link.key));
        return links?.length ? { ...item, aiTakes: [...item.aiTakes ?? [], ...links.map(({ key, assetId }) => ({ key, assetId }))] } : item;
      }),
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
  async function listenToStep(step: QueueStep, mode: QueueAudition) {
    if (controllerRef.current || importLock.current) return;
    const controller = new AbortController(); controllerRef.current = controller;
    const options = { profiles: voiceProfiles, signal: controller.signal, onVoiceProgress: (progress: AiGenerationProgress) => {
      const now = performance.now();
      setVoiceProgress(previous => ({ ...progress, startedAt: previous?.startedAt ?? now, updatedAt: now }));
    } };
    setBusy(true); setProgress(0); setError(''); setPreview(null);
    try {
      let sample: Blob | undefined;
      if (step.type === 'ai' && mode === 'new') sample = await queueStepTake(step, options, true);
      else if (mode === 'candidate' && candidate?.id === step.id) sample = candidate.file;
      const file = await auditionQueueStep(step, previewContext, options, sample);
      controller.signal.throwIfAborted();
      if (step.type === 'ai' && mode === 'current') setStepFailures(previous => {
        if (!previous[step.id]) return previous;
        const next = { ...previous }; delete next[step.id]; return next;
      });
      if (mode === 'new' && sample) setCandidate({ id: step.id, file: sample });
      const label = step.type === 'ai' ? step.speech.text : step.label;
      setPreview({ url: URL.createObjectURL(file), name: label });
      setStatus(mode === 'new' ? '新版已生成，可对听并选择采用。' : '正在试听此段');
    } catch (reason) { if (!controller.signal.aborted) setError(errorMessage(reason)); }
    finally { controllerRef.current = null; setBusy(false); setVoiceProgress(null); void drainImports(); }
  }
  function chooseTake(step: Extract<QueueStep, {type:'ai'}>, file?: Blob) {
    const key = queueTakeKey(previewContext, step.speech);
    const asset: AudioAsset | undefined = file && {
      id: crypto.randomUUID(), name: `AI-${step.speech.language}-${step.speech.text.slice(0, 36)}.wav`,
      blob: file, queueGenerated: true, importedAt: Date.now(), lastModified: Date.now(),
      metadata: { line, preset: presetId, language: step.speech.language, recordedAt: '', note: step.speech.text },
    };
    setLibrary(previous => setQueueTake(previous, step.item.id, key, asset));
    setStatus(file ? '此段已采用新版。合成并应用后，动画和导出也会使用这一版。' : '此段已恢复自动补读。');
  }
  async function compile(action: 'preview' | 'apply' | 'download') {
    if (controllerRef.current || importLock.current) return;
    const controller = new AbortController(); controllerRef.current = controller;
    setBusy(true); setProgress(0); setError(''); setWarnings([]); setStatus('正在解码并合成队列…'); setPreview(null);
    try {
      const compileContext = action === 'apply' ? context : previewContext;
      const { file, missing, retryable, failedSteps } = await prepareQueueAudio(library, compileContext, {
        profiles: voiceProfiles, signal: controller.signal,
        onVoiceProgress: next => {
          const now = performance.now();
          setVoiceProgress(previous => ({ ...next, startedAt: previous?.startedAt ?? now, updatedAt: now }));
        },
        onMixProgress: fraction => { setVoiceProgress(null); setProgress(fraction); },
      });
      if (controller.signal.aborted) { setStatus('已取消队列合成'); return; }
      setWarnings(missing);
      if (compileContext.phase === activePhase) setStepFailures(failedSteps ?? {});
      if (!file) {
        if (action === 'apply') { onApply(null, library, { missing, retryable }); setStatus('当前场景队列为空，已应用静音'); onNotice?.(missing[0] || '播报队列已应用；当前场景没有匹配音频，将保持静音。'); }
        else setStatus('当前站点没有可播放的队列项');
        return;
      }
      if (action === 'preview') { setPreview({ url: URL.createObjectURL(file), name: phaseLabel(activePhase) }); setStatus('队列已合成，正在试听'); }
      else if (action === 'apply') { onApply(file, library, { missing, retryable }); setStatus('队列已应用到动画'); onNotice?.(missing[0] || '两组播报队列已应用，播放及导出将按当前阶段和站点选择音频。'); }
      else { downloadFile(file); setStatus('队列 WAV 已生成并开始下载'); }
    } catch (reason) { if (controller.signal.aborted) setStatus('已取消队列合成'); else { setError(errorMessage(reason)); setStatus('队列合成失败'); } }
    finally {
      controllerRef.current = null;
      setVoiceProgress(null);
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
               <div className="aw-section-heading aw-queue-heading">
                 <h3>{phaseLabel(activePhase)} <span>{activeQueue.length}</span></h3>
                 <label className="aw-checkbox aw-supplement-toggle"><input type="checkbox" checked={supplement}
                   onChange={event => {
                     const checked = event.currentTarget.checked;
                     setLibrary(previous => ({ ...previous, aiSupplement: { ...previous.aiSupplement, [activePhase]: checked } }));
                   }} />用 AI 补读</label>
                 <button type="button" className="aw-text-button aw-danger" disabled={!activeQueue.length} onClick={() => removeQueueItems(item => queuePhase(item) === activePhase, `${phaseLabel(activePhase)}已清空。`)}>清空队列</button>
               </div>
               {supplement && <div className="aw-supplement-info">
                 {IS_PAGES_BUILD && <p>AI 补读需要本地版和已选音色。网页可保存设置，播放时只使用可用实录。</p>}
                 <p aria-live="polite">{insertions.length
                   ? `计划补读 · ${insertions.map(entry => entry.text || `待填写${entry.language === 'zh-CN' ? '中文' : '英文'}${queueSpeechSlotNames[entry.kind]}`).join('、')}`
                   : '当前没有需要补读的内容。'}</p>
                 <details><summary>怎样标注录音？</summary>
                   <p>只有「到了」的录音时，备注写「到了」或选「站名后缀（到了）」和中文。AI 会先读本站名，再播放这段录音。录音里已有站名时，选「已含站名」。</p>
                   <p>把录音里的短语写进备注。写「可换乘」后，AI 会接读本站的换乘线路。英语按录音实际结尾写「You can transfer」或「You can transfer to」。已录完整换乘播报时，选「已含换乘线路」，并填写适用站点。</p>
                   <p>「终点站」或「Terminal station」只在终点场景播放。「本次列车终点站」或「This train terminates at」在沿途也会接读目的地。已录完整站名时，可选「已含站名」或「已含终点站名」。</p>
                   <p>队列备注留空时参考素材备注，也可手动选用途和语言。当前站有换乘且该语种没有对应录音时，AI 会补完整换乘提示。可在「线路车型」里关闭换乘提示。</p>
                 </details>
               </div>}
               <QueuePlanPanel steps={steps} context={previewContext} profiles={voiceProfiles} candidate={candidate} failures={stepFailures}
                 onListen={(step, mode) => void listenToStep(step, mode)} onChoose={chooseTake}/>
               <div className="aw-queue-list">
                {activeQueue.length ? activeQueue.map((item, index) => {
                  const asset = assetsById.get(item.assetId);
                  const cue = getQueueSpeechCue(item, asset);
                  const needsLanguage = item.announcementRole && item.announcementRole !== 'none' && !cue;
                  const skipReason = supplement && item.enabled && !playableIds.has(item.id)
                    && (!item.station?.trim() || item.station.trim() === previewContext.station.trim())
                    ? cue?.role === 'terminal-marker' && !previewContext.isTerminal ? '当前场景不是终点，跳过此录音。'
                      : (cue?.role === 'transfer-prefix' || cue?.role === 'transfer-complete') && !previewContext.transfer?.full.chinese
                        ? '当前场景没有换乘提示，跳过此录音。' : '' : '';
                  let fallbackLanguage = item.fallbackLanguage || 'zh-CN';
                  if (asset) {
                    try { fallbackLanguage = getAudioFallbackLanguage(item, asset); }
                    catch { /* 旧存档中的非法语言回退到默认，避免整块工作台白屏 */ }
                  }
                  return <div data-testid="audio-queue-row" key={item.id} className={`aw-queue-row ${!item.enabled ? 'aw-skipped' : ''}`}>
                     <div className="aw-queue-title"><label className="aw-checkbox"><input type="checkbox" aria-label={`启用第 ${index + 1} 项`} checked={item.enabled} onChange={event => updateQueue(item.id, { enabled: event.target.checked })} /><span className="aw-queue-number">{String(index + 1).padStart(2, '0')}</span></label><strong title={asset?.name}>{asset?.name || '素材已丢失'}</strong><button type="button" className="aw-icon-button" aria-label={`移除第 ${index + 1} 项`} onClick={() => removeQueueItems(entry => entry.id === item.id, `已移除第 ${index + 1} 项。`)}><X size={15} /></button></div>
                    <div className="aw-queue-controls"><label>等待 <input aria-label={`第 ${index + 1} 项等待秒数`} type="number" min={0} max={600} step={.1} value={item.delayBefore} onChange={event => updateQueue(item.id, { delayBefore: Math.max(0, Math.min(600, Number(event.target.value) || 0)) })} /> 秒</label><label>音量 <input aria-label={`第 ${index + 1} 项音量百分比`} type="number" min={0} max={200} step={5} value={Math.round(item.volume * 100)} onChange={event => updateQueue(item.id, { volume: Math.max(0, Math.min(200, Number(event.target.value) || 0)) / 100 })} /> %</label><div className="aw-reorder"><button type="button" className="aw-icon-button" disabled={index === 0} aria-label={`上移第 ${index + 1} 项`} onClick={() => moveQueue(index, -1)}><ArrowUp size={14} /></button><button type="button" className="aw-icon-button" disabled={index === activeQueue.length - 1} aria-label={`下移第 ${index + 1} 项`} onClick={() => moveQueue(index, 1)}><ArrowDown size={14} /></button></div></div>
                    <div className="aw-clip-cue">
                      <label>备注<input aria-label={`第 ${index + 1} 项备注`} placeholder={asset?.metadata.note || (activePhase === 'arriving' ? '例如「到了」' : '例如「下一站」')}
                        value={item.note ?? ''} onChange={event => updateQueue(item.id, { note: event.target.value })} /></label>
                      {supplement ? <>
                        <label>用途<select aria-label={`第 ${index + 1} 项片段用途`} value={item.announcementRole ?? ''}
                          onChange={event => updateQueue(item.id, { announcementRole: (event.target.value || undefined) as AudioQueueItem['announcementRole'] })}>
                          <option value="">{!item.announcementRole && cue ? `自动 · ${roleLabels[cue.role]}` : '自动识别'}</option>
                          {Object.entries(roleLabels).map(([role, label]) => <option key={role} value={role}>{label}</option>)}
                        </select></label>
                        <label>语言<select aria-label={`第 ${index + 1} 项补读语言`} value={item.announcementLanguage ?? ''}
                          onChange={event => updateQueue(item.id, { announcementLanguage: (event.target.value || undefined) as AudioQueueItem['announcementLanguage'] })}>
                          <option value="">{needsLanguage ? '请选择语言' : !item.announcementLanguage && cue ? `自动 · ${languageLabels[cue.language]}` : '自动'}</option>
                          {Object.entries(languageLabels).map(([language, label]) => <option key={language} value={language}>{label}</option>)}
                        </select></label>
                      </> : cue && <span>{roleLabels[cue.role]} · {languageLabels[cue.language]}</span>}
                    </div>
                    {skipReason && <small className="aw-format-note">{skipReason}</small>}
                    <div className="aw-queue-rules">
                       <div className="aw-rule-station"><label className="aw-checkbox"><input type="checkbox" aria-label={`第 ${index + 1} 项终点标签`} checked={item.terminalTag ?? false} onChange={event => updateQueue(item.id, { terminalTag: event.target.checked })} />终点标签（仅作备注）</label><label>适用站点<input aria-label={`第 ${index + 1} 项站点`} list={stationListId} placeholder="留空适用于所有站点" value={item.station ?? ''} onChange={event => updateQueue(item.id, { station: event.target.value })} /></label></div>
                      <label className="aw-mismatch">站点不匹配时<select aria-label={`第 ${index + 1} 项站点不匹配时`} value={item.mismatch ?? 'skip'} onChange={event => updateQueue(item.id, { mismatch: event.target.value as 'skip' | 'speak' })}><option value="skip">跳过此项（含等待）</option><option value="speak" disabled={IS_PAGES_BUILD}>{IS_PAGES_BUILD ? '系统语音替代实录（本地版）' : '系统语音替代实录'}</option></select></label>
                      {item.mismatch === 'speak' && <div className="aw-speech-fields"><label>替代文本<input aria-label={`第 ${index + 1} 项语音替代文本`} placeholder="{station}" value={item.fallbackText ?? ''} onChange={event => updateQueue(item.id, { fallbackText: event.target.value })} /></label><label>语言<select aria-label={`第 ${index + 1} 项语音替代语言`} value={fallbackLanguage} onChange={event => updateQueue(item.id, { fallbackLanguage: event.target.value })}><option value="zh-CN">中文</option><option value="en-US">英文</option>{!['zh-CN', 'en-US'].includes(fallbackLanguage) && <option value={fallbackLanguage}>{fallbackLanguage}</option>}</select></label><p>{'留空读当前站名。变量：{station} 中文站名 · {stationEn} 英文站名 · {messageZh} 中文播报 · {messageEn} 英文播报。仍保留此项等待和音量。'}</p></div>}
                    </div>
                  </div>;
                 }) : <div className="aw-empty"><Headphones size={30} /><strong>此队列还没有音频</strong><p>在素材库中添加音频，同一素材可重复加入。</p><button type="button" className="aw-button aw-back-to-assets" onClick={() => { showCompactView('assets'); assetsViewRef.current?.focus(); }}>前往素材库</button></div>}
              </div>
               <div className="aw-queue-summary"><span>{enabledCount} 项启用 · {activeQueue.length - enabledCount} 项停用 · 原队列 {resolvedPreviewCount} 项参与播放{supplement && ` · AI 补读 ${insertions.length} 段`}</span><span title="按当前编排计算。若替代录音的 AI 补读未能生成，对应等待也会跳过。">计划等待 {plannedWait.toFixed(1)} 秒</span></div>
               <p className="aw-format-note">等待加在片段开头。取消勾选可跳过片段。终点标签仅作标记。站点按中文站名匹配，忽略两端空格。{IS_PAGES_BUILD && '网页会跳过站点不匹配的录音，系统语音替代需要本地版。'}试听和下载使用当前标签页。应用保存两组队列，并随动画阶段和站点自动选择。编排更改后需重新应用。单声道 WAV 最长 10 分钟。</p>
               </div>
             </section>
          </div>
        </fieldset></div>
        {warnings.length > 0 && <div className="aw-error aw-supplement-warning" role="alert">
          <strong>有 {warnings.length} 项未补读</strong>
          {warnings.map(message => <div key={message}>{message}</div>)}
        </div>}
        <footer className="aw-footer">
          {voiceProgress ? <AiGenerationStatus progress={voiceProgress} onCancel={() => controllerRef.current?.abort()} /> : <>
          <div className="aw-feedback">
            {busy && <div className="aw-progress"><span style={{ width: `${progress * 100}%` }} /></div>}
            <span role="status">{busy ? <><LoaderCircle size={14} className="aw-spin" />正在合成 {Math.round(progress * 100)}%</> : status || (!removal && '素材与队列自动保存，可随时关闭后继续。')}</span>
            {waitingFiles > 0 && <span role="status">{waitingFiles} 个音频等待导入</span>}
            {removal && <div className="aw-undo"><span role="status">{removal.message}</span><button ref={undoRef} type="button" className="aw-text-button" disabled={busy || importing} onClick={undoRemoval}>撤销</button></div>}
            {preview && <div className="aw-player"><span title={preview.name}>{preview.name}</span><audio ref={audioRef} controls src={preview.url} aria-label={`音频试听 ${preview.name}`} onError={() => setError('音频无法播放，请检查文件格式，或尝试重新导入 WAV / MP3。')} /><button type="button" className="aw-icon-button" aria-label="停止试听" onClick={() => setPreview(null)}><X size={14} /></button></div>}
          </div>
          <div className="aw-footer-actions">{busy ? <button ref={cancelCompileRef} type="button" className="aw-button" onClick={() => controllerRef.current?.abort()}>取消合成</button> : <>
            <button type="button" className="aw-button" disabled={!canPreview} onClick={() => void compile('preview')}><Play size={14} />试听队列</button>
            <button type="button" className="aw-button" aria-label="下载队列 WAV" disabled={!canPreview} onClick={() => void compile('download')}><Download size={14} />下载 WAV</button>
            <button type="button" className="aw-button aw-primary" disabled={!loaded || importing} onClick={() => void compile('apply')}><Headphones size={15} />合成并应用到动画</button>
          </>}</div>
          </>}
        </footer>
        <datalist id="aw-lines">{LINES.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</datalist><datalist id="aw-presets">{PRESETS.map(item => <option key={item.id} value={item.id}>{presetLabel(item.id)}</option>)}</datalist><datalist id="aw-languages"><option value="中文" /><option value="英文" /><option value="双语" /></datalist>
        <datalist id={stationListId}>{stationOptions.map(station => <option key={station.zh} value={station.zh} />)}</datalist>
      </section>
    </div>, document.body)}
  </>;
}
