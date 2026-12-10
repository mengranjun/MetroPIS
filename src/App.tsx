// 连接场景设置、画布预览、播放、项目存档和本地导出。
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowDownToLine, ArrowLeft, ArrowLeftRight, ArrowRight, AudioLines, BookOpen, Check, ChevronDown, ChevronRight, CircleHelp, Clock3, Download, Expand, FileDown, FileUp, FolderOpen, Gauge, Headphones, Info, Layers3, Maximize2, Minus, Package, Pause, Play, Plus, Radio, Repeat2, RotateCcw, Save, Settings2, SlidersHorizontal, TrainFront, Volume2, VolumeX, X } from 'lucide-react';
import { DEFAULT_STATE, LINES, PRESETS, TERMINAL_ARRIVAL_DEFAULTS, TERMINAL_NEXT_DEFAULTS, buildMessage, buildMessageParts, getOrdinaryAnnouncementTemplates, isLegacyLine6, isTerminalAnnouncement, getInStationTransferLines, getExitTransferLines, getLine, getPreset, getDisplayPreset, getBackToBackStyle, getTerminalEnglish, getRouteStations, getAdjacentStations, getRingDirection, shouldShowTerminal, parseProject, selectDisplayPreset, selectPreset, followsRouteTerminal, selectRouteDirection } from './data';
import { TRAIN_NICKNAMES } from './nicknames';
import { getOrderedRouteStations } from './data';
import { ARROW_DIMENSION_LIMITS, BACK_SCREEN_STYLES, HOLD_TEXT_STYLE, LED_WIDTHS, LEGACY_LED_LIMITS, LEGACY_STAGE_LABELS, type ArrowDimension, type LegacyLedStageKind, type OrdinaryAnnouncementTemplates, type ScreenScope, type StudioState } from './model';
import { getAdaptiveVisualDuration, getLedArrowDefaults, getLedTextColor, getScreenSize, renderScreen } from './renderer';
import { DEFAULT_EXPORT_SETTINGS, EXPORT_LIMITS, estimateExportDuration, type ExportSettings } from './export-settings';
import { advancePlayback, playbackPosition } from './playback';
import { getMarqueePause } from './marquee';
import { getLegacyLedGaps } from './led-sequence';
import { createVideoSource } from './video';
import type { AudioWorkbenchHandle } from './AudioWorkbench';
import { Field, NumericInput } from './FormFields';
import { readWorkbenchSnapshot, restoreWorkbenchSnapshot } from './workbench-storage';
import { ScenePicker } from './ScenePicker';
import { referencedAudioAssetIds, renderAudioQueue, resolveAudioQueue, type AudioLibraryState, type AudioQueueContext } from './audio-library';
import { useQueueAudio, type AppliedQueueAudio } from './use-queue-audio';
import { IS_PAGES_BUILD } from './deployment';
import { TimelineEditor } from './TimelineEditor';
import { RouteChangeDialog } from './RouteChangeDialog';
import type { CheckSource } from './timeline-preflight';
import { LedColorInput, LedColorPreviewProvider, useLedPreviewState } from './LedColorInput';
import { buildTimelineSegments, getTimelineDuration, getTimelinePosition, getTimelineScene, MAX_TIMELINE_SECONDS, parseTimeline, scheduleTimeline, type TimelineSegment } from './timeline';
import { getSceneAudioContext, prepareTimelinePlayback } from './timeline-audio';
import { createPortableProjectPackage, PROJECT_PACKAGE_EXTENSION, readProjectPackage, restorePronunciationClips } from './project-package';

import { AiGenerationStatus, type AiGenerationProgress } from './AiGenerationStatus';
import { getAiSpeechTexts } from './ai-speech';
import { getActiveVoiceProfiles, loadVoiceProfiles, subscribeToVoiceProfiles, type VoiceProfiles } from './voice-profiles';
import type { VoiceEngineStatus } from './voice-clone';

const loadWorkbench = () => import('./AudioWorkbench');
const loadVoice = () => import('./voice-clone');
const TimelinePreflight = lazy(() => import('./TimelinePreflight').then(module => ({default: module.TimelinePreflight})));
const AudioWorkbench = lazy(() => loadWorkbench().then(module => ({ default: module.AudioWorkbench })));
const VoiceClonePanel = lazy(() => import('./VoiceClonePanel').then(module => ({ default: module.VoiceClonePanel })));
const StationPronunciationPanel = lazy(() => import('./StationPronunciationPanel').then(module => ({ default: module.StationPronunciationPanel })));
const VideoExportOptions = lazy(() => import('./VideoExportOptions'));

/** 延迟跟随高频变化的值，用于避免逐字输入时反复触发音频合成。 */
function useDebouncedValue<T>(value: T, delay = 400): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return settled;
}

const STORAGE_KEY = 'sh-pis-studio-v1';
const VOICE_ENGINE_KEY = 'sh-pis-voice-engine';
const INITIAL_VOICE_STATUS: VoiceEngineStatus = { configured: false, status: 'unavailable' };
const START_VOICE_PROGRESS: AiGenerationProgress = { label: '正在准备朗读任务', completed: 0, total: 0 };
const VIDEO_EXPORT_FORMAT = IS_PAGES_BUILD ? 'WebM' : 'MP4';
const MOBILE_WORKBENCH = '(max-width: 650px), (max-width: 950px) and (max-height: 520px) and (orientation: landscape) and (pointer: coarse)';
const SETTINGS_TABS = [['scene','线路车型'],['animation','动画'],['sound','声音']] as const;
type SettingsTab = typeof SETTINGS_TABS[number][0];
type MobileView = 'preview' | 'settings';
type PlaybackMode = 'scene' | 'timeline';
type ProjectTimeline = { mode: PlaybackMode; segments?: TimelineSegment[] };
type PreparedTrack = { file: File | null; seconds?: number; missing?: string[]; retryable?: boolean; schedule?: ReturnType<typeof scheduleTimeline> };
type AppliedSceneQueue = AppliedQueueAudio & { mixed?: { profiles: VoiceProfiles; missing: string[]; retryable?: boolean } };
const EMPTY_TIMELINE: TimelineSegment[] = [];

function queueContextKey(library: AudioLibraryState, context: AudioQueueContext): string {
  const hasFallback = library.queue.some(item => item.enabled && item.mismatch === 'speak' &&
    (item.phase ?? 'next') === context.phase && item.station?.trim() && item.station.trim() !== context.station.trim());
  const { messageZh, messageEn, ...cueContext } = context;
  return JSON.stringify(hasFallback ? context : cueContext);
}

function phaseQueueContexts(scene: StudioState) {
  return {
    next: getSceneAudioContext({ ...scene, phase: 'next' }),
    arriving: getSceneAudioContext({ ...scene, phase: 'arriving' }),
  };
}

function missingQueueNotice(missing: readonly string[] = []): string {
  if (!missing.length) return '';
  return missing.length === 1 ? missing[0] : `${missing[0]}；另有 ${missing.length - 1} 项未补读。`;
}

function trackNotice(track?: PreparedTrack | null): string {
  return missingQueueNotice(track?.missing);
}

