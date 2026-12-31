import type { PronunciationReading, StationPronunciation } from './model';
import type { VoiceLanguage } from './voice-profiles';

export const pronunciationLanguages = ['zh-CN', 'en-US'] as const;
type BilingualReadings = Record<VoiceLanguage, PronunciationReading>;
export type ScenePronunciation = { station: BilingualReadings; terminal: BilingualReadings };
export const MAX_PRONUNCIATION_TEXT = 160;
export const MAX_STATION_CARDS = 4096;
export const validClipId = (value: unknown): value is string =>
  typeof value === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value);

/** Han characters can touch Road directly, but a Latin word such as Broadway stays intact. */
export function splitRoadParts(text: string): string[] {
  const parts: string[] = [];
  function addName(name: string) {
    const spoken = name.replace(/^[\s\p{P}]+|[\s\p{P}]+$/gu, '');
    if (/[\p{L}\p{N}]/u.test(spoken)) parts.push(spoken);
  }
  let offset = 0;
  for (const word of text.matchAll(/[\p{Script=Latin}\p{M}\p{N}_]+/gu)) {
    if (word[0].toLowerCase() !== 'road') continue;
    addName(text.slice(offset, word.index));
    parts.push('Road');
    offset = word.index + word[0].length;
  }
  if (!offset) return [text];
  addName(text.slice(offset));
  return parts.length > 1 ? parts : [text];
}

export type PronunciationRun = { text: string; clipId?: string; parts?: string[] };

/** Keep the full text for display and the split plan for synthesis if an adopted clip is missing. */
export function pronunciationRun(reading: PronunciationReading, prefix = ''): PronunciationRun {
  const run: PronunciationRun = { text: prefix + reading.text };
  if (reading.clipId) run.clipId = reading.clipId;
  if (reading.splitRoad) {
    const parts = splitRoadParts(reading.text);
    if (parts.length > 1) run.parts = prefix ? [prefix.trim(), ...parts] : parts;
  }
  return run;
}

export function parsePronunciations(input: unknown): StationPronunciation[] {
  const invalid = () => new Error('项目中的站名发音卡无效。');
  if (!Array.isArray(input) || input.length > MAX_STATION_CARDS) throw invalid();
  const seen = new Set<string>();
  return input.map(value => {
    if (!value || typeof value.line !== 'string' || !/^\d{1,3}$/.test(value.line) ||
      typeof value.station !== 'string' || !value.station.trim() || value.station.length > 100 ||
      !value.readings || typeof value.readings !== 'object' || Array.isArray(value.readings)) throw invalid();
    const station = value.station.trim(), key = JSON.stringify([value.line, station]);
    if (seen.has(key)) throw invalid();
    seen.add(key);
    const readings: StationPronunciation['readings'] = {};
    for (const language of pronunciationLanguages) {
      const r = value.readings[language];
      if (r === undefined) continue;
      if (!r || typeof r.text !== 'string' || !r.text.trim() || r.text.length > MAX_PRONUNCIATION_TEXT ||
        (r.splitRoad !== undefined && typeof r.splitRoad !== 'boolean') ||
        (r.clipId !== undefined && !validClipId(r.clipId)) ||
        (r.voiceName !== undefined && (typeof r.voiceName !== 'string' || r.voiceName.length > 160))) throw invalid();
      readings[language] = { text: r.text.trim(), ...(r.splitRoad !== undefined ? { splitRoad: r.splitRoad } : {}),
        ...(r.clipId ? { clipId: r.clipId, voiceName: r.voiceName } : {}) };
    }
    if (!Object.keys(readings).length) throw invalid();
    return { line: value.line, station, readings };
  });
}

export function updatePronunciation(cards: StationPronunciation[] | undefined, line: string, name: string,
  language: VoiceLanguage, reading?: PronunciationReading): StationPronunciation[] | undefined {
  const station = name.trim();
  const previous = cards?.find(c => c.line === line && c.station === station);
  const readings = { ...previous?.readings };
  if (reading) readings[language] = reading; else delete readings[language];
  const next = cards?.filter(c => c !== previous) ?? [];
  if (Object.keys(readings).length) next.push({ line, station, readings });
  return next.length ? next : undefined;
}

export function resolvePronunciation(cards: StationPronunciation[] | undefined, line: string,
  station: string, stationEn: string, terminal: string, terminalEn: string): ScenePronunciation | undefined {
  if (!cards?.length) return;
  const forStation = cards.find(c => c.line === line && c.station === station.trim());
  const forTerminal = cards.find(c => c.line === line && c.station === terminal.trim());
  if (!forStation && !forTerminal) return;
  const bilingual = (card: StationPronunciation | undefined, zh: string, en: string) => ({
    'zh-CN': card?.readings['zh-CN'] ?? { text: zh }, 'en-US': card?.readings['en-US'] ?? { text: en },
  });
  return { station: bilingual(forStation, station, stationEn), terminal: bilingual(forTerminal, terminal, terminalEn) };
}
