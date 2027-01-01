// 以灯列为字形单位。只有滚动距离和时长使用画布像素和秒。
import { alignedBackMarquees } from './back-alignment';
import { isTerminalArrival } from './data';
import { sevenRowEnglish } from './led-font';
import { buildLegacyLedSequence, getLegacyLedPlacement, layoutLegacyLedSequence } from './led-sequence';
import { thinLedText } from './led-thin';
import { getMarqueePause, layoutMarquee, marqueeEntry, visibleMarqueeSegments, type MarqueeFrame, type MarqueeLayout } from './marquee';
import type { StudioState } from './model';

type Ctx = CanvasRenderingContext2D;
const LED_ENGLISH_FONT = 'Consolas, "Lucida Console", monospace';
const LED_SERIF_ENGLISH_FONT = '"Courier New", "Liberation Mono", monospace';

interface TextWindow {
  scope: 'gangway' | 'backToBack';
  start: number;
  columns: number;
  center: number;
  rows: number;
  pitch: number;
  dual: boolean;
  measured09: boolean;
  anchorTerminal: boolean;
  thinChinese?: '09A02' | '10A02-back';
  serifEnglish: boolean;
  typeface: string;
}

interface TextRow {
  top: number;
  height: number;
  size: number;
  english: boolean;
  fixed: boolean;
  single?: boolean;
}

// Measure once per row. The exact font/bitmap used to time the segment also draws it.
interface TextRun {
  width: number;
  space: number;
  anchor?: number;
  draw: (column: number) => void;
}

function fitLedRowFont(
  ctx: Ctx, text: string, face: string, size: number, maxHeight: number, weight = 400,
): TextMetrics {
  ctx.font = `${weight} ${size}px ${face}`;
  let metrics = ctx.measureText(text);
  let height = metrics.actualBoundingBoxAscent + metrics.actualBoundingBoxDescent;
  while (height > maxHeight && size > 1) {
    size = Math.max(1, Math.min(size - .5, size * maxHeight / height));
    ctx.font = `${weight} ${size}px ${face}`;
    metrics = ctx.measureText(text);
    height = metrics.actualBoundingBoxAscent + metrics.actualBoundingBoxDescent;
  }
  return metrics;
}

function terminalCenter(text: string, name: string, width: (part: string) => number, gap = 0) {
  const label = text.indexOf('终点站');
  const index = label < 0 || !name ? -1 : text.indexOf(name, label + 3);
  return index < 0 ? 0 : width(text.slice(0, index)) + gap + width(name) / 2;
}

function measureRun(ctx: Ctx, text: string, state: StudioState, view: TextWindow, row: TextRow): TextRun {
  const { start, columns } = view;
  const { top, height, english, fixed, single } = row;
  const size = row.size * state.fontScale;
  const terminal = view.anchorTerminal && !single && !english && !fixed ? state.terminal || state.direction : '';
  if (!english && view.thinChinese) {
    // A 16-row single-line display uses the same full 16×16 cell as the upper row of 09A02.
    const reference = view.thinChinese === '09A02';
    const cell = single && height === 16 ? 16 : row.size;
    const scaled = Math.max(12, Math.round(cell * state.fontScale));
    const inkHeight = reference ? Math.min(cell, scaled) : height - 2;
    const widthReferenceHeight = reference
      ? Math.min(height + 2, scaled)
      : Math.min(height - 2, Math.max(10, Math.round(size * .8)));
    const options = { widthReferenceHeight, style: view.thinChinese, maxWidth: fixed ? columns : undefined };
    const bitmap = thinLedText(text, inkHeight, options);
    return {
      width: bitmap.width, space: bitmap.space,
      anchor: terminal ? terminalCenter(text, terminal,
        part => thinLedText(part, inkHeight, options).width, bitmap.gap) : 0,
      draw: x => bitmap.draw(ctx, x, top + (height - inkHeight) / 2, start, start + columns),
    };
  }
  const bitmap = !single && view.measured09 && english ? sevenRowEnglish(text) : undefined;
  if (bitmap) {
    const inkRows = Math.min(7, Math.max(5, Math.round(7 * state.fontScale)));
    const width = Math.min(fixed ? columns : Infinity, bitmap.width * state.fontScale);
    return {
      width, space: 7 * state.fontScale,
      draw: x => bitmap.draw(ctx, x, top + (height - inkRows) / 2, width / bitmap.width, inkRows / 7),
    };
  }

  const face = english ? LED_ENGLISH_FONT : view.typeface;
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  let metrics: TextMetrics;
  if (single && view.serifEnglish) {
    metrics = fitLedRowFont(ctx, text, english ? LED_SERIF_ENGLISH_FONT : face,
      (english ? 19 : 16) * state.fontScale, height - 2, english ? 700 : 400);
  } else if (single) {
    ctx.font = `400 ${size}px ${face}`;
    metrics = ctx.measureText(text);
  } else if (view.measured09) {
    ctx.font = `400 ${size}px ${face}`;
    const raw = ctx.measureText(text);
    const target = fixed ? Math.min(size, height) : size;
    ctx.font = `400 ${size * target / (raw.actualBoundingBoxAscent + raw.actualBoundingBoxDescent || size)}px ${face}`;
    metrics = ctx.measureText(text);
  } else {
    metrics = fitLedRowFont(ctx, text, face, size, height - 4);
  }

  const font = ctx.font;
  const ascent = metrics.actualBoundingBoxAscent, descent = metrics.actualBoundingBoxDescent;
  // Keep the selected advance even when a large glyph would exceed the physical height.
  const scaleY = Math.min(1, height / (ascent + descent || height));
  const baseline = (top + height / 2) / scaleY + (ascent - descent) / 2;
  return {
    width: fixed ? Math.min(columns, metrics.width) : metrics.width,
    space: ctx.measureText(' ').width,
    anchor: terminal ? terminalCenter(text, terminal, part => ctx.measureText(part).width) : 0,
    draw(x) {
      ctx.font = font;
      ctx.scale(1, scaleY);
      if (fixed) ctx.fillText(text, x, baseline, columns);
      else ctx.fillText(text, x, baseline);
    },
  };
}

