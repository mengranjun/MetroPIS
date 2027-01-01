import { getLine, getPreset } from './data';
import type { ScreenScope, StudioState } from './model';

export const EXPORT_NAMING_STORAGE_KEY = 'sh-pis-export-naming-v1';
export const MAX_NAMING_TEMPLATE_LENGTH = 160;
export const MAX_NAMING_LABEL_LENGTH = 40;

export type ExportNamingConfig = {
  videoSceneTemplate: string;
  videoTimelineTemplate: string;
  audioSceneTemplate: string;
  audioTimelineTemplate: string;
  pronunciationTemplate: string;
  nextPhaseLabel: string;
  arrivalPhaseLabel: string;
  videoTypeLabel: string;
  audioTypeLabel: string;
};

export type ExportNamingKind = 'video' | 'audio';
export type ExportNamingMode = 'scene' | 'timeline';
export type ExportNamingTemplateKey =
  | 'videoSceneTemplate'
  | 'videoTimelineTemplate'
  | 'audioSceneTemplate'
  | 'audioTimelineTemplate';

export type ExportNamingPreset = {
  id: 'default' | 'station-phase-type-line' | 'line-station-phase-type' | 'station-phase-preset-type';
  label: string;
  timelineLabel?: string;
  templates: Pick<ExportNamingConfig, ExportNamingTemplateKey>;
};

const defaultTemplates = {
  videoSceneTemplate: '{stationUnit}-{phase}-{type}-{line}',
  videoTimelineTemplate: '连续报站-{type}-{line}',
  audioSceneTemplate: '{stationUnit}-{phase}-{type}-{line}',
  audioTimelineTemplate: '连续报站-{type}-{line}',
};

export const DEFAULT_EXPORT_NAMING: ExportNamingConfig = {
  ...defaultTemplates,
  pronunciationTemplate: '{stationUnit}-{lang}朗读名-{version}-{line}',
  nextPhaseLabel: '预备',
  arrivalPhaseLabel: '到了',
  videoTypeLabel: '视频',
  audioTypeLabel: 'AI音频',
};

export const EXPORT_NAMING_PRESETS: readonly ExportNamingPreset[] = [
  {
    id: 'station-phase-type-line',
    label: '站名-阶段-类型-线路',
    timelineLabel: '连续报站-类型-线路',
    templates: defaultTemplates,
  },
  {
    id: 'line-station-phase-type',
    label: '线路-站名-阶段-类型',
    timelineLabel: '线路-连续报站-类型',
    templates: {
      videoSceneTemplate: '{line}-{stationUnit}-{phase}-{type}',
      videoTimelineTemplate: '{line}-连续报站-{type}',
      audioSceneTemplate: '{line}-{stationUnit}-{phase}-{type}',
      audioTimelineTemplate: '{line}-连续报站-{type}',
    },
  },
  {
    id: 'station-phase-preset-type',
    label: '站名-阶段-车型-类型',
    timelineLabel: '连续报站-车型-类型',
    templates: {
      videoSceneTemplate: '{stationUnit}-{phase}-{preset}-{type}',
      videoTimelineTemplate: '连续报站-{preset}-{type}',
      audioSceneTemplate: '{stationUnit}-{phase}-{preset}-{type}',
      audioTimelineTemplate: '连续报站-{preset}-{type}',
    },
  },
  {
    id: 'default',
    label: '原版（上海地铁 / PIS）',
    templates: {
      videoSceneTemplate: '上海地铁-{preset}-{station}-{scope}',
      videoTimelineTemplate: '上海地铁-{preset}-连续报站-{scope}',
      audioSceneTemplate: 'PIS-{preset}-{station}-{audioTag}',
      audioTimelineTemplate: 'PIS-{preset}-连续报站-{audioTag}',
    },
  },
];

export const EXPORT_NAMING_TOKENS: ReadonlyArray<{
  token: string; label: string; kind?: ExportNamingKind; mode?: ExportNamingMode;
}> = [
  { token: '{stationUnit}', label: '站名带“站”', mode: 'scene' },
  { token: '{station}', label: '原站名', mode: 'scene' },
  { token: '{phase}', label: '阶段', mode: 'scene' },
  { token: '{type}', label: '类型' },
  { token: '{line}', label: '线路' },
  { token: '{preset}', label: '车型' },
  { token: '{scopeName}', label: '画面名', kind: 'video' },
  { token: '{scope}', label: '画面代码', kind: 'video' },
  { token: '{lang}', label: '语种', kind: 'audio' },
  { token: '{audioTag}', label: '音频标签', kind: 'audio' },
  { token: '{direction}', label: '方向' },
  { token: '{date}', label: '日期' },
  { token: '{time}', label: '时间' },
];

