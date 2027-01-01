// 连接场景设置、画布预览、播放、项目存档和本地导出。
import { lazy, memo, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowDownToLine, AudioLines, BookOpen, ChevronRight, CircleHelp, Download, FileUp, FolderOpen, Headphones, Info, Layers3, Package, PanelRight, MapPin, Save, SlidersHorizontal, X } from 'lucide-react';
import { DEFAULT_STATE, buildMessageParts, getLine, getPreset, getRouteStations, getOrderedRouteStations, parseProject, selectPreset } from './data';
import { LED_WIDTHS, type OrdinaryAnnouncementTemplates, type ScreenScope, type StudioState, type Station } from './model';
import { getAdaptiveVisualDuration, getScreenSize } from './renderer';
import { SceneSettings } from './SceneSettings';
import { AnimationSettings } from './AnimationSettings';
import { SettingsNavigation, type SettingsTab } from './SettingsNavigation';
import { AnnouncementTemplateEditor } from './AnnouncementTemplateEditor';
import { ReferenceLibrary } from './ReferenceLibrary';
import { PreviewStack } from './PreviewStack';
import { MetroBanner } from './MetroBanner';
import { SceneInfo } from './SceneInfo';
import { PlaybackBar } from './PlaybackBar';
import { Screen } from './Screen';
import { useStudioAction } from './useStudioAction';
import { DEFAULT_EXPORT_SETTINGS, EXPORT_LIMITS, estimateExportDuration, type AiVideoOptions } from './export-settings';
import { formatExportFilename, getExportSubject, loadExportNaming, pairedWavFilename, saveExportNaming, type ExportNamingConfig } from './export-naming';
import { ExportNamingEditor } from './ExportNamingEditor';
import { PairedDownloads, type ExportPair } from './PairedDownloads';
import { saveBlob } from './download';
import { advancePlayback, playbackPosition, createPreviewClock } from './playback';
import { createVideoSource } from './video';
import type { AudioWorkbenchHandle } from './AudioWorkbench';
import { Field, Toggle } from './FormFields';
import { readWorkbenchSnapshot, restoreWorkbenchSnapshot } from './workbench-storage';
import { ScenePicker } from './ScenePicker';
import { referencedAudioAssetIds, renderAudioQueue, resolveAudioQueue, type AudioLibraryState, type AudioQueueContext } from './audio-library';
import { useQueueAudio, type AppliedQueueAudio } from './use-queue-audio';
import { IS_PAGES_BUILD } from './deployment';
import { LocalVoiceHelp } from './LocalVoiceHelp';
import { TimelineEditor } from './TimelineEditor';
import { RouteChangeDialog } from './RouteChangeDialog';
import type { CheckSource } from './timeline-preflight';
import { LedColorPreviewProvider } from './LedColorInput';
import { buildTimelineSegments, getTimelineDuration, getTimelinePosition, getTimelineScene, MAX_TIMELINE_SECONDS, parseTimeline, scheduleTimeline, type TimelineSegment } from './timeline';
import { getSceneAudioContext, prepareTimelinePlayback } from './timeline-audio';
import { createPortableProjectPackage, PROJECT_PACKAGE_EXTENSION, readProjectPackage, restorePronunciationClips } from './project-package';

import {
  countAudibleAiItems, exportStandaloneAiAudio, filterVoiceProfiles, getAiAudioNaming, getAiAudioPreview,
  getAiTimelineExportState, resolveEffectiveLanguageMode, type AiAudioExportResult, type AiAudioScope,
} from './ai-audio-export';
import { AiAudioExportDialog } from './AiAudioExportDialog';
import { AiGenerationStatus, type AiGenerationProgress } from './AiGenerationStatus';
import { getAiSpeechTexts, getAiTemplates } from './ai-speech';
import { getActiveVoiceProfiles, loadVoiceProfiles, subscribeToVoiceProfiles, type VoiceProfiles } from './voice-profiles';
import type { VoiceEngineStatus } from './voice-clone';

