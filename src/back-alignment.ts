// 让上下两行等速滚动、共用循环周期，并保留英文起点的水平偏移。
import { layoutMarquee, type MarqueeLayout } from './marquee';

export function alignedBackMarquees(
  widths: readonly [number, number],
  viewportWidth: number,
  gaps: readonly [number, number],
  englishOffset = 0,
  pauseDistance = 0,
): [MarqueeLayout, MarqueeLayout] {
  const zh = layoutMarquee([widths[0]], viewportWidth, gaps[0], 'screen', pauseDistance);
  const en = layoutMarquee([widths[1]], viewportWidth, gaps[1], 'screen', pauseDistance);
  if (!zh.period || !en.period) return [zh, en];
  const offset = Number.isFinite(englishOffset) ? Math.max(0, englishOffset) : 0;
  const period = Math.max(zh.period, en.period + offset);
  return [
    { ...zh, period, gap: period - zh.segments[0].width },
    {
      ...en,
      period,
      gap: period - en.segments[0].width - offset,
      segments: [{ ...en.segments[0], start: offset }],
    },
  ];
}