export function drawLedText(
  ctx: Ctx, state: StudioState, time: number, view: TextWindow,
  message: { chinese: string; english: string }, frame?: MarqueeFrame,
) {
  const { start, columns, rows, pitch, scope } = view;
  const width = columns * pitch;
  const back = scope === 'backToBack';
  const manual = Boolean(state.customMessage.trim() || back && (state.backToBackMessageZh || state.backToBackMessageEn));
  const language = back || state.serviceHold || manual ? 'both' : state.gangwayLanguage;
  const chinese = language === 'en' ? '' : message.chinese;
  const english = language === 'zh' ? '' : message.english;
  const speed = back ? state.backToBackSpeed ?? state.speed : state.speed;
  const pause = getMarqueePause(state);
  const pauseSeconds = pause.enabled ? pause.seconds : 0;
  const pauseDistance = speed * pauseSeconds;

  function paint(run: TextRun, row: TextRow, column: number) {
    if (frame?.measureMarquee) return;
    ctx.save();
    ctx.beginPath();
    ctx.rect(start, row.top, columns, row.height);
    ctx.clip();
    ctx.fillStyle = '#fff';
    run.draw(start + column);
    ctx.restore();
  }

  // Round exact half-steps in the direction of travel, tolerating frame-time arithmetic.
  const cells = (pixels: number) => Math.round(pixels / pitch + 1e-8);
  function movingText(layout: MarqueeLayout) {
    return visibleMarqueeSegments(layout, time, speed, state, frame).map(segment => ({
      index: segment.index, column: cells(segment.start) - cells(segment.travel),
    }));
  }

  const singleRow = (english: boolean): TextRow => ({
    english, single: true, fixed: false, top: 0, height: rows, size: rows === 16 ? 15 : Math.min(rows - 2, 30),
  });
  if (state.legacyAnnouncement && !state.serviceHold && !manual) {
    const stages = buildLegacyLedSequence(state, { chinese, english }, scope);
    const runs = new Map<string, TextRun>();
    const timeline = layoutLegacyLedSequence(stages, stage => {
      const run = measureRun(ctx, stage.text, state, view, singleRow(stage.kind === 'english'));
      runs.set(`${stage.kind === 'english'}:${stage.text}`, run);
      return run.width * pitch;
    }, width, speed, marqueeEntry(width, state.scrollStart, state.scrollStartPercent), pauseSeconds, state.legacyStageSeconds);
    if (frame?.measureMarquee) frame.measureMarquee(timeline.duration);
    else {
      const active = getLegacyLedPlacement(timeline, time, width, frame?.singlePass);
      if (active) paint(runs.get(`${active.english}:${active.text}`)!, singleRow(active.english), -cells(-active.x));
    }
    return;
  }

  if (!view.dual) {
    const runs = [chinese, english].flatMap((text, i) => {
      if (!text) return [];
      const row = singleRow(i === 1);
      return [{ row, run: measureRun(ctx, text, state, view, row) }];
    });
    if (!runs.length) return;
    const follow = state.singleLineSequence === 'follow';
    const gap = (follow ? 0 : width) + state.gap * runs.at(-1)!.run.space * pitch;
    const layout = layoutMarquee(runs.map(item => item.run.width * pitch), width, gap, follow ? 'inline' : 'screen', pauseDistance);
    for (const { index, column } of movingText(layout)) paint(runs[index].run, runs[index].row, column);
    return;
  }

  const fixedBoth = !state.serviceHold && state.displayMode === 'bilingual-static';
  const dwell = view.measured09 && state.phase === 'arriving' && (!isTerminalArrival(state) || manual);
  const fixedZh = !state.serviceHold && (fixedBoth || state.displayMode === 'zh-static-en-scroll' ||
    state.displayMode !== 'bilingual-scroll' && dwell);
  const zh: TextRow = { top: 0, height: view.measured09 ? 16 : 23, size: view.measured09 ? 16 : 21, english: false, fixed: fixedZh };
  const en: TextRow = { top: view.measured09 ? 17 : 23, height: view.measured09 ? 7 : 17, size: view.measured09 ? 7 : 15, english: true, fixed: fixedBoth };
  const upper = chinese && measureRun(ctx, chinese, state, view, zh);
  const lower = english && measureRun(ctx, english, state, view, en);
  const gap = (run: TextRun) => width + state.gap * run.space * pitch;
  const aligned = upper && lower && !fixedZh ? alignedBackMarquees(
    [upper.width * pitch, lower.width * pitch], width, [gap(upper), gap(lower)], (upper.anchor ?? 0) * pitch, pauseDistance,
  ) : undefined;
  function drawRow(row: TextRow, run: TextRun, layout?: MarqueeLayout) {
    // Keep short labels centered on the cabinet. Shift only to avoid a reserved arrow.
    if (row.fixed) paint(run, row, Math.round(Math.max(0, Math.min(columns - run.width, view.center - run.width / 2))));
    else {
      const scrolling = layout ?? layoutMarquee([run.width * pitch], width, gap(run), 'screen', pauseDistance);
      for (const { column } of movingText(scrolling)) paint(run, row, column);
    }
  }
  if (upper) drawRow(zh, upper, aligned?.[0]);
  if (lower) drawRow(en, lower, aligned?.[1]);
}