function reusableTrack(track: PreparedTrack | null): PreparedTrack | null {
  return track?.retryable ? null : track;
}
const ANNOUNCEMENT_TEMPLATE_FIELDS = [
  ['nextZh', '下一站中文模板'],
  ['nextEn', '下一站英文模板'],
  ['arrivalZh', '到站中文模板'],
  ['arrivalEn', '到站英文模板'],
] as const satisfies readonly [keyof OrdinaryAnnouncementTemplates, string][];
const TERMINAL_TEMPLATE_KEYS = {
  nextZh:'terminalNextZh', nextEn:'terminalNextEn', arrivalZh:'terminalArrivalZh', arrivalEn:'terminalArrivalEn',
} as const;
const TERMINAL_TEMPLATES = {
  nextZh:TERMINAL_NEXT_DEFAULTS.chinese, nextEn:TERMINAL_NEXT_DEFAULTS.english,
  arrivalZh:TERMINAL_ARRIVAL_DEFAULTS.chinese, arrivalEn:TERMINAL_ARRIVAL_DEFAULTS.english,
};
const arrowDimensionLabels: Record<ArrowDimension,string> = {
  arrowShaftLength: '箭杆长度', arrowShaftThickness: '箭杆粗细',
  arrowHeadLength: '箭头三角形高度', arrowHeadWidth: '箭头三角形底边',
};
function initialState() {
  try {
    const stored = parseProject(localStorage.getItem(STORAGE_KEY) || '');
    return {...stored, gangwayWidth: LED_WIDTHS.gangway.default, backToBackWidth: LED_WIDTHS.backToBack.default};
  } catch { return DEFAULT_STATE; }
}
function readTimelineProject(value: { mode?: unknown; timeline?: unknown }): ProjectTimeline {
  const segments = value.timeline === undefined ? undefined : parseTimeline(value.timeline);
  return { mode: value.mode === 'timeline' && segments ? 'timeline' : 'scene', segments };
}
function initialTimeline(): ProjectTimeline {
  try { return readTimelineProject(JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}')); }
  catch { return { mode: 'scene' }; }
}
function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 3000);
}
function formatTime(t: number) { return `${Math.floor(t / 60).toString().padStart(2,'0')}:${Math.floor(t % 60).toString().padStart(2,'0')}`; }
function Screen({ state, time, scope, video, drawEnabled = true }: { state: StudioState; time: number; scope: ScreenScope; video?:HTMLVideoElement|null; drawEnabled?:boolean }) {
  const ref = useRef<HTMLCanvasElement>(null); const size = getScreenSize(scope,state);
  const frameState = useLedPreviewState(state, scope);
  useEffect(() => {
    if (!drawEnabled) return;
    const draw = () => {if (ref.current) renderScreen(ref.current,frameState,time,scope,video ? {video} : undefined);};
    draw(); video?.addEventListener('seeked',draw);video?.addEventListener('loadeddata',draw);
    return () => {video?.removeEventListener('seeked',draw);video?.removeEventListener('loadeddata',draw);};
  }, [frameState, time, scope, video, drawEnabled]);
  const scopeNames:Record<ScreenScope,string>={all:'整组屏幕',overdoor:'车门上方显示屏',gangway:'贯通道显示屏',backToBack:'背靠背显示屏',tv:'车门旁电视'};
  return <canvas ref={ref} width={size.width} height={size.height} role="img" className={`screen-canvas canvas-${scope}`} aria-label={`${scopeNames[scope]}：开往${state.direction || '未设置'}，${state.phase === 'arriving' ? '当前站' : '下一站'}${state.nextStation || '未设置'}`} />;
}
function LedFontSize({ value, onChange }: { value: number; onChange: (value: number) => void }) {
  const min = 60, max = 160, step = 5, defaultSize = DEFAULT_STATE.fontScale;
  const percent = Math.round(value * 100);
  const adjust = (delta: number) => {
    onChange(Math.min(max, Math.max(min, percent + delta)) / 100);
  };
  return <div className="field led-size-control">
    <div className="led-size-heading">
      <span className="field-label">LED 文字大小 · <output>{percent}%</output></span>
      <button type="button" className="text-button led-size-reset" aria-label="恢复 LED 默认字号"
        disabled={value === defaultSize} onClick={() => onChange(defaultSize)}>恢复默认</button>
    </div>
    <input aria-label="文字大小" aria-valuetext={`${percent}%`} type="range"
      min={min / 100} max={max / 100} step={step / 100} value={value} onChange={e => onChange(e.currentTarget.valueAsNumber)}/>
    <div className="led-size-stepper">
      <button type="button" className="button secondary" aria-label="缩小 LED 字号"
        disabled={value <= min / 100} onClick={() => adjust(-step)}><Minus size={16}/>缩小</button>
      <button type="button" className="button secondary" aria-label="放大 LED 字号"
        disabled={value >= max / 100} onClick={() => adjust(step)}><Plus size={16}/>放大</button>
    </div>
  </div>;
}
function AnnouncementTemplateEditor({title, prefix, note, getValue, onEdit, onReset}:{
  title:string; prefix:'普通'|'终点'|'AI'; note:string; getValue:(key:keyof OrdinaryAnnouncementTemplates)=>string;
  onEdit:(key:keyof OrdinaryAnnouncementTemplates,value:string)=>void; onReset:()=>void;
}) {
  return <details className="advanced-panel display-options">
    <summary>{title}</summary>
    <p className="inline-note">{note}</p>
    <p className="inline-note">{'{terminal} 本次终点 · {terminalEn} 终点英文 · {station} 中文站名 · {stationEn} 英文站名 · {door} 左/右 · {doorEn} left/right · {transfer} 中文换乘 · {transferEn} 英文换乘 · {ring} 内/外圈 · {servicePrefix} 16 号线运行模式提示'}</p>
    <p className="inline-note">可用换乘占位符指定提示位置，省略时按线路规则自动添加。</p>
    {ANNOUNCEMENT_TEMPLATE_FIELDS.map(([key, name]) => {
      const label = prefix === 'AI' ? `AI ${name}` : prefix + name;
      return <Field key={key} label={label}>
        <textarea aria-label={label} rows={3} maxLength={2000} value={getValue(key)}
          onChange={e => onEdit(key,e.target.value)}/>
      </Field>;
    })}
    <button className="text-button" aria-label={prefix === 'AI' ? '恢复本车型 AI 默认模板' :
      prefix === '普通' ? '恢复本车型默认普通文案' : '恢复终点到站默认文案'} onClick={onReset}>
      <RotateCcw size={13}/>恢复默认文案
    </button>
  </details>;
}
function Toggle({ checked, onChange, label }: { checked: boolean; onChange: () => void; label: string }) {
  return <button type="button" className={`toggle ${checked ? 'on' : ''}`} role="switch" aria-checked={checked} aria-label={label} onClick={onChange}><span /></button>;
}
export default function App() {
  const [state, setState] = useState<StudioState>(initialState);
  const [projectTimeline, setProjectTimeline] = useState(initialTimeline);
  const timelineActive = projectTimeline.mode === 'timeline';
  const segments = projectTimeline.segments ?? EMPTY_TIMELINE;
  const scenePickerTarget = useRef<string | null>(null);
  const [timelineMuted, setTimelineMuted] = useState(false);
  const [timelineAudio, setTimelineAudio] = useState<PreparedTrack | null>(null);
  const [browserSpeechSeconds, setBrowserSpeechSeconds] = useState<Record<string, number>>({});
  const browserSpeech = useRef<{ id: string } | null>(null);
  const [preparedScene, setPreparedScene] = useState<PreparedTrack | null>(null);
  const [voiceProfiles, setVoiceProfiles] = useState<VoiceProfiles>({});
  const applyVoiceProfiles = useCallback((incoming: VoiceProfiles) => {
    setVoiceProfiles(previous => {
      const sameProfile = (language: keyof VoiceProfiles) => previous[language]?.id === incoming[language]?.id
        && previous[language]?.updatedAt === incoming[language]?.updatedAt;
      return sameProfile('zh-CN') && sameProfile('en-US') ? previous : incoming;
    });
  }, []);
  const [voiceStatus, setVoiceStatus] = useState(INITIAL_VOICE_STATUS);
  const [voiceEngine, setVoiceEngine] = useState<'system' | 'clone'>(() => {
    try { return !IS_PAGES_BUILD && localStorage.getItem(VOICE_ENGINE_KEY) === 'clone' ? 'clone' : 'system'; }
    catch { return 'system'; }
  });
  const [voiceProgress, setVoiceProgress] = useState<AiGenerationProgress | null>(null);
  const [preparingTimeline, setPreparingTimeline] = useState(false);
  const timelineAbort = useRef<AbortController | null>(null);
  const playbackPreparation = useRef(false);
  const [autosaveAvailable, setAutosaveAvailable] = useState(true);
  const [tab, setTab] = useState<SettingsTab>('scene');
  const [soundVisited, setSoundVisited] = useState(false);
  const [mobileView, setMobileView] = useState<MobileView>('preview');
  const [mobileLayout, setMobileLayout] = useState(() => window.matchMedia(MOBILE_WORKBENCH).matches);
  const mobileScroll = useRef<Record<MobileView, number>>({preview:0, settings:0});
  const restoreMobileScroll = useRef(false);
  const settingsBody = useRef<HTMLDivElement>(null);
  const messageEditor = useRef<HTMLTextAreaElement>(null);
  const focusMessageOnOpen = useRef(false);
  const [playing, setPlaying] = useState(false); const [time, setTime] = useState(0); const timeRef = useRef(0);
  const [focus, setFocus] = useState<ScreenScope | null>(null); const [showSources, setShowSources] = useState(false);
  const previewVisible = !focus && (!mobileLayout || mobileView === 'preview');
  const [exportOpen, setExportOpen] = useState(false); const [scope, setScope] = useState<ScreenScope>('all');
  const [pendingPreset, setPendingPreset] = useState<string | null>(null);
  const activeDialog = pendingPreset ? 'route' : focus ? 'focus' : exportOpen ? 'export' : showSources ? 'sources' : null;
  const workbench = useRef<HTMLDivElement>(null);
  const dialog = useRef<HTMLElement>(null);
  const [exportSettings, setExportSettings] = useState(DEFAULT_EXPORT_SETTINGS);
  const [progress, setProgress] = useState<number | null>(null); const [exportStage, setExportStage] = useState('');
  const [audioFile, setAudioFile] = useState<File | null>(null);
  const [audioMetadata, setAudioMetadata] = useState<{file: File; seconds: number}>();
  const [appliedQueue,setAppliedQueue]=useState<AppliedSceneQueue|null>(null); const [notice, setNotice] = useState('');
  const [videoFile,setVideoFile] = useState<File|null>(null); const [video,setVideo] = useState<HTMLVideoElement|null>(null);
  const [projectBusy, setProjectBusy] = useState(false);
  const projectOperation = useRef(false);
  const audioWorkbench = useRef<AudioWorkbenchHandle>(null);
  const [inspector, setInspector] = useState(true); const [advanced, setAdvanced] = useState(false);
  const [sidebarWidth,setSidebarWidth]=useState<number|undefined>(()=>{try{const value=Number(localStorage.getItem('sh-pis-sidebar-width'));return value>=260&&value<=600?value:undefined;}catch{return undefined;}});
  const resizeRef=useRef<{x:number;width:number}|null>(null);
  const [backend, setBackend] = useState(false); const abortRef = useRef<AbortController | null>(null);
  const projectInput = useRef<HTMLInputElement>(null); const audioInput = useRef<HTMLInputElement>(null); const audioRef = useRef<HTMLAudioElement | null>(null);
  const playingAudio = useRef<HTMLAudioElement | null>(null);
  const audioPlayAttempt = useRef<Promise<void> | null>(null);
  const videoInput = useRef<HTMLInputElement>(null);
  const preset = getPreset(state.presetId); const line = getLine(preset.line);
  const displayPreset = getDisplayPreset(state);
  const arrowDefaults = getLedArrowDefaults(state);
  const ledTextColor = getLedTextColor(state, displayPreset.gangwayDisplay === 'none' ? 'backToBack' : 'gangway');
  const legacyGaps = getLegacyLedGaps(state);
  const marqueePause = getMarqueePause(state);
  // 站名逐字变化时先稳定再交给音频队列，避免每个字符都触发一次合成与进度归零。
  const audioStation=useDebouncedValue(`${state.nextStation}\u0000${state.nextStationEn}`);
  const [audioNextStation,audioNextStationEn]=audioStation.split('\u0000');
  const queueStationPending = state.nextStation !== audioNextStation || state.nextStationEn !== audioNextStationEn;
  const liveQueueContext = useMemo(() => getSceneAudioContext(state), [state]);
  const appliedLibrary = appliedQueue?.library;
  const checkSource = useMemo<CheckSource>(() => audioFile ? { kind: 'recording' } : appliedLibrary
    ? { kind: 'queue', library: appliedLibrary, voices: voiceProfiles, pages: IS_PAGES_BUILD }
    : voiceEngine === 'clone' && !IS_PAGES_BUILD ? {kind:'clone', voices:voiceProfiles} : {kind:'system'},
    [audioFile, appliedLibrary, voiceProfiles, voiceEngine]);
  const mixedSceneQueue = Boolean(appliedLibrary?.aiSupplement?.[state.phase]);
  const useMixedQueue = timelineActive
    ? segments.some(segment => appliedLibrary?.aiSupplement?.[segment.phase]) : mixedSceneQueue;
  const backgroundQueue = useQueueAudio(timelineActive || useMixedQueue || queueStationPending ? null : appliedQueue, liveQueueContext);
  const queueAudio = !timelineActive && !useMixedQueue && appliedQueue && queueStationPending
    ? { file: null, status: 'preparing' as const, error: '' } : backgroundQueue;
  const useClone = voiceEngine === 'clone' && !audioFile && !appliedQueue;
  const usePreparedVoice = useClone || useMixedQueue;
  const automaticSpeech = useMemo(() => getAiSpeechTexts({ ...state, aiSpeechText: undefined }), [state]);
  const voiceTrackInput = useMemo(() => {
    if (useMixedQueue && appliedLibrary) {
      if (!timelineActive) return JSON.stringify([state.sound, state.volume > 0, queueContextKey(appliedLibrary, liveQueueContext)]);
      return JSON.stringify(segments.map(segment => {
        const scene = getTimelineScene(state, segment);
        return [segment.duration, scene.sound, scene.volume, queueContextKey(appliedLibrary, getSceneAudioContext(scene))];
      }));
    }
    if (!useClone) {
      if (!timelineActive) return state;
      return JSON.stringify(segments.map(segment => {
        const scene = getTimelineScene(state, segment);
        return [scene.sound, scene.volume, audioFile ? null : getSceneAudioContext(scene)];
      }));
    }
    if (!timelineActive) return JSON.stringify([state.sound, state.volume > 0, getAiSpeechTexts(state), state.pronunciations]);
    const base = { ...state, aiSpeechText: undefined };
    return JSON.stringify([state.pronunciations, segments.map(segment => {
      const scene = getTimelineScene(base, segment);
      return [segment.duration, scene.sound, scene.volume, getAiSpeechTexts(scene)];
    })]);
  }, [useClone, useMixedQueue, appliedLibrary, liveQueueContext, timelineActive, state, segments, audioFile]);
  const hasVoiceProfile = Boolean(voiceProfiles['zh-CN'] || voiceProfiles['en-US']);
  const matchingQueueSeed = appliedQueue?.mixed && appliedQueue.context && appliedQueue.mixed.profiles === voiceProfiles &&
    queueContextKey(appliedQueue.library, appliedQueue.context) === queueContextKey(appliedQueue.library, liveQueueContext);
  const readyScene: PreparedTrack | null = preparedScene ?? (mixedSceneQueue && matchingQueueSeed && appliedQueue?.mixed
    ? { file: appliedQueue.file, missing: appliedQueue.mixed.missing, retryable: appliedQueue.mixed.retryable } : null);
  const sceneAudioFile = usePreparedVoice && !timelineActive ? readyScene?.file ?? null
    : appliedQueue ? queueAudio.file : audioFile;
  const activeAudioFile=timelineActive ? timelineAudio?.file ?? null : sceneAudioFile;
  const clonedSinglePlayback = usePreparedVoice && !timelineActive;
  const loopAudioFile = state.loop && !clonedSinglePlayback;
  const cooldown = state.timelineCooldownSeconds ?? 0;
  const needsLocalSystemTrack = !IS_PAGES_BUILD && !useClone && !audioFile && !appliedQueue;
  const browserTimeline = IS_PAGES_BUILD && timelineActive && !audioFile && !appliedQueue;
  const timingStateKey = timelineActive ? JSON.stringify({
    ...state, ledTextColor: undefined, arrowColor: undefined, sound: undefined,
    volume: undefined, aiSpeechTemplates: undefined, aiSpeechText: undefined, pronunciations: undefined, timelineCooldownSeconds: undefined, loop: undefined,
  }) : '';
  const visualSeconds = useMemo(() => timelineActive ? segments.map(segment => {
    const scene = getTimelineScene(state, segment);
    return Math.max(getAdaptiveVisualDuration(scene, 'gangway'), getAdaptiveVisualDuration(scene, 'backToBack'));
  }) : [], [timelineActive, segments, timingStateKey]);
  const visualSchedule = useMemo(() => scheduleTimeline(segments, visualSeconds, [], cooldown), [segments, visualSeconds, cooldown]);
  const browserSchedule = useMemo(() => browserTimeline
    ? scheduleTimeline(segments, visualSeconds, segments.map(segment => browserSpeechSeconds[segment.id] ?? 0), cooldown)
    : null, [browserTimeline, segments, visualSeconds, browserSpeechSeconds, cooldown]);
  const playbackSchedule = timelineAudio?.schedule ?? browserSchedule ?? visualSchedule;
  const playbackSegments = playbackSchedule.segments;
  useLayoutEffect(() => {
    if (!timelineActive || scenePickerTarget.current === null) return;
    const index = playbackSegments.findIndex(s => s.id === scenePickerTarget.current);
    scenePickerTarget.current = null;
    if (index >= 0) seek(getTimelineDuration(playbackSegments.slice(0, index)));
  }, [timelineActive, playbackSegments]);
  const timelineDuration = getTimelineDuration(playbackSegments);
  const playbackSound = timelineActive ? !timelineMuted : state.sound;
  const playbackVolume = timelineActive ? 1 : state.volume;
  const audioSeconds = audioMetadata && audioMetadata.file === activeAudioFile ? audioMetadata.seconds : 0;
  const exportDuration = useMemo(() => {
    if (!exportOpen) return 0;
    return timelineActive ? timelineDuration : estimateExportDuration(state, scope, exportSettings, audioSeconds);
  }, [exportOpen, timelineActive, timelineDuration, state, scope, exportSettings, audioSeconds]);
  const scenePreviewDuration = useMemo(() => {
    if (!state.legacyAnnouncement || state.serviceHold || !state.legacyStageSeconds) return state.duration;
    const legacyDuration = Math.max(
      getAdaptiveVisualDuration(state, 'gangway'), getAdaptiveVisualDuration(state, 'backToBack'));
    return Math.max(state.duration, Math.ceil(legacyDuration));
  }, [state]);
  const previewDuration = timelineActive ? timelineDuration
    : usePreparedVoice && state.sound && readyScene ? Math.max(scenePreviewDuration, readyScene.seconds ?? audioSeconds) : scenePreviewDuration;
  const mixedQueueNotice = useMixedQueue ? trackNotice(timelineActive ? timelineAudio : readyScene) : '';
  const routeStations=getRouteStations(state);
  const terminalFollowsDirection = followsRouteTerminal(state);
  const transferSummary = [
    {label:'站内换乘', lines:getInStationTransferLines(state)},
    {label:'出站换乘', lines:getExitTransferLines(state)},
  ].filter(group => group.lines.length)
    .map(group => group.label + ' ' + group.lines.map(n => `${n} 号线`).join('、')).join(' · ');
  const stationOptions = useMemo(() => [...new Map((line.branches?.flatMap(b=>b.stations)??line.stations).map(s=>[s.zh,s])).values()], [line]);
  const stationSuggestions = line.id === '16' ? routeStations : stationOptions;
  const adjacent=getAdjacentStations(state);
  const customNeighbors=state.neighborMode==='custom'||!routeStations.some(s=>s.zh===state.nextStation.trim());
  const position = timelineActive && time === previewDuration
    ? previewDuration : playbackPosition(time,previewDuration,state.loop);
  const timelineFrame = timelineActive ? getTimelinePosition(playbackSegments, position) : null;
  const coolingDown = !!timelineFrame && timelineFrame.time >= playbackSchedule.contentSeconds[timelineFrame.index] &&
    timelineFrame.segment.duration > playbackSchedule.contentSeconds[timelineFrame.index];
  const displayedSegment = timelineFrame ? segments[timelineFrame.index] : undefined;
  const previewState = useMemo(() => displayedSegment ? getTimelineScene(state, displayedSegment) : state, [state, displayedSegment]);
  const workbenchPhases = useMemo(() => phaseQueueContexts(previewState), [previewState]);
  const workbenchContext = workbenchPhases[previewState.phase];
  const phaseQueueName = workbenchContext.phase === 'arriving' ? '到站播报队列' : '预备播报队列';
  const previewTime = timelineActive ? timelineFrame?.time ?? 0 : time;
  const update = (patch: Partial<StudioState>) => setState(s => ({ ...s, ...patch }));
  function updateLegacyDuration(kind:LegacyLedStageKind, seconds:number|undefined) {
    setState(current => {
      const durations = {...current.legacyStageSeconds};
      if (seconds === undefined) delete durations[kind];
      else durations[kind] = seconds;
      return {...current, legacyStageSeconds: Object.keys(durations).length ? durations : undefined};
    });
  }
  const tell = (message: string) => setNotice(message);
  const limitSidebar=(value:number)=>Math.max(260,Math.min(600,window.innerWidth-360,value));

  function changeMobileView(view: MobileView) {
    if (view === mobileView) return;
    mobileScroll.current[mobileView] = window.scrollY;
    restoreMobileScroll.current = true;
    setMobileView(view);
  }

  function selectSettingsTab(nextTab: SettingsTab) {
    if (nextTab === tab) return;
    if (nextTab === 'sound') setSoundVisited(true);
    setTab(nextTab);
    if (mobileLayout) window.scrollTo(0, 0);
    else settingsBody.current?.scrollTo(0, 0);
  }

  function focusMessageEditor() {
    const editor = messageEditor.current;
    if (!editor) return;
    focusMessageOnOpen.current = false;
    editor.focus({ preventScroll: true });
    editor.scrollIntoView({ block: 'nearest' });
  }

  function openMessageEditor() {
    if (messageEditor.current) {
      focusMessageEditor();
      return;
    }
    focusMessageOnOpen.current = true;
    setTab('scene');
    setAdvanced(true);
  }

  useLayoutEffect(() => {
    if (focusMessageOnOpen.current) focusMessageEditor();
  }, [tab, advanced]);

  useEffect(() => {
    const query = window.matchMedia(MOBILE_WORKBENCH);
    const updateLayout = () => setMobileLayout(query.matches);
    updateLayout();
    query.addEventListener('change', updateLayout);
    return () => query.removeEventListener('change', updateLayout);
  }, []);

  useLayoutEffect(() => {
    if (!restoreMobileScroll.current) return;
    restoreMobileScroll.current = false;
    window.scrollTo(0, mobileScroll.current[mobileView]);
  }, [mobileView]);

  useLayoutEffect(() => {
    const panel = dialog.current;
    const background = workbench.current;
    if (!activeDialog || !panel || !background) return;
    const trigger = document.activeElement;
    background.inert = true;
    panel.querySelector<HTMLButtonElement>('.modal-heading button')?.focus({preventScroll:true});
    const handleTab = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') return;
      const controls = [...panel.querySelectorAll<HTMLElement>('button, a[href], input, select, textarea, summary')]
        .filter(control => !control.matches(':disabled') && control.getClientRects().length > 0);
      const next = event.shiftKey ? controls.at(-1) : controls[0];
      const edge = event.shiftKey ? controls[0] : controls.at(-1);
      if (document.activeElement === edge || !panel.contains(document.activeElement)) {
        event.preventDefault();
        next?.focus({preventScroll:true});
      }
    };
    document.addEventListener('keydown', handleTab);
    return () => {
      document.removeEventListener('keydown', handleTab);
      background.inert = false;
      if (trigger instanceof HTMLElement) trigger.focus({preventScroll:true});
    };
  }, [activeDialog]);

  useEffect(()=>{if(appliedQueue && !mixedSceneQueue && !timelineActive)seek(0);},[appliedQueue,mixedSceneQueue,state.phase,audioNextStation,sceneAudioFile,timelineActive]);

  useEffect(() => {
    let active = true;
    let changed = false;
    const unsubscribe = subscribeToVoiceProfiles(library => {
      changed = true;
      if (active) applyVoiceProfiles(getActiveVoiceProfiles(library));
    });
    void loadVoiceProfiles().then(library => {
      if (active && !changed) applyVoiceProfiles(getActiveVoiceProfiles(library));
    }, () => {});
    return () => { active = false; unsubscribe(); };
  }, [applyVoiceProfiles]);

  useEffect(() => {
    if (IS_PAGES_BUILD || !soundVisited) return;
    const abort = new AbortController();
    void loadVoice().then(module => module.readVoiceStatus(abort.signal)).then(setVoiceStatus, () => {});
    return () => abort.abort();
  }, [soundVisited]);

  useEffect(() => {
    setTimelineAudio(null);
    setBrowserSpeechSeconds(previous => Object.keys(previous).length ? {} : previous);
    setPreparedScene(null);
    setPreparingTimeline(false);
    setVoiceProgress(null);
    if (timelineActive || usePreparedVoice) setPlaying(false);
    if (usePreparedVoice && !timelineActive) {
      timeRef.current = 0;
      setTime(0);
    }
    return () => {
      timelineAbort.current?.abort();
      timelineAbort.current = null;
      playbackPreparation.current = false;
    };
  }, [timelineActive, usePreparedVoice ? null : segments, voiceTrackInput, audioFile, appliedQueue, usePreparedVoice, voiceProfiles,
    timelineActive ? visualSchedule : null]);

  useEffect(()=>{try{if(sidebarWidth===undefined)localStorage.removeItem('sh-pis-sidebar-width');else localStorage.setItem('sh-pis-sidebar-width',String(sidebarWidth));}catch{/* Layout remains usable when browser storage is unavailable. */}},[sidebarWidth]);

  useEffect(() => {
    const {gangwayWidth, backToBackWidth, ...autosaved} = state;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        ...autosaved, mode: projectTimeline.mode, timeline: projectTimeline.segments,
      }));
      setAutosaveAvailable(true);
    } catch {
      setAutosaveAvailable(false);
    }
  }, [state, projectTimeline]);
  useEffect(() => {
    if (IS_PAGES_BUILD) return;
    fetch('/api/health').then(r => r.json()).then(r => setBackend(Boolean(r.ffmpeg))).catch(() => setBackend(false));
  }, []);
  useEffect(() => {
    if (!notice) return;
    // 错误类提示保留更久，避免移动端操作时错过失败原因。
    const isError = /失败|无法|错误|超过|无效|不支持|取消|不足/.test(notice);
    const id = setTimeout(() => setNotice(''), isError ? 12000 : 6000);
    return () => clearTimeout(id);
  }, [notice]);
  useEffect(() => {
    if (!playing) return;
    let raf = 0; let previous = performance.now(); let lastDraw = 0;
    let previousAudioTime: number | undefined;
    const tick = (now: number) => {
      let delta = (now - previous) / 1000;
      previous = now;
      const prior = timeRef.current;
      const audio = audioRef.current;
      if (playbackSound && playbackVolume > 0 && activeAudioFile) {
        const offset = audio ? getAudioOffset(prior, audio.duration) : 0;
        if (!audio || !Number.isFinite(audio.duration) || offset + .001 < audio.duration) {
          // While audio is loading, starting, or seeking, hold the visual clock at the same position.
          if (!audio || !audio.ended && (playingAudio.current !== audio || audio.paused || audio.seeking || audio.readyState < 2)) {
            previousAudioTime = undefined;
            raf = requestAnimationFrame(tick);
            return;
          }
          const audioTime = audio.currentTime;
          const wrapped = loopAudioFile && previousAudioTime !== undefined &&
            previousAudioTime - audioTime > audio.duration / 2 && offset - audioTime > audio.duration / 2;
          delta = audioTime - offset + (wrapped ? audio.duration : 0);
          previousAudioTime = audioTime;
        } else previousAudioTime = undefined;
      } else previousAudioTime = undefined;
      if (browserTimeline && browserSpeech.current) {
        const frame = getTimelinePosition(playbackSegments, playbackPosition(prior, timelineDuration, state.loop));
        if (frame?.segment.id === browserSpeech.current.id && frame.time + delta >= playbackSchedule.contentSeconds[frame.index]) {
          updateBrowserSpeechDuration(frame.index, frame.time + delta + .25, prior);
          raf = requestAnimationFrame(tick);
          return;
        }
      }
      const next = advancePlayback(prior,delta,previewDuration,state.loop);
      timeRef.current = next.elapsed;
      if (next.finished) {setTime(next.elapsed);setPlaying(false);return;}
      if (clonedSinglePlayback && audio && playbackSound && state.loop
          && Math.floor(prior / previewDuration) < Math.floor(next.elapsed / previewDuration)) {
        timeRef.current = Math.floor(next.elapsed / previewDuration) * previewDuration;
        alignPreviewAudio(audio, timeRef.current, playbackVolume > 0);
        previousAudioTime = undefined;
      }
      if (now - lastDraw > 32) { setTime(timeRef.current); lastDraw = now; }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick); return () => cancelAnimationFrame(raf);
  }, [playing, previewDuration, state.loop, clonedSinglePlayback, loopAudioFile, playbackSound, playbackVolume, activeAudioFile,
    browserTimeline, browserTimeline ? playbackSchedule : null]);
  useEffect(() => {
    if (!state.loop && timeRef.current > previewDuration) seek(previewDuration);
  }, [previewDuration,state.loop]);
  useEffect(() => {
    const controller = new AbortController(); let source:{element:HTMLVideoElement;dispose:()=>void}|undefined;
    setVideo(null);
    createVideoSource(videoFile,controller.signal).then(next => {
      if (controller.signal.aborted) {next.dispose();return;}
      source = next; setVideo(next.element);
    }).catch(error => {if (!controller.signal.aborted) tell(error instanceof Error ? error.message : '视频读取失败');});
    return () => {controller.abort();source?.dispose();};
  }, [videoFile]);
  useEffect(() => {
    if (!video) return;
    video.muted = true;video.loop = true;
    if (video.duration > 0) video.currentTime = timeRef.current % video.duration;
    if (playing) void video.play().catch(() => tell('占位视频播放失败，请尝试导入 MP4。')); else video.pause();
  },[video,playing]);
  useEffect(() => {
    if (!activeAudioFile) { audioRef.current = null; setAudioMetadata(undefined); return; }
    const url = URL.createObjectURL(activeAudioFile);
    const audio = new Audio(url);
    audioRef.current = audio;
    const readDuration = () => setAudioMetadata({file:activeAudioFile,seconds:audio.duration});
    const ready = () => { if (audioRef.current === audio) playingAudio.current = audio; };
    const waiting = () => { if (playingAudio.current === audio) playingAudio.current = null; };
    audio.addEventListener('durationchange', readDuration);
    audio.addEventListener('playing', ready);
    const seeked = () => { if (!audio.paused && audio.readyState >= 2) ready(); };
    audio.addEventListener('seeked', seeked);
    audio.addEventListener('waiting', waiting);
    audio.addEventListener('pause', waiting);
    if (Number.isFinite(audio.duration)) readDuration();
    return () => {
      audio.removeEventListener('durationchange', readDuration);
      audio.removeEventListener('playing', ready);
      audio.removeEventListener('seeked', seeked);
      audio.removeEventListener('waiting', waiting);
      audio.removeEventListener('pause', waiting);
      pausePreviewAudio(audio);
      audio.src = '';
      URL.revokeObjectURL(url);
      if (audioRef.current === audio) audioRef.current = null;
    };
  }, [activeAudioFile]);
  useEffect(() => {
    const audio = audioRef.current;
    if (audio) { audio.volume = playbackVolume; audio.loop = loopAudioFile; }
  }, [playbackVolume, loopAudioFile, activeAudioFile]);
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    if (playing && playbackSound && playbackVolume > 0) {
      if (audio.paused) alignPreviewAudio(audio, timeRef.current, true);
    } else pausePreviewAudio(audio);
  }, [playing, playbackSound, playbackVolume > 0, activeAudioFile, loopAudioFile]);
  useEffect(() => {
    if (!timelineActive && !useClone && playing && state.sound && !activeAudioFile && !appliedQueue) previewVoice();
    else if (!timelineActive) window.speechSynthesis?.cancel();
  }, [timelineActive, useClone, playing, state.sound, activeAudioFile, appliedQueue]);
  const timelineCycle = timelineDuration > 0 ? Math.floor(time / timelineDuration) : 0;
  const browserSpeechEnded = useRef<(id: string) => void>(() => {});
  useLayoutEffect(() => {
    browserSpeechEnded.current = id => {
      const elapsed = timeRef.current;
      const frame = getTimelinePosition(playbackSegments, playbackPosition(elapsed, timelineDuration, state.loop));
      if (frame?.segment.id === id) updateBrowserSpeechDuration(frame.index, frame.time, elapsed);
    };
  });
  useEffect(() => {
    if (!browserTimeline || !playing || !playbackSound || !displayedSegment ||
        !previewState.sound || previewState.volume <= 0 || coolingDown) return;
    const active = { id: displayedSegment.id };
    browserSpeech.current = active;
    speakScene(previewState, false, () => {
      if (browserSpeech.current !== active) return;
      browserSpeech.current = null;
      browserSpeechEnded.current(active.id);
    });
    return () => {
      if (browserSpeech.current === active) browserSpeech.current = null;
      window.speechSynthesis?.cancel();
    };
  }, [browserTimeline, playing, playbackSound, displayedSegment, previewState, timelineCycle, coolingDown]);
  useEffect(() => { return () => { abortRef.current?.abort(); window.speechSynthesis?.cancel(); }; }, []);
  useEffect(() => {
    const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') { setPendingPreset(null); setFocus(null); setShowSources(false); if (!abortRef.current) setExportOpen(false); } };
    document.addEventListener('keydown', handler); return () => document.removeEventListener('keydown', handler);
  }, []);

  function getAudioOffset(value: number, duration: number) {
    if (!Number.isFinite(duration) || duration <= 0) return value;
    if (clonedSinglePlayback) return Math.min(playbackPosition(value, previewDuration, state.loop), duration);
    return loopAudioFile ? value % duration : Math.min(value, duration);
  }
  function pausePreviewAudio(audio: HTMLAudioElement) {
    if (audioRef.current === audio) {
      playingAudio.current = null;
      audioPlayAttempt.current = null;
    }
    audio.pause();
  }
  function alignPreviewAudio(audio: HTMLAudioElement, value: number, start: boolean) {
    const offset = getAudioOffset(value, audio.duration);
    if (Math.abs(audio.currentTime - offset) > .001) audio.currentTime = offset;
    if (Number.isFinite(audio.duration) && offset + .001 >= audio.duration) {
      pausePreviewAudio(audio);
    } else if (start && audio.paused && !audioPlayAttempt.current) {
      const attempt = audio.play();
      audioPlayAttempt.current = attempt;
      void attempt.then(() => {
        if (audioPlayAttempt.current === attempt) audioPlayAttempt.current = null;
      }, error => {
        if (audioPlayAttempt.current !== attempt) return;
        audioPlayAttempt.current = null;
        setPlaying(false);
        tell(error instanceof DOMException && error.name === 'NotAllowedError'
          ? '音轨已就绪，浏览器需要您再点一次「播放」。' : '音频无法播放，请尝试 MP3 或 WAV 文件。');
      });
    }
  }
  function seek(value: number) {
    timeRef.current = value;
    setTime(value);
    if (audioRef.current) alignPreviewAudio(audioRef.current, value, playing && playbackSound && playbackVolume > 0);
    if (video && video.duration > 0) video.currentTime = value % video.duration;
  }
  function previewVoice() {
    if (activeAudioFile && audioRef.current) { audioRef.current.currentTime = 0; audioRef.current.volume = state.volume; void audioRef.current.play().catch(() => tell('音源解码失败，请尝试 MP3 或 WAV。')); return; }
    if(appliedQueue){tell(queueAudio.status==='error'?queueAudio.error:queueAudio.status==='preparing'?'正在准备当前场景队列，请稍候。':'当前阶段无可用片段，队列保持静音。');return;}
    speakScene(state);
  }
  function updateBrowserSpeechDuration(index: number, seconds: number, elapsed: number) {
    const id = segments[index].id;
    const content = Math.max(visualSchedule.contentSeconds[index], seconds);
    const change = content - playbackSchedule.contentSeconds[index];
    if (Math.abs(change) < .001) return;
    const cycle = state.loop ? Math.floor(elapsed / timelineDuration) : 0;
    const adjusted = elapsed + change * cycle;
    timeRef.current = adjusted;
    setTime(adjusted);
    setBrowserSpeechSeconds(previous => ({ ...previous, [id]: seconds }));
  }
  function speakScene(scene: StudioState, announce = true, done?: () => void) {
    if (!window.speechSynthesis) { tell('当前浏览器不支持系统语音，请导入音源。'); done?.(); return; }
    window.speechSynthesis.cancel();
    const parts = buildMessageParts(scene);
    const chinese = new SpeechSynthesisUtterance(parts.chinese);
    chinese.lang = 'zh-CN'; chinese.rate = .9; chinese.volume = scene.volume;
    const english = new SpeechSynthesisUtterance(parts.english); english.lang = 'en-US'; english.volume = scene.volume; english.rate = .9;
    const phrases = [chinese, english].filter(phrase => phrase.text.trim());
    let pending = phrases.length;
    if (!pending) done?.();
    for (const phrase of phrases) {
      if (done) phrase.onend = phrase.onerror = () => { if (--pending === 0) done(); };
      window.speechSynthesis.speak(phrase);
    }
    if (announce) tell('系统合成语音试听 · 非上海地铁原声');
  }
  function selectVoiceEngine(engine: 'system' | 'clone') {
    if (engine === voiceEngine) return;
    setPlaying(false);
    window.speechSynthesis?.cancel();
    seek(0);
    setVoiceEngine(engine);
    try { localStorage.setItem(VOICE_ENGINE_KEY, engine); } catch { /* Privacy settings may block persistence. */ }
  }
  async function refreshVoiceStatus() {
    try { setVoiceStatus(await (await loadVoice()).readVoiceStatus()); }
    catch (error) { tell(error instanceof Error ? error.message : 'AI 语音状态读取失败。'); }
  }
  async function requireVoiceProfiles(signal: AbortSignal) {
    if (!hasVoiceProfile) throw new Error('请先在「声音」页保存并选择中文或英语参考音色。');
    if (voiceStatus.configured) return;
    const status = await (await loadVoice()).readVoiceStatus(signal);
    setVoiceStatus(status);
    if (!status.configured) throw new Error(status.message || '本地 Qwen3-TTS 运行环境尚未就绪。');
  }
  function anyAudibleSegment() {
    return segments.some(segment => (segment.sound ?? state.sound) && (segment.volume ?? state.volume) > 0);
  }
  function reportVoiceProgress(progress: AiGenerationProgress) {
    const now = performance.now();
    setVoiceProgress(previous => ({ ...progress, startedAt: previous?.startedAt ?? now, updatedAt: now }));
  }
  function showVoiceMixing(label: string) {
    setVoiceProgress(previous => previous && { ...previous, label, completed: previous.total,
      estimatedSeconds: undefined, updatedAt: performance.now() });
  }
  function prepareMixedSegments(library: AudioLibraryState, signal: AbortSignal) {
    const contexts = segments.map(segment => {
      const scene = getTimelineScene(state, segment);
      return scene.sound && scene.volume > 0 ? getSceneAudioContext(scene) : null;
    });
    return import('./mixed-queue-audio').then(module => module.prepareQueueAudioBatch(library, contexts, { profiles: voiceProfiles, signal, onVoiceProgress: reportVoiceProgress }));
  }
  async function prepareTrack(signal: AbortSignal, progressMessage?: (message: string) => void): Promise<PreparedTrack | null> {
    const timing = { visualSeconds, cooldown };
    if (timelineActive) {
      if (getTimelineDuration(visualSchedule.segments) > MAX_TIMELINE_SECONDS) {
        throw new Error('连续报站超过 20 分钟。请缩短区间或冷却时间，或提高 LED 滚动速度。');
      }
      const render = (segmentFiles?: readonly (File | null)[]) => prepareTimelinePlayback(state, segments, {
        audioFile, library: appliedLibrary ?? null, segmentFiles,
      }, timing, signal, progressMessage);
      if (useMixedQueue && appliedLibrary) {
        const scenes = await prepareMixedSegments(appliedLibrary, signal);
        showVoiceMixing('正在合并分镜音轨');
        return {
          ...await render(scenes.map(scene => scene.file)),
          missing: [...new Set(scenes.flatMap(scene => scene.missing))],
          retryable: scenes.some(scene => scene.retryable),
        };
      }
      if (useClone && anyAudibleSegment()) {
        reportVoiceProgress(START_VOICE_PROGRESS);
        await requireVoiceProfiles(signal);
        const clips = await (await loadVoice()).prepareClonedSegments(state, segments, voiceProfiles, signal, reportVoiceProgress);
        showVoiceMixing('正在合并分镜音轨');
        return render(clips.map(clip => clip?.file ?? null));
      }
      if (needsLocalSystemTrack && anyAudibleSegment()) {
        const system = await (await import('./timeline-system-speech')).prepareSystemTimelineSpeech(state, segments, signal, progressMessage);
        return { ...await render(system.files), missing: system.missing, retryable: system.missing.length > 0 };
      }
      return render();
    }
    if (useMixedQueue && appliedLibrary) {
      progressMessage?.('正在准备混合队列');
      const result = await (await import('./mixed-queue-audio')).prepareQueueAudio(appliedLibrary, liveQueueContext, { profiles: voiceProfiles, signal, onVoiceProgress: reportVoiceProgress });
      return { ...result, seconds: result.file ? await (await loadVoice()).readWavSeconds(result.file) : 0 };
    }
    reportVoiceProgress(START_VOICE_PROGRESS);
    await requireVoiceProfiles(signal);
    return (await loadVoice()).prepareClonedScene(state, voiceProfiles, signal, reportVoiceProgress);
  }
  function cancelVoicePreparation() {
    const current = timelineAbort.current;
    if (!current) return false;
    current.abort();
    timelineAbort.current = null;
    playbackPreparation.current = false;
    setPreparingTimeline(false);
    setVoiceProgress(null);
    return true;
  }
  async function runVoicePreparation(task: (signal: AbortSignal) => Promise<void>, forPlayback = false) {
    if (timelineAbort.current) return;
    const controller = new AbortController();
    timelineAbort.current = controller;
    playbackPreparation.current = forPlayback;
    setPreparingTimeline(true);
    try { await task(controller.signal); }
    catch (error) {
      if (!controller.signal.aborted) tell(error instanceof Error ? error.message : '播报音轨准备失败。');
    } finally {
      if (timelineAbort.current === controller) {
        timelineAbort.current = null;
        playbackPreparation.current = false;
        setPreparingTimeline(false);
        setVoiceProgress(null);
      }
    }
  }
  function applyTimelineTrack(track: PreparedTrack | null) {
    if (track?.schedule && track.schedule !== playbackSchedule) {
      const frame = getTimelinePosition(playbackSegments, playbackPosition(timeRef.current, previewDuration, state.loop));
      if (frame) {
        const scheduled = track.schedule.segments;
        const start = getTimelineDuration(scheduled.slice(0, frame.index));
        const relativeTime = frame.time < playbackSchedule.contentSeconds[frame.index] ? frame.time
          : track.schedule.contentSeconds[frame.index] + frame.time - playbackSchedule.contentSeconds[frame.index];
        seek(start + Math.min(relativeTime, scheduled[frame.index].duration));
      }
    }
    setTimelineAudio(track ?? { file: null });
  }
  async function downloadCloneAudio() {
    setPlaying(false);
    await runVoicePreparation(async signal => {
      const output = reusableTrack(timelineActive ? timelineAudio : readyScene) ?? await prepareTrack(signal);
      signal.throwIfAborted();
      if (timelineActive && output) applyTimelineTrack(output);
      else if (useMixedQueue && output) setPreparedScene(output);
      if (output?.file) saveBlob(output.file, `PIS-${preset.id}-${useMixedQueue ? '混合播报' : 'AI播报'}.wav`);
      const warning = trackNotice(output);
      if (warning) tell(warning);
      else if (!output?.file) tell('当前场景无可下载的播报。');
    });
  }
  async function startPreparedPlayback() {
    await runVoicePreparation(async signal => {
      const output = await prepareTrack(signal);
      signal.throwIfAborted();
      if (timelineActive) applyTimelineTrack(output);
      else setPreparedScene(output);
      const warning = trackNotice(output);
      if (warning) tell(warning);
      else if (useClone && !output?.file) tell('当前播报文案没有可使用已选音色的内容。');
      setPlaying(true);
    }, true);
  }
  function toggleTimelineSound() {
    const muted = !timelineMuted;
    setTimelineMuted(muted);
    if (!(usePreparedVoice || audioFile || appliedQueue || needsLocalSystemTrack) || timelineAudio || !anyAudibleSegment()) return;
    if (muted && playbackPreparation.current && cancelVoicePreparation()) setPlaying(true);
    if (!muted && playing) {
      setPlaying(false);
      void startPreparedPlayback();
    }
  }
  async function togglePlay() {
    if (cancelVoicePreparation()) return;
    if (playing) { setPlaying(false); return; }
    if (previewDuration <= 0) return;
    if (timelineActive && previewDuration > MAX_TIMELINE_SECONDS) {
      tell('连续报站超过 20 分钟。请缩短区间或冷却时间，或提高 LED 滚动速度。');
      return;
    }
    if (!state.loop && timeRef.current >= previewDuration) seek(0);
    const needsVoice = usePreparedVoice && (timelineActive ? !timelineMuted && anyAudibleSegment() : state.sound && state.volume > 0);
    const needsTrack = timelineActive
      ? !reusableTrack(timelineAudio) && !timelineMuted && anyAudibleSegment() &&
        Boolean(audioFile || appliedQueue || needsVoice || needsLocalSystemTrack)
      : needsVoice && !reusableTrack(readyScene);
    if (!needsTrack) {
      if (playbackSound && playbackVolume > 0 && audioRef.current) {
        alignPreviewAudio(audioRef.current, timeRef.current, true);
      }
      setPlaying(true);
      return;
    }
    await startPreparedPlayback();
  }
  function changePlaybackMode(mode: PlaybackMode) {
    if (projectTimeline.mode === mode) return;
    setPlaying(false);
    window.speechSynthesis?.cancel();
    seek(0);
    setProjectTimeline(previous => ({
      mode,
      segments: mode === 'timeline' ? previous.segments ?? buildTimelineSegments(state) : previous.segments,
    }));
  }
  function editTimeline(next: TimelineSegment[]) {
    setPlaying(false);
    setProjectTimeline({ mode: 'timeline', segments: next });
  }
  function openTimelineEditor() {
    const editor = document.getElementById('timeline-editor');
    editor?.scrollIntoView({ block: 'start' });
    editor?.focus({ preventScroll: true });
  }
  function changePreset(id: string) {
    if (getPreset(id).line !== line.id && segments.length) {
      setPendingPreset(id);
      return;
    }
    setState(s => selectPreset(s, id)); seek(0);
  }
  function switchProjectRoute(rebuild: boolean) {
    if (!pendingPreset) return;
    const next = selectPreset(state, pendingPreset);
    if (rebuild) {
      const stops = getOrderedRouteStations(next);
      setProjectTimeline(current => ({ ...current, segments: buildTimelineSegments(next, stops[0]?.zh, stops.at(-1)?.zh) }));
    }
    setPlaying(false);
    setState(next); seek(0); setPendingPreset(null);
    tell(rebuild ? '已按新线路停靠站重建分镜。' : '已保留原有分镜，可在整线分镜检查中查看不匹配的站点。');
  }
  function jumpToCheckedSegment(index: number) {
    if (!playbackSegments[index]) return;
    setExportOpen(false); setPlaying(false); changeMobileView('preview');
    seek(getTimelineDuration(playbackSegments.slice(0, index)));
    requestAnimationFrame(() => {
      openTimelineEditor();
      document.querySelectorAll<HTMLButtonElement>('#timeline-editor .tl-rail > button')[index]?.focus({preventScroll:true});
    });
  }
  function editOrdinaryTemplate(key: keyof OrdinaryAnnouncementTemplates, value: string) {
    setState(current => ({
      ...current,
      ordinaryTemplates: {
        ...current.ordinaryTemplates,
        [current.presetId]: { ...current.ordinaryTemplates?.[current.presetId], [key]: value },
      },
    }));
  }
  function resetOrdinaryTemplates() {
    setState(current => {
      const templates = { ...current.ordinaryTemplates };
      delete templates[current.presetId];
      return { ...current, ordinaryTemplates: templates };
    });
  }
  function editAiSpeechText(key: keyof OrdinaryAnnouncementTemplates, value?: string) {
    setState(current => {
      const text = { ...current.aiSpeechText };
      if (value === undefined) delete text[key];
      else text[key] = value;
      return { ...current, aiSpeechText: Object.keys(text).length ? text : undefined };
    });
  }
  function editAiTemplate(key: keyof OrdinaryAnnouncementTemplates, value: string) {
    setState(current => ({
      ...current,
      aiSpeechTemplates: {
        ...current.aiSpeechTemplates,
        [current.presetId]: { ...current.aiSpeechTemplates?.[current.presetId], [key]: value },
      },
    }));
  }
  function resetAiTemplates() {
    setState(current => {
      const templates = { ...current.aiSpeechTemplates };
      delete templates[current.presetId];
      return { ...current, aiSpeechTemplates: Object.keys(templates).length ? templates : undefined };
    });
  }
  function changeDisplayLine(lineId: string) {
    const source = lineId === line.id ? preset : PRESETS.find(p => p.line === lineId);
    setState(s => selectDisplayPreset(s, source?.id));
  }
  function changeService16(mode:NonNullable<StudioState['serviceMode16']>){
    const draft={...state,serviceMode16:mode},route=getOrderedRouteStations(draft);
    const valid=route.some(s=>s.zh===state.nextStation.trim());
    if(!valid && route.length){
      const next=mode==='direct' ? route.at(-1) : route[Math.min(1,route.length-1)];
      if(next) Object.assign(draft,{nextStation:next.zh,nextStationEn:next.en});
    }
    setState(draft);seek(0);
  }
  function changeDirection(value: string) {
    setState(current => selectRouteDirection(current, value));
  }
  function changeBranch(id:string) {
    const branch=line.branches?.find(b=>b.id===id);if(!branch)return;
    const ends=[branch.stations[0].zh,branch.stations.at(-1)!.zh];
    const oldEnds=routeStations.length>=2?[routeStations[0].zh,routeStations.at(-1)!.zh]:[];
    const station=branch.stations.find(s=>s.zh===state.nextStation.trim())??branch.stations[Math.floor(branch.stations.length/2)];
    const direction = ends.includes(state.direction.trim()) ? state.direction : ends[oldEnds.indexOf(state.direction.trim()) === 0 ? 0 : 1];
    setState(selectRouteDirection({
      ...state, routeBranch:id, terminalFollowsDirection, nextStation:station.zh, nextStationEn:station.en,
      neighborMode:'auto', previousStation:'', previousStationEn:'', followingStation:'', followingStationEn:'',
    }, direction));
    seek(0);
  }
  function setNeighborMode(mode:'auto'|'custom') {
    update({neighborMode:mode,...(mode==='custom'?{previousStation:state.previousStation||adjacent.previous?.zh||'',previousStationEn:state.previousStationEn||adjacent.previous?.en||'',followingStation:state.followingStation||adjacent.following?.zh||'',followingStationEn:state.followingStationEn||adjacent.following?.en||''}:{})});
  }
  function stationEnglish(value:string,oldName:string):string|undefined {
    const match=stationOptions.find(s=>s.zh===value.trim());
    if(match)return `${value.match(/^\s*/)?.[0]??''}${match.en}${value.match(/\s*$/)?.[0]??''}`;
    return stationOptions.some(s=>s.zh===oldName.trim())?'':undefined;
  }
  async function saveCompleteProject() {
    if (projectOperation.current) return;
    projectOperation.current = true;
    setProjectBusy(true);
    try {
      const library = appliedQueue?.library ?? await (audioWorkbench.current?.snapshot() ?? readWorkbenchSnapshot());
      const used = referencedAudioAssetIds(library?.queue ?? []);
      const packagedLibrary = library && (library.queue.length || appliedQueue)
        ? { ...library, assets: library.assets.filter(asset => used.has(asset.id)) } : null;
      const blob = await createPortableProjectPackage({
        state, audioFile, videoFile, exportSettings, library: packagedLibrary, queueApplied: Boolean(appliedQueue),
        timeline: projectTimeline.segments, mode: projectTimeline.mode,
      });
      saveBlob(blob, `PIS-${preset.id}${PROJECT_PACKAGE_EXTENSION}`);
      tell('完整项目包已开始下载。');
    } catch (error) {
      tell(error instanceof Error ? error.message : '无法保存完整项目。');
    } finally {
      projectOperation.current = false;
      setProjectBusy(false);
    }
  }
  async function loadProject(file?: File) {
    if (!file || projectOperation.current) return;
    projectOperation.current = true;
    setProjectBusy(true);
    try {
      if (file.name.toLowerCase().endsWith(PROJECT_PACKAGE_EXTENSION)) {
        const next = await readProjectPackage(file);
        const nextTimeline = readTimelineProject(next);
        const queueNotice = next.library ? '已导入的素材会保留，当前音频队列将替换为项目内的队列。' : '';
        if (!window.confirm(`载入「${file.name}」将替换当前场景、分镜及其音视频。${queueNotice}确定继续吗？`)) return;
        await restorePronunciationClips(next);
        if (next.library) {
          const api = audioWorkbench.current;
          if (api) await api.restoreProjectQueue(next.library);
          else await restoreWorkbenchSnapshot(next.library);
        }
        setPlaying(false);
        seek(0);
        setState(next.state);
        setProjectTimeline(nextTimeline);
        setExportSettings(next.exportSettings ?? DEFAULT_EXPORT_SETTINGS);
        setAudioFile(next.audioFile);
        setVideoFile(next.videoFile);
        setAppliedQueue(next.queueApplied && next.library ? { library: next.library, file: null } : null);
        tell('完整项目已载入。');
        return;
      }
      if (file.size > 4 * 1024 * 1024) throw new Error('项目文件过大。');
      const json = await file.text();
      const next = parseProject(json);
      const nextTimeline = readTimelineProject(JSON.parse(json));
      // 载入会替换当前场景并清空音源/视频，先确认以免误触丢失编辑成果。
      if (!window.confirm(`载入「${file.name}」将替换当前场景，并清除已导入的音源与视频。确定继续吗？`)) return;
      setPlaying(false); setState(next); seek(0); setAudioFile(null); setAppliedQueue(null); setVideoFile(null);
      setProjectTimeline(nextTimeline);
      tell('项目已载入；自定义音源和视频请重新选择。');
    } catch (err) { tell(err instanceof Error ? err.message : '项目读取失败'); }
    finally {
      projectOperation.current = false;
      setProjectBusy(false);
    }
  }
  async function doExport() {
    if (timelineActive && !segments.length) return;
    cancelVoicePreparation();
    setPlaying(false); window.speechSynthesis?.cancel(); audioRef.current?.pause();
    const controller = new AbortController(); abortRef.current = controller; setProgress(0);
    try {
      let exportAudio=sceneAudioFile;
      let exportTimeline: readonly TimelineSegment[] | undefined;
      let warning = '';
      if (timelineActive) {
        setExportStage('正在准备分镜音轨');
        const track = reusableTrack(timelineAudio) ?? await prepareTrack(controller.signal, setExportStage);
        exportAudio = track?.file ?? null;
        exportTimeline = track?.schedule?.segments ?? playbackSegments;
        warning = trackNotice(track);
      } else if (usePreparedVoice && state.sound) {
        setExportStage(useMixedQueue ? '正在准备混合播报音轨' : '正在准备 AI 报站音轨');
        const track = reusableTrack(readyScene) ?? await prepareTrack(controller.signal, setExportStage);
        exportAudio = track?.file ?? null;
        warning = trackNotice(track);
      } else if(appliedQueue&&state.sound){setExportStage('正在准备当前场景音源');exportAudio=resolveAudioQueue(appliedQueue.library.queue,liveQueueContext).length?await renderAudioQueue(appliedQueue.library.assets,appliedQueue.library.queue,controller.signal,undefined,liveQueueContext):null;}
      setVoiceProgress(null);
      const { exportVideo } = await import('./export');
      const blob = await exportVideo({ state: { ...state }, timeline: exportTimeline,
        scope, audioFile:exportAudio, videoFile, settings:exportSettings, loopAudio: usePreparedVoice ? false : undefined,
        signal: controller.signal, onProgress: (value, stage) => { setProgress(value); setExportStage(stage); } });
      const title = timelineActive ? '连续报站' : state.nextStation.replace(/[\\/:*?"<>|]/g,'');
      saveBlob(blob, `上海地铁-${state.presetId}-${title}-${scope}.${VIDEO_EXPORT_FORMAT.toLowerCase()}`);
      tell(`${VIDEO_EXPORT_FORMAT} 已生成并开始下载${warning ? `。${warning}` : ''}`); setExportOpen(false);
    } catch (err) { tell(controller.signal.aborted ? '已取消导出' : err instanceof Error ? err.message : '导出失败'); }
    finally { setVoiceProgress(null); setProgress(null); abortRef.current = null; }
  }
  const directions = preset.line === '4' ? ['外圈','内圈'] : [...new Set((line.branches??[{stations:line.stations}]).flatMap(b=>[b.stations[0].zh,b.stations.at(-1)!.zh]))];
  const scopeNames: Record<ScreenScope,string> = { all:'整组屏幕', overdoor:'车门 / 车窗上方', gangway:'车厢连接处', tv:'车门旁电视',backToBack:'立柱背靠背显示屏' };
  const voiceGenerationNotice = voiceProgress && <AiGenerationStatus progress={voiceProgress} onCancel={() => {
    if (abortRef.current) abortRef.current.abort();
    else cancelVoicePreparation();
  }}/>;
  const queuePlaybackStatus = useMixedQueue || mixedSceneQueue
    ? preparingTimeline ? '正在准备混合音轨…'
      : mixedQueueNotice ? mixedQueueNotice
      : (timelineActive ? timelineAudio : readyScene) ? '混合队列已就绪' : '已开启 AI 补读，播放时准备'
    : timelineActive ? (timelineAudio ? '已按各段站点和阶段准备' : '播放时按各段站点和阶段准备')
    : queueAudio.status === 'preparing' ? '正在准备音源…'
      : queueAudio.status === 'empty' ? '无可用片段，保持静音'
      : queueAudio.status === 'error' ? queueAudio.error : '已就绪，随报站阶段与站点自动切换';

  return <LedColorPreviewProvider><div className="app-shell" data-mobile-view={mobileView}>
    <div ref={workbench}>
    <header className="topbar">
      <div className="brand"><span className="brand-mark"><TrainFront size={23}/></span><span>沪上 <b>PIS</b><small>SHANGHAI METRO STUDIO</small></span><span className="version-tag">BETA 0.2</span></div>
      <ScenePicker segments={segments} active={timelineActive} frameId={displayedSegment?.id} station={state.nextStation}
        saved={autosaveAvailable} onSelect={(mode, id) => {
          setPlaying(false);
          if (playbackPreparation.current) cancelVoicePreparation();
          if (mode === 'timeline' && timelineActive) {
            const index = id ? playbackSegments.findIndex(s => s.id === id) : 0;
            seek(getTimelineDuration(playbackSegments.slice(0, Math.max(0, index))));
          } else {
            scenePickerTarget.current = id ?? null;
            changePlaybackMode(mode);
          }
        }}/>
      <nav className="top-actions">
        <button className="text-button" onClick={() => setShowSources(true)}><BookOpen size={16}/><span>车型资料</span></button>
        <button className="icon-button" aria-label="导入项目" title="导入 JSON 或完整项目包" disabled={projectBusy} onClick={() => projectInput.current?.click()}><FolderOpen size={18}/></button>
        <button className="button secondary save-project" onClick={() => { saveBlob(new Blob([JSON.stringify({
          ...state, mode: projectTimeline.mode, timeline: projectTimeline.segments,
        },null,2)],{ type:'application/json' }),`PIS-${preset.id}.json`); tell('项目已保存；媒体文件不包含在 JSON 中。'); }}><Save size={15}/>保存项目</button>
        <button className="button primary" onClick={() => setExportOpen(true)}><ArrowDownToLine size={16}/>导出视频</button>
      </nav>
    </header>
    {!autosaveAvailable && <p className="autosave-status" role="status"><Info size={16} aria-hidden="true"/>无法自动保存，请手动保存项目。</p>}
    <div className="workspace">
      <aside className="sidebar" id="workbench-settings" aria-labelledby="settings-heading" style={{'--sidebar-width':sidebarWidth?`${sidebarWidth}px`:undefined} as React.CSSProperties}>
        <div role="separator" aria-label="调整场景设置宽度" aria-orientation="vertical" aria-valuemin={260} aria-valuemax={600} aria-valuenow={sidebarWidth??300} tabIndex={0} className="sidebar-resizer" title="拖动调整宽度；双击恢复默认" onPointerDown={e=>{resizeRef.current={x:e.clientX,width:e.currentTarget.parentElement!.getBoundingClientRect().width};e.currentTarget.setPointerCapture(e.pointerId);}} onPointerMove={e=>{if(resizeRef.current)setSidebarWidth(limitSidebar(resizeRef.current.width+e.clientX-resizeRef.current.x));}} onPointerUp={e=>{resizeRef.current=null;e.currentTarget.releasePointerCapture(e.pointerId);}} onLostPointerCapture={()=>{resizeRef.current=null;}} onDoubleClick={()=>setSidebarWidth(undefined)} onKeyDown={e=>{if(['ArrowLeft','ArrowRight','Home','End'].includes(e.key)){e.preventDefault();setSidebarWidth(limitSidebar(e.key==='Home'?260:e.key==='End'?600:(sidebarWidth??300)+(e.key==='ArrowRight'?20:-20)));}}}/>
        <div className="sidebar-heading"><SlidersHorizontal size={17}/><h2 id="settings-heading">场景设置</h2><span>SCENE</span></div>
        <div className="settings-tab-bar">
          <div className="tabs" role="tablist" aria-label="设置分类" onKeyDown={event => {
            const tabIndex = SETTINGS_TABS.findIndex(([id]) => id === tab);
            const lastIndex = SETTINGS_TABS.length - 1;
            let nextIndex: number;
            switch (event.key) {
              case 'ArrowLeft': nextIndex = (tabIndex + lastIndex) % SETTINGS_TABS.length; break;
              case 'ArrowRight': nextIndex = (tabIndex + 1) % SETTINGS_TABS.length; break;
              case 'Home': nextIndex = 0; break;
              case 'End': nextIndex = lastIndex; break;
              default: return;
            }
            event.preventDefault();
            selectSettingsTab(SETTINGS_TABS[nextIndex][0]);
            event.currentTarget.querySelectorAll('button')[nextIndex]?.focus({preventScroll:true});
          }}>
            {SETTINGS_TABS.map(([id,name]) => <button key={id} id={`settings-tab-${id}`} role="tab" aria-selected={tab === id}
              aria-controls="settings-tab-panel" tabIndex={tab === id ? 0 : -1} className={tab === id ? 'active' : ''}
              onClick={() => selectSettingsTab(id)}>{name}</button>)}
          </div>
        </div>
        <div className="sidebar-body" ref={settingsBody} id="settings-tab-panel" role="tabpanel" aria-labelledby={`settings-tab-${tab}`}>
          {tab === 'scene' && <>
            <div className="section-title"><span className="step">01</span><h3>选择列车</h3></div>
            <Field label="运营线路"><div className="select-wrap"><span className="line-square" style={{background:line.color}}>{line.id}</span><select aria-label="运营线路" value={line.id} onChange={e => changePreset(PRESETS.find(p => p.line === e.target.value)!.id)}>{[...LINES].sort((a,b) => +a.id - +b.id).map(l => <option value={l.id} key={l.id}>上海地铁 {l.name}{l.id==='22'?'（崇明线 · 临时模拟）':''}</option>)}</select><ChevronDown size={14}/></div></Field>
            <div className="field"><span className="field-label">列车车型 <span className="count">{PRESETS.filter(p => p.line === line.id).length} 款</span></span><div className="train-grid">{PRESETS.filter(p => p.line === line.id).map(p => <button key={p.id} className={`train-option ${preset.id === p.id ? 'selected' : ''}`} title={`${p.id} · ${p.nicknames?.join(' / ')||'暂无已核实别称'} · ${p.alias}`} onClick={() => changePreset(p.id)}><span>{p.name}{preset.id === p.id && <Check size={13}/>}</span><small>{p.nicknames?.[0]||'暂无已核实别称'}</small></button>)}</div></div>
            <div className="preset-note"><Info size={14}/><p>{preset.description}<span className="preset-confidence">{preset.fidelity}</span><button onClick={() => setShowSources(true)}>查看资料与复刻说明 <ChevronRight size={11}/></button></p></div>
            {line.id==='16'&&<Field label="16号线运行模式" hint="切换后线路图和相邻站按停站表显示；不在停站表的当前站会切换到有效站。"><select aria-label="16号线运行模式" value={state.serviceMode16??'local'} onChange={e=>changeService16(e.target.value as NonNullable<StudioState['serviceMode16']>)}><option value="local">普通车（站站停）</option><option value="express">大站车（六站）</option><option value="direct">直达车（两端终点）</option></select></Field>}
            {line.branches && <Field label="运营支线" hint="选择完整支线路径，公共区段保持连通；也可自行填写方向和终点。"><select aria-label="运营支线" value={state.routeBranch||line.branches.find(b=>b.stations[0].zh===routeStations[0].zh&&b.stations.at(-1)!.zh===routeStations.at(-1)!.zh)?.id||line.branches[0].id} onChange={e=>changeBranch(e.target.value)}>{line.branches.map(b=><option value={b.id} key={b.id}>{b.name}</option>)}</select></Field>}
            {line.id==='4'&&<Field label="环线运行方向"><div className="segmented" role="group" aria-label="环线运行方向"><button aria-label="内圈运行" aria-pressed={getRingDirection(state)==='内圈'} className={getRingDirection(state)==='内圈'?'active':''} onClick={()=>{update({ringDirection:'inner',direction:'内圈'});seek(0);}}>内圈运行</button><button aria-label="外圈运行" aria-pressed={getRingDirection(state)==='外圈'} className={getRingDirection(state)==='外圈'?'active':''} onClick={()=>{update({ringDirection:'outer',direction:'外圈'});seek(0);}}>外圈运行</button></div></Field>}
            <Field label="行车方向" hint="可输入方向。选择线路内的站名时可联动终点。"><input aria-label="行车方向" list="directions" maxLength={100} value={state.direction} onChange={e=>changeDirection(e.target.value)}/><datalist id="directions">{directions.map(d=><option key={d} value={d}/>)}</datalist></Field>
            <div className="section-divider"/>
            <div className="section-title"><span className="step">02</span><h3>报站内容</h3><span className="live-label">实时更新</span></div>
            <div className="segmented" role="group" aria-label="报站阶段"><button aria-pressed={state.phase === 'next'} className={state.phase === 'next' ? 'active' : ''} onClick={() => {update({phase:'next'});seek(0);}}>下一站</button><button aria-pressed={state.phase === 'arriving'} className={state.phase === 'arriving' ? 'active' : ''} onClick={() => {update({phase:'arriving'});seek(0);}}>到站</button></div>
            <div className="setting-row">
              <span>因故停留<small>在车内各屏显示双语停留提示。</small></span>
              <Toggle checked={state.serviceHold === true} label="因故停留"
                onChange={() => {update({serviceHold:!state.serviceHold});seek(0);}}/>
            </div>
            {state.serviceHold && <div className="display-options">
              <div className="section-title"><h3>电视和门上屏的停留提示</h3></div>
              <Field label="停留提示字体">
                <select aria-label="停留提示字体" value={state.serviceHoldFont ?? HOLD_TEXT_STYLE.font}
                  onChange={e => update({serviceHoldFont:e.target.value as StudioState['serviceHoldFont']})}>
                  <option value="sans">黑体 / 无衬线</option><option value="serif">宋体 / 衬线</option><option value="mono">等宽</option>
                </select>
              </Field>
              <Field label="停留提示字号（px）" hint="屏幕会自动换行，并在需要时调整字号以容纳中英文。">
                <NumericInput label="停留提示字号" min={HOLD_TEXT_STYLE.minFontSize} max={HOLD_TEXT_STYLE.maxFontSize} step={1}
                  value={state.serviceHoldFontSize ?? HOLD_TEXT_STYLE.fontSize} onChange={serviceHoldFontSize => update({serviceHoldFontSize})}/>
              </Field>
              <div className="hold-palette">
                <Field label="停留提示字色"><input aria-label="停留提示字色" type="color"
                  value={state.serviceHoldTextColor ?? HOLD_TEXT_STYLE.textColor} onChange={e => update({serviceHoldTextColor:e.target.value})}/></Field>
                <Field label="停留提示底色"><input aria-label="停留提示底色" type="color"
                  value={state.serviceHoldBackground ?? HOLD_TEXT_STYLE.background} onChange={e => update({serviceHoldBackground:e.target.value})}/></Field>
              </div>
            </div>}
            <Field label="车站名称" hint={line.id === '16' ? '候选仅列本次列车的停靠站，也可输入自定义站名。' : '可输入任意站名，开头和结尾的空格会原样保留。'}><input aria-label="车站名称" list="stations" value={state.nextStation} maxLength={100} onChange={e => { const value=e.target.value;const s = stationOptions.find(s => s.zh === value.trim()); update({nextStation:value, ...(s ? {nextStationEn:`${value.match(/^\s*/)?.[0] ?? ''}${s.en}${value.match(/\s*$/)?.[0] ?? ''}`} : stationOptions.some(s=>s.zh===state.nextStation.trim())?{nextStationEn:''}:{})}); }}/><datalist id="stations">{stationSuggestions.map(s => <option value={s.zh} key={s.zh}/>)}</datalist></Field>
            <Field label="英文站名"><input aria-label="英文站名" value={state.nextStationEn} maxLength={160} onChange={e => update({nextStationEn:e.target.value})}/></Field>
            <Field label="换乘信息模式" hint="走字屏在下一站预告时显示换乘。AI 在下一站和到站时都可播报，混合队列也使用这里的线路设置。"><select aria-label="换乘信息模式" value={state.transferMode??'auto'} onChange={e=>update({transferMode:e.target.value as StudioState['transferMode']})}><option value="auto">按当前站自动识别</option><option value="custom">手动编辑换乘线路</option><option value="off">关闭换乘提示</option></select></Field>
            {state.transferMode==='custom'&&<Field label="自定义换乘线路" hint="支持「2,4,9」「2号线、4号线」和「Line 2, Line 4」。自动排除本线路和重复编号。"><input aria-label="自定义换乘线路" maxLength={160} value={state.transferLines??''} onChange={e=>update({transferLines:e.target.value})}/></Field>}
            {state.transferMode!=='off'&&<p className="inline-note">{transferSummary || '当前站无已识别的地铁换乘线路。'}</p>}
            <Field label="相邻站模式" hint="手动模式可同时修改报站车站前后两站，适用于所有线路。"><select aria-label="相邻站模式" value={state.neighborMode??'auto'} onChange={e=>setNeighborMode(e.target.value as 'auto'|'custom')}><option value="auto">按线路自动匹配</option><option value="custom">手动编辑相邻站</option></select></Field>
            {customNeighbors&&<div className="neighbor-panel">
              <Field label="上一站名称"><input aria-label="上一站名称" list="stations" maxLength={100} placeholder={adjacent.previous?.zh||'上一站'} value={state.previousStation??''} onChange={e=>{const english=stationEnglish(e.target.value,state.previousStation??'');update({neighborMode:'custom',previousStation:e.target.value,...(english!==undefined?{previousStationEn:english}:{})});}}/></Field>
              <Field label="上一站英文"><input aria-label="上一站英文" maxLength={160} value={state.previousStationEn??''} onChange={e=>update({neighborMode:'custom',previousStationEn:e.target.value})}/></Field>
              <Field label="后一站名称"><input aria-label="后一站名称" list="stations" maxLength={100} placeholder={adjacent.following?.zh||'下一站'} value={state.followingStation??''} onChange={e=>{const english=stationEnglish(e.target.value,state.followingStation??'');update({neighborMode:'custom',followingStation:e.target.value,...(english!==undefined?{followingStationEn:english}:{})});}}/></Field>
              <Field label="后一站英文"><input aria-label="后一站英文" maxLength={160} value={state.followingStationEn??''} onChange={e=>update({neighborMode:'custom',followingStationEn:e.target.value})}/></Field>
            </div>}
            <div className="setting-row"><span>显示终点站<small>{line.id==='4'?'关闭后电视下卡显示内外圈状态，到站报站不提示运行方向':'控制常规报站和各屏的终点字段；终点到站提示单独设置'}</small></span><Toggle checked={shouldShowTerminal(state)} label="显示终点站" onChange={()=>update({showTerminal:!shouldShowTerminal(state)})}/></div>
            {line.id !== '4' && <div className="setting-row">
              <span>终点站跟随行车方向<small>选择线路内的站点时自动同步。</small></span>
              <Toggle checked={terminalFollowsDirection} label="终点站跟随行车方向"
                onChange={() => setState(current => selectRouteDirection(
                  {...current, terminalFollowsDirection:!terminalFollowsDirection}, current.direction
                ))}/>
            </div>}
            <Field label="本次终点站" hint="可单独填写任意终点，保留站名前后的空格。">
              <input aria-label="本次终点站" list="stations" value={state.terminal} maxLength={100}
                onChange={e => update({terminal:e.target.value, terminalEn:'', terminalFollowsDirection:false})}/>
            </Field>
            <Field label="终点站英文" hint="留空时按内置站表补全；也可直接输入自己的英文。"><input aria-label="终点站英文" value={state.terminalEn ?? ''} placeholder={getTerminalEnglish({...state,terminalEn:''})} maxLength={160} onChange={e=>update({terminalEn:e.target.value})}/></Field>
            <Field label="终点站报站模式" hint={line.id==='4'?'自动模式需开启显示终点且站名匹配自定终点；下一站与到站分别使用对应模板。':'自动匹配当前支线端点或本次自定终点；下一站与到站分别使用对应模板。'}><select aria-label="终点到站模式" value={state.terminalArrivalMode??'auto'} onChange={e=>update({terminalArrivalMode:e.target.value as StudioState['terminalArrivalMode']})}><option value="auto">自动识别终点站</option><option value="on">强制使用终点站报站文案</option><option value="off">关闭终点站专用文案</option></select></Field>
            {isTerminalAnnouncement(state)&&!state.customMessage.trim()&&<p className="inline-note" role="status">{state.phase==='next'?'当前使用终点站下一站预告':'当前使用终点到站文案'}</p>}
            <AnnouncementTemplateEditor title={`编辑普通报站文案 · ${preset.name}`} prefix="普通"
              note="按运营车型自动保存。整项留空可隐藏对应语言。"
              getValue={key => state.ordinaryTemplates?.[preset.id]?.[key] ?? getOrdinaryAnnouncementTemplates(state)[key]}
              onEdit={editOrdinaryTemplate} onReset={resetOrdinaryTemplates}/>
            <AnnouncementTemplateEditor title="编辑终点站文案" prefix="终点"
              note="终点报站启用时使用这些模板。整项留空可隐藏对应语言。"
              getValue={key => state[TERMINAL_TEMPLATE_KEYS[key]] ?? TERMINAL_TEMPLATES[key]}
              onEdit={(key,value) => update({[TERMINAL_TEMPLATE_KEYS[key]]:value})}
              onReset={() => update({
                terminalNextZh:TERMINAL_TEMPLATES.nextZh, terminalNextEn:TERMINAL_TEMPLATES.nextEn,
                terminalArrivalZh:TERMINAL_TEMPLATES.arrivalZh, terminalArrivalEn:TERMINAL_TEMPLATES.arrivalEn,
              })}/>
            {state.terminal !== state.direction && line.id !== '4' && <p className="inline-note">当前终点文字与行车方向不同，按自定义内容显示。</p>}
            <div className="field">
              <span className="field-label">开门方向</span>
              <div className="segmented doors" role="group" aria-label="开门方向">
                <button className={state.doorSide === 'left' ? 'active' : ''} aria-pressed={state.doorSide === 'left'} onClick={() => update({doorSide:'left'})}>
                  <ArrowLeft size={15}/>左侧开门
                </button>
                <button className={state.doorSide === 'right' ? 'active' : ''} aria-pressed={state.doorSide === 'right'} onClick={() => update({doorSide:'right'})}>
                  右侧开门<ArrowRight size={15}/>
                </button>
              </div>
            </div>
            <button className="advanced-toggle" aria-expanded={advanced} onClick={() => setAdvanced(!advanced)}><Settings2 size={14}/>高级文字设置<ChevronDown className={advanced ? 'rotated' : ''} size={14}/></button>
            {advanced && <div className="advanced-panel"><div className="section-title"><h3>电视字段标题（可留空）</h3></div><Field label="车站字段标题"><input aria-label="车站字段标题" maxLength={160} value={state.stationLabel ?? '下一站'} onChange={e=>update({stationLabel:e.target.value})}/></Field><Field label="车站字段英文标题"><input aria-label="车站字段英文标题" maxLength={160} value={state.stationLabelEn ?? 'Next station'} onChange={e=>update({stationLabelEn:e.target.value})}/></Field><Field label="终点字段标题"><input aria-label="终点字段标题" maxLength={160} value={state.terminalLabel ?? '终点站'} onChange={e=>update({terminalLabel:e.target.value})}/></Field><Field label="终点字段英文标题"><input aria-label="终点字段英文标题" maxLength={160} value={state.terminalLabelEn ?? 'Terminal Station'} onChange={e=>update({terminalLabelEn:e.target.value})}/></Field><Field label="中英文间隔（空格）"><input aria-label="中英文间隔" type="number" min={0} max={20} value={state.gap} onChange={e => update({gap:Math.round(Math.max(0,Math.min(20,+e.target.value)))})}/></Field><Field label="完整滚动文案覆盖" hint="单行中英文可在动画页选择分段或跟随。覆盖文案按原文滚动，并随运营线路保存。"><textarea ref={messageEditor} aria-label="完整滚动文案覆盖" value={state.customMessage} maxLength={2000} rows={5} placeholder="输入自己的中英文滚动报站…" onChange={e => update({customMessage:e.target.value})}/></Field></div>}
          </>}
          {tab === 'animation' && <>
            <div className="section-title"><Layers3 size={17}/><h3>PIS 屏幕样式</h3></div>
            <Field label="样式线路" hint="可借用其他车型的车内屏幕。站名、方向、换乘和报站音频跟随运营线路。">
              <select aria-label="样式线路" value={state.displayPresetId ? displayPreset.line : ''} onChange={e => changeDisplayLine(e.target.value)}>
                <option value="">跟随当前车型</option>
                {LINES.map(source => <option key={source.id} value={source.id}>{source.name}</option>)}
              </select>
            </Field>
            {state.displayPresetId && <Field label="样式车型">
              <select aria-label="样式车型" value={displayPreset.id} onChange={e => {
                const id = e.target.value;
                setState(s => selectDisplayPreset(s, id));
              }}>
                {PRESETS.filter(p => p.line === displayPreset.line).map(p =>
                  <option key={p.id} value={p.id}>{p.name}{p.nicknames?.[0] ? ' · ' + p.nicknames[0] : ''}</option>
                )}
              </select>
            </Field>}
            <div className="section-divider"/>
            <div className="section-title"><Clock3 size={17}/><h3>动画与时间</h3></div>
            <Field label={`动画时长 · ${state.duration} 秒`} hint={timelineActive
              ? '该设置用于单场景。连续报站按各分镜的画面、声音与冷却时间计时。'
              : previewDuration > state.duration ? `预览已延长至 ${previewDuration} 秒，以播完当前内容。自定义导出使用上方时长。`
              : '用于预览时间轴和自定义导出。'}><input aria-label="动画时长" type="range" min={3} max={120} value={state.duration} onChange={e => update({duration:+e.target.value})}/><div className="range-ends"><span>3 秒</span><span>120 秒</span></div></Field>
            <Field label="连接处滚动速度（px/s）"><NumericInput label="滚动速度" value={state.speed} min={1} max={800} onChange={speed=>update({speed})}/></Field>
            <Field label="电视滚动速度（px/s）"><NumericInput label="电视滚动速度" value={state.tvSpeed ?? state.speed} min={1} max={800} onChange={tvSpeed=>update({tvSpeed})}/></Field>
            <Field label="背靠背滚动速度（px/s）"><NumericInput label="背靠背滚动速度" value={state.backToBackSpeed ?? state.speed} min={1} max={800} onChange={backToBackSpeed=>update({backToBackSpeed})}/></Field>
            <button className="text-button" onClick={() => update({speed:354,tvSpeed:354,backToBackSpeed:354})}><RotateCcw size={13}/>恢复三屏速度为 354 px/s</button>
            <Field label="滚动开始位置" hint="空白开始时，每轮文字在右侧屏外等待 1 秒；音频从第 0 秒开始。">
              <select aria-label="滚动开始位置" value={state.scrollStart ?? 'text'} onChange={e => {update({scrollStart:e.target.value as StudioState['scrollStart']});seek(0);}}>
                <option value="text">文字开始</option><option value="blank">空白开始</option>
              </select>
            </Field>
            <details className="advanced-panel display-options"><summary>屏幕宽度</summary>
              <p className="inline-note">宽度包含外框，按 2 px 调整。刷新后恢复默认；手动保存项目会记录宽度。</p>
              <Field label="连接处屏幕宽度（px）"><NumericInput label="连接处屏幕宽度" value={state.gangwayWidth ?? LED_WIDTHS.gangway.default}
                min={LED_WIDTHS.gangway.min} max={LED_WIDTHS.gangway.max} step={2} onChange={gangwayWidth=>update({gangwayWidth})}/></Field>
              <Field label="背靠背屏幕宽度（px）"><NumericInput label="背靠背屏幕宽度" value={state.backToBackWidth ?? LED_WIDTHS.backToBack.default}
                min={LED_WIDTHS.backToBack.min} max={LED_WIDTHS.backToBack.max} step={2} onChange={backToBackWidth=>update({backToBackWidth})}/></Field>
              <button className="text-button" onClick={() => update({gangwayWidth:LED_WIDTHS.gangway.default,backToBackWidth:LED_WIDTHS.backToBack.default})}><RotateCcw size={13}/>恢复默认宽度</button>
            </details>
            <Field label="单行中英文衔接" hint="只影响单行屏；跟随模式保留所设空格间隔。"><select aria-label="单行中英文衔接" value={state.singleLineSequence??'separate'} onChange={e=>{update({singleLineSequence:e.target.value as StudioState['singleLineSequence']});seek(0);}}><option value="separate">中文完全出屏后再显示英文</option><option value="follow">英文紧跟在中文后面</option></select></Field>
            <Field label="分开播报" hint="适用于车厢连接处屏，可和老老八模式一起用。">
              <select aria-label="分开播报" value={state.gangwayLanguage ?? 'both'}
                onChange={e => {update({gangwayLanguage:e.target.value as StudioState['gangwayLanguage']});seek(0);}}>
                <option value="both">全部显示</option><option value="zh">只显示中文</option><option value="en">只显示英文</option>
              </select>
            </Field>
            <div className="setting-row">
              <span>老老八模式<small>连接处和背靠背屏依次显示终点、站名、换乘和英文。</small></span>
              <Toggle checked={state.legacyAnnouncement === true} label="老老八模式"
                onChange={() => {update({legacyAnnouncement:!state.legacyAnnouncement});seek(0);}}/>
            </div>
            {state.legacyAnnouncement && <div className="display-options">
              <div className="setting-row">
                <span>老老八模式英文滚动</span>
                <Toggle checked={state.legacyEnglish !== false} label="老老八模式英文滚动"
                  onChange={() => {update({legacyEnglish:state.legacyEnglish === false});seek(0);}}/>
              </div>
              <div className="legacy-fields">
                <Field label="终点提示间距（空格）">
                  <NumericInput allowEmpty label="终点提示间距" step={1} {...LEGACY_LED_LIMITS.gap}
                    value={state.legacyTerminalGap} placeholder={String(legacyGaps.terminal)}
                    onChange={legacyTerminalGap => update({legacyTerminalGap})}/>
                </Field>
                <Field label="下一站提示间距（空格）">
                  <NumericInput allowEmpty label="下一站提示间距" step={1} {...LEGACY_LED_LIMITS.gap}
                    value={state.legacyNextGap} placeholder={String(legacyGaps.next)}
                    onChange={legacyNextGap => update({legacyNextGap})}/>
                </Field>
              </div>
              <p className="inline-note">时长可设为 0.1–120 秒。留空时，静止段停留 2.5 秒，滚动段沿用屏幕速度。填写时长后，滚动段会调整速度，完整显示一遍。</p>
              <div className="legacy-fields">
                {(Object.entries(LEGACY_STAGE_LABELS) as [LegacyLedStageKind,string][]).map(([kind, label]) =>
                  <Field key={kind} label={label + '（秒）'}>
                    <NumericInput allowEmpty label={label} {...LEGACY_LED_LIMITS.seconds}
                      value={state.legacyStageSeconds?.[kind]} placeholder="自动"
                      onChange={seconds => updateLegacyDuration(kind,seconds)}/>
                  </Field>
                )}
              </div>
              <button className="text-button" onClick={() => {
                update({legacyTerminalGap:undefined, legacyNextGap:undefined, legacyStageSeconds:undefined});
                seek(0);
              }}><RotateCcw size={13}/>恢复老老八默认设置</button>
            </div>}
            <div className="setting-row">
              <span>LED 段间停顿<small>单行每段出屏后留白。双行等两行都出屏再停顿。</small></span>
              <Toggle checked={marqueePause.enabled} label="LED 段间停顿"
                onChange={() => {
                  const enabled = !marqueePause.enabled;
                  update({ marqueePauseEnabled: enabled,
                    ...(enabled && marqueePause.seconds === 0 ? { marqueePauseSeconds: 1 } : {}) });
                  seek(0);
                }}/>
            </div>
            {marqueePause.enabled && <Field label="段间停顿时长（秒）">
              <NumericInput label="段间停顿时长" min={.1} max={10} value={marqueePause.seconds}
                onChange={marqueePauseSeconds => update({marqueePauseSeconds})}/>
            </Field>}
            <Field label="LED显示模式" hint="两行同速滚动。短句出屏后等待，两行一起开始下一轮。"><select aria-label="LED显示模式" value={state.displayMode??'normal'} onChange={e=>{update({displayMode:e.target.value as StudioState['displayMode']});seek(0);}}><option value="normal">普通模式（车型默认）</option><option value="zh-static-en-scroll">中文静止、英文滚动同时显示</option><option value="bilingual-static">中文、英文同时静止显示</option><option value="bilingual-scroll">中文滚动、英文滚动上下显示</option></select></Field>
            <LedFontSize value={state.fontScale} onChange={fontScale => update({fontScale})}/>
            {isLegacyLine6(displayPreset.id) && <div className="setting-row">
              <span>中文细字（试用版）<small>字顶、字底对齐到中文区上下各第 2 排。LED 文字大小可调字宽。</small></span>
              <Toggle checked={state.thinChineseLed === true} label="中文细字（试用版）"
                onChange={() => update({thinChineseLed:!state.thinChineseLed})}/>
            </div>}
            <div className="display-options">
              <Field label="LED 文字颜色" hint="选色后，连接处和背靠背屏的中英文会一起换色。">
                <LedColorInput label="LED 文字颜色" field="ledTextColor" value={ledTextColor}
                  onCommit={ledTextColor => update({ledTextColor})}/>
              </Field>
              {state.ledTextColor
                ? <button className="text-button" onClick={() => update({ledTextColor:undefined})}><RotateCcw size={13}/>恢复默认文字颜色</button>
                : <button className="text-button" onClick={() => update({ledTextColor})}>两屏使用当前颜色</button>}
            </div>
            <Field label="开门箭头位置" hint="选择“无”时文字使用整行。其他位置均在两端预留箭头空间。"><select aria-label="开门箭头位置" value={state.arrowPosition} onChange={e => update({arrowPosition:e.target.value as StudioState['arrowPosition']})}><option value="left">屏幕左侧</option><option value="right">屏幕右侧</option><option value="both">屏幕两侧</option><option value="hidden">隐藏箭头（保留位置）</option><option value="none">无（文字占满全宽）</option></select></Field>
            <Field label="箭头颜色" hint="将箭头显示方式设为常亮即可即时查看选色。">
              <LedColorInput label="箭头颜色" field="arrowColor" value={state.arrowColor || arrowDefaults.arrowColor}
                onCommit={arrowColor => update({arrowColor})}/>
            </Field>
            <details className="advanced-panel display-options"><summary>箭头外观</summary>
              <div className="arrow-dimensions">{(Object.keys(arrowDimensionLabels) as ArrowDimension[]).map(key =>
                <Field key={key} label={arrowDimensionLabels[key] + '（点）'}>
                  <NumericInput label={arrowDimensionLabels[key]} min={1} max={ARROW_DIMENSION_LIMITS[key]} step={1}
                    value={state[key] ?? arrowDefaults[key]} onChange={n => update({[key]:n})}/>
                </Field>)}</div>
              <p className="inline-note">箭杆粗细最多等于三角形底边。向下箭头超过点阵高度时，箭杆和三角形会按比例缩短。</p>
              <button className="text-button" onClick={() => update({
                arrowColor:undefined, arrowShaftLength:undefined, arrowShaftThickness:undefined,
                arrowHeadLength:undefined, arrowHeadWidth:undefined,
              })}><RotateCcw size={13}/>恢复车型默认箭头</button>
            </details>
            <Field label="箭头显示方式" hint="常亮、闪烁和关闭均独立于报站阶段；隐藏位置优先隐藏箭头。"><select aria-label="箭头显示方式" value={state.arrowMode??'auto'} onChange={e=>update({arrowMode:e.target.value as StudioState['arrowMode']})}><option value="auto">车型默认（09A03/04常亮，其余到站闪烁）</option><option value="steady">常亮</option><option value="blink">闪烁</option><option value="off">关闭</option></select></Field>
            {(state.arrowMode==='blink'||!state.arrowMode||state.arrowMode==='auto')&&<><Field label="箭头亮起时长（秒）" hint="输入0.1–30秒，默认1.5秒。"><NumericInput label="箭头亮起时长" value={state.arrowOnDuration??1.5} min={.1} max={30} onChange={arrowOnDuration=>update({arrowOnDuration})}/></Field><Field label="箭头熄灭时长（秒）"><NumericInput label="箭头熄灭时长" value={state.arrowOffDuration??1.5} min={.1} max={30} onChange={arrowOffDuration=>update({arrowOffDuration})}/></Field></>}
            <div className="setting-row"><span>连续循环<small>预览连续运行，自定义导出中的音频可循环</small></span><Toggle checked={state.loop} label="循环播放" onChange={() => update({loop:!state.loop})}/></div>
            <p className="inline-note">车型默认：09A03/04绿色箭头常亮；其他车型到站时按设定亮灭循环。也可主动选择任意显示方式。</p>
            <div className="section-divider"/>
            <div className="section-title"><Layers3 size={17}/><h3>背靠背显示屏</h3></div>
            <div className="setting-row"><span>显示背靠背屏<small>单独放大、导出，整组画面同步包含</small></span><Toggle checked={state.backToBackEnabled!==false} label="显示背靠背屏" onChange={()=>update({backToBackEnabled:state.backToBackEnabled===false})}/></div>
            <Field label="背靠背中文覆盖" hint="留空时同步当前报站文案。"><textarea aria-label="背靠背中文覆盖" rows={2} maxLength={2000} value={state.backToBackMessageZh??''} onChange={e=>update({backToBackMessageZh:e.target.value})}/></Field>
            <Field label="背靠背英文覆盖"><textarea aria-label="背靠背英文覆盖" rows={2} maxLength={2000} value={state.backToBackMessageEn??''} onChange={e=>update({backToBackMessageEn:e.target.value})}/></Field>
            <div className="tip-card"><Gauge size={20}/><h4>找到熟悉的滚动节奏</h4><p>拖动底部时间轴可逐帧预览。更换车型时，所有屏幕会使用同一个播放时间。</p></div>
            <div className="section-divider"/>
            <div className="section-title"><FileUp size={17}/><h3>电视节目视频</h3></div>
            <button className="button secondary full-width" onClick={() => videoInput.current?.click()}><FileUp size={15}/>替换电视视频</button>
            <p className="video-file-note">{videoFile ? videoFile.name : '使用内置动态占位视频'}<br/>视频静音循环，支持本地 MP4 / WebM，最大 100 MB。</p>
            {videoFile && <button className="text-button" onClick={() => setVideoFile(null)}><RotateCcw size={13}/>恢复占位视频</button>}
          </>}
          {tab === 'sound' && <>
            <div className="section-title"><AudioLines size={17}/><h3>播报与音源</h3></div>
            <div className="setting-row"><span>开启声音<small>播放时联动播报</small></span><Toggle checked={state.sound} label="开启声音" onChange={() => update({sound:!state.sound})}/></div>
            <Field label="自动播报引擎">
              <select aria-label="自动播报引擎" value={voiceEngine} onChange={event => selectVoiceEngine(event.target.value === 'clone' ? 'clone' : 'system')}>
                <option value="system">系统语音</option>
                <option value="clone" disabled={IS_PAGES_BUILD}>AI 克隆语音（Qwen3-TTS）</option>
              </select>
            </Field>
            {!timelineActive && <details className="advanced-panel display-options">
              <summary>AI 朗读文本</summary>
              <p className="inline-note">当前是「{state.phase === 'next' ? '下一站' : '到站'}」阶段。这里的文字只用于 AI 朗读，随项目自动保存。</p>
              {(['zh-CN', 'en-US'] as const).map(language => {
                const chinese = language === 'zh-CN';
                const name = chinese ? '中文' : '英文';
                const key = state.phase === 'next' ? chinese ? 'nextZh' : 'nextEn' : chinese ? 'arrivalZh' : 'arrivalEn';
                const value = state.aiSpeechText?.[key];
                const label = `AI ${name}朗读文本`;
                return <div key={language} className="ai-speech-entry">
                  <Field label={label}>
                    <textarea aria-label={label} rows={3} maxLength={2000} value={value ?? ''}
                      placeholder={value === '' ? `当前不朗读${name}` : automaticSpeech[language] || '自动文案为空'}
                      onChange={event => editAiSpeechText(key, event.target.value || undefined)}/>
                  </Field>
                  <div className="ai-speech-actions">
                    <button type="button" className="text-button" disabled={value === undefined} onClick={() => editAiSpeechText(key)}>
                      恢复{name}自动文案
                    </button>
                    <button type="button" className="text-button" disabled={value === ''} onClick={() => editAiSpeechText(key, '')}>
                      不朗读{name}
                    </button>
                  </div>
                </div>;
              })}
            </details>}
            <AnnouncementTemplateEditor title="编辑 AI 普通报站模板" prefix="AI"
              note={timelineActive
                ? '连续报站按各分镜的车站和阶段套用模板。按运营车型自动保存，留空的语言静音。'
                : '普通站按运营车型和报站阶段套用模板。模板自动保存，留空的语言静音。'}
              getValue={key => state.aiSpeechTemplates?.[preset.id]?.[key] ?? getOrdinaryAnnouncementTemplates(state)[key]}
              onEdit={editAiTemplate} onReset={resetAiTemplates}/>
            {IS_PAGES_BUILD && <p className="inline-note">本地版可生成 AI 报站。网页版可导入生成的 WAV，随预览与 WebM 播放。</p>}
            {!IS_PAGES_BUILD && (!voiceStatus.configured || voiceStatus.status === 'error') && <button type="button" className="text-button" onClick={() => void refreshVoiceStatus()}>刷新 AI 语音服务状态</button>}
            {voiceEngine === 'clone' && !usePreparedVoice && <p className="inline-note">当前使用导入音源或已应用队列。移除当前音源即可使用 AI 自动播报。</p>}
            {usePreparedVoice && <>
              <p className="inline-note">{useMixedQueue ? '按队列顺序播放录音，用所选音色补读站名、换乘线路和开门提示。' : '自动生成已选音色的语言。参考音色保存在此浏览器，生成的音轨可随本地视频导出。'}</p>
              <button className="text-button" type="button" disabled={preparingTimeline || (!useMixedQueue && !hasVoiceProfile) || (timelineActive && !anyAudibleSegment())}
                onClick={() => void downloadCloneAudio()}><Download size={14}/>{useMixedQueue ? '下载混合播报 WAV' : '下载 AI 播报 WAV'}</button>
            </>}
            <Field label={`音量 · ${Math.round(state.volume * 100)}%`}><input aria-label="音量" aria-valuetext={`${Math.round(state.volume * 100)}%`} type="range" min={0} max={1} step={.05} value={state.volume} onChange={e => update({volume:+e.target.value})}/></Field>
            <button className="audio-drop" onClick={() => audioInput.current?.click()}><FileUp size={24}/><strong>{appliedQueue?'已使用分阶段播报队列':audioFile ? audioFile.name : '导入实车播报音源'}</strong><span>MP3 / WAV / M4A / OGG · 最大 100 MB</span></button>
            {(audioFile||appliedQueue) && <button className="text-button remove-audio" onClick={() => {setAudioFile(null);setAppliedQueue(null); tell('已移除音源');}}><X size={14}/>移除音源</button>}
            <button className="button secondary full-width" disabled={usePreparedVoice && !timelineActive && !state.sound}
              onClick={timelineActive || usePreparedVoice ? togglePlay : previewVoice}><Headphones size={16}/>{timelineActive || usePreparedVoice
                ? playing ? '暂停试听' : preparingTimeline ? '取消准备声音' : timelineActive ? '试听连续报站' : useMixedQueue ? '试听混合播报' : '试听 AI 报站'
                : appliedQueue ? '试听当前队列' : audioFile ? '试听导入音源' : '试听系统语音'}</button>

            {appliedQueue&&<p data-testid="queue-audio-status" className="inline-note" role="status">{phaseQueueName} · {queuePlaybackStatus}</p>}
            <div className="preset-note sound-note"><Info size={16}/><p>首版未附上海地铁原车录音。{IS_PAGES_BUILD ? '网页可将实录随 WebM 导出，系统语音仅供试听。站点替代语音合成需要本地版。' : '本地版可将连续报站的系统语音、队列替代语音和实录随 MP4 导出。单场景独立系统语音仅供试听。'}<br/>JSON 保存场景和分镜参数。选择「保存项目包」可一并带走音源、自定义电视视频和播报队列。</p></div>
          </>}
          {soundVisited && <div hidden={tab!=='sound'}>
            <Suspense fallback={<p role="status">正在载入音色编辑…</p>}>
              <VoiceClonePanel onProfilesChange={applyVoiceProfiles} status={voiceStatus} active={tab === 'sound' && (!mobileLayout || mobileView === 'settings')}/>
            </Suspense>
            <Suspense fallback={<p role="status">正在载入车站发音卡…</p>}>
              <StationPronunciationPanel state={previewState} profiles={voiceProfiles} active={tab === 'sound' && (!mobileLayout || mobileView === 'settings')}
                onChange={pronunciations => update({pronunciations})}/>
            </Suspense>
            <Suspense fallback={<p role="status">正在载入音频工作台…</p>}><AudioWorkbench ref={audioWorkbench} line={line.id} presetId={preset.id} context={workbenchContext}
            phaseContexts={workbenchPhases} stationOptions={stationSuggestions} voiceProfiles={voiceProfiles}
            onOpen={() => {
              if (!timelineActive) return;
              setPlaying(false);
              if (playbackPreparation.current) cancelVoicePreparation();
            }}
            onApply={(file, library, result) => {
              const mixed = library.aiSupplement?.[workbenchContext.phase] && result
                ? { profiles: voiceProfiles, missing: result.missing, retryable: result.retryable } : undefined;
              setAppliedQueue({ library, context: workbenchContext, file, mixed });
              setPlaying(false); setAudioFile(null);
              // The new queue invalidates prepared audio durations. Keep the editor on this segment.
              seek(timelineFrame ? getTimelineDuration(visualSchedule.segments.slice(0, timelineFrame.index)) : 0);
              update({ sound: true });
            }} onNotice={tell}/></Suspense></div>}
        </div>
        <div className="sidebar-footer"><span className="status-dot"/>本地工作区<span>无需登录 · 离线编辑</span></div>
      </aside>

      <main className="main-panel" id="workbench-preview">
        <div className="page-heading"><div><div className="eyebrow">PASSENGER INFORMATION SYSTEM</div><h1>让下一站，动起来<span>。</span></h1><p>还原熟悉的车厢视角，编排属于你的地铁报站。</p></div><div className="heading-graphic"><span/><TrainFront size={36}/><span/></div></div>
        <div className="preview-toolbar">
          <div className="toolbar-title">
            <Layers3 size={17}/><strong>车厢多屏预览</strong><span className="preview-badge">同步场景</span>
            <span className="mobile-model"><i style={{background:line.color}}/>{preset.id}</span>
          </div>
          <div className="preview-tools">
            <span className={`running-state ${playing ? 'running' : ''}`} role={preparingTimeline && !voiceProgress || coolingDown ? 'status' : undefined}><i/>{preparingTimeline ? '正在准备声音' : coolingDown ? '切换冷却中' : playing ? '正在播放' : '已暂停'}</span>
            <button className={`icon-button ${inspector ? 'active' : ''}`} aria-label="显示场景信息" title="显示场景信息" onClick={() => setInspector(!inspector)}><SlidersHorizontal size={16}/></button>
          </div>
        </div>
        <div className="preview-mode-bar">
          <div className="preview-mode-buttons" role="group" aria-label="报站播放模式">
            <button type="button" aria-pressed={!timelineActive} onClick={() => changePlaybackMode('scene')}>单场景</button>
            <button type="button" aria-pressed={timelineActive} onClick={() => changePlaybackMode('timeline')}>连续报站</button>
          </div>
          {timelineActive && <button className="text-button preview-edit-timeline" type="button" onClick={openTimelineEditor}>编辑分镜<ChevronRight size={14}/></button>}
          <button className="button secondary save-package" type="button" aria-label="保存完整项目" title="打包场景、分镜和已用音视频"
            disabled={projectBusy} onClick={() => void saveCompleteProject()}><Package size={16}/>{projectBusy ? '处理中' : '保存项目包'}</button>
        </div>
        <div className="transport" role="group" aria-label="播放控制">
          <div className="playback-buttons">
            <button className="icon-button" aria-label="回到开头" onClick={() => seek(0)}><RotateCcw size={17}/></button>
            <button className="play-button" aria-label={playing ? '暂停' : preparingTimeline ? '取消准备声音' : '播放'} disabled={!previewDuration} onClick={togglePlay}>
              {playing ? <Pause size={19} fill="currentColor"/> : <Play size={19} fill="currentColor"/>}
            </button>
            <button className={`icon-button ${state.loop ? 'active' : ''}`} aria-label="切换循环播放" aria-pressed={state.loop} title="循环播放" onClick={() => update({loop:!state.loop})}>
              <Repeat2 size={18}/>
            </button>
          </div>
          <span className="timecode">{formatTime(position)}<small> / {formatTime(previewDuration)}</small></span>
          <div className="timeline">
            <input aria-label="播放进度" aria-valuetext={`${formatTime(position)} / ${formatTime(previewDuration)}`} type="range" min={0} max={previewDuration} step={.01} value={position} disabled={!previewDuration} onChange={e => seek(+e.target.value)}
              style={{'--progress':`${previewDuration ? position / previewDuration * 100 : 0}%`} as React.CSSProperties}/>
            <div><span>00:00</span><span>{formatTime(previewDuration / 2)}</span><span>{formatTime(previewDuration)}</span></div>
          </div>
          <button className="icon-button sound-control" aria-label={playbackSound ? '关闭声音' : '开启声音'}
            title={timelineActive ? '仅切换预览声音，导出使用分镜音量' : undefined}
            onClick={() => timelineActive ? toggleTimelineSound() : update({sound:!state.sound})}>
            {playbackSound ? <Volume2 size={19}/> : <VolumeX size={19}/>}
          </button>
          <span className="fps-label">30 FPS</span>
        </div>
        <div className={`preview-layout ${!inspector ? 'no-inspector' : ''}`}>
          <div className="preview-stack">
            <section className="preview-card"><div className="card-heading"><div><span className="screen-number">01</span><h3>车门 / 车窗上方</h3><span className="hardware-tag">{displayPreset.mapPlacement || (displayPreset.style === 'paper' ? '纸质线路图' : displayPreset.style === 'dots' ? '闪灯线路图' : 'LCD 动态线路图')}</span></div><button className="icon-button" aria-label="放大车门上方屏幕" onClick={() => setFocus('overdoor')}><Expand size={15}/></button></div><div className="screen-stage overdoor-stage"><Screen drawEnabled={previewVisible} state={previewState} time={previewTime} scope="overdoor" video={video}/></div><div className="card-caption"><span className="caption-dot"/>线路信息与到站提示<span>{line.name} · {preset.id}</span></div></section>
            <section className="preview-card"><div className="card-heading"><div><span className="screen-number">02</span><h3>车厢连接处上方</h3><span className="hardware-tag">{displayPreset.gangwayDisplay === 'none' ? '早期未配置' : displayPreset.gangwayDisplay === 'unverified' ? 'LED 示意 · 硬件待核' : displayPreset.ledProfile==='modern-single'?'黑玻璃 · 红色单行':displayPreset.ledProfile==='modern-dual'?(['09A03','09A04'].includes(displayPreset.id)?'黑玻璃 · 橙色双行':'黑玻璃 · 红色双行'):displayPreset.ledProfile==='large-dual'?'24行点阵 · 琥珀色双行':isLegacyLine6(displayPreset.id) ? '黄色点阵 · 绿箭头' : '圆点阵 LED'}</span></div><button className="icon-button" aria-label="放大连接处屏幕" onClick={() => setFocus('gangway')}><Expand size={15}/></button></div><div className="screen-stage gangway-stage"><Screen drawEnabled={previewVisible} state={previewState} time={previewTime} scope="gangway" video={video}/></div><div className="card-caption"><span className="caption-dot amber"/>中英文连续滚动<span>{previewState.speed} px/s</span></div></section>
            <section className="preview-card tv-card"><div className="card-heading"><div><span className="screen-number">03</span><h3>车门旁电视</h3><span className="hardware-tag">{isLegacyLine6(displayPreset.id) ? 'LCD · 实拍参考' : 'LCD · 共享模板'}</span></div><button className="icon-button" aria-label="放大电视屏幕" onClick={() => setFocus('tv')}><Expand size={15}/></button></div><div className="tv-content"><div className="screen-stage tv-stage"><Screen drawEnabled={previewVisible} state={previewState} time={previewTime} scope="tv" video={video}/></div><div className="tv-description"><span className="tiny-label">ON-BOARD DISPLAY</span><h4>下一站的城市风景</h4><p>左侧视频、右侧可编辑站名，底部白底黑字提示；可替换自己的视频。</p><div><span style={{ background:line.color }}>{line.id}</span><strong>{previewState.nextStation || '自定义车站'}</strong><ArrowRight size={14}/></div><small>{previewState.nextStationEn}</small><button className="text-button replace-video" onClick={() => videoInput.current?.click()}><FileUp size={12}/>替换电视视频</button><button className="text-button" onClick={() => setFocus('tv')}>单独查看电视屏幕<Maximize2 size={12}/></button></div></div></section>
            <section className="preview-card back-to-back-card"><div className="card-heading"><div><span className="screen-number">04</span><h3>立柱背靠背显示屏</h3><span className="hardware-tag">{displayPreset.backToBackDisplay==='present'?'双面 LED · 实拍参考':'双面 LED · 可选模拟'}</span><select className="back-style-select" aria-label="背靠背屏幕样式" value={getBackToBackStyle(state)} onChange={e => {update({backToBackStyle:e.target.value as StudioState['backToBackStyle']});seek(0);}}>{Object.entries(BACK_SCREEN_STYLES).map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></div><button className="icon-button" aria-label="放大背靠背屏幕" onClick={()=>setFocus('backToBack')}><Expand size={15}/></button></div><div className="screen-stage back-to-back-stage">{state.backToBackEnabled!==false?<Screen drawEnabled={previewVisible} state={previewState} time={previewTime} scope="backToBack"/>:<div className="disabled-screen"><p>背靠背屏已关闭</p><button className="button secondary" onClick={()=>update({backToBackEnabled:true})}>开启背靠背屏</button></div>}</div><div className="card-caption"><span className="caption-dot"/>{displayPreset.backToBackDisplay==='present'?'按用户参考模拟双面外壳，屏幕内容同步报站':'独立双面屏模拟；该车型的实际安装情况仍待核验'}<span>{previewState.backToBackSpeed ?? previewState.speed} px/s</span></div></section>
            <div className="approximation-note"><Info size={13}/><span>屏幕外观按用户实拍及资料分型；未经核验的字库、改造版本和可选模块继续标明示意。</span></div>
          </div>
          {inspector && <aside className="inspector"><div className="inspector-heading"><Radio size={16}/><h3>场景信息</h3></div><div className="train-illustration"><div className="mini-train" style={{'--line-color':line.color} as React.CSSProperties}><div className="train-windows"><i/><i/><i/><i/></div><div className="train-stripe"/><div className="train-wheels"><i/><i/></div></div><div className="track"/></div><div className="inspector-train"><span className="line-pill" style={{background:line.color}}>{line.name}</span><h2>{preset.line === '22' ? preset.name : preset.id}</h2><p>{preset.nicknames?.join(' / ')||'暂无已核实别称'}</p><small className="train-alias">{preset.alias}</small></div><dl className="info-list">{state.displayPresetId && <div><dt>屏幕样式</dt><dd>{getLine(displayPreset.line).name} · {displayPreset.name}</dd></div>}<div><dt>行车方向</dt><dd>{state.direction}</dd></div><div><dt>{previewState.phase==='arriving'?'到站':'下一站'}</dt><dd>{previewState.nextStation || '—'}</dd></div><div><dt>开门方向</dt><dd>{previewState.doorSide === 'right' ? '右侧' : '左侧'}{previewState.doorSide === 'right' ? <ArrowRight size={12}/> : <ArrowLeft size={12}/>}</dd></div><div><dt>动画时长</dt><dd>{previewDuration} 秒</dd></div><div><dt>音源</dt><dd>{!previewState.sound ? '已静音' : appliedQueue ? previewState.phase === 'arriving' ? '到站播报队列' : '预备播报队列' : audioFile ? '导入音源' : useClone ? 'AI 克隆语音' : '系统语音试听'}</dd></div></dl><div className="inspector-divider"/><span className="tiny-label">当前滚动文案</span><p className="message-preview">{buildMessage(previewState)}</p><button className="inspector-link" onClick={timelineActive ? openTimelineEditor : openMessageEditor}>{timelineActive ? '编辑分镜' : '编辑完整文案'}<ChevronRight size={13}/></button><div className="fidelity-label"><span/>雏形模拟<span>{displayPreset.gangwayDisplay === 'none' ? 'EARLY · NO LED' : displayPreset.gangwayDisplay === 'unverified' ? 'PIS · UNVERIFIED' : displayPreset.style === 'paper' ? 'PAPER + LED' : displayPreset.style === 'dots' ? 'DOT + LED' : 'LCD + LED'}</span></div></aside>}
        </div>
        {timelineActive && <TimelineEditor state={state} segments={segments} playbackSegments={playbackSegments}
          activeIndex={timelineFrame?.index ?? -1} playing={playing} cooldown={cooldown}
          onCooldownChange={value => update({ timelineCooldownSeconds: value })} onChange={editTimeline} onSeek={seek}/>}
        {timelineActive && <Suspense fallback={<p role="status">正在载入分镜检查…</p>}>
          <TimelinePreflight state={state} segments={segments} source={checkSource} onJump={jumpToCheckedSegment}/>
        </Suspense>}
        <div className="bottom-line"><span>SHANGHAI METRO PIS STUDIO</span><button onClick={() => setShowSources(true)}><CircleHelp size={12}/>使用说明与资料</button><span>每一站，都有自己的故事。</span></div>
      </main>
    </div>
    <nav className="mobile-navigation" aria-label="工作台视图">
      <button type="button" aria-pressed={mobileView === 'preview'} aria-controls="workbench-preview" onClick={() => changeMobileView('preview')}><Layers3 size={18}/>预览</button>
      <button type="button" aria-pressed={mobileView === 'settings'} aria-controls="workbench-settings" onClick={() => changeMobileView('settings')}><SlidersHorizontal size={18}/>场景设置</button>
    </nav>
    </div>
    <input type="file" accept={`.json,application/json,${PROJECT_PACKAGE_EXTENSION}`} ref={projectInput} hidden onChange={e => {void loadProject(e.target.files?.[0]); e.target.value='';}}/>
    <input type="file" accept="audio/*" ref={audioInput} hidden onChange={e => { const file=e.target.files?.[0]; if (file) { if (file.size > 100*1024*1024) tell('音源文件不能超过 100 MB'); else { setAppliedQueue(null);setAudioFile(file); update({sound:true}); tell('音源已导入，播放前可先试听。'); } } e.target.value=''; }}/>
    <input type="file" accept="video/*" ref={videoInput} hidden onChange={e => {const file=e.target.files?.[0];if (file) {if (file.size > 100*1024*1024) tell('视频文件不能超过 100 MB'); else {setVideoFile(file);tell('已选择电视视频，加载后可播放；节目声音不会混入报站音轨。');}}e.target.value='';}}/>
    {voiceGenerationNotice && !activeDialog && <div className="ai-generation-floating">{voiceGenerationNotice}</div>}
    {notice && <div className="toast" role="status"><Info size={17}/>{notice}<button aria-label="关闭提示" onClick={() => setNotice('')}><X size={15}/></button></div>}
    {focus && <div className="modal-backdrop" onClick={() => setFocus(null)}><section ref={dialog} role="dialog" aria-modal="true" aria-label="单屏放大" className="focus-modal" onClick={e => e.stopPropagation()}><div className="modal-heading"><div><span className="tiny-label">FOCUSED PREVIEW</span><h2>{scopeNames[focus]}</h2></div><button className="icon-button" aria-label="关闭放大" onClick={() => setFocus(null)}><X size={20}/></button></div>{voiceGenerationNotice && <div className="ai-generation-in-dialog">{voiceGenerationNotice}</div>}<Screen state={previewState} time={previewTime} scope={focus} video={video}/><div className="focus-footer"><button className="button secondary" onClick={togglePlay}>{playing ? <Pause size={15}/> : <Play size={15}/>} {playing ? '暂停' : '播放'}</button><span>{formatTime(position)} / {formatTime(previewDuration)}</span><button className="button primary" onClick={() => {setScope(focus); setFocus(null); setExportOpen(true);}}><Download size={15}/>导出此屏幕</button></div></section></div>}
    {pendingPreset && <RouteChangeDialog state={selectPreset(state, pendingPreset)} segments={segments} panelRef={dialog}
      onCancel={() => setPendingPreset(null)} onKeep={() => switchProjectRoute(false)} onRebuild={() => switchProjectRoute(true)}/>}
    {exportOpen && <div className="modal-backdrop" onClick={() => { if (progress === null) setExportOpen(false); }}>
      <section ref={dialog} role="dialog" aria-modal="true" aria-label="导出视频" className="export-modal" onClick={e => e.stopPropagation()}>
        <div className="modal-heading">
          <h2>导出报站视频</h2>
          <button className="icon-button" aria-label="关闭导出" onClick={() => setExportOpen(false)} disabled={progress !== null}><X size={20}/></button>
        </div>
        {voiceGenerationNotice && <div className="ai-generation-in-dialog">{voiceGenerationNotice}</div>}
        <div className="export-mini"><Screen state={previewState} time={previewTime} scope={scope} video={video}/></div>
        <Suspense fallback={<p role="status">正在载入导出设置…</p>}>
          <VideoExportOptions busy={progress !== null} scope={scope} setScope={setScope} scopeNames={scopeNames}
            timelineActive={timelineActive} exportSettings={exportSettings} setExportSettings={setExportSettings}
            duration={state.duration} onDuration={duration => update({duration})}/>
        </Suspense>
        {timelineActive && <Suspense fallback={<p role="status">正在检查分镜…</p>}>
          <TimelinePreflight state={state} segments={segments} source={checkSource} onJump={jumpToCheckedSegment} exporting busy={progress !== null}/>
        </Suspense>}
        <div className="export-facts">
          <span>{IS_PAGES_BUILD ? 'WebM · 浏览器录制' : 'MP4 · H.264'}</span>
          <span>{getScreenSize(scope,state).width} × {getScreenSize(scope,state).height}</span>
          <span>{timelineActive && !timelineAudio && anyAudibleSegment() && (audioFile || appliedQueue || useClone || needsLocalSystemTrack) ? '音轨准备前至少 ' : !timelineActive && exportSettings.durationMode === 'adaptive' ? '约 ' : ''}{Number(exportDuration.toFixed(2))} 秒 · {exportSettings.fps} FPS</span>
        </div>
        <p className="export-note">
          {!timelineActive && exportSettings.durationMode === 'adaptive' && <>文字滚动一遍，启用的音源也播完一遍。<br/></>}
          {timelineActive ? segments.length ? `${segments.length} 个分镜，按顺序录制。${!anyAudibleSegment() ? '本次静音导出。' : needsLocalSystemTrack ? '使用本地系统语音，合成后按实际播报时长录制。' : audioFile || appliedQueue || useClone ? '音轨按各段设置混合。' : '本次静音导出。'}` : '请先添加至少一个分镜。'
            : useClone && state.sound ? '导出时生成 AI 音轨。自适应时长按完整音轨计算。' : state.sound&&appliedQueue
            ? `${phaseQueueName} · ${activeAudioFile?`包含音频：${activeAudioFile.name}`:queueAudio.status==='empty'?'无可用片段，静音导出':'导出前会准备当前站音源'}`
            : state.sound && activeAudioFile ? `包含音频：${activeAudioFile.name}` : '静音导出'}
          <br/>实时录制期间请保持页面在前台。
        </p>
        {exportDuration > EXPORT_LIMITS.adaptiveDuration.max && <p className="error-note" role="alert">自适应时长超过 20 分钟。请提高滚动速度或选择自定义时长。</p>}
        {IS_PAGES_BUILD ? <p className="export-note">网页直接下载 WebM。需要 MP4 时可使用本地版。</p>
          : !backend && <p className="error-note">尚未检测到 FFmpeg，导出前将重新检查本地服务。</p>}
        {progress !== null && !voiceProgress && <div className="export-progress"><div><span style={{width:`${progress*100}%`}}/></div><p>{exportStage}<strong>{Math.round(progress*100)}%</strong></p></div>}
        <div className="modal-actions">
          {!voiceProgress && <button className="button secondary" onClick={() => {if (progress !== null) abortRef.current?.abort(); else setExportOpen(false);}}>
            {progress === null ? '返回' : '取消导出'}
          </button>}
          <button className="button primary" disabled={progress !== null || exportDuration <= 0 || exportDuration > EXPORT_LIMITS.adaptiveDuration.max} onClick={() => void doExport()}>
            <Download size={16}/>{progress !== null ? '正在生成…' : `生成 ${VIDEO_EXPORT_FORMAT}`}
          </button>
        </div>
      </section>
    </div>}
    {showSources && <div className="modal-backdrop" onClick={() => setShowSources(false)}><section ref={dialog} className="sources-modal" role="dialog" aria-modal="true" aria-label="车型资料与使用说明" onClick={e => e.stopPropagation()}><div className="modal-heading"><div><span className="tiny-label">REFERENCE LIBRARY</span><h2>车型资料与使用说明</h2></div><button className="icon-button" aria-label="关闭资料" onClick={() => setShowSources(false)}><X size={20}/></button></div><div className="sources-body"><p>这是可以继续迭代的雏形。屏幕结构以公开资料为参考，06C02/03 的黄色细点阵、绿色向下箭头和左视频右白底站名版式，已根据你提供的两张实拍校正。本轮已将其他车型的电视同步为用户指定共享模板；车型设备差异和逐帧时序按核验记录区分，不能据共享模板声称全车队实车版式一致。</p><h3>当前车型 · {preset.id}</h3><p>{preset.description}</p><a href={preset.source} target="_blank" rel="noreferrer">打开 {line.name} 车辆资料 ↗</a><p className="source-confidence">{preset.fidelity}</p><h3>车型别称</h3><p>{preset.nicknames?.join(' / ')||'暂无已核实别称'} · {preset.nicknameStatus==='verified'?'制造商或运营方曾采用':preset.nicknameStatus==='community'?'民间常用称呼':'待核实'}</p><p>{TRAIN_NICKNAMES[preset.id]?.note}</p>{preset.nicknameSource&&<a href={preset.nicknameSource} target="_blank" rel="noreferrer">查看本车型别称来源 ↗</a>}<h3>6 号线的四种差异</h3><ul><li>06C01：早期不设车内 LED 或闪灯线路图。</li><li>06C02：纸质线路图，贯通道细笔画黄色点阵和绿色向下箭头。</li><li>06C03：单点闪灯线路图，贯通道黄色 LED。</li><li>06C04：LCD 动态线路图，黑玻璃内红色双行LED、绿色水平箭头，另有立柱背靠背屏。</li></ul><p><a href="https://2427junction.com/chinashanghai06.html" target="_blank" rel="noreferrer">AC14 车内实拍参考 ↗</a> · <a href="https://jtw.sh.gov.cn/xydt/20211022/c097055c569547889c743e9a944f29e9.html" target="_blank" rel="noreferrer">上海交委：移动电视新增报站文字 ↗</a></p><h3>18号线最新站序</h3><p>政府2026年1月19日资料确认北端为康文路，新增通南路、长江西路、爱辉路、呼兰路、康文路五站，当前预设采用31座已运营站。江杨南路不纳入该次已开通站序。</p><p><a href="https://www.shanghai.gov.cn/nw17239/20260119/3d0f7925181544e589f8894a94b787f7.html" target="_blank" rel="noreferrer">政府线路说明 ↗</a> · <a href="https://touch.shio.gov.cn/jsp/zfxw_detail.jsp?id=20251229191716154" target="_blank" rel="noreferrer">市新闻办英文站名 ↗</a></p><h3>使用方式</h3><ol><li>选线路和车型，输入下一站；已收录站名会自动补全英语。</li><li>动画中调节速度、时长与箭头位置，点击每个屏幕右上角放大。</li><li>声音页可编排预备和到站队列，设置站点条件；{IS_PAGES_BUILD ? '实录可进入视频。队列系统替代语音需要本地版，独立系统语音仅供试听。' : '实录与队列系统替代语音可进入视频，独立系统试听不录入。'}</li><li>导出整组或单屏 {VIDEO_EXPORT_FORMAT}。导出期间保持浏览器在前台。</li><li>屏幕宽度仅在手动保存的项目中记录，其他场景参数自动保存在此浏览器。JSON 仅保存设置和素材引用。换电脑时请保存完整项目包（.pisp），可携带使用中的音频、视频和已采用的站名录音。</li></ol><h3>车型目录</h3><p>06C02/03采用用户实拍参考，其他车型的电视采用同一共享模板；右侧站名按当前参数完整显示，不复现拍摄刷新造成的缺字。普通单行版式按屏幕宽度分隔语言；双行中英文同速滚动、同时开始下一轮，所有车型可在动画页选择四种文字模式。箭头支持车型默认、常亮、闪烁、关闭，亮灭时长可分别设置；09A03/04按新图采用橙色双行和绿色常亮箭头。以下为首版提供按钮的车型，部分采用通用示意。逐车型核验记录见项目 docs/pis-audit-lines-1-9.md、docs/pis-audit-lines-10-18.md；不等同于全量现役清单。1—18号线已补全基础运营站表，5、10、11号线可选择支线路径；4号线单独选择内外圈和是否显示终点。历史版本英文拼写及实时运营时刻不在站表范围。</p><div className="source-preset-list">{PRESETS.map(p => <button key={p.id} className={p.id === preset.id ? 'selected' : ''} onClick={() => {changePreset(p.id); setShowSources(false);}}>{p.id}</button>)}</div></div></section></div>}
  </div></LedColorPreviewProvider>;
}
