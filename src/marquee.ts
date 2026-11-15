export interface MarqueeLayout {
  viewportWidth: number;
  gap: number;
  period: number;
  segments: { index: number; start: number; width: number }[];
}

/** All measurements are pixels, so a blank interval is independent of font and text length. */
export function layoutMarquee(widths: readonly number[], viewportWidth: number, requestedGap = 0): MarqueeLayout {
  const viewport = Number.isFinite(viewportWidth) ? Math.max(0, viewportWidth) : 0;
  const gap = Math.max(viewport, Number.isFinite(requestedGap) ? requestedGap : 0);
  let period = 0;
  const segments: MarqueeLayout['segments'] = [];
  widths.forEach((width, index) => {
    if (!Number.isFinite(width) || width <= 0) return;
    segments.push({ index, start: period, width });
    period += width + gap;
  });
  return { viewportWidth: viewport, gap, period, segments };
}

/** Visible copies of each segment in the naturally repeating cycle, without a duration reset. */
export function marqueePlacements(layout: MarqueeLayout, time: number, speed: number): { index: number; x: number; width: number }[] {
  if (!layout.period || !layout.viewportWidth) return [];
  const seconds = Number.isFinite(time) ? Math.max(0, time) : 0;
  const pixelsPerSecond = Number.isFinite(speed) ? Math.max(0, speed) : 0;
  const offset = seconds * pixelsPerSecond % layout.period;
  const visible: { index: number; x: number; width: number }[] = [];
  for (const segment of layout.segments) {
    const start = segment.start - offset;
    const firstCycle = Math.floor((-start - segment.width) / layout.period) + 1;
    const lastCycle = Math.ceil((layout.viewportWidth - start) / layout.period) - 1;
    for (let cycle = firstCycle; cycle <= lastCycle; cycle++) {
      visible.push({ index: segment.index, x: start + cycle * layout.period, width: segment.width });
    }
  }
  return visible;
}