const loadWorkbench = () => import('./AudioWorkbench');
const loadVoice = () => import('./voice-clone');
const TimelinePreflight = lazy(() => import('./TimelinePreflight').then(module => ({default: module.TimelinePreflight})));
const AudioWorkbench = memo(lazy(() => loadWorkbench().then(module => ({ default: module.AudioWorkbench }))));
const VoiceClonePanel = memo(lazy(() => import('./VoiceClonePanel').then(module => ({ default: module.VoiceClonePanel }))));
const StationPronunciationPanel = memo(lazy(() => import('./StationPronunciationPanel').then(module => ({ default: module.StationPronunciationPanel }))));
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
const DISCONNECTED_VOICE_STATUS: VoiceEngineStatus = {
  configured: false, status: 'unavailable', message: '无法连接本地 AI 语音服务，请检查工作台是否正在运行。',
};
const START_VOICE_PROGRESS: AiGenerationProgress = { label: '正在准备朗读任务', completed: 0, total: 0 };
const VIDEO_EXPORT_FORMAT = IS_PAGES_BUILD ? 'WebM' : 'MP4';
const MOBILE_WORKBENCH = '(max-width: 650px), (max-width: 950px) and (max-height: 520px) and (orientation: landscape) and (pointer: coarse)';
type MobileView = 'preview' | 'settings';
type PlaybackMode = 'scene' | 'timeline';
type ProjectTimeline = { mode: PlaybackMode; segments?: TimelineSegment[]; modified?: boolean };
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
function initialState() {
  try {
    const stored = parseProject(localStorage.getItem(STORAGE_KEY) || '');
    return {...stored, gangwayWidth: LED_WIDTHS.gangway.default, backToBackWidth: LED_WIDTHS.backToBack.default};
  } catch { return DEFAULT_STATE; }
}
function readTimelineProject(value: { mode?: unknown; timeline?: unknown; timelineModified?: unknown }): ProjectTimeline {
  const segments = value.timeline === undefined ? undefined : parseTimeline(value.timeline);
  const modified = typeof value.timelineModified === 'boolean' ? value.timelineModified : Boolean(segments?.length);
  return { mode: value.mode === 'timeline' && segments ? 'timeline' : 'scene', segments, modified };
}
function initialTimeline(): ProjectTimeline {
  try { return readTimelineProject(JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}')); }
  catch { return { mode: 'scene' }; }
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
  const [focus, setFocus] = useState<ScreenScope | null>(null);
  const [showSources, setShowSources] = useState<'current' | 'guide' | false>(false);

  const [exportOpen, setExportOpen] = useState(false); const [scope, setScope] = useState<ScreenScope>('all');
  const [aiAudioOpen, setAiAudioOpen] = useState(false);
  const [aiAudioInitialScope, setAiAudioInitialScope] = useState<AiAudioScope>('scene');
  const aiAudioBusyRef = useRef(false);
  const [pendingPreset, setPendingPreset] = useState<string | null>(null);
  const activeDialog = pendingPreset ? 'route' : focus ? 'focus' : aiAudioOpen ? 'aiAudio' : exportOpen ? 'export' : showSources ? 'sources' : null;
  const previewVisible = !activeDialog && (!mobileLayout || mobileView === 'preview');
  const workbench = useRef<HTMLDivElement>(null);
  const dialog = useRef<HTMLElement>(null);
  const [exportSettings, setExportSettings] = useState(DEFAULT_EXPORT_SETTINGS);
  const aiVideo: AiVideoOptions = (!IS_PAGES_BUILD && exportSettings.aiVideo) ||
    { separateWav:false, includeVoice:state.sound && state.volume > 0, language:'both' };
  const [exportPair, setExportPair] = useState<ExportPair | null>(null);
  const [generatedSeconds, setGeneratedSeconds] = useState<number>();
  const followAi = !timelineActive && exportSettings.durationMode === 'ai';
  const aiVideoActive = exportOpen && (aiVideo.separateWav || followAi);
  const exportVoices = useMemo(() => filterVoiceProfiles(voiceProfiles, aiVideo.language), [voiceProfiles, aiVideo.language]);
  const aiVideoError = useMemo(() => {
    if (!aiVideoActive) return '';
    if (!exportVoices['zh-CN'] && !exportVoices['en-US']) return '请先为所选语种设置参考音色。';
    const items = getAiAudioPreview(state, segments, projectTimeline.mode);
    return countAudibleAiItems(items, exportVoices) > 0 ? '' : '所选语种没有可朗读的文案，请检查文本和分镜静音设置。';
  }, [aiVideoActive, state, segments, projectTimeline.mode, exportVoices]);
  const videoState = useMemo(() => !aiVideoActive ? state : timelineActive
    ? getAiTimelineExportState(state) : { ...state, sound:true, volume:1 }, [aiVideoActive, timelineActive, state]);
  const [exportNaming, setExportNaming] = useState(loadExportNaming);
  const changeExportNaming = useCallback((next: ExportNamingConfig) => {
    setExportNaming(next);
    saveExportNaming(next);
  }, []);
  // Freeze date/time tokens for the dialog so a long render gets the previewed name.
  const exportTimestamp = useMemo(() => new Date(), [exportOpen, aiAudioOpen]);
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
  const exportCheckSource = useMemo<CheckSource>(() => {
    if (!aiVideoActive) return checkSource;
    const language = resolveEffectiveLanguageMode(exportVoices, aiVideo.language);
    return { kind:'clone', voices:exportVoices, onlyLanguage:language && language !== 'both' ? language : undefined };
  }, [aiVideoActive, checkSource, exportVoices, aiVideo.language]);
  const mixedSceneQueue = Boolean(appliedLibrary?.aiSupplement?.[state.phase]);
  const useMixedQueue = timelineActive
    ? segments.some(segment => appliedLibrary?.aiSupplement?.[segment.phase]) : mixedSceneQueue;
  const backgroundQueue = useQueueAudio(timelineActive || useMixedQueue || queueStationPending ? null : appliedQueue, liveQueueContext);
  const queueAudio = !timelineActive && !useMixedQueue && appliedQueue && queueStationPending
    ? { file: null, status: 'preparing' as const, error: '' } : backgroundQueue;
  const useClone = voiceEngine === 'clone' && !audioFile && !appliedQueue;
  const usePreparedVoice = useClone || useMixedQueue;
  const automaticSpeech = useMemo(() => getAiSpeechTexts({ ...state, aiSpeechText: undefined }), [state]);
  const aiTemplates = useMemo(() => getAiTemplates(state), [state]);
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
  const timingStateKey = useMemo(() => timelineActive ? JSON.stringify({
    ...state, ledTextColor: undefined, arrowColor: undefined, sound: undefined,
    ledTextBrightness: undefined, ledTextContrast: undefined, arrowBrightness: undefined, arrowContrast: undefined,
    volume: undefined, aiSpeechTemplates: undefined, aiSpeechText: undefined, pronunciations: undefined, timelineCooldownSeconds: undefined, loop: undefined,
  }) : '', [timelineActive, state]);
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
  const aiSeconds = generatedSeconds ?? (useClone && aiVideo.language === 'both' && !timelineActive ? readyScene?.seconds : undefined);
  const exportDuration = useMemo(() => {
    if (!exportOpen) return 0;
    if (timelineActive) return aiVideoActive ? generatedSeconds ?? getTimelineDuration(visualSchedule.segments) : timelineDuration;
    return estimateExportDuration(videoState, scope, exportSettings, aiVideoActive ? aiSeconds : audioSeconds);
  }, [exportOpen, timelineActive, timelineDuration, aiVideoActive, generatedSeconds, visualSchedule, aiSeconds,
    videoState, scope, exportSettings, audioSeconds]);
  const pendingAiDuration = followAi && !aiSeconds;
  const durationTooLong = exportDuration > EXPORT_LIMITS.adaptiveDuration.max;
  const canExportVideo = progress === null && !aiVideoError && !durationTooLong && (pendingAiDuration || exportDuration > 0);
  const waitingForTimelineAudio = exportOpen && timelineActive && (aiVideoActive ? !generatedSeconds
    : !timelineAudio && anyAudibleSegment() && (audioFile || appliedQueue || useClone || needsLocalSystemTrack));
  const scenePreviewDuration = useMemo(() => {
    if (!state.legacyAnnouncement || state.serviceHold || !state.legacyStageSeconds) return state.duration;
    const legacyDuration = Math.max(
      getAdaptiveVisualDuration(state, 'gangway'), getAdaptiveVisualDuration(state, 'backToBack'));
    return Math.max(state.duration, Math.ceil(legacyDuration));
  }, [state]);
  const previewDuration = timelineActive ? timelineDuration
    : usePreparedVoice && state.sound && readyScene ? Math.max(scenePreviewDuration, readyScene.seconds ?? audioSeconds) : scenePreviewDuration;
  const mixedQueueNotice = useMixedQueue ? trackNotice(timelineActive ? timelineAudio : readyScene) : '';
  const stationOptions = useMemo(() => [...new Map((line.branches?.flatMap(b=>b.stations)??line.stations).map(s=>[s.zh,s])).values()], [line]);
  const stationSuggestions = useMemo(() => line.id === '16' ? getRouteStations(state) : stationOptions, [line, state, stationOptions]);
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
  const tell = useCallback((message: string) => setNotice(message), []);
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
    if (mobileLayout) changeMobileView('settings');
    if (messageEditor.current && (!mobileLayout || mobileView === 'settings')) {
      focusMessageEditor();
      return;
    }
    focusMessageOnOpen.current = true;
    setTab('scene');
    setAdvanced(true);
  }

  useEffect(() => {
    const query = window.matchMedia(MOBILE_WORKBENCH);
    const updateLayout = () => setMobileLayout(query.matches);
    updateLayout();
    query.addEventListener('change', updateLayout);
    return () => query.removeEventListener('change', updateLayout);
  }, []);

  useLayoutEffect(() => {
    // A direct link to a field takes precedence over the last mobile scroll position.
    if (focusMessageOnOpen.current) {
      restoreMobileScroll.current = false;
      focusMessageEditor();
    } else if (restoreMobileScroll.current) {
      restoreMobileScroll.current = false;
      window.scrollTo(0, mobileScroll.current[mobileView]);
    }
  }, [tab, advanced, mobileView]);

  useLayoutEffect(() => {
    const panel = dialog.current;
    const background = workbench.current;
    if (!activeDialog || !panel || !background) return;
    const trigger = document.activeElement;
    background.inert = true;
    panel.querySelector<HTMLButtonElement>('.modal-heading button')?.focus({preventScroll:true});
    const handleTab = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') return;
      const controls = [...panel.querySelectorAll<HTMLElement>('button, a[href], input, select, textarea, summary, [tabindex]')]
        .filter(control => control.tabIndex >= 0 && !control.matches(':disabled') && control.getClientRects().length > 0);
      const next = event.shiftKey ? controls.at(-1) : controls[0];
      const edge = event.shiftKey ? controls[0] : controls.at(-1);
      if (document.activeElement === edge || !panel.contains(document.activeElement)) {
        event.preventDefault();
        next?.focus();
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

  const checkVoiceService = !IS_PAGES_BUILD && (tab === 'sound' || aiAudioOpen || aiVideoActive);
  useEffect(() => {
    if (!checkVoiceService) return;
    const abort = new AbortController();
    void loadVoice().then(module => module.readVoiceStatus(abort.signal))
      .catch(() => DISCONNECTED_VOICE_STATUS)
      .then(status => { if (!abort.signal.aborted) setVoiceStatus(status); });
    return () => abort.abort();
  }, [checkVoiceService]);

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
        timelineModified: projectTimeline.modified,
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
    let raf = 0; let previous = performance.now();
    const shouldDraw = createPreviewClock();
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
      if (shouldDraw(now)) setTime(timeRef.current);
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
    const handler = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setPendingPreset(null); setFocus(null); setShowSources(false);
      if (!abortRef.current) { setExportOpen(false); setExportPair(null); }
      if (!aiAudioBusyRef.current) setAiAudioOpen(false);
    };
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
    catch {
      setVoiceStatus(DISCONNECTED_VOICE_STATUS);
      tell(DISCONNECTED_VOICE_STATUS.message!);
    }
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
      if (output?.file) {
        const language = resolveEffectiveLanguageMode(voiceProfiles, 'both') ?? 'both';
        saveBlob(output.file, formatExportFilename({
          ...getAiAudioNaming(state, projectTimeline.mode, language, exportNaming),
          ...(useMixedQueue ? { typeLabelOverride: '混合播报', audioTagOverride: '混合播报' } : {}),
        }));
      }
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
      modified: previous.modified ?? false,
    }));
  }
  function editTimeline(next: TimelineSegment[]) {
    setPlaying(false);
    setProjectTimeline({ mode: 'timeline', segments: next, modified: true });
  }
  function openTimelineEditor() {
    const editor = document.getElementById('timeline-editor');
    editor?.scrollIntoView({ block: 'start' });
    editor?.focus({ preventScroll: true });
  }
  function changePreset(id: string) {
    if (getPreset(id).line !== line.id && segments.length) {
      if (projectTimeline.modified) {
        setPendingPreset(id);
        return;
      }
      const next = selectPreset(state, id);
      setPlaying(false);
      setProjectTimeline(current => ({
        ...current,
        segments: current.mode === 'timeline' ? buildTimelineSegments(next) : undefined,
        modified: false,
      }));
      setState(next); seek(0);
      return;
    }
    setState(s => selectPreset(s, id)); seek(0);
  }
  function switchProjectRoute(rebuild: boolean) {
    if (!pendingPreset) return;
    const next = selectPreset(state, pendingPreset);
    if (rebuild) {
      const stops = getOrderedRouteStations(next);
      setProjectTimeline(current => ({
        ...current,
        segments: buildTimelineSegments(next, stops[0]?.zh, stops.at(-1)?.zh),
        modified: false,
      }));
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
        cancelVoicePreparation();
        setPlaying(false);
        // The same reading and clip ID may now have audio restored from the package.
        setPreparedScene(null);
        setTimelineAudio(null);
        seek(0);
        setState(next.state);
        setProjectTimeline(nextTimeline);
        const settings = next.exportSettings ?? DEFAULT_EXPORT_SETTINGS;
        const localTiming = IS_PAGES_BUILD && settings.durationMode === 'ai';
        setExportSettings(localTiming ? { ...settings, durationMode:'custom' } : settings);
        setAudioFile(next.audioFile);
        setVideoFile(next.videoFile);
        setAppliedQueue(next.queueApplied && next.library ? { library: next.library, file: null } : null);
        tell(localTiming ? '已载入项目。网页版无法生成 AI 报站，导出时长已改用手动秒数。' : '完整项目已载入。');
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
    if (abortRef.current || !canExportVideo) return;
    cancelVoicePreparation();
    setPlaying(false); window.speechSynthesis?.cancel(); audioRef.current?.pause();
    const controller = new AbortController(); abortRef.current = controller; setProgress(0);
    setExportStage('正在准备导出…');
    try {
      let exportAudio=sceneAudioFile;
      let exportTimeline: readonly TimelineSegment[] | undefined;
      let aiTrack: AiAudioExportResult | undefined;
      let warning = '';
      // Build the track once. The video, companion WAV and timeline all share the same take.
      if (aiVideoActive) {
        aiTrack = await exportStandaloneAiAudio({
          state, segments, scope:projectTimeline.mode, languageMode:aiVideo.language, timingMode:'aligned',
          cooldown, gapSeconds:0, profiles:voiceProfiles, serviceConfigured:voiceStatus.configured,
          naming:exportNaming, now:exportTimestamp, signal:controller.signal,
          onProgress:reportVoiceProgress, onMixing:showVoiceMixing,
          onStatus:(configured, message) => setVoiceStatus({ configured, status:configured ? 'ready' : 'unavailable', message }),
        });
        controller.signal.throwIfAborted();
        setGeneratedSeconds(aiTrack.seconds);
        exportAudio = aiVideo.includeVoice ? aiTrack.file : null;
        exportTimeline = aiTrack.timeline;
      } else if (timelineActive) {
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
      const blob = await exportVideo({ state: videoState, timeline: exportTimeline, aiAudioSeconds:aiTrack?.seconds,
        scope, audioFile:exportAudio, videoFile, settings:exportSettings, loopAudio: aiTrack || usePreparedVoice ? false : undefined,
        signal: controller.signal, onProgress: (value, stage) => { setProgress(value); setExportStage(stage); } });
      controller.signal.throwIfAborted();
      const videoFilename = formatExportFilename(videoNaming);
      if (aiVideo.separateWav && aiTrack) {
        const video = new File([blob], videoFilename, { type:blob.type });
        const audio = new File([aiTrack.file], pairedWavFilename(videoFilename), { type:'audio/wav' });
        const videoSeconds = exportTimeline ? getTimelineDuration(exportTimeline)
          : estimateExportDuration(videoState, scope, exportSettings, aiTrack.seconds);
        setExportPair({ video, audio, videoSeconds, audioSeconds:aiTrack.seconds, includeVoice:aiVideo.includeVoice });
        saveBlob(video, video.name);
        saveBlob(audio, audio.name);
        return;
      }
      saveBlob(blob, videoFilename);
      tell(`${VIDEO_EXPORT_FORMAT} 已生成并开始下载${warning ? `。${warning}` : ''}`); setExportOpen(false);
    } catch (err) { tell(controller.signal.aborted ? '已取消导出' : err instanceof Error ? err.message : '导出失败'); }
    finally { setVoiceProgress(null); setGeneratedSeconds(undefined); setProgress(null); abortRef.current = null; }
  }
  function closeVideoExport() {
    if (abortRef.current) return;
    setExportPair(null);
    setExportOpen(false);
  }
  const scopeNames: Record<ScreenScope,string> = { all:'整组屏幕', overdoor:'车门 / 车窗上方', gangway:'车厢连接处', tv:'车门旁电视',backToBack:'立柱背靠背显示屏' };
  const videoNaming = {
    ...getExportSubject(state), config: exportNaming, kind: 'video' as const, mode: projectTimeline.mode,
    extension: VIDEO_EXPORT_FORMAT, scope, scopeName: scopeNames[scope], now: exportTimestamp,
    typeLabelOverride: aiVideo.separateWav ? '报站' : undefined,
  };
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

  const onSeek = useStudioAction(seek);
  const onPronunciations = useStudioAction((pronunciations: StudioState['pronunciations']) => update({pronunciations}));
  const onOpenLibrary = useStudioAction(() => {
    if (!timelineActive) return;
    setPlaying(false);
    if (playbackPreparation.current) cancelVoicePreparation();
  });
  const onApplyAudio = useStudioAction((file: File | null, library: AudioLibraryState, result?: {missing:string[];retryable?:boolean}) => {
    const mixed = library.aiSupplement?.[workbenchContext.phase] && result
      ? {profiles: voiceProfiles, missing: result.missing, retryable: result.retryable} : undefined;
    setAppliedQueue({library, context:workbenchContext, file, mixed});
    setPlaying(false);
    setAudioFile(null);
    // Changing the queue invalidates prepared audio durations. Keep the current segment selected.
    seek(timelineFrame ? getTimelineDuration(visualSchedule.segments.slice(0, timelineFrame.index)) : 0);
    update({sound:true});
  });
  function openAiAudioExport(initialScope?: AiAudioScope) {
    setPlaying(false);
    if (timelineAbort.current) cancelVoicePreparation();
    setExportOpen(false);
    setFocus(null);
    setAiAudioInitialScope(initialScope ?? (timelineActive && segments.length ? 'timeline' : 'scene'));
    setAiAudioOpen(true);
  }
  function openVoiceSettings() {
    setAiAudioOpen(false);
    setExportOpen(false);
    if (mobileLayout) changeMobileView('settings');
    setSoundVisited(true);
    setTab('sound');
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const heading = document.getElementById('setting-voice');
      heading?.scrollIntoView({ block: 'start' });
      heading?.focus({ preventScroll: true });
    }));
  }
  const onBusyAiAudio = useCallback((busy: boolean) => { aiAudioBusyRef.current = busy; }, []);
  const onExportAiAudio = useStudioAction(() => openAiAudioExport('timeline'));
  const onEditTimeline = useStudioAction(editTimeline);
  const onCooldown = useStudioAction((value: number) => update({timelineCooldownSeconds:value}));
  const onJump = useStudioAction(jumpToCheckedSegment);
  const onPreset = useStudioAction(changePreset);
  const openSources = useCallback(() => setShowSources('current'), []);
  const onEdit = useStudioAction(timelineActive ? openTimelineEditor : openMessageEditor);
  const onStation = useStudioAction((station:Station) => {
    setPlaying(false);
    update({nextStation:station.zh, nextStationEn:station.en});
    seek(0);
  });
  const toggleFromKeyboard = useStudioAction(() => {
    if (previewDuration) void togglePlay();
  });
  useEffect(() => {
    const handle = (event: KeyboardEvent) => {
      if (event.code !== 'Space' || event.repeat || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
          event.defaultPrevented || event.isComposing || document.querySelector('.aw-dialog')) return;
      const target = event.target;
      if (target instanceof HTMLElement && target.closest('button, input, select, summary, textarea, audio, video, a, [contenteditable], [role="separator"]')) return;
      if ((!previewVisible && !focus) || !previewDuration) return;
      event.preventDefault();
      toggleFromKeyboard();
    };
    document.addEventListener('keydown', handle);
    return () => document.removeEventListener('keydown',handle);
  }, [toggleFromKeyboard, previewVisible, previewDuration, focus]);

  const player = <PlaybackBar playing={playing} position={position} duration={previewDuration}
    sound={playbackSound} timeline={timelineActive} preparing={preparingTimeline} loop={state.loop}
    onSeek={onSeek} onTogglePlay={togglePlay} onToggleLoop={() => update({loop:!state.loop})}
    onToggleSound={() => timelineActive ? toggleTimelineSound() : update({sound:!state.sound})}/>;
  const settingsOnly = mobileLayout && mobileView === 'settings';

  return <LedColorPreviewProvider><div className="app-shell" data-mobile-view={mobileView}>
    <div ref={workbench}>
    <header className="topbar">
      <div className="brand"><img src={import.meta.env.BASE_URL+'metro.svg'} width="38" height="38" alt=""/><span>沪上 <b>PIS</b></span></div>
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
      <nav className="top-actions" aria-label="项目操作">
        <button className="text-button" aria-label="车型资料" title="车型资料与使用说明" onClick={openSources}><BookOpen size={17}/><span>车型资料</span><small>资料</small></button>
        <button className="text-button" aria-label="导入项目" title="导入 JSON 或完整项目包" disabled={projectBusy} onClick={() => projectInput.current?.click()}><FolderOpen size={17}/><span>导入项目</span><small>导入</small></button>
        <div className="save-actions">
          <button className="button secondary save-project" aria-label="保存项目" title="保存项目设置为 JSON" onClick={() => {
            saveBlob(new Blob([JSON.stringify({...state, mode:projectTimeline.mode, timeline:projectTimeline.segments, timelineModified:projectTimeline.modified},null,2)],
              {type:'application/json'}),`PIS-${preset.id}.json`);
            tell('项目已保存；媒体文件不包含在 JSON 中。');
          }}><Save size={16}/><span>保存项目</span><small>保存</small></button>
          <button className="button secondary save-package" type="button" aria-label="保存完整项目" title="保存项目包（含分镜、已用音频和视频）"
            disabled={projectBusy} onClick={() => void saveCompleteProject()}><Package size={17}/><span>{projectBusy ? '处理中' : '保存项目包'}</span><small>{projectBusy ? '处理中' : '打包'}</small></button>
        </div>
        <button className="button primary" aria-label="导出视频" onClick={() => setExportOpen(true)}><ArrowDownToLine size={17}/>导出<span>视频</span></button>
      </nav>
    </header>
    {!autosaveAvailable && <p className="autosave-status" role="status"><Info size={16} aria-hidden="true"/>无法自动保存，请手动保存项目。</p>}
    <div className="workspace" role={settingsOnly ? 'main' : undefined}>
      {settingsOnly && <h1 className="sr-only">沪上 PIS 报站工作台</h1>}
      <aside className="sidebar" id="workbench-settings" aria-labelledby="settings-heading" style={{'--sidebar-width':sidebarWidth?`${sidebarWidth}px`:undefined} as React.CSSProperties}>
        <div role="separator" aria-label="调整场景设置宽度" aria-orientation="vertical" aria-valuemin={260} aria-valuemax={600} aria-valuenow={sidebarWidth??332} tabIndex={0} className="sidebar-resizer" title="拖动调整宽度；双击恢复默认" onPointerDown={e=>{resizeRef.current={x:e.clientX,width:e.currentTarget.parentElement!.getBoundingClientRect().width};e.currentTarget.setPointerCapture(e.pointerId);}} onPointerMove={e=>{if(resizeRef.current)setSidebarWidth(limitSidebar(resizeRef.current.width+e.clientX-resizeRef.current.x));}} onPointerUp={e=>{resizeRef.current=null;e.currentTarget.releasePointerCapture(e.pointerId);}} onLostPointerCapture={()=>{resizeRef.current=null;}} onDoubleClick={()=>setSidebarWidth(undefined)} onKeyDown={e=>{if(['ArrowLeft','ArrowRight','Home','End'].includes(e.key)){e.preventDefault();setSidebarWidth(limitSidebar(e.key==='Home'?260:e.key==='End'?600:(sidebarWidth??332)+(e.key==='ArrowRight'?20:-20)));}}}/>
        <SettingsNavigation tab={tab} onSelect={selectSettingsTab}/>
        <div className="sidebar-body" ref={settingsBody} id="settings-tab-panel" role="tabpanel" aria-labelledby={`settings-tab-${tab}`}>
          {tab === 'scene' && <SceneSettings state={state} setState={setState} stationOptions={stationOptions}
            stationSuggestions={stationSuggestions} changePreset={onPreset} seek={onSeek} advanced={advanced}
            setAdvanced={setAdvanced} messageEditor={messageEditor} showSources={openSources}/>}
          {tab === 'animation' && <AnimationSettings state={state} setState={setState} seek={onSeek}
            timelineActive={timelineActive} previewDuration={previewDuration} videoFile={videoFile}
            setVideoFile={setVideoFile} videoInput={videoInput}/>}
          {tab === 'sound' && <>
            <div id="setting-sound" className="section-title" tabIndex={-1}><AudioLines size={17} aria-hidden="true"/><h3>播报与音源</h3></div>
            <div className="setting-row"><span>开启声音<small>播放时联动播报</small></span><Toggle checked={state.sound} label="开启声音" onChange={() => update({sound:!state.sound})}/></div>
            <Field label="自动播报引擎">
              <select aria-label="自动播报引擎" value={voiceEngine} onChange={event => selectVoiceEngine(event.target.value === 'clone' ? 'clone' : 'system')}>
                <option value="system">系统语音</option>
                <option value="clone" disabled={IS_PAGES_BUILD}>AI 克隆语音（Qwen3-TTS）{IS_PAGES_BUILD && ' · 仅本地版'}</option>
              </select>
            </Field>
            {(IS_PAGES_BUILD || voiceStatus !== INITIAL_VOICE_STATUS && (!voiceStatus.configured || voiceStatus.status === 'error')) && <>
              <LocalVoiceHelp />
              {!IS_PAGES_BUILD && <button type="button" className="text-button" onClick={() => void refreshVoiceStatus()}>刷新 AI 语音服务状态</button>}
            </>}
            {!timelineActive && <details className="advanced-panel display-options">
              <summary>AI 朗读文本</summary>
              <p className="inline-note">当前为「{state.phase === 'next' ? '下一站' : '到站'}」。可直接修改下方文字，改过的语种只用于 AI 朗读，不再跟随模板。清空即静音。</p>
              {(['zh-CN', 'en-US'] as const).map(language => {
                const chinese = language === 'zh-CN';
                const name = chinese ? '中文' : '英文';
                const key = state.phase === 'next' ? chinese ? 'nextZh' : 'nextEn' : chinese ? 'arrivalZh' : 'arrivalEn';
                const value = state.aiSpeechText?.[key];
                const label = `AI ${name}朗读文本`;
                return <div key={language} className="ai-speech-entry">
                  <label className="field">
                    <span className="field-label">{label}<span className="count">
                      {value === undefined ? '跟随模板' : value.trim() ? '已单独修改' : '已静音'}
                    </span></span>
                    <textarea aria-label={label} rows={3} maxLength={2000} value={value ?? automaticSpeech[language]}
                      placeholder={value === '' ? `当前不朗读${name}` : '自动文案为空'}
                      onChange={event => editAiSpeechText(key, event.target.value)}/>
                  </label>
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
                ? '连续报站按各分镜的车站和阶段套用模板。未修改的栏位跟随「线路车型」中的普通报站文案。'
                : '默认跟随「线路车型」中的普通报站文案。修改后只影响本车型的 AI 报站，留空即静音。上方手改的朗读全文优先。'}
              getValue={key => aiTemplates[key]}
              onEdit={editAiTemplate} onReset={resetAiTemplates}/>
            {voiceEngine === 'clone' && !usePreparedVoice && <p className="inline-note">当前使用导入音源或已应用队列。移除当前音源即可使用 AI 自动播报。</p>}
            {usePreparedVoice && <>
              <p className="inline-note">{useMixedQueue ? '按队列顺序播放录音，用所选音色补读站名、换乘线路和开门提示。' : '自动生成已选音色的语言。参考音色保存在此浏览器，生成的音轨可随本地视频导出。'}</p>
              <button className="text-button" type="button" disabled={preparingTimeline || (!useMixedQueue && !hasVoiceProfile) || (timelineActive && !anyAudibleSegment())}
                onClick={() => void downloadCloneAudio()}><Download size={14}/>{useMixedQueue ? '下载混合播报 WAV' : '下载 AI 播报 WAV'}</button>
            </>}
            <button className="button secondary full-width standalone-ai-export" type="button"
              onClick={() => openAiAudioExport()}><AudioLines size={15} aria-hidden="true"/>单独导出 AI 音频…</button>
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
            <div className="section-divider"/>
<div id="setting-voice" className="section-title" tabIndex={-1}><Headphones size={17} aria-hidden="true"/><h3>音色、发音与音源库</h3></div>
            <Suspense fallback={<p role="status">正在载入音色编辑…</p>}>
              <VoiceClonePanel onProfilesChange={applyVoiceProfiles} status={voiceStatus} active={tab === 'sound' && (!mobileLayout || mobileView === 'settings')}/>
            </Suspense>
            <Suspense fallback={<p role="status">正在载入车站发音卡…</p>}>
              <StationPronunciationPanel state={previewState} profiles={voiceProfiles} active={tab === 'sound' && (!mobileLayout || mobileView === 'settings')}
                onChange={onPronunciations} naming={exportNaming} onNamingChange={changeExportNaming}/>
            </Suspense>
            <Suspense fallback={<p role="status">正在载入音频工作台…</p>}><AudioWorkbench ref={audioWorkbench} line={line.id} presetId={preset.id} context={workbenchContext}
            phaseContexts={workbenchPhases} stationOptions={stationSuggestions} voiceProfiles={voiceProfiles} exportNaming={exportNaming}
            onOpen={onOpenLibrary} onApply={onApplyAudio} onNotice={tell}/></Suspense></div>}
        </div>
        <div className="sidebar-footer"><span className="status-dot"/>{IS_PAGES_BUILD ? "网页版" : "本地工作区"}<button onClick={() => setShowSources("guide")}><CircleHelp size={14}/>使用说明</button></div>
      </aside>

      <main className="main-panel" id="workbench-preview">
        <MetroBanner line={line} preset={preset} direction={previewState.direction}/>
        <div className="preview-toolbar" id="preview-tools">
          <h2><Layers3 size={20}/>多屏预览</h2>
          <div className="preview-mode-bar">
            <div className="preview-mode-buttons" role="group" aria-label="报站播放模式">
            <button type="button" aria-pressed={!timelineActive} onClick={() => changePlaybackMode('scene')}>单场景</button>
            <button type="button" aria-pressed={timelineActive} onClick={() => changePlaybackMode('timeline')}>连续报站</button>
          </div>
          {timelineActive && <button className="text-button preview-edit-timeline" type="button" onClick={openTimelineEditor}>编辑分镜<ChevronRight size={14}/></button>}

          </div>
          <div className="preview-tools">
            <span className={`running-state ${playing ? 'running' : ''}`} role={preparingTimeline && !voiceProgress || coolingDown ? 'status' : undefined}><i/>{preparingTimeline ? '正在准备声音' : coolingDown ? '切换冷却中' : playing ? '正在播放' : '已暂停'}</span>

            <button className={`icon-button ${inspector ? 'active' : ''}`} aria-label="显示场景信息" title="显示场景信息" aria-pressed={inspector}
              onClick={() => setInspector(!inspector)}><PanelRight size={17}/></button>
            <button className="info-jump" aria-label="查看车站与场景信息" onClick={() => {
              setInspector(true);
              requestAnimationFrame(() => {
                const info = document.getElementById('scene-info');
                info?.focus({preventScroll:true});
                info?.scrollIntoView({block:'start'});
              });
            }}><MapPin size={15}/><span>{previewState.nextStation || '场景信息'}</span><ChevronRight size={14}/></button>
          </div>
        </div>
        {player}
        <div className={`preview-layout ${!inspector ? 'no-inspector' : ''}`}>
          <PreviewStack state={previewState} time={previewTime} drawEnabled={previewVisible} video={video}
            videoName={videoFile?.name} focus={setFocus} replaceVideo={()=>videoInput.current?.click()}
            changeStyle={backToBackStyle=>{update({backToBackStyle});seek(0);}} enableBack={()=>update({backToBackEnabled:true})}/>
          {inspector && <SceneInfo state={previewState} timeline={timelineActive} duration={previewDuration}
            onStation={onStation} onEdit={onEdit} notify={tell}
            sound={!previewState.sound ? '已静音' : appliedQueue ? phaseQueueName : audioFile ? '导入音源' : useClone ? 'AI 克隆语音' : '系统语音试听'}/>}
        </div>
        {timelineActive && <TimelineEditor state={state} segments={segments} playbackSegments={playbackSegments}
          activeIndex={timelineFrame?.index ?? -1} playing={playing} cooldown={cooldown}
          onCooldownChange={onCooldown} onChange={onEditTimeline} onSeek={onSeek} onExportAiAudio={onExportAiAudio}/>}
        {timelineActive && <Suspense fallback={<p role="status">正在载入分镜检查…</p>}>
          <TimelinePreflight state={state} segments={segments} source={checkSource} onJump={onJump}/>
        </Suspense>}
        <div className="bottom-line"><button onClick={() => setShowSources("guide")}><CircleHelp size={15}/>使用说明与资料</button></div>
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
    {focus && <div className="modal-backdrop" onClick={() => setFocus(null)}>
      <section ref={dialog} role="dialog" aria-modal="true" aria-label="单屏放大" className="focus-modal" onClick={e => e.stopPropagation()}>
        <div className="modal-heading">
          <h2>{scopeNames[focus]}</h2>
          <button className="icon-button" aria-label="关闭放大" onClick={() => setFocus(null)}><X size={20}/></button>
        </div>
        {voiceGenerationNotice && <div className="ai-generation-in-dialog">{voiceGenerationNotice}</div>}
        <Screen state={previewState} time={previewTime} scope={focus} video={video}/>
        <div className="focus-footer">
          {player}
          <button className="button primary" onClick={() => {setScope(focus); setFocus(null); setExportOpen(true);}}>
            <Download size={15}/>导出此屏幕
          </button>
        </div>
      </section>
    </div>}
    {pendingPreset && <RouteChangeDialog state={selectPreset(state, pendingPreset)} segments={segments} panelRef={dialog}
      onCancel={() => setPendingPreset(null)} onKeep={() => switchProjectRoute(false)} onRebuild={() => switchProjectRoute(true)}/>}
    {exportOpen && <div className="modal-backdrop" onClick={closeVideoExport}>
      <section ref={dialog} role="dialog" aria-modal="true" aria-label="导出视频" className="export-modal" onClick={e => e.stopPropagation()}>
        <div className="modal-heading">
          <h2>{exportPair ? '视频和 AI 音频已生成' : '导出报站视频'}</h2>
          <button className="icon-button" aria-label="关闭导出" onClick={closeVideoExport} disabled={progress !== null}><X size={20}/></button>
        </div>
        {exportPair ? <PairedDownloads pair={exportPair} onBack={() => setExportPair(null)} onClose={closeVideoExport}/> : <>
        <div className="export-mini"><Screen state={previewState} time={previewTime} scope={scope} video={video}/></div>
        <Suspense fallback={<p role="status">正在载入导出设置…</p>}>
          <VideoExportOptions busy={progress !== null} scope={scope} setScope={setScope} scopeNames={scopeNames}
            timelineActive={timelineActive} exportSettings={exportSettings} setExportSettings={setExportSettings}
            ai={aiVideo}
            duration={state.duration} onDuration={duration => update({duration})}/>
        </Suspense>
        {aiVideoActive && !aiVideoError && <p className="export-note">
          本次使用{[exportVoices['zh-CN']?.name, exportVoices['en-US']?.name].filter(Boolean).join('、')}，不混入导入音源或队列。
        </p>}
        <ExportNamingEditor {...videoNaming} paired={aiVideo.separateWav} onChange={changeExportNaming} disabled={progress !== null}/>
        {timelineActive && <Suspense fallback={<p role="status">正在检查分镜…</p>}>
          <TimelinePreflight state={videoState} segments={segments} source={exportCheckSource}
            onJump={onJump} exporting busy={progress !== null}/>
        </Suspense>}
        <div className="export-facts">
          <span>{IS_PAGES_BUILD ? 'WebM · 浏览器录制' : aiVideo.separateWav ? 'MP4 + WAV' : 'MP4 · H.264'}</span>
          <span>{getScreenSize(scope,state).width} × {getScreenSize(scope,state).height}</span>
          <span>{pendingAiDuration ? 'AI 合成后确定时长' : <>
            {waitingForTimelineAudio ? '音轨准备前至少 ' : !timelineActive && exportSettings.durationMode === 'adaptive' ? '约 ' : ''}
            {Number(exportDuration.toFixed(2))} 秒</>} · {exportSettings.fps} FPS</span>
        </div>
        <p className="export-note">
          {!timelineActive && exportSettings.durationMode === 'adaptive' && <>文字滚动一遍，启用的音源也播完一遍。<br/></>}
          {aiVideoActive ? <>
            {aiVideo.includeVoice ? '视频保留 AI 报站声。' : '视频不含音轨。'}
            {aiVideo.separateWav && (timelineActive ? 'WAV 按分镜对齐，保留静音段和冷却时间。'
              : exportSettings.durationMode === 'custom' ? 'WAV 保留整段报站，手动秒数仅限制视频。' : 'WAV 保留整段报站。')}
          </> : timelineActive ? segments.length ? `${segments.length} 个分镜，按顺序录制。${!anyAudibleSegment() ? '本次静音导出。' : needsLocalSystemTrack ? '使用本地系统语音，合成后按实际播报时长录制。' : audioFile || appliedQueue || useClone ? '音轨按各段设置混合。' : '本次静音导出。'}` : '请先添加至少一个分镜。'
            : useClone && state.sound ? '导出时生成 AI 音轨。' : state.sound&&appliedQueue
            ? `${phaseQueueName} · ${activeAudioFile?`包含音频：${activeAudioFile.name}`:queueAudio.status==='empty'?'无可用片段，静音导出':'导出前会准备当前站音源'}`
            : state.sound && activeAudioFile ? `包含音频：${activeAudioFile.name}` : '静音导出'}
          <br/>{scope === 'all' || scope === 'tv'
            ? '含电视视频，实时录制期间请保持页面在前台。'
            : '优先逐帧生成。若浏览器改用实时录制，请保持页面在前台。'}
        </p>
        {durationTooLong && <p className="error-note" role="alert">时长超过 20 分钟，请缩短报站内容或调整导出时长。</p>}
        {IS_PAGES_BUILD ? <p className="export-note">网页直接下载 WebM。需要 MP4 时可使用本地版。</p>
          : !backend && <p className="error-note">尚未检测到 FFmpeg，导出前将重新检查本地服务。</p>}
        <div className="modal-actions video-export-actions">
          {voiceGenerationNotice ?? (progress !== null ? <>
            <div className="export-progress" role="progressbar" aria-label={exportStage} aria-valuenow={Math.round(progress*100)}>
              <div><span style={{width:`${progress*100}%`}}/></div>
              <p>{exportStage}<strong>{Math.round(progress*100)}%</strong></p>
            </div>
            <button className="button secondary" onClick={() => abortRef.current?.abort()}>取消导出</button>
          </> : <>
            {aiVideoError && <div className="ai-export-status-row">
              <span className="error-note" role="alert">{aiVideoError}</span>
              <button className="text-button" type="button" onClick={openVoiceSettings}>前往声音设置</button>
            </div>}
            <button className="text-button modal-action-start" type="button"
              onClick={() => openAiAudioExport()}><AudioLines size={15} aria-hidden="true"/>仅导出 AI 音频</button>
            <button className="button secondary" onClick={closeVideoExport}>返回</button>
            <button className="button primary" disabled={!canExportVideo} onClick={() => void doExport()}>
              <Download size={16}/>{aiVideo.separateWav ? '生成 MP4 + WAV' : `生成 ${VIDEO_EXPORT_FORMAT}`}
            </button>
          </>)}
        </div>
        </>}
      </section>
    </div>}
    {aiAudioOpen && <AiAudioExportDialog state={state} segments={segments} initialScope={aiAudioInitialScope} cooldown={cooldown}
        naming={exportNaming} onNamingChange={changeExportNaming} now={exportTimestamp}
        voiceProfiles={voiceProfiles} voiceStatus={voiceStatus} panelRef={dialog}
        onClose={() => { if (!aiAudioBusyRef.current) setAiAudioOpen(false); }}
        onOpenVoiceSettings={openVoiceSettings}
        onRefreshVoiceStatus={refreshVoiceStatus}
        onVoiceStatusUpdate={setVoiceStatus}
        onBusyChange={onBusyAiAudio}
        onNotice={tell}/>}
    {showSources && <ReferenceLibrary preset={preset} panelRef={dialog} initialPage={showSources}
      onClose={() => setShowSources(false)} onSelect={id => { changePreset(id); setShowSources(false); }}/>}
  </div></LedColorPreviewProvider>;
}
