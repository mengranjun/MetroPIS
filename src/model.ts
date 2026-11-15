export type ScreenScope = 'all' | 'overdoor' | 'gangway' | 'tv' | 'backToBack';
export type ScreenStyle = 'paper' | 'dots' | 'lcd';
export type DisplayMode = 'normal' | 'zh-static-en-scroll' | 'bilingual-static' | 'bilingual-scroll';
export type LedProfile = 'classic' | 'large-dual' | 'modern-single' | 'modern-dual';
export interface Station { zh: string; en: string; transfers?: string[] }
export interface MetroBranch { id: string; name: string; stations: Station[] }
export interface MetroLine { id: string; name: string; color: string; stations: Station[]; branches?: MetroBranch[] }
export interface TrainPreset { id: string; line: string; name: string; alias: string; manufacturer: string; era: string; style: ScreenStyle; ledColor: string; description: string; source: string; fidelity: string; gangwayDisplay?:'none'|'led'|'unverified'; defaultArrowPosition?:'left'|'right'; mapPlacement?:string; ledProfile?:LedProfile; backToBackDisplay?:'present'|'unverified'|'none'; nicknames?:string[]; nicknameStatus?:'verified'|'community'|'unverified'; nicknameSource?:string }
export interface StudioState {
  version: 1; presetId: string; nextStation: string; nextStationEn: string;
  direction: string; terminal: string; doorSide: 'left' | 'right'; arrowPosition: 'left' | 'right' | 'both' | 'hidden';
  duration: number; speed: number; fontScale: number; gap: number; sound: boolean; loop: boolean;
  customMessage: string; phase: 'next' | 'arriving'; volume: number;
  terminalEn?: string;
  stationLabel?: string; stationLabelEn?: string;
  terminalLabel?: string; terminalLabelEn?: string;
  terminalArrivalMode?: 'auto' | 'on' | 'off';
  terminalArrivalZh?: string; terminalArrivalEn?: string;
  terminalNextZh?: string; terminalNextEn?: string;
  transferMode?: 'auto' | 'custom' | 'off'; transferLines?: string;
  arrowMode?: 'auto' | 'steady' | 'blink' | 'off';
  arrowOnDuration?: number; arrowOffDuration?: number;
  routeBranch?: string;
  neighborMode?: 'auto' | 'custom';
  previousStation?: string; previousStationEn?: string;
  followingStation?: string; followingStationEn?: string;
  ringDirection?: 'inner' | 'outer'; showTerminal?: boolean;
  displayMode?: DisplayMode;
  backToBackEnabled?: boolean;
  backToBackMessageZh?: string; backToBackMessageEn?: string;
}
