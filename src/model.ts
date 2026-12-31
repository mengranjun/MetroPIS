// 线路、车型与项目状态的数据契约，供编辑器、存档和渲染器共同使用。
export type ScreenScope = 'all' | 'overdoor' | 'gangway' | 'tv' | 'backToBack';
export type ScreenStyle = 'paper' | 'dots' | 'lcd';
export type DisplayMode = 'normal' | 'zh-static-en-scroll' | 'bilingual-static' | 'bilingual-scroll';
export type LedProfile = 'classic' | 'large-dual' | 'modern-single' | 'modern-dual';
export type ServiceMode16 = 'local' | 'express' | 'direct';
export type ScrollStart = 'text' | 'blank';
export const BACK_SCREEN_STYLES = {
  dual: '样式一 · 中英上下滚动',
  single: '单屏滚动',
  monitor: '样式三 · 单屏滚动，左监控位',
  '10A02': '样式四·10A02型',
} as const;
export const LEGACY_STAGE_LABELS = {
  terminal: '终点提示时长',
  next: '下一站时长',
  arrival: '到站时长',
  transfer: '站内换乘时长',
  maglev: '磁浮换乘时长',
  exit: '出站换乘时长',
  english: '英文时长',
} as const;
export type LegacyLedStageKind = keyof typeof LEGACY_STAGE_LABELS;
export const LEGACY_LED_LIMITS = {
  gap: { min: 0, max: 20 },
  seconds: { min: .1, max: 120 },
} as const;
export const HOLD_TEXT_STYLE = {
  font: 'sans', fontSize: 44, minFontSize: 16, maxFontSize: 120,
  textColor: '#ffffff', background: '#1557a6',
} as const;
export type OrdinaryAnnouncementTemplates = Partial<Record<'nextZh' | 'nextEn' | 'arrivalZh' | 'arrivalEn', string>>;
export type PronunciationReading = { text: string; splitRoad?: boolean; clipId?: string; voiceName?: string };
export type StationPronunciation = {
  line: string; station: string;
  readings: Partial<Record<'zh-CN' | 'en-US', PronunciationReading>>;
};
export const LED_WIDTHS = {
  gangway: { min: 720, max: 2880, default: 1440 },
  backToBack: { min: 640, max: 2560, default: 1280 },
} as const;
export const ARROW_DIMENSION_LIMITS = {
  arrowShaftLength: 20, arrowShaftThickness: 16, arrowHeadLength: 12, arrowHeadWidth: 40,
} as const;
export const LED_LEVEL = { min: 0, max: 200, default: 100 } as const;
export type ArrowDimension = keyof typeof ARROW_DIMENSION_LIMITS;
export interface Station { zh: string; en: string; transfers?: string[]; maglev?: boolean }
export interface MetroBranch { id: string; name: string; stations: Station[] }
export interface MetroLine { id: string; name: string; color: string; stations: Station[]; branches?: MetroBranch[] }
export interface TrainPreset { id: string; line: string; name: string; alias: string; manufacturer: string; era: string; style: ScreenStyle; ledColor: string; description: string; source: string; fidelity: string; gangwayDisplay?:'none'|'led'|'unverified'; defaultArrowPosition?:StudioState['arrowPosition']; mapPlacement?:string; ledProfile?:LedProfile; backToBackDisplay?:'present'|'unverified'|'none'; nicknames?:string[]; nicknameStatus?:'verified'|'community'|'unverified'; nicknameSource?:string }
export interface StudioState {
  version: 1; presetId: string; nextStation: string; nextStationEn: string;
  timelineCooldownSeconds?: number;
  displayPresetId?: string;
  direction: string; terminal: string; doorSide: 'left' | 'right'; arrowPosition: 'left' | 'right' | 'both' | 'hidden' | 'none';
  tvSpeed?: number; backToBackSpeed?: number; scrollStart?: ScrollStart; scrollStartPercent?: number;
  marqueePauseEnabled?: boolean; marqueePauseSeconds?: number;
  gangwayWidth?: number; backToBackWidth?: number;
  ledTextColor?: string; ledTextBrightness?: number; ledTextContrast?: number;
  thinChineseLed?: boolean;
  arrowBrightness?: number; arrowContrast?: number;
  arrowColor?: string; arrowShaftLength?: number; arrowShaftThickness?: number;
  arrowHeadLength?: number; arrowHeadWidth?: number;
  duration: number; speed: number; fontScale: number; gap: number; sound: boolean; loop: boolean;
  customMessage: string; phase: 'next' | 'arriving'; volume: number;
  customMessageDrafts?: Record<string, string>;
  terminalEn?: string;
  terminalFollowsDirection?: boolean;
  stationLabel?: string; stationLabelEn?: string;
  terminalLabel?: string; terminalLabelEn?: string;
  terminalArrivalMode?: 'auto' | 'on' | 'off';
  terminalArrivalZh?: string; terminalArrivalEn?: string;
  terminalNextZh?: string; terminalNextEn?: string;
  ordinaryTemplates?: Record<string, OrdinaryAnnouncementTemplates>;
  aiSpeechText?: OrdinaryAnnouncementTemplates;
  aiSpeechTemplates?: Record<string, OrdinaryAnnouncementTemplates>;
  pronunciations?: StationPronunciation[];
  transferMode?: 'auto' | 'custom' | 'off'; transferLines?: string;
  arrowMode?: 'auto' | 'steady' | 'blink' | 'off';
  arrowOnDuration?: number; arrowOffDuration?: number;
  routeBranch?: string;
  neighborMode?: 'auto' | 'custom';
  previousStation?: string; previousStationEn?: string;
  followingStation?: string; followingStationEn?: string;
  ringDirection?: 'inner' | 'outer'; showTerminal?: boolean;
  displayMode?: DisplayMode;
  singleLineSequence?: 'separate' | 'follow';
  serviceMode16?: ServiceMode16;
  backToBackEnabled?: boolean;
  backToBackStyle?: keyof typeof BACK_SCREEN_STYLES;
  backToBackMessageZh?: string; backToBackMessageEn?: string;
  legacyAnnouncement?: boolean;
  legacyEnglish?: boolean;
  legacyTerminalGap?: number;
  legacyNextGap?: number;
  legacyStageSeconds?: Partial<Record<LegacyLedStageKind, number>>;
  gangwayLanguage?: 'both' | 'zh' | 'en';
  serviceHold?: boolean;
  serviceHoldFont?: 'sans' | 'serif' | 'mono';
  serviceHoldFontSize?: number;
  serviceHoldTextColor?: string;
  serviceHoldBackground?: string;
}
