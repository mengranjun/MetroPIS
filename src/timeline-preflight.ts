import { getTransferLines } from './data';
import { getRouteMismatches } from './route-review';
import { getAiSpeechTexts } from './ai-speech';
import type { AudioLibraryState } from './audio-library';
import { getQueueSpeechCue } from './queue-speech-plan';
import { buildQueueSteps } from './queue-steps';
import type { StudioState } from './model';
import { getTimelineScene, type TimelineSegment } from './timeline';
import { getSceneAudioContext } from './timeline-audio';
import type { VoiceLanguage } from './voice-profiles';

type Voices = Partial<Record<VoiceLanguage, unknown>>;
export type CheckSource = { kind: 'recording' | 'system' } | { kind: 'clone'; voices: Voices; onlyLanguage?: VoiceLanguage } |
  { kind: 'queue'; library: AudioLibraryState; voices: Voices; pages?: boolean };
export type TimelineIssue = { code: string; title: string; indices: number[] };

/** A read-only check against the same route, phases and audible AI phrases used by export. */
export function checkTimeline(state: StudioState, segments: readonly TimelineSegment[], source: CheckSource,
  storedClips: ReadonlySet<string> = new Set()): TimelineIssue[] {
  const issues = new Map<string, TimelineIssue>();
  const add = (code: string, title: string, index: number) => {
    const key = code + '/' + title;
    const issue = issues.get(key) ?? { code, title, indices: [] };
    if (issue.indices.at(-1) !== index) issue.indices.push(index);
    issues.set(key, issue);
  };
  for (const index of getRouteMismatches(state, segments)) add('route', '站名不在本次运营线路的停靠表中', index);
  const base: StudioState = { ...state, aiSpeechText: undefined };
  const checkVoice = (language: VoiceLanguage, index: number) => {
    if (source.kind !== 'clone' && source.kind !== 'queue') return;
    if (source.kind === 'queue' && source.pages) {
      add('local-ai', '这些分镜需要 AI 补读，网页版只能播放已保存的音频', index);
    } else if (!source.voices[language]) {
      add('voice-' + language, '没有选择' + (language === 'zh-CN' ? '中文' : '英文') + '参考音色，该语种的 AI 文案可能缺失', index);
    }
  };
  for (const [index, segment] of segments.entries()) {
    if (!segment.stationEn.trim()) add('english', '没有填写英文站名，请确认屏幕和播报用词', index);
    const scene = getTimelineScene(base, segment);
    if (!scene.serviceHold && scene.transferMode === 'custom' && !getTransferLines(scene).length) {
      add('transfer-lines', '已启用手动换乘，但没有有效的换乘线路', index);
    }
    if (!scene.sound || scene.volume <= 0) continue;
    if (source.kind === 'clone') {
      const texts = getAiSpeechTexts(scene);
      for (const language of ['zh-CN','en-US'] as const) {
        if (source.onlyLanguage && source.onlyLanguage !== language) continue;
        if (texts[language]) checkVoice(language, index);
      }
    } else if (source.kind === 'queue') {
      const context = getSceneAudioContext(scene);
      const { steps } = buildQueueSteps(source.library, context);
      for (const step of steps) {
        if (step.type === 'ai') {
          const {speech} = step;
          if (speech.text && !step.take?.blob.size && !(speech.clipId && !speech.clipPrefix && storedClips.has(speech.clipId))) {
            checkVoice(speech.language, index);
          }
          continue;
        }
        const {item, asset} = step;
        if (step.type !== 'recording' || !asset?.blob.size || item.volume <= 0 || item.station?.trim()) continue;
        if ((item.announcementRole ?? getQueueSpeechCue(item, asset)?.role) === 'transfer-complete')
          add('unbound-transfer', '整句换乘录音「' + asset.name + '」没有限制适用站点', index);
      }
    }
  }
  return [...issues.values()];
}

