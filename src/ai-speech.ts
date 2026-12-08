import { buildMessageParts } from './data';
import type { StudioState } from './model';
import type { VoiceLanguage } from './voice-profiles';

export function getAiSpeechTexts(state: StudioState): Record<VoiceLanguage, string> {
  const customZh = state.phase === 'next' ? state.aiSpeechText?.nextZh : state.aiSpeechText?.arrivalZh;
  const customEn = state.phase === 'next' ? state.aiSpeechText?.nextEn : state.aiSpeechText?.arrivalEn;
  // 共用线路报站规则，普通模板来自 AI 设置，终点和停留使用内置文案。
  const { chinese, english } = buildMessageParts({
    ...state,
    customMessage: '',
    ordinaryTemplates: state.aiSpeechTemplates,
    terminalNextZh: undefined,
    terminalNextEn: undefined,
    terminalArrivalZh: undefined,
    terminalArrivalEn: undefined,
  });
  return { 'zh-CN': (customZh ?? chinese).trim(), 'en-US': (customEn ?? english).trim() };
}
