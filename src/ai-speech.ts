import { buildMessageParts, getOrdinaryAnnouncementTemplates, getPreset, getTerminalEnglish, type SpokenNames } from './data';
import type { PronunciationReading, StudioState } from './model';
import type { VoiceLanguage } from './voice-profiles';
import { pronunciationRun, resolvePronunciation, type PronunciationRun } from './station-pronunciation';

export function getScenePronunciation(state: StudioState) {
  if (!state.pronunciations?.length) return;
  return resolvePronunciation(state.pronunciations, getPreset(state.presetId).line,
    state.nextStation, state.nextStationEn, state.terminal || state.direction, getTerminalEnglish(state));
}

// Resolve each field separately. An edited AI template must not freeze the other languages or phases.
export function getAiTemplates(state: StudioState) {
  return {
    ...getOrdinaryAnnouncementTemplates(state),
    ...state.ordinaryTemplates?.[state.presetId],
    ...state.aiSpeechTemplates?.[state.presetId],
  };
}

function renderSpeech(state: StudioState, names?: SpokenNames): Record<VoiceLanguage, string> {
  const customZh = state.phase === 'next' ? state.aiSpeechText?.nextZh : state.aiSpeechText?.arrivalZh;
  const customEn = state.phase === 'next' ? state.aiSpeechText?.nextEn : state.aiSpeechText?.arrivalEn;
  // 先套用模板和发音卡。单场景手改的全文（包括空串）优先，屏幕全文覆盖不参与朗读。
  const { chinese, english } = buildMessageParts({
    ...state,
    customMessage: '',
    ordinaryTemplates: { [state.presetId]: getAiTemplates(state) },
    terminalNextZh: undefined,
    terminalNextEn: undefined,
    terminalArrivalZh: undefined,
    terminalArrivalEn: undefined,
  }, 'speech', names);
  return { 'zh-CN': (customZh ?? chinese).trim(), 'en-US': (customEn ?? english).trim() };
}

// The selected station and destination can appear again in a service's list of stops.
// Resolve their names only at substitution time, after route and transfer decisions.
function spokenNames(state: StudioState, render: (r: PronunciationReading) => string): SpokenNames | undefined {
  if (!state.pronunciations?.length) return;
  const pronunciation = getScenePronunciation(state);
  const names: SpokenNames = {};
  if (pronunciation) {
    for (const key of ['station','terminal'] as const) for (const language of ['zh-CN','en-US'] as const) {
      const reading = pronunciation[key][language];
      const slot = language === 'zh-CN' ? key : key === 'station' ? 'stationEn' : 'terminalEn';
      names[slot] = render(reading);
    }
  }
  if (getPreset(state.presetId).line === '16') {
    names.serviceStop = station => {
      const reading = state.pronunciations?.find(c => c.line === '16' && c.station === station.trim())?.readings['zh-CN'];
      return reading ? render(reading) : station;
    };
  }
  return names;
}

export function getAiSpeechRuns(state: StudioState): Record<VoiceLanguage, PronunciationRun[]> {
  const markers = new Map<string, PronunciationRun>();
  const names = spokenNames(state, reading => {
    const run = pronunciationRun(reading);
    if (!run.clipId && !run.parts) return reading.text;
    // Private markers only exist while rendering this template, so literal custom text remains verbatim.
    const marker = '\uE000' + crypto.randomUUID() + '\uE001';
    markers.set(marker, run);
    return marker;
  });
  const text = renderSpeech(state, names);
  const split = (t: string) => markers.size ? t.split(new RegExp('('+[...markers.keys()].join('|')+')','u'))
    .filter(Boolean).map(part => markers.get(part) ?? {text: part}) : [{text:t}];
  return { 'zh-CN': split(text['zh-CN']), 'en-US': split(text['en-US']) };
}

export function getAiSpeechTexts(state: StudioState): Record<VoiceLanguage, string> {
  // Previewing the script only needs the spoken text; keep it free of placeholder markers.
  return renderSpeech(state, spokenNames(state, reading => reading.text));
}
