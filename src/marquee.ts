// 计算滚动文字的段间距离、循环周期和每一帧的可见位置。
import type { ScrollStart, StudioState } from './model';

export function getMarqueePause(state: Pick<StudioState, 'marqueePauseEnabled' | 'marqueePauseSeconds'>) {
  const enabled = state.marqueePauseEnabled ?? Boolean(state.marqueePauseSeconds);
  const seconds = state.marqueePauseSeconds;
  // 0 秒是合法的“无停顿”，不能用 || 1 覆盖；仅缺失/非法值回退到 1 秒。
  return { enabled, seconds: Number.isFinite(seconds) ? Math.max(0, seconds!) : 1 };
}

export interface MarqueeLayout {
  viewportWidth: number;
  gap: number;
  period: number;
  segments: { index: number; start: number; width: number }[];
}

/** pauseDistance 是暂停时长乘以屏幕速度，在段尾出屏后留出这一段空白。 */
export function layoutMarquee(
  widths: readonly number[],
  viewportWidth: number,
  requestedGap = 0,
  spacing: 'screen' | 'inline' = 'screen',
  pauseDistance = 0,
): MarqueeLayout {
  const viewport = Number.isFinite(viewportWidth) ? Math.max(0, viewportWidth) : 0;
  const pause = Number.isFinite(pauseDistance) ? Math.max(0, pauseDistance) : 0;
  const requested = Number.isFinite(requestedGap) ? Math.max(0, requestedGap) : 0;
  const gap = spacing === 'screen'
    ? Math.max(viewport, requested) + pause
    : requested + (pause > 0 ? viewport + pause : 0);
  let period = 0;
  const segments: MarqueeLayout['segments'] = [];
  widths.forEach((width, index) => {
    if (!Number.isFinite(width) || width <= 0) return;
    segments.push({ index, start: period, width });
    period += width + gap;
  });
  return { viewportWidth: viewport, gap, period, segments };
}

/** 以实际可滚动区域为准，避免箭头、边框和屏宽影响首字的相对位置。 */
export function marqueeEntry(viewport: number, mode?: ScrollStart, percent = 0): number {
  if (mode === 'blank') return viewport;
  return Number.isFinite(percent) ? viewport * (Math.max(0, Math.min(100, percent)) / 100) : 0;
}

/** 一次播放截止到最后一段出屏，不计循环前的尾部留白。 */
export function marqueeDuration(layout: MarqueeLayout, speed: number, startMode?: ScrollStart, startPercent?: number): number {
  if (!layout.viewportWidth || !Number.isFinite(speed) || speed <= 0) return 0;
  const last = layout.segments.at(-1);
  return last ? (last.start + last.width + marqueeEntry(layout.viewportWidth, startMode, startPercent)) / speed : 0;
}

// Keep the shared displacement separate from the language-specific offset. Reconstructing
// it from x minus start can round the two rows to different lamps at a half-column.
type Placement = MarqueeLayout['segments'][number] & { travel: number; x: number };

/** Visible segments in one pass, or in copies of the naturally repeating cycle. */
export function marqueePlacements(
  layout: MarqueeLayout, time: number, speed: number, startMode?: ScrollStart, singlePass = false, startPercent?: number,
): Placement[] {
  if (!layout.period || !layout.viewportWidth) return [];
  const seconds = Number.isFinite(time) ? Math.max(0, time) : 0;
  const pixelsPerSecond = Number.isFinite(speed) ? Math.max(0, speed) : 0;
  let period = layout.period;
  const entry = marqueeEntry(layout.viewportWidth, startMode, startPercent);
  if (!singlePass && entry === layout.viewportWidth) {
    const last = layout.segments.at(-1);
    if (!last) return [];
    // A short inline gap still has to clear the viewport before a blank restart.
    period = Math.max(period, last.start + last.width + layout.viewportWidth);
  }
  // Keep the first entry negative until the leading edge reaches the left side.
  // Otherwise a preceding copy of a short ticker can appear to its left at t=0.
  const distance = seconds * pixelsPerSecond - entry;
  const offset = singlePass || distance < 0 ? distance : distance % period;
  const visible: Placement[] = [];
  for (const segment of layout.segments) {
    const start = segment.start - offset;
    const firstCycle = Math.max(0, Math.floor((-start - segment.width) / period) + 1);
    const lastCycle = Math.min(singlePass ? 0 : Infinity, Math.ceil((layout.viewportWidth - start) / period) - 1);
    for (let cycle = firstCycle; cycle <= lastCycle; cycle++) {
      const travel = offset - cycle * period;
      visible.push({ ...segment, travel, x: segment.start - travel });
    }
  }
  return visible;
}

export interface MarqueeFrame {
  singlePass?: boolean;
  measureMarquee?: (seconds: number) => void;
}

export function visibleMarqueeSegments(
  layout: MarqueeLayout, time: number, speed: number,
  { scrollStart, scrollStartPercent }: Pick<StudioState, 'scrollStart' | 'scrollStartPercent'>, options?: MarqueeFrame,
) {
  if (options?.measureMarquee) {
    options.measureMarquee(marqueeDuration(layout, speed, scrollStart, scrollStartPercent));
    return [];
  }
  return marqueePlacements(layout, time, speed, scrollStart, options?.singlePass, scrollStartPercent);
}
