// 将老老八的分段报站编排为静止与滚动交替的单行 LED 时间轴。
import {
  buildExitTransferAnnouncement, getInStationTransferLines, hasMaglevTransfer, shouldShowTerminal,
} from './data';
import type { LegacyLedStageKind, StudioState } from './model';

export interface LegacyLedStage {
  kind: LegacyLedStageKind;
  text: string;
}

interface TimedStage extends LegacyLedStage {
  start: number;
  end: number;
  width: number;
  scroll: boolean;
  entry: number;
}

function withStationSuffix(name: string): string {
  return name.trim().endsWith('站') ? name.trim() : name.trim() + '站';
}

function isOriginalFleet(presetId: string): boolean {
  return presetId === '01A01' || presetId === '01A02';
}

export function getLegacyLedGaps(state: Pick<StudioState, 'presetId' | 'legacyTerminalGap' | 'legacyNextGap'>) {
  return {
    terminal: state.legacyTerminalGap ?? 0,
    next: state.legacyNextGap ?? (isOriginalFleet(state.presetId) ? 2 : 0),
  };
}

export function buildLegacyLedSequence(
  state: StudioState,
  message: {chinese: string; english: string},
  scope: 'gangway' | 'backToBack',
): LegacyLedStage[] {
  const language = scope === 'gangway' ? state.gangwayLanguage ?? 'both' : 'both';
  const stages: LegacyLedStage[] = [];
  if (language !== 'en') {
    const station = state.nextStation || '自定义车站';
    if (state.phase === 'arriving') {
      if (message.chinese.trim()) stages.push({kind: 'arrival', text: message.chinese});
    } else {
      const oldFleet = isOriginalFleet(state.presetId);
      const gaps = getLegacyLedGaps(state);
      const terminal = state.terminal || state.direction;
      if (terminal.trim() && shouldShowTerminal(state)) {
        const prefix = oldFleet ? '本次列车开往' : '本次列车终点站';
        const name = oldFleet ? withStationSuffix(terminal) : terminal;
        stages.push({kind: 'terminal', text: prefix + ' '.repeat(gaps.terminal) + name});
      }
      const prefix = oldFleet ? '前方站' : '下一站：';
      const name = oldFleet ? withStationSuffix(station) : station;
      stages.push({kind: 'next', text: prefix + ' '.repeat(gaps.next) + name});
      const transfers = getInStationTransferLines(state);
      if (transfers.length) stages.push({kind: 'transfer', text: `可换乘 ${transfers.map(line => `${line}号线`).join('，')}`});
      if (hasMaglevTransfer(state)) stages.push({kind: 'maglev', text: '可转乘磁浮线'});
      const exitNotice = buildExitTransferAnnouncement(state).chinese;
      if (exitNotice) stages.push({kind: 'exit', text: exitNotice});
    }
  }
  // An explicit English-only selection takes priority over the bilingual sequence's last stage.
  if ((language === 'en' || language !== 'zh' && state.legacyEnglish !== false) && message.english.trim()) {
    stages.push({kind: 'english', text: message.english});
  }
  return stages;
}

export function layoutLegacyLedSequence(
  stages: readonly LegacyLedStage[],
  measureWidth: (stage: LegacyLedStage) => number,
  viewport: number,
  speed: number,
  initialEntry: number,
  stagePause: number,
  stageSeconds?: StudioState['legacyStageSeconds'],
) {
  let nextStart = 0;
  const timeline: TimedStage[] = [];
  for (const stage of stages) {
    const width = measureWidth(stage);
    if (width <= 0) continue;
    const scroll = speed > 0 && (stage.kind === 'english' || width > viewport);
    const configured = stageSeconds?.[stage.kind];
    // Only a moving opening stage uses the initial position. Later stages enter in full.
    const entry = timeline.length ? viewport : initialEntry;
    const fallback = scroll ? (entry + width) / speed : 2.5;
    // 导入的老项目可能带 0/负数/NaN，需过滤以免 0/0 产生 NaN 坐标。
    const duration = Number.isFinite(configured) && configured! > 0 ? configured! : fallback;
    timeline.push({...stage, start: nextStart, end: nextStart + duration, width, scroll, entry});
    nextStart += duration + stagePause;
  }
  return {timeline, duration: timeline.at(-1)?.end ?? 0, repeat: timeline.length ? nextStart : 0};
}

export function getLegacyLedPlacement(
  layout: ReturnType<typeof layoutLegacyLedSequence>,
  time: number,
  viewport: number,
  singlePass = false,
) {
  if (!layout.repeat) return undefined;
  const elapsed = singlePass ? time : time % layout.repeat;
  const active = layout.timeline.find(stage => elapsed >= stage.start && elapsed < stage.end);
  if (!active || !(active.end > active.start)) return undefined;
  const progress = (elapsed - active.start) / (active.end - active.start);
  const x = active.scroll ? active.entry - progress * (active.entry + active.width) : (viewport - active.width) / 2;
  return {text: active.text, english: active.kind === 'english', x};
}
