// 测试滚动文字的段间空白、重复周期和自定义暂停。
import { describe, expect, it } from 'vitest';
import { layoutMarquee, marqueeDuration, marqueePlacements } from '../src/marquee';

describe('measured multilingual marquee', () => {
  it('can place English immediately behind Chinese without a screen-sized blank',()=>{
    const layout=layoutMarquee([600,900],1000,24,'inline');
    expect(layout.segments[1].start).toBe(624);
    const visible=marqueePlacements(layout,0,100);
    expect(visible.map(s=>s.index)).toEqual([0,1]);
    expect(layout.gap).toBe(24);
  });
  it('uses actual text widths and at least a whole viewport of empty pixels between languages', () => {
    const layout = layoutMarquee([1274.5, 1688.25], 1120, 20);
    expect(layout.segments.map(segment => segment.start)).toEqual([0, 2394.5]);
    expect(layout.gap).toBe(1120);
    expect(layout.period).toBe(1274.5 + 1688.25 + 2240);
    for (let time = 0; time < layout.period / 90; time += .13) {
      const visible = marqueePlacements(layout, time, 90);
      expect(new Set(visible.map(segment => segment.index)).size).toBeLessThanOrEqual(1);
    }
  });

  it('lets English enter only after the last Chinese pixel leaves', () => {
    const layout = layoutMarquee([600, 900], 1000);
    const lastChinese = marqueePlacements(layout, (600 - .1) / 100, 100);
    expect(lastChinese.map(segment => segment.index)).toEqual([0]);
    const cleared = marqueePlacements(layout, 6, 100);
    expect(cleared).toEqual([]);
    const firstEnglish = marqueePlacements(layout, 6.001, 100);
    expect(firstEnglish.map(segment => segment.index)).toEqual([1]);
    expect(firstEnglish[0].x).toBeCloseTo(999.9);
  });

  it('repeats by its measured natural period and moves continuously across the period boundary', () => {
    const layout = layoutMarquee([1450.3, 2068.7], 1200, 1300);
    const speed = 86;
    const seconds = layout.period / speed;
    const first = marqueePlacements(layout, 13.1, speed);
    const repeated = marqueePlacements(layout, 13.1 + seconds, speed);
    expect(first.map(segment => segment.index)).toEqual(repeated.map(segment => segment.index));
    first.forEach((segment, index) => expect(segment.x).toBeCloseTo(repeated[index].x));
    const before = marqueePlacements(layout, seconds - .001, speed);
    const after = marqueePlacements(layout, seconds + .001, speed);
    expect(before[0].index).toBe(0);
    expect(after[0].index).toBe(0);
    expect(before[0].x - after[0].x).toBeCloseTo(speed * .002);
  });

  it('keeps the same viewport-sized separation before repeating a custom single message', () => {
    const layout = layoutMarquee([170], 1000, 0);
    expect(layout.period).toBe(1170);
    expect(marqueePlacements(layout, 1.7, 100)).toEqual([]);
    expect(marqueePlacements(layout, 1.701, 100)[0].x).toBeCloseTo(999.9);
  });

  it('handles a stopped or invalid clock without invalid coordinates', () => {
    const layout = layoutMarquee([300], 600);
    const first = [{ index: 0, x: 0, width: 300, start: 0, travel: 0 }];
    expect(marqueePlacements(layout, 50, 0)).toEqual(first);
    expect(marqueePlacements(layout, Number.NaN, 80)).toEqual(first);
    expect(marqueePlacements(layoutMarquee([], 600), 10, 90)).toEqual([]);
  });

  it('enters immediately from the right at every blank restart, even with a short inline gap', () => {
    const layout = layoutMarquee([250], 600, 80, 'inline');
    const speed = 100;
    const cycle = 8.5;
    for (const start of [0, cycle, cycle * 3]) {
      expect(marqueePlacements(layout, start, speed, 'blank')).toEqual([]);
      const first = marqueePlacements(layout, start + .1, speed, 'blank');
      expect(first).toHaveLength(1);
      expect(first[0].x).toBeCloseTo(590);
      const later = marqueePlacements(layout, start + 1.1, speed, 'blank');
      expect(later[0].x).toBeCloseTo(490);
    }
  });

  it('preserves the user spacing across chained messages in blank mode', () => {
    const layout = layoutMarquee([250, 400], 600, 630);
    expect(marqueePlacements(layout, 8.4, 100, 'blank').map(segment => segment.index)).toEqual([0]);
    expect(marqueePlacements(layout, 8.6, 100, 'blank').map(segment => segment.index)).toEqual([]);
    expect(marqueePlacements(layout, 9, 100, 'blank').map(segment => segment.index)).toEqual([1]);
    expect(marqueePlacements(layout, 20, 0, 'blank')).toEqual([]);
  });

  it.each(['screen', 'inline'] as const)('holds one clear second after each segment in %s mode', spacing => {
    const layout = layoutMarquee([250, 400], 600, 0, spacing, 100);
    const visible = (time: number) => marqueePlacements(layout, time, 100).map(segment => segment.index);
    expect(visible(2.49)).toEqual([0]);
    expect(visible(2.5)).toEqual([]);
    expect(visible(3.49)).toEqual([]);
    expect(visible(3.51)).toEqual([1]);
    expect(visible(13.49)).toEqual([1]);
    expect(visible(13.5)).toEqual([]);
    expect(visible(14.49)).toEqual([]);
    expect(visible(14.51)).toEqual([0]);
  });

  it('preserves additional character spacing before starting the paused segments', () => {
    const inline = layoutMarquee([250, 400], 600, 30, 'inline', 100);
    const screen = layoutMarquee([250, 400], 600, 630, 'screen', 100);
    expect(inline).toEqual(screen);
    expect(marqueePlacements(inline, 3.79, 100)).toEqual([]);
    expect(marqueePlacements(inline, 3.81, 100)[0].index).toBe(1);
  });

  it('keeps only the requested end-of-segment pause on restart', () => {
    const layout = layoutMarquee([250], 600, 0, 'inline', 100);
    const visible = (time: number) => marqueePlacements(layout, time, 100, 'blank');
    expect(visible(0)).toEqual([]);
    expect(visible(.01)[0].x).toBeCloseTo(599);
    expect(visible(8.49)).not.toEqual([]);
    expect(visible(8.5)).toEqual([]);
    expect(visible(9.49)).toEqual([]);
    expect(visible(9.51)[0].x).toBeCloseTo(599);
  });

  it('keeps the existing inline cadence with a disabled or invalid pause', () => {
    const inline = layoutMarquee([250, 400], 600, 30, 'inline');
    for (const pauseDistance of [0, -100, NaN, Infinity])
      expect(layoutMarquee([250, 400], 600, 30, 'inline', pauseDistance)).toEqual(inline);
  });

  it('exports one pass including the pauses between languages, without the trailing pause', () => {
    const layout = layoutMarquee([250, 400], 600, 0, 'screen', 100);
    expect(marqueeDuration(layout, 100)).toBe(13.5);
    expect(marqueePlacements(layout, 3, 100, 'text', true)).toEqual([]);
    expect(marqueePlacements(layout, 13.49, 100, 'text', true)[0]?.index).toBe(1);
    expect(marqueePlacements(layout, 13.5, 100, 'text', true)).toEqual([]);
    expect(marqueePlacements(layout, 15, 100, 'text', true)).toEqual([]);
    expect(marqueePlacements(layout, 15, 100)[0]?.index).toBe(0);
  });

  it('starts and completes one blank-entry pass without borrowing segments from other cycles', () => {
    const layout = layoutMarquee([250, 400], 600, 30, 'inline');
    const end = marqueeDuration(layout, 100, 'blank');
    expect(end).toBe(12.8);
    expect(marqueePlacements(layout, 0, 100, 'blank', true)).toEqual([]);
    expect(marqueePlacements(layout, .01, 100, 'blank', true)[0]?.x).toBeCloseTo(599);
    expect(marqueePlacements(layout, end + .01, 100, 'blank', true)).toEqual([]);
    expect(marqueeDuration(layout, 0, 'blank')).toBe(0);
    expect(marqueeDuration(layoutMarquee([], 600), 100, 'blank')).toBe(0);
  });

  it('positions the first glyph by viewport percentage without an earlier copy or a duration mismatch', () => {
    const layout = layoutMarquee([250], 600, 30, 'inline');
    const position = (time: number) => marqueePlacements(layout, time, 100, 'text', false, 75);
    expect(position(0).map(part => part.x)).toEqual([450]);
    expect(position(1).map(part => part.x)).toEqual([350]);
    expect(position(1.6).map(part => part.x)).toEqual([290, 570]);
    expect(marqueeDuration(layout, 100, 'text', 75)).toBe(7);
    expect(marqueePlacements(layout, 7, 100, 'text', true, 75)).toEqual([]);
    expect(marqueeDuration(layout, 100, 'blank', 75)).toBe(8.5);
    expect(marqueePlacements(layout, 0, 100, 'text', false, 100)).toEqual([]);
  });
});