export const PRONUNCIATION_TOKENS = [
  ...EXPORT_NAMING_TOKENS.filter(item => ['{stationUnit}', '{station}', '{line}', '{lang}'].includes(item.token)),
  { token: '{version}', label: '样本版本' },
];

export function getNamingTemplateKey(kind: ExportNamingKind, mode: ExportNamingMode): ExportNamingTemplateKey {
  if (kind === 'video') return mode === 'timeline' ? 'videoTimelineTemplate' : 'videoSceneTemplate';
  return mode === 'timeline' ? 'audioTimelineTemplate' : 'audioSceneTemplate';
}

export function getExportSubject(state: StudioState) {
  return {
    presetId: state.presetId,
    lineName: getLine(getPreset(state.presetId).line).name,
    station: state.nextStation,
    phase: state.phase,
    direction: state.direction,
  };
}

export function detectNamingPreset(config: ExportNamingConfig): ExportNamingPreset['id'] | 'custom' {
  for (const preset of EXPORT_NAMING_PRESETS) {
    const keys = Object.keys(preset.templates) as ExportNamingTemplateKey[];
    if (keys.every(key => config[key] === preset.templates[key])) return preset.id;
  }
  return 'custom';
}

export function applyNamingPreset(config: ExportNamingConfig, presetId: ExportNamingPreset['id']): ExportNamingConfig {
  const found = EXPORT_NAMING_PRESETS.find(item => item.id === presetId);
  return found ? { ...config, ...found.templates } : config;
}

function sanitizeText(value: unknown, fallback: string, maxLength: number): string {
  if (typeof value !== 'string') return fallback;
  return value.slice(0, maxLength);
}

export function loadExportNaming(): ExportNamingConfig {
  try {
    const raw = JSON.parse(localStorage.getItem(EXPORT_NAMING_STORAGE_KEY) || '{}') as Partial<Record<keyof ExportNamingConfig, unknown>>;
    return {
      videoSceneTemplate: sanitizeText(raw.videoSceneTemplate, DEFAULT_EXPORT_NAMING.videoSceneTemplate, MAX_NAMING_TEMPLATE_LENGTH),
      videoTimelineTemplate: sanitizeText(raw.videoTimelineTemplate, DEFAULT_EXPORT_NAMING.videoTimelineTemplate, MAX_NAMING_TEMPLATE_LENGTH),
      audioSceneTemplate: sanitizeText(raw.audioSceneTemplate, DEFAULT_EXPORT_NAMING.audioSceneTemplate, MAX_NAMING_TEMPLATE_LENGTH),
      audioTimelineTemplate: sanitizeText(raw.audioTimelineTemplate, DEFAULT_EXPORT_NAMING.audioTimelineTemplate, MAX_NAMING_TEMPLATE_LENGTH),
      pronunciationTemplate: sanitizeText(raw.pronunciationTemplate, DEFAULT_EXPORT_NAMING.pronunciationTemplate, MAX_NAMING_TEMPLATE_LENGTH),
      nextPhaseLabel: sanitizeText(raw.nextPhaseLabel, DEFAULT_EXPORT_NAMING.nextPhaseLabel, MAX_NAMING_LABEL_LENGTH),
      arrivalPhaseLabel: sanitizeText(raw.arrivalPhaseLabel, DEFAULT_EXPORT_NAMING.arrivalPhaseLabel, MAX_NAMING_LABEL_LENGTH),
      videoTypeLabel: sanitizeText(raw.videoTypeLabel, DEFAULT_EXPORT_NAMING.videoTypeLabel, MAX_NAMING_LABEL_LENGTH),
      audioTypeLabel: sanitizeText(raw.audioTypeLabel, DEFAULT_EXPORT_NAMING.audioTypeLabel, MAX_NAMING_LABEL_LENGTH),
    };
  } catch {
    return { ...DEFAULT_EXPORT_NAMING };
  }
}

export function saveExportNaming(config: ExportNamingConfig) {
  try {
    localStorage.setItem(EXPORT_NAMING_STORAGE_KEY, JSON.stringify(config));
  } catch {
    /* Privacy settings may block browser storage. */
  }
}

