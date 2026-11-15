import { describe, expect, it } from 'vitest';
import { layoutMarquee, marqueePlacements } from '../src/marquee';

describe('measured multilingual marquee', () => {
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
    expect(marqueePlacements(layout, 50, 0)).toEqual([{ index: 0, x: 0, width: 300 }]);
    expect(marqueePlacements(layout, Number.NaN, 80)).toEqual([{ index: 0, x: 0, width: 300 }]);
    expect(marqueePlacements(layoutMarquee([], 600), 10, 90)).toEqual([]);
  });
});
