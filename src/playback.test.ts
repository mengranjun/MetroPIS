/** 验证循环播放不重置动画时钟以及非循环按时停止。 */
import { expect, test } from 'vitest';
import { advancePlayback, playbackPosition, createPreviewClock } from './playback';

test('looping preview continues its animation clock past the export duration', () => {
  expect(advancePlayback(2.98, .04, 3, true)).toEqual({elapsed:3.02,finished:false});
  expect(playbackPosition(3.02,3,true)).toBeCloseTo(.02);
});
test('multiple loops preserve fractional elapsed time instead of restarting content', () => {
  expect(advancePlayback(119.99,.02,3,true).elapsed).toBeCloseTo(120.01);
});
test('explicit non-loop mode stops exactly at its selected duration', () => {
  expect(advancePlayback(2.98,.04,3,false)).toEqual({elapsed:3,finished:true});
  expect(playbackPosition(30,3,false)).toBe(3);
});

test.each([30, 60, 90, 120, 144, 165])('draws at up to 60 fps without drifting at %i Hz', rate => {
  const shouldDraw = createPreviewClock();
  const times = Array.from({length: rate * 10}, (_, i) => 123.4 + Math.round(i * 10000 / rate) / 10);
  const draws = times.filter(now => shouldDraw(now));
  expect(draws.length).toBe(Math.min(rate, 60) * 10);
  expect(shouldDraw(18000)).toBe(true);
  expect(shouldDraw(18001)).toBe(false);
});