function cleanPart(value: string): string {
  return value.replace(/[\\/:*?"<>|\x00-\x1f]+/g, '').trim();
}

function stationWithUnit(station: string) {
  return station.endsWith('站') ? station : `${station}站`;
}

function cleanFilenameStem(stem: string, extension: string): string {
  const result = cleanPart(stem)
    .replace(new RegExp(`(?:\\.${extension})+$`, 'i'), '')
    .replace(/-{2,}/g, '-')
    .replace(/_{2,}/g, '_')
    .replace(/\s{2,}/g, ' ')
    .replace(/^[-\s._]+|[-\s._]+$/g, '');

  // Cap the UTF-8 filename component without splitting a multibyte station name.
  const reserved = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(result);
  const bytes = new TextEncoder().encode(reserved ? `_${result}` : result);
  return new TextDecoder().decode(bytes.subarray(0, 254 - extension.length), { stream: true }).trimEnd();
}

function renderFilename(template: string, fallback: string, values: Record<string, string>, extension: string) {
  const render = (pattern: string) => pattern.replace(/\{([a-zA-Z]+)\}/g, (match, key: string) => (
    Object.prototype.hasOwnProperty.call(values, key) ? values[key] : match
  ));
  const stem = cleanFilenameStem(render(template), extension) || cleanFilenameStem(render(fallback), extension);
  return `${stem}.${extension}`;
}

export function formatPronunciationFilename({ station, lineName, language, version, template }: {
  station: string;
  lineName: string;
  language: 'zh-CN' | 'en-US';
  version?: 'A' | 'B' | '已采用';
  template?: string;
}) {
  const name = cleanPart(station) || '未命名站';
  const fallback = DEFAULT_EXPORT_NAMING.pronunciationTemplate;
  return renderFilename(template ?? fallback, fallback, {
    station: name, stationUnit: stationWithUnit(name), line: cleanPart(lineName),
    lang: language === 'zh-CN' ? '中文' : '英文',
    version: version === 'A' || version === 'B' ? `样本${version}` : version ?? '',
  }, 'wav');
}

function pad2(value: number) {
  return String(value).padStart(2, '0');
}

export type FormatExportFilenameInput = {
  config: ExportNamingConfig;
  kind: ExportNamingKind;
  mode: ExportNamingMode;
  presetId: string;
  lineName: string;
  station: string;
  direction?: string;
  phase: StudioState['phase'];
  extension: string;
  scope?: ScreenScope;
  scopeName?: string;
  languageMode?: 'both' | 'zh-CN' | 'en-US';
  /** 覆盖默认类型标签（例如混合队列时用「混合播报」） */
  typeLabelOverride?: string;
  /** 覆盖默认 audioTag（例如快捷下载时用「AI播报」或「混合播报」） */
  audioTagOverride?: string;
  now?: Date;
};

export function formatExportFilename(input: FormatExportFilenameInput): string {
  const {
    config, kind, mode, presetId, lineName, station, direction = '', phase,
    extension, scope = 'all', scopeName = '', languageMode = 'both',
    typeLabelOverride, audioTagOverride, now = new Date(),
  } = input;

  const ext = extension.trim().replace(/^\.+/, '').toLowerCase();
  const safeExt = /^[a-z0-9]{1,10}$/.test(ext) ? ext : kind === 'audio' ? 'wav' : 'mp4';
  const templateKey = getNamingTemplateKey(kind, mode);
  const template = config[templateKey].trim() || DEFAULT_EXPORT_NAMING[templateKey];

  const cleanStation = mode === 'scene' ? cleanPart(station) : '';
  const subject = mode === 'timeline' ? '连续报站' : '单场景';
  const phaseLabel = phase === 'next' ? config.nextPhaseLabel : config.arrivalPhaseLabel;
  const typeLabel = typeLabelOverride ?? (kind === 'video' ? config.videoTypeLabel : config.audioTypeLabel);
  const langLabel = kind === 'audio'
    ? (languageMode === 'zh-CN' ? '中文' : languageMode === 'en-US' ? '英文' : '中英')
    : '';
  const defaultAudioTag = languageMode === 'zh-CN' ? 'AI中文' : languageMode === 'en-US' ? 'AI英文' : 'AI音频';
  const audioTag = kind === 'audio' ? (audioTagOverride ?? defaultAudioTag) : '';
  const date = `${now.getFullYear()}${pad2(now.getMonth() + 1)}${pad2(now.getDate())}`;
  const time = `${pad2(now.getHours())}${pad2(now.getMinutes())}${pad2(now.getSeconds())}`;

  const values: Record<string, string> = {
    station: cleanStation || subject,
    stationUnit: cleanStation ? stationWithUnit(cleanStation) : subject,
    phase: mode === 'scene' ? cleanPart(phaseLabel) : '',
    type: cleanPart(typeLabel),
    line: cleanPart(lineName),
    preset: cleanPart(presetId),
    scope: kind === 'video' ? cleanPart(scope) : '',
    scopeName: kind === 'video' ? cleanPart(scopeName) : '',
    lang: cleanPart(langLabel),
    audioTag: cleanPart(audioTag),
    direction: cleanPart(direction),
    date,
    time,
  };

  return renderFilename(template, DEFAULT_EXPORT_NAMING[templateKey], values, safeExt);
}

// Derive the companion name after sanitising and shortening the video name, even for custom templates.
export function pairedWavFilename(videoFilename: string) {
  return videoFilename.replace(/\.[^.]+$/, '.wav');
}
