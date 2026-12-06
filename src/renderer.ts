// 使用同一套 Canvas 渲染器绘制四块 PIS 屏和整车画面，供预览与 MP4 导出调用。
import { buildMessageParts, displayState, getBackToBackStyle, getDisplayPreset, getLine, getPreset, getTerminalEnglish, getVisibleStations, getRouteStations, getPhysicalRouteStations, getRingDirection, shouldShowTerminal, isLegacyLine6, isTerminalArrival } from './data';
import { SERVICE_HOLD_MESSAGE } from './data';
import { drawLcdText, lcdTextFits } from './lcd-text';
import { DISPLAY_PROFILES } from './display-profiles';
import { getMarqueePause, layoutMarquee, marqueeDuration, marqueePlacements } from './marquee';
import { alignedBackMarquees } from './back-alignment';
import type { MarqueeLayout } from './marquee';
import { sevenRowEnglish } from './led-font';
import { LED_INK_THRESHOLD, thinLedSpaceWidth, thinLedText } from './led-thin';
import { buildLegacyLedSequence, getLegacyLedPlacement, layoutLegacyLedSequence } from './led-sequence';
import { getService16Name } from './service16';
import { ARROW_DIMENSION_LIMITS, HOLD_TEXT_STYLE, LED_WIDTHS } from './model';
import type { ArrowDimension, LedProfile, ScreenScope, ScrollStart, Station, StudioState } from './model';

type Ctx = CanvasRenderingContext2D;
const FONT = '"Microsoft YaHei", "PingFang SC", "Noto Sans CJK SC", Arial, sans-serif';
const HEITI_FONT = 'SimHei, "黑体", "Microsoft YaHei", "PingFang SC", "Noto Sans CJK SC", sans-serif';
const SERIF_FONT = 'SimSun, "宋体", "Times New Roman", serif';
const LED_ENGLISH_FONT = 'Consolas, "Lucida Console", monospace';
const LED_SERIF_ENGLISH_FONT = '"Courier New", "Liberation Mono", monospace';
const MODERN_SINGLE_LED = '#ff5145';
const RED_DUAL_LED = '#ff4b48';
export interface RenderMedia {
  video?: CanvasImageSource;
  singlePass?: boolean;
}

interface FrameOptions extends RenderMedia {
  measureMarquee?: (seconds: number) => void;
}

function visibleMarqueeSegments(
  layout: MarqueeLayout, time: number, speed: number, startMode?: ScrollStart, options?: FrameOptions,
) {
  if (options?.measureMarquee) {
    options.measureMarquee(marqueeDuration(layout, speed, startMode));
    return [];
  }
  return marqueePlacements(layout, time, speed, startMode, options?.singlePass);
}
const sizes: Record<ScreenScope, { width: number; height: number }> = {
  overdoor: { width: 1440, height: 260 },
  gangway: { width: LED_WIDTHS.gangway.default, height: 180 },
  tv: { width: 960, height: 540 },
  backToBack: { width: LED_WIDTHS.backToBack.default, height: 360 },
  all: { width: 1920, height: 1080 },
};
// Photo-derived reconstruction, not a claimed exact hardware specification.
// See docs/09a02-matrix-measurement.md for the count and perspective uncertainty.
const MATRIX_09A02 = {
  height: 216, rows: 24,
  active: { x: 48, y: 24, height: 168 },
  chinese: { top: 0, rows: 16 }, english: { top: 17, rows: 7 },
};
// Reference-photo proportions. See docs/10a02-led-measurement.md for the grid estimates.
const MATRIX_10A02_GANGWAY = {
  height: 216,
  active: { left: 224 / 1440, width: .8, top: 80, height: 84 },
  appearance: { rows: 16, columnPitch: 4.5, dotRadius: .48, glow: '#6d2019', serifEnglish: true },
};
const MATRIX_10A02_BACK = {
  active: { left: 240 / 1280, width: .75, top: 112, height: 120 },
  appearance: { rows: 16, dotRadius: .36, unlit: '#42302e', glow: '#ed361b', thinChinese: true },
  textColor: '#ffd474',
};
const THIN_LED_ROW_MARGIN = 1;
let ledMask: HTMLCanvasElement | undefined;

function resetLedMask(canvas: HTMLCanvasElement, width: number, height: number) {
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  const mask = canvas.getContext('2d', { willReadFrequently: true });
  mask?.clearRect(0, 0, width, height);
  return mask;
}

function fitLedRowFont(
  ctx: Ctx, text: string, face: string, requestedSize: number, rowHeight: number, weight = 400, margin = 2,
): TextMetrics {
  const maxInkHeight = rowHeight - margin * 2;
  let fontSize = requestedSize;
  ctx.textBaseline = 'alphabetic';
  ctx.font = `${weight} ${fontSize}px ${face}`;
  let metrics = ctx.measureText(text);
  let inkHeight = metrics.actualBoundingBoxAscent + metrics.actualBoundingBoxDescent;
  while (inkHeight > maxInkHeight && fontSize > 1) {
    fontSize = Math.max(1, Math.min(fontSize - .5, fontSize * maxInkHeight / inkHeight));
    ctx.font = `${weight} ${fontSize}px ${face}`;
    metrics = ctx.measureText(text);
    inkHeight = metrics.actualBoundingBoxAscent + metrics.actualBoundingBoxDescent;
  }
  return metrics;
}

function ledProfile(state: StudioState): LedProfile {
  const preset = getDisplayPreset(state);
  return preset.ledProfile ?? DISPLAY_PROFILES[preset.id]?.ledProfile ?? 'classic';
}

function isDualRow(state: StudioState): boolean {
  return Boolean(state.displayMode && state.displayMode !== 'normal') || ['large-dual', 'modern-dual'].includes(ledProfile(state));
}

function isAmberGlass(state: StudioState): boolean {
  const id = getDisplayPreset(state).id;
  return id === '09A03' || id === '09A04';
}

function arrowIsVisible(state: StudioState, time: number): boolean {
  const mode = state.arrowMode ?? 'auto';
  if (mode === 'off') return false;
  if (mode === 'steady' || mode === 'auto' && isAmberGlass(state)) return true;
  if (mode === 'auto' && state.phase !== 'arriving') return false;
  const on = Number.isFinite(state.arrowOnDuration) && state.arrowOnDuration! > 0 ? state.arrowOnDuration! : 1.5;
  const off = Number.isFinite(state.arrowOffDuration) && state.arrowOffDuration! > 0 ? state.arrowOffDuration! : 1.5;
  const cycle = on + off;
  // Decimal boundaries such as 1.1 + .4 are exact from the editor's perspective.
  const elapsed = time - Math.floor((time + 1e-9) / cycle) * cycle;
  return elapsed + 1e-9 < on;
}

function nativeLedWidth(scope: keyof typeof LED_WIDTHS, value: number | undefined): number {
  const limits = LED_WIDTHS[scope];
  return value === undefined || !Number.isFinite(value)
    ? limits.default
    : Math.min(limits.max, Math.max(limits.min, Math.round(value / 2) * 2));
}

export function getScreenSize(scope: ScreenScope, state?: StudioState): { width: number; height: number } {
  if (scope === 'gangway' && state) {
    const width = nativeLedWidth(scope, state.gangwayWidth);
    if (getDisplayPreset(state).id === '10A02') return { width, height: MATRIX_10A02_GANGWAY.height };
    const height = ledProfile(state) === 'large-dual' ? MATRIX_09A02.height : isDualRow(state) ? 240 : sizes.gangway.height;
    return { width, height };
  }
  if (scope === 'backToBack' && state) return { width: nativeLedWidth(scope, state.backToBackWidth), height: sizes.backToBack.height };
  return { ...sizes[scope] };
}

function round(ctx: Ctx, x: number, y: number, w: number, h: number, radius = 8) {
  const r = Math.min(radius, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function panel(ctx: Ctx, x: number, y: number, w: number, h: number, color: string | CanvasGradient, radius = 8) {
  round(ctx, x, y, w, h, radius);
  ctx.fillStyle = color;
  ctx.fill();
}

function label(ctx: Ctx, value: string, x: number, y: number, size: number, color: string, weight = 400, width?: number, align: CanvasTextAlign = 'left', font = FONT) {
  ctx.font = `${weight} ${size}px ${font}`;
  if (width) {
    const measured = ctx.measureText(value).width;
    if (measured > width) ctx.font = `${weight} ${Math.max(size * 0.5, size * width / measured)}px ${font}`;
  }
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = 'alphabetic';
  if (width) ctx.fillText(value, x, y, width);
  else ctx.fillText(value, x, y);
}

function line(ctx: Ctx, x: number, y: number, x2: number, y2: number, color: string, width = 1) {
  ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x2, y2);
  ctx.lineWidth = width; ctx.strokeStyle = color; ctx.stroke();
}

function circle(ctx: Ctx, x: number, y: number, r: number, fill: string, stroke?: string, width = 1) {
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fillStyle = fill; ctx.fill();
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = width; ctx.stroke(); }
}

function screw(ctx: Ctx, x: number, y: number) {
  circle(ctx, x, y, 5, '#9c9b91', '#faf9ef');
  circle(ctx, x - 0.5, y - 0.5, 3.3, '#c9c8bd');
  line(ctx, x - 2.2, y + 1.8, x + 2.2, y - 1.8, '#777b75', 1.2);
}

function bezel(ctx: Ctx, w: number, h: number, depth = 20) {
  ctx.save();
  ctx.shadowColor = '#00000035'; ctx.shadowBlur = 7; ctx.shadowOffsetY = 5;
  const metal = ctx.createLinearGradient(0, 0, 0, h);
  metal.addColorStop(0, '#efeee5'); metal.addColorStop(0.12, '#d8d8ce');
  metal.addColorStop(0.47, '#edede4'); metal.addColorStop(0.91, '#c4c7be'); metal.addColorStop(1, '#a9aea5');
  round(ctx, 3, 3, w - 6, h - 8, 13); ctx.fillStyle = metal; ctx.fill();
  ctx.shadowColor = 'transparent';
  round(ctx, 5, 5, w - 10, h - 12, 12); ctx.strokeStyle = '#f9f9ee'; ctx.lineWidth = 2; ctx.stroke();
  round(ctx, depth, depth, w - depth * 2, h - depth * 2 - 3, 6); ctx.strokeStyle = '#8c9287'; ctx.lineWidth = 1; ctx.stroke();
  for (const x of [15, w - 15]) for (const y of [16, h - 21]) screw(ctx, x, y);
  ctx.restore();
}

function arrow(ctx: Ctx, x: number, y: number, size: number, direction: 'left' | 'right', color: string) {
  ctx.save(); ctx.translate(x, y); if (direction === 'left') ctx.scale(-1, 1);
  ctx.beginPath(); ctx.moveTo(-size * 0.46, -size * 0.15); ctx.lineTo(size * 0.06, -size * 0.15);
  ctx.lineTo(size * 0.06, -size * 0.43); ctx.lineTo(size * 0.49, 0);
  ctx.lineTo(size * 0.06, size * 0.43); ctx.lineTo(size * 0.06, size * 0.15);
  ctx.lineTo(-size * 0.46, size * 0.15); ctx.closePath(); ctx.fillStyle = color; ctx.fill(); ctx.restore();
}

function doorIcon(ctx: Ctx, x: number, y: number, s: number, side: 'left' | 'right', color: string) {
  ctx.save(); ctx.strokeStyle = color; ctx.lineWidth = 2.3;
  ctx.strokeRect(x, y, s * 0.78, s);
  line(ctx, x + s * 0.39, y, x + s * 0.39, y + s, color, 1.6);
  ctx.fillStyle = color;
  ctx.fillRect(x + s * 0.1, y + s * 0.14, s * 0.2, s * 0.37);
  ctx.fillRect(x + s * 0.48, y + s * 0.14, s * 0.2, s * 0.37);
  arrow(ctx, x + (side === 'left' ? -s * 0.35 : s * 1.11), y + s * 0.52, s * 0.4, side, color);
  ctx.restore();
}

export function getLedArrowDefaults(state: StudioState) {
  const profile = ledProfile(state);
  const horizontal = profile !== 'classic';
  const measured09 = profile === 'large-dual';
  const amber = isAmberGlass(state);
  return {
    arrowColor: profile === 'modern-single' ? MODERN_SINGLE_LED : '#78ee09',
    arrowShaftLength: !horizontal ? 9 : measured09 ? 5 : amber ? 6 : 14,
    arrowShaftThickness: !horizontal ? 3 : measured09 || amber ? 6 : 4,
    arrowHeadLength: horizontal ? 8 : 5,
    arrowHeadWidth: horizontal ? 16 : 9,
  };
}

export function getLedTextColor(state: StudioState, scope: 'gangway' | 'backToBack'): string {
  if (state.ledTextColor) return state.ledTextColor;
  if (scope === 'backToBack') return getBackToBackStyle(state) === '10A02' ? MATRIX_10A02_BACK.textColor : RED_DUAL_LED;
  const profile = ledProfile(state);
  if (profile === 'modern-single') return DISPLAY_PROFILES[getDisplayPreset(state).id]?.ledColor ?? MODERN_SINGLE_LED;
  if (profile === 'large-dual') return '#ffd06a';
  if (profile === 'modern-dual' && !isAmberGlass(state)) return RED_DUAL_LED;
  return getDisplayPreset(state).ledColor;
}

interface LedAppearance {
  rows: number;
  columnPitch?: number;
  dotRadius: number;
  unlit?: string;
  glow?: string;
  serifEnglish?: boolean;
  thinChinese?: boolean;
}

interface LedOptions {
  legacy?: boolean;
  dual?: boolean;
  photoSingle?: boolean;
  scope?: 'gangway' | 'backToBack';
  messages?: { chinese: string; english: string };
  appearance?: LedAppearance;
}

/** The text and fixed arrows share one continuous lamp lattice, including while the arrow is off. */
function drawGangwayLed(ctx: Ctx, state: StudioState, time: number, x: number, y: number, w: number, h: number, options: LedOptions = {}, frame?: FrameOptions) {
  const profile = ledProfile(state);
  const modern = profile === 'modern-single' || profile === 'modern-dual';
  const scope = options.scope ?? 'gangway';
  const backToBack = scope === 'backToBack';
  const measured09 = profile === 'large-dual' && !backToBack;
  const horizontalArrow = modern || measured09;
  const dual = options.dual ?? isDualRow(state);
  const appearance = options.appearance;
  const rows = appearance?.rows ?? (measured09 ? MATRIX_09A02.rows : dual ? 40 : modern || options.photoSingle ? 32 : 16);
  const rowPitch = h / rows;
  const pitch = appearance?.columnPitch ?? rowPitch;
  const cols = Math.floor(w / pitch);
  const hasArrowSlot = !backToBack && state.arrowPosition !== 'none';
  const leftArrow = !state.serviceHold && hasArrowSlot && (state.arrowPosition === 'left' || state.arrowPosition === 'both');
  const rightArrow = !state.serviceHold && hasArrowSlot && (state.arrowPosition === 'right' || state.arrowPosition === 'both');
  const defaults = getLedArrowDefaults(state);
  const arrowDimension = (key: ArrowDimension) => {
    const value = state[key];
    return value === undefined || !Number.isFinite(value) ? defaults[key] : Math.max(1, Math.min(ARROW_DIMENSION_LIMITS[key], Math.round(value)));
  };
  let shaftLength = arrowDimension('arrowShaftLength');
  let headLength = arrowDimension('arrowHeadLength');
  const headWidth = arrowDimension('arrowHeadWidth');
  const shaftThickness = Math.min(headWidth, arrowDimension('arrowShaftThickness'));
  const arrowDepth = shaftLength + headLength;
  if (!horizontalArrow && arrowDepth > rows - 2) {
    shaftLength = Math.max(1, Math.min(rows - 3, Math.round(shaftLength * (rows - 2) / arrowDepth)));
    headLength = rows - 2 - shaftLength;
  }
  const arrowLength = shaftLength + headLength;
  const arrowWidth = horizontalArrow ? arrowLength : headWidth;
  const arrowPadding = 2;
  // Retain both end slots when the indicator is off or hidden, including at legacy sizes.
  const arrowSlot = hasArrowSlot ? Math.max(horizontalArrow ? 26 : 13, arrowWidth + arrowPadding * 2) : 0;
  const textStart = arrowSlot;
  const textEnd = cols - arrowSlot;
  const textColumns = textEnd - textStart, textWidth = textColumns * pitch;
  const measuring = Boolean(frame?.measureMarquee);
  const mask = measuring ? ctx : resetLedMask(ledMask ??= document.createElement('canvas'), cols, rows);
  if (!mask) return;
  // 样式四的实拍汉字和 06C02／06C03 的可选细字共用点阵字模。
  const thinChinese = appearance?.thinChinese || (!backToBack && state.thinChineseLed && isLegacyLine6(getDisplayPreset(state).id));
  const sourceMessage = state.serviceHold ? SERVICE_HOLD_MESSAGE : options.messages ?? buildMessageParts(state);
  const language = !backToBack && !state.serviceHold ? state.gangwayLanguage : 'both';
  const parts = {
    chinese: language === 'en' ? '' : sourceMessage.chinese,
    english: language === 'zh' ? '' : sourceMessage.english,
  };
  const typeface = profile === 'modern-single' && !options.photoSingle ? SERIF_FONT : HEITI_FONT;
  const speed = backToBack ? state.backToBackSpeed ?? state.speed : state.speed;
  const pause = getMarqueePause(state);
  const pauseDistance = pause.enabled ? speed * pause.seconds : 0;
  const singleRowFontSize = (rows === 16 ? 15 : Math.min(rows - 2, 30)) * state.fontScale;
  const setSingleRowFont = (text: string, english?: boolean) => {
    if (appearance?.serifEnglish) {
      return fitLedRowFont(mask, text, english ? LED_SERIF_ENGLISH_FONT : typeface,
        (english ? 19 : 16) * state.fontScale, rows, english ? 700 : 400, 1);
    }
    mask.font = `400 ${singleRowFontSize}px ${english ? LED_ENGLISH_FONT : typeface}`;
  };
  const thinWidthReference = (rowHeight: number, fontSize: number) => Math.min(rowHeight - 2, Math.max(10, Math.round(fontSize * .8)));
  const makeThinText = (text: string, rowHeight: number, widthReferenceHeight: number, maxWidth?: number) =>
    thinLedText(text, rowHeight - 2 * THIN_LED_ROW_MARGIN, { widthReferenceHeight, maxWidth });
  const drawThin = (bitmap: ReturnType<typeof thinLedText>, position: number, top: number, rowHeight: number) => {
    mask.save();
    mask.beginPath(); mask.rect(textStart, top, textColumns, rowHeight); mask.clip();
    mask.fillStyle = '#fff';
    bitmap.draw(mask, textStart + position, top + THIN_LED_ROW_MARGIN, textStart, textEnd);
    mask.restore();
  };
  const singleThinWidth = thinWidthReference(rows, singleRowFontSize);
  const singleRowWidth = (text: string, english?: boolean) => {
    if (!english && thinChinese) return makeThinText(text, rows, singleThinWidth).width;
    return setSingleRowFont(text, english)?.width ?? mask.measureText(text).width;
  };
  const drawSingleRow = (text: string, english: boolean | undefined, position: number) => {
    if (!english && thinChinese) {
      drawThin(makeThinText(text, rows, singleThinWidth), position / pitch, 0, rows);
      return;
    }
    mask.save();
    mask.beginPath(); mask.rect(textStart, 0, textColumns, rows); mask.clip();
    mask.textBaseline = 'middle'; mask.textAlign = 'left'; mask.fillStyle = '#fff';
    const ink = setSingleRowFont(text, english);
    const baseline = ink ? (rows + ink.actualBoundingBoxAscent - ink.actualBoundingBoxDescent) / 2 : rows / 2;
    mask.fillText(text, textStart + position / pitch, baseline);
    mask.restore();
  };
  let alignedLayouts: [MarqueeLayout, MarqueeLayout] | undefined;
  const drawTextRow = (message: string, top: number, rowHeight: number, fontSize: number, fixed: boolean, english = false) => {
    if (!message || (fixed && measuring)) return;
    if (!english && thinChinese) {
      const widthReferenceHeight = thinWidthReference(rowHeight, fontSize * state.fontScale);
      const bitmap = makeThinText(message, rowHeight, widthReferenceHeight, fixed ? textColumns : undefined);
      if (fixed) {
        drawThin(bitmap, (textColumns - bitmap.width) / 2, top, rowHeight);
      } else {
        const gap = state.gap * thinLedSpaceWidth(widthReferenceHeight) * pitch;
        const layout = alignedLayouts?.[0] ?? layoutMarquee([bitmap.width * pitch], textWidth, textWidth + gap, 'screen', pauseDistance);
        for (const segment of visibleMarqueeSegments(layout, time, speed, state.scrollStart, frame)) {
          drawThin(bitmap, segment.x / pitch, top, rowHeight);
        }
      }
      return;
    }
    drawRow(mask, message, top, rowHeight, fontSize, fixed, english);
  };
  const drawRow = (mask: CanvasRenderingContext2D, message: string, top: number, rowHeight: number, fontSize: number, fixed: boolean, english: boolean) => {
    mask.save();
    mask.beginPath(); mask.rect(textStart, top, textColumns, rowHeight); mask.clip();
    const requested = fontSize * state.fontScale;
    const rowTypeface = english ? LED_ENGLISH_FONT : typeface;
    const bitmap = measured09 && english ? sevenRowEnglish(message) : undefined;
    if (bitmap) {
      const scaleY = fixed ? Math.min(state.fontScale, 1) : state.fontScale;
      const width = bitmap.width * state.fontScale;
      mask.fillStyle = '#fff';
      if (fixed) {
        const fittedWidth = Math.min(textColumns, width);
        bitmap.draw(mask, textStart + (textColumns - fittedWidth) / 2, top + (rowHeight - 7 * scaleY) / 2, fittedWidth / bitmap.width, scaleY);
      } else {
        const layout = alignedLayouts?.[1] ?? layoutMarquee([width * pitch], textWidth,
          textWidth + state.gap * 7 * state.fontScale * pitch, 'screen', pauseDistance);
        for (const segment of visibleMarqueeSegments(layout, time, speed, state.scrollStart, frame)) bitmap.draw(mask, textStart + segment.x / pitch, top + (rowHeight - 7 * scaleY) / 2, state.fontScale, scaleY);
      }
      mask.restore();
      return;
    }
    mask.font = `400 ${requested}px ${rowTypeface}`;
    mask.textBaseline = 'middle'; mask.textAlign = 'left'; mask.fillStyle = '#fff';
    let baseline = top + rowHeight / 2;
    if (measured09) {
      // Match visible ink to physical lamp rows. CSS font size alone includes
      // ascent/descent space and makes the small English row disproportionately tall.
      mask.textBaseline = 'alphabetic';
      const metrics = mask.measureText(message);
      const inkHeight = metrics.actualBoundingBoxAscent + metrics.actualBoundingBoxDescent || requested;
      const target = fixed ? Math.min(requested, rowHeight) : requested;
      mask.font = `400 ${requested * target / inkHeight}px ${rowTypeface}`;
      const fitted = mask.measureText(message);
      baseline = top + (rowHeight - fitted.actualBoundingBoxAscent - fitted.actualBoundingBoxDescent) / 2 + fitted.actualBoundingBoxAscent;
    } else {
      const fitted = fitLedRowFont(mask, message, rowTypeface, requested, rowHeight);
      baseline = top + (rowHeight + fitted.actualBoundingBoxAscent - fitted.actualBoundingBoxDescent) / 2;
    }
    if (fixed) {
      // Preserve the lamp height when a complete sentence needs horizontal compression.
      const fittedWidth = Math.min(textColumns, mask.measureText(message).width);
      mask.fillText(message, textStart + (textColumns - fittedWidth) / 2, baseline, textColumns);
    } else {
      const layout = alignedLayouts?.[english ? 1 : 0] ?? layoutMarquee([mask.measureText(message).width * pitch], textWidth,
        textWidth + state.gap * mask.measureText(' ').width * pitch, 'screen', pauseDistance);
      for (const segment of visibleMarqueeSegments(layout, time, speed, state.scrollStart, frame)) mask.fillText(message, textStart + segment.x / pitch, baseline);
    }
    mask.restore();
  };
  if (state.legacyAnnouncement && !state.serviceHold) {
    const stages = buildLegacyLedSequence(state, parts, scope);
    const layout = layoutLegacyLedSequence(stages, stage => singleRowWidth(stage.text, stage.kind === 'english') * pitch,
      textWidth, speed, state.scrollStart === 'blank' ? 1 : 0, pause.enabled ? pause.seconds : 0, state.legacyStageSeconds);
    if (frame?.measureMarquee) frame.measureMarquee(layout.duration);
    else {
      const placement = getLegacyLedPlacement(layout, time, textWidth, frame?.singlePass);
      if (placement) drawSingleRow(placement.text, placement.english, placement.x);
    }
  } else if (dual) {
    const fixedBoth = !state.serviceHold && state.displayMode === 'bilingual-static';
    // The full terminal instruction is longer than a station arrival caption.
    // Scroll it in normal mode at its measured glyph size; explicit static modes still fit the whole sentence.
    const scrollTerminal = measured09 && isTerminalArrival(state) && !state.customMessage.trim();
    const fixedChinese = !state.serviceHold && (fixedBoth || state.displayMode === 'zh-static-en-scroll' ||
      (state.displayMode !== 'bilingual-scroll' && profile === 'large-dual' && state.phase === 'arriving' && !scrollTerminal));
    if (!fixedChinese && parts.chinese && parts.english) {
      mask.save();
      const setFont = (message:string, english:boolean) => {
        const size=(measured09 ? english ? 7 : 16 : english ? 15 : 21)*state.fontScale;
        const face=english ? LED_ENGLISH_FONT : typeface;
        if (measured09) {
          mask.font = `400 ${size}px ${face}`;
          const metrics = mask.measureText(message);
          const inkHeight = metrics.actualBoundingBoxAscent + metrics.actualBoundingBoxDescent || size;
          mask.font = `400 ${size * size / inkHeight}px ${face}`;
        } else {
          fitLedRowFont(mask, message, face, size, english ? 17 : 23);
        }
      };
      const chineseWidthReference = thinWidthReference(23, 21 * state.fontScale);
      const thin = thinChinese ? makeThinText(parts.chinese, 23, chineseWidthReference) : undefined;
      if (!thin) setFont(parts.chinese, false);
      const zhWidth = (thin?.width ?? mask.measureText(parts.chinese).width) * pitch;
      const zhGap = textWidth + state.gap * (thin ? thinLedSpaceWidth(chineseWidthReference) : mask.measureText(' ').width) * pitch;
      let offset=0;
      if(!backToBack && !state.serviceHold && isAmberGlass(state)){
        const terminal=state.terminal||state.direction, labelIndex=parts.chinese.indexOf('终点站');
        const nameIndex=terminal&&labelIndex>=0?parts.chinese.indexOf(terminal,labelIndex+3):-1;
        if(nameIndex>=0)offset=(mask.measureText(parts.chinese.slice(0,nameIndex)).width+mask.measureText(terminal).width/2)*pitch;
      }
      setFont(parts.english,true);
      const bitmap=measured09?sevenRowEnglish(parts.english):undefined;
      const enWidth=(bitmap?bitmap.width*state.fontScale:mask.measureText(parts.english).width)*pitch;
      const enGap=textWidth+state.gap*(bitmap?7*state.fontScale:mask.measureText(' ').width)*pitch;
      alignedLayouts = alignedBackMarquees([zhWidth, enWidth], textWidth, [zhGap, enGap], offset, pauseDistance);
      mask.restore();
    }
    if (measured09) {
      drawTextRow(parts.chinese, MATRIX_09A02.chinese.top, MATRIX_09A02.chinese.rows, 16, fixedChinese);
      drawTextRow(parts.english, MATRIX_09A02.english.top, MATRIX_09A02.english.rows, 7, fixedBoth, true);
    } else {
      drawTextRow(parts.chinese, 0, 23, 21, fixedChinese);
      drawTextRow(parts.english, 23, 17, 15, fixedBoth, true);
    }
  } else {
    const messages = [
      {text:parts.chinese, english:false},
      {text:parts.english, english:true},
    ].filter(message=>message.text);
    const follow=state.singleLineSequence==='follow';
    const widths = messages.map(message => singleRowWidth(message.text, message.english) * pitch);
    const space = thinChinese && parts.chinese && !parts.english ? thinLedSpaceWidth(singleThinWidth) : mask.measureText(' ').width;
    const layout = layoutMarquee(widths, textWidth, (follow?0:textWidth) + state.gap * space * pitch,
      follow?'inline':'screen', pauseDistance);
    for (const segment of visibleMarqueeSegments(layout, time, speed, state.scrollStart, frame)) {
      const message = messages[segment.index];
      drawSingleRow(message.text, message.english, segment.x);
    }
  }
  if (measuring) return;
  const pixels = mask.getImageData(0, 0, cols, rows).data;
  ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
  if (!appearance) {
    ctx.fillStyle = options.legacy ? '#151612' : modern || backToBack ? '#070809' : '#060906';
    ctx.fillRect(x, y, w, h);
  }
  const dotRadius = pitch * (appearance?.dotRadius ?? .34);
  const dot = (col: number, row: number) => {
    const px = x + (col + .5) * pitch, py = y + (row + .5) * rowPitch;
    ctx.moveTo(px + dotRadius, py);
    if (pitch === rowPitch) ctx.arc(px, py, dotRadius, 0, Math.PI * 2);
    else ctx.ellipse(px, py, dotRadius, dotRadius * rowPitch / pitch, 0, 0, Math.PI * 2);
  };
  const textColor = getLedTextColor(state, scope);
  const unlitColor = appearance ? appearance.unlit : options.legacy ? '#36392e' : modern || backToBack ? '#171515' : '#243023';
  for (const lit of [false, true]) {
    const color = lit ? textColor : unlitColor;
    if (!color) continue;
    ctx.fillStyle = color;
    ctx.beginPath();
    for (let row = 0; row < rows; row++) for (let col = 0; col < cols; col++) {
      const cell = row * cols + col;
      if ((pixels[cell * 4 + 3] >= LED_INK_THRESHOLD) === lit) dot(col, row);
    }
    if (lit && appearance?.glow) {
      ctx.save();
      ctx.shadowColor = state.ledTextColor ?? appearance.glow;
      ctx.shadowBlur = pitch * .85;
      ctx.fill();
      ctx.restore();
    } else ctx.fill();
  }
  // The arrow clock never changes the text clock or its reserved columns.
  if ((leftArrow || rightArrow) && arrowIsVisible(state, time)) {
    ctx.fillStyle = state.arrowColor && /^#[\da-f]{6}$/i.test(state.arrowColor) ? state.arrowColor : defaults.arrowColor;
    ctx.beginPath();
    const rowOffset = Math.floor((rows - (horizontalArrow ? headWidth : arrowLength)) / 2);
    const shaftOffset = Math.floor((headWidth - shaftThickness) / 2);
    const headCenter = (headWidth - 1) / 2;
    const tipRadius = headCenter % 1;
    for (const [edge, start] of [['left', leftArrow ? arrowPadding : null], ['right', rightArrow ? cols - arrowWidth - arrowPadding : null]] as const) {
      if (start === null) continue;
      for (let depth = 0; depth < arrowLength; depth++) {
        const shaft = depth < shaftLength;
        const headRadius = Math.max(tipRadius, headCenter - headWidth * (depth - shaftLength) / (2 * headLength));
        const first = shaft ? shaftOffset : Math.ceil(headCenter - headRadius);
        const last = shaft ? shaftOffset + shaftThickness - 1 : Math.floor(headCenter + headRadius);
        for (let cross = first; cross <= last; cross++) {
          if (horizontalArrow) {
            dot(start + (edge === 'left' ? arrowLength - depth - 1 : depth), rowOffset + cross);
          } else {
            dot(start + cross, rowOffset + depth);
          }
        }
      }
    }
    ctx.fill();
  }
  ctx.restore();
}

function legacyGangway(ctx: Ctx, state: StudioState, time: number, width: number, frame?: FrameOptions) {
  panel(ctx, 3, 3, width - 6, 174, '#101111', 3);
  panel(ctx, 5, 5, width - 10, 170, '#171818', 2);
  panel(ctx, 52, 31, width - 104, 116, '#151612', 1);
  drawGangwayLed(ctx, state, time, 57, 34, width - 114, 110, { legacy: true }, frame);
  for (const sx of [24, width - 24]) for (const sy of [22, 158]) {
    circle(ctx, sx, sy, 5, '#0a0b0b', '#202222', 1);
    line(ctx, sx - 2, sy + 2, sx + 2, sy - 2, '#242626', 1);
  }
}

function lineBadge(ctx: Ctx, id: string, color: string, x: number, y: number, size: number) {
  panel(ctx, x, y, size, size, color, size * 0.18);
  label(ctx, id, x + size / 2, y + size * 0.74, size * 0.62, '#fff', 700, size * 0.85, 'center');
}

function usesNeighborTriplet(state: StudioState): boolean {
  return state.neighborMode === 'custom' || !getRouteStations(state).some(station => station.zh === state.nextStation.trim());
}

function stationCaption(station: Station, state: StudioState): Station {
  return station.zh.trim() === state.nextStation.trim()
    ? { ...station, zh: state.nextStation, en: state.nextStationEn }
    : station;
}

function paperNeighbors(ctx: Ctx, state: StudioState, time: number, flashing: boolean, color: string) {
  const stations = getVisibleStations(state);
  line(ctx, 250, 132, 1190, 132, color, 4);
  stations.forEach((station, index) => {
    const x = 250 + index * 470, active = station.zh.trim() === state.nextStation.trim();
    const lamp = active && flashing ? Math.floor(time * 2) % 2 === 0 ? '#ff3f26' : '#6d231b' : '#fffdf3';
    circle(ctx, x, 132, active ? 8 : 5, lamp, color, active ? 3 : 2);
    if (active) label(ctx, state.phase==='arriving'?'到站':'下一站', x, 111, 13, color, 600, 400, 'center');
    label(ctx, station.zh, x, 177, 25, '#384238', active ? 700 : 400, 400, 'center');
    label(ctx, station.en, x, 203, 15, '#737e72', 400, 400, 'center');
  });
}

function paperMap(ctx: Ctx, state: StudioState, time: number, flashing: boolean) {
  const preset = getPreset(state.presetId), route = getLine(preset.line);
  panel(ctx, 28, 27, 1384, 204, '#f8f7e9', 4);
  ctx.save(); ctx.beginPath(); ctx.rect(38, 30, 1364, 198); ctx.clip();
  lineBadge(ctx, route.id, route.color, 46, 43, 39);
  label(ctx, route.name, 98, 62, 20, '#323e36', 700);
  label(ctx, 'SHANGHAI METRO', 98, 78, 10, '#737e72', 500);
  if (shouldShowTerminal(state)) {
    label(ctx, `往 ${state.terminal} 方向`, 1382, 61, 17, '#4f5b50', 600, 380, 'right');
    label(ctx, `To ${getTerminalEnglish(state)}`, 1382, 78, 11, '#6c786d', 400, 380, 'right');
  }
  if (usesNeighborTriplet(state)) paperNeighbors(ctx, state, time, flashing, route.color);
  else {
    const stations = getRouteStations(state);
    const start = 67, end = 1374, step = stations.length > 1 ? (end - start) / (stations.length - 1) : 0;
    const routeY = 107;
    line(ctx, start, routeY, end, routeY, route.color, flashing ? 5 : 4);
    const current = stations.findIndex(s => s.zh === state.nextStation.trim());
    stations.forEach((station, i) => {
      const x = start + step * i;
      if (flashing) {
        const active = i === current;
        circle(ctx, x, routeY, active ? 7 : 5, active && Math.floor(time * 2) % 2 === 0 ? '#ff3f26' : active ? '#6d231b' : '#dbe2cb', '#6b795f', 1);
        if (active && Math.floor(time * 2) % 2 === 0) circle(ctx, x, routeY, 10, '#ff3f2622');
      } else circle(ctx, x, routeY, station.transfers?.length ? 5.3 : 4.3, '#fffdf3', route.color, 2);
      const chars = Array.from(stationCaption(station, state).zh);
      const fontSize = Math.min(15, Math.max(10, step * 0.38), 81 / chars.length);
      chars.forEach((char, j) => label(ctx, char, x, 132 + j * (fontSize + 1), fontSize, '#384238', station.transfers?.length ? 600 : 400, fontSize + 2, 'center'));
      if (station.transfers?.length || station.maglev) {
        const ty = Math.min(215, 139 + chars.length * (fontSize + 1));
        label(ctx, [...(station.transfers??[]),...(station.maglev?['磁浮']:[])].join('/'), x, ty, 8, route.color, 700, step - 3, 'center');
      }
    });
  }
  ctx.restore();
  label(ctx, flashing ? '闪灯线路图  ·  动态到站指示' : '上海轨道交通  ·  线路示意图', 42, 247, 10, '#737c70', 500);
  const style = getDisplayPreset(state);
  const credit = style.id === preset.id ? `${preset.name}    ${preset.alias}` : `${preset.name} · 屏幕样式 ${style.name}`;
  label(ctx, credit, 1393, 247, 10, '#737c70', 400, 440, 'right');
}

function routeStrip(ctx: Ctx, stations: Station[], state: StudioState, x: number, y: number, w: number, color: string, dark = false) {
  const count = Math.min(7, stations.length);
  const subset = stations.slice(0, count);
  const step = count > 1 ? w / (count - 1) : w;
  line(ctx, x, y, x + w, y, dark ? '#ffffff38' : '#d3ddd4', 5);
  subset.forEach((s, i) => {
    const active = s.zh.trim() === state.nextStation.trim();
    const px = x + (count === 1 ? w / 2 : step * i);
    circle(ctx, px, y, active ? 9 : 5, active ? color : dark ? '#cae4db' : '#fff', active ? color : dark ? '#cae4db' : '#b3c3b8', active ? 4 : 2);
    if (active) circle(ctx, px, y, 15, `${color}22`);
    label(ctx, s.zh, px, y + 35, 19, dark ? '#fff' : '#294437', active ? 700 : 400, step * 0.91, 'center');
    label(ctx, s.en, px, y + 55, 10, dark ? '#b8d0c6' : '#748377', 400, step * 0.91, 'center');
    if (active) label(ctx, state.phase==='arriving'?'到站':'下一站', px, y - 24, 12, dark ? '#eaf6ee' : color, 600, step * 0.92, 'center');
  });
}

function lcdMap(ctx: Ctx, state: StudioState) {
  const route = getLine(getPreset(state.presetId).line);
  panel(ctx, 28, 27, 1384, 204, '#f1f5ed', 4);
  panel(ctx, 28, 27, 435, 204, route.color, 4);
  ctx.fillStyle = route.color; ctx.fillRect(445, 27, 18, 204);
  label(ctx, state.phase==='arriving'?'到站  Now at':'下一站  Next station', 55, 66, 19, '#ffffffe0', 500, 370);
  label(ctx, state.nextStation, 55, 127, 48, '#fff', 700, 370);
  label(ctx, state.nextStationEn, 57, 163, 24, '#fff', 500, 365);
  if (shouldShowTerminal(state)) label(ctx, `终点站 ${state.terminal}`, 57, 207, 16, '#ffffffe5', 400, 355);
  lineBadge(ctx, route.id, route.color, 489, 43, 33);
  label(ctx, shouldShowTerminal(state) ? `往 ${state.terminal} 方向` : route.name, 536, 67, 21, '#264638', 600, 620);
  doorIcon(ctx, 1309, 49, 31, state.doorSide, '#37624d');
  routeStrip(ctx, getVisibleStations(state), state, 535, 132, 760, route.color);
  label(ctx, 'SHANGHAI METRO', 1380, 215, 10, '#708172', 600, 180, 'right');
}

/** Structural profiles follow the cited photographed version; fonts and dimensions remain approximate. */
function foldedRouteMap(ctx: Ctx, state: StudioState, continuous = false, time = 0) {
  const route = getLine(getPreset(state.presetId).line);
  const closed = route.id === '4';
  const ordered = closed ? getRouteStations(state) : getRouteStations(state).reverse();
  const split = Math.ceil(ordered.length / 2), upper = ordered.slice(0,split), lower = ordered.slice(split);
  const top = 112, bottom = 186, left = 80, right = 1360;
  panel(ctx,28,27,1384,204,continuous?'#f8f7e9':'#f0f4fa',4);
  const header = closed ? '#39177b' : route.id === '8' ? '#27a6d7' : route.color;
  panel(ctx,28,27,1384,48,continuous?'#edeede':header,4);
  const headerColor = continuous?'#384238':'#fff';
  lineBadge(ctx,route.id,route.color,43,34,32);
  label(ctx,route.name,88,57,19,headerColor,600,160);
  label(ctx,continuous && closed ? '环线线路图' : `${state.phase==='arriving'?'到站':'下一站'}：${state.nextStation}`,300,56,22,headerColor,600,650);
  const circulation = getRingDirection(state);
  if (closed || shouldShowTerminal(state)) label(ctx,closed?circulation:`往 ${state.terminal}`,1378,56,20,headerColor,600,350,'right');
  if (usesNeighborTriplet(state)) {
    routeStrip(ctx, getVisibleStations(state), state, 210, 135, 1020, route.color);
    if (shouldShowTerminal(state)) label(ctx, `终点站 ${state.terminal}`, 720, 223, 12, '#5b6880', 500, 1000, 'center');
    return;
  }
  line(ctx,left,top,right,top,route.color,continuous?3:7);
  line(ctx,left,bottom,right,bottom,route.color,continuous?3:7);
  line(ctx,right,top,right,bottom,route.color,continuous?3:7);
  if(closed)line(ctx,left,top,left,bottom,route.color,continuous?3:7);
  if(continuous){
    for(let x=left;x<=right;x+=4)for(const y of [top,bottom])circle(ctx,x,y,1.6,'#bfc966');
    for(let y=top;y<=bottom;y+=4)for(const x of closed?[left,right]:[right])circle(ctx,x,y,1.6,'#bfc966');
  }
  const forward = closed?circulation==='外圈':state.direction.trim()===getPhysicalRouteStations(state)[0]?.zh;
  if(!continuous)for(let x=left+40;x<right-20;x+=76){
    arrow(ctx,x,top,8,forward?'right':'left','#fff');
    arrow(ctx,x,bottom,8,forward?'left':'right','#fff');
  }
  for(const [row,items] of [upper,lower].entries()){
    const step=items.length>1?(right-left-24)/(items.length-1):0;
    items.forEach((station,index)=>{
      const x=row===0?left+12+index*step:right-12-index*step,y=row===0?top:bottom;
      const active=station.zh===state.nextStation.trim();
      circle(ctx,x,y,continuous?(active?5:3):(active?10:7),active?(continuous&&Math.floor(time*2)%2?'#782a24':'#ef5139'):continuous?'#d4db94':'#fff',route.color,2);
      const width=Math.max(40,Math.min(145,step-7));
      const caption=stationCaption(station,state);
      label(ctx,caption.zh,x,row===0?91:208,17,active?'#c53136':'#293e51',active?700:400,width,'center');
      label(ctx,caption.en,x,row===0?103:221,9,'#5a6b7d',400,width,'center');
      if(station.transfers?.length)label(ctx,station.transfers.join('/'),x,row===0?143:164,10,route.color,600,width,'center');
    });
  }
  const footer = shouldShowTerminal(state) ? `${closed ? '环线 · LOOP LINE    ' : ''}终点站 ${state.terminal}` : closed ? '环线 · LOOP LINE' : '';
  if (footer) label(ctx,footer,720,156,12,'#5b6880',500,1000,'center');
}

function localFiveStationMap(ctx: Ctx, state: StudioState) {
  const route=getLine(getPreset(state.presetId).line),nearby=getVisibleStations(state);
  const current=nearby.findIndex(s=>s.zh.trim()===state.nextStation.trim());
  const start=Math.max(0,Math.min(current-2,nearby.length-5));
  const stations=nearby.slice(start,start+5);
  const activeStation = getRouteStations(state).find(s=>s.zh===state.nextStation.trim());
  const interchange = activeStation?.transfers;
  panel(ctx,28,27,1384,204,'#f8faf9',4);
  line(ctx,57,140,537,140,'#bbbdbb',6);
  stations.forEach((station,i)=>{
    const x=67+i*(460/Math.max(1,stations.length-1));
    const active=station.zh.trim()===state.nextStation.trim();
    circle(ctx,x,140,active?9:7,active?'#d83441':'#fff',active?'#d83441':'#a6a8a8',2);
    label(ctx,station.zh,x,i%2?184:109,18,active?'#be2439':'#263b3c',active?600:400,110,'center');
    label(ctx,station.en,x,i%2?204:126,9,'#6b7776',400,110,'center');
  });
  doorIcon(ctx,632,76,77,state.doorSide,'#7eab83');
  label(ctx,'本侧开门',662,193,22,'#1b3833',400,260,'center');
  label(ctx,'Doors will open on this side',662,214,11,'#53685f',400,260,'center');
  label(ctx,'换乘信息',956,61,21,'#293a35',400,220,'center');
  panel(ctx,837,79,238,135,'#edf2ee',2);
  line(ctx,837,79,1075,79,'#626c65',7);
  label(ctx,interchange?.length?'可换乘地铁':'请留意站内换乘指引',956,115,16,'#1d342c',400,220,'center');
  label(ctx,interchange?.length?`${interchange.join(' / ')}号线`:'换乘信息',956,145,22,'#1d342c',600,220,'center');
  label(ctx,interchange?.length?`Transfer to Line ${interchange.join(' / ')}`:'Follow interchange signs',956,181,12,'#3c5549',400,222,'center');
  if (activeStation?.maglev) label(ctx,'可转乘磁浮线 · Maglev',956,204,12,'#3c5549',400,222,'center');
  panel(ctx,1097,27,315,204,route.id==='1'?'#c82b3b':route.color,3);
  label(ctx,`轨道交通${route.name}`,1254,59,25,'#fff',600,285,'center');
  label(ctx,`Rail Transit Line ${route.id}`,1254,80,13,'#fff',400,280,'center');
  if (shouldShowTerminal(state)) label(ctx,`往 ${state.terminal}`,1254,118,21,'#fff',400,280,'center');
  panel(ctx,1110,137,288,80,'#f5f7f3',3);
  label(ctx,state.phase==='arriving'?'到达站':'下一站',1121,157,15,'#8b3941',400,95);
  label(ctx,state.nextStation,1254,186,28,'#b9263c',400,265,'center');
  label(ctx,state.nextStationEn,1254,208,12,'#783e46',400,265,'center');
}

function threeStationMap(ctx: Ctx, state: StudioState) {
  const route = getLine(getPreset(state.presetId).line);
  const nearby = getVisibleStations(state);
  const index = nearby.findIndex(station=>station.zh.trim()===state.nextStation.trim());
  const start = Math.max(0,Math.min(index-1,nearby.length-3));
  const stations = nearby.slice(start,start+3);
  const header = route.id==='16'?'#168c7e':route.color;
  panel(ctx,28,27,1384,204,'#eaf6fb',4);
  panel(ctx,28,27,1384,57,header,4);
  label(ctx,route.name,47,53,18,'#fff',600,160);
  if (route.id === '16') {
    label(ctx,getService16Name(state),255,52,19,'#f7edaa',600,200);
    label(ctx,state.serviceMode16==='direct'?'Non-stop Train':state.serviceMode16==='express'?'Express Train':'All-stop Train',255,71,11,'#e6f9ed',400,200);
  }
  label(ctx,`${state.phase==='arriving'?'到站':'下一站'}：${state.nextStation}`,500,52,21,'#fff',600,400);
  label(ctx,state.nextStationEn,500,72,12,'#fff',400,400);
  if (shouldShowTerminal(state)) {
    label(ctx,`终点站：${state.terminal}`,1377,52,20,'#fff',500,440,'right');
    label(ctx,getTerminalEnglish(state),1377,72,11,'#fff',400,440,'right');
  }
  line(ctx,185,143,675,143,'#a9ced7',8);
  const activeIndex=stations.findIndex(station=>station.zh.trim()===state.nextStation.trim());
  stations.forEach((station,i)=>{
    const x=185+(stations.length===1?245:i*490/(stations.length-1)),active=i===activeIndex;
    circle(ctx,x,143,active?22:19,active?'#e3ba39':i<activeIndex?'#cd4546':'#36b379','#7cabb6',3);
    const caption=stationCaption(station,state);
    label(ctx,caption.zh,x,193,21,'#164b63',active?700:400,220,'center');
    label(ctx,caption.en,x,215,12,'#3f697b',400,220,'center');
  });
  doorIcon(ctx,870,112,45,state.doorSide,'#318a88');
  label(ctx,`开${state.doorSide==='left'?'左':'右'}边门`,888,194,18,'#245d65',500,260,'center');
  label(ctx,`Doors open on the ${state.doorSide}`,888,214,11,'#426a78',400,260,'center');
  panel(ctx,1083,91,312,128,'#d8f0f0',3);
  panel(ctx,1083,91,312,37,header,3);
  label(ctx,'温馨提示  Notes',1239,117,19,'#fff',500,290,'center');
  label(ctx,'请将座位让给有需要的乘客',1239,158,17,'#285d72',400,285,'center');
  label(ctx,'Please offer your seat to those in need.',1239,184,11,'#426a78',400,280,'center');
}

function continuousIndicatorMap(ctx: Ctx, state: StudioState, time: number) {
  paperMap(ctx,state,time,false);
  if (usesNeighborTriplet(state)) return;
  const stations=getRouteStations(state),current=stations.findIndex(s=>s.zh===state.nextStation.trim());
  for(let x=67;x<=1374;x+=4)circle(ctx,x,107,1.6,'#bdc66c');
  if(current>=0)circle(ctx,67+1307*current/(stations.length-1),107,6,Math.floor(time*2)%2?'#6d231b':'#ff3f26','#6b795f');
}

function overdoor(ctx: Ctx, state: StudioState, time: number) {
  bezel(ctx, 1440, 260, 25);
  if (state.serviceHold) {
    serviceHoldLcd(ctx, state, 28, 27, 1384, 204);
    return;
  }
  const preset = getDisplayPreset(state);
  if(preset.id==='01A06')localFiveStationMap(ctx,state);
  else if(preset.id==='04A02'||preset.id==='08C04')foldedRouteMap(ctx,state);
  else if(preset.id==='04A01')foldedRouteMap(ctx,state,true,time);
  else if(preset.line==='16')threeStationMap(ctx,state);
  else if(['02A03','02A04','10A01','13A01'].includes(preset.id))continuousIndicatorMap(ctx,state,time);
  else if (preset.style === 'lcd') lcdMap(ctx, state);
  else paperMap(ctx, state, time, preset.style === 'dots');
  const operatingLine = getPreset(state.presetId).line;
  if (operatingLine === '16' && preset.line !== '16')
    label(ctx, getService16Name(state), 720, 248, 15, '#364b3e', 600, 300, 'center');
  if (operatingLine === '4' && preset.line !== '4' && preset.id !== '08C04')
    label(ctx, getRingDirection(state) + '运行', 720, 248, 15, '#364b3e', 600, 300, 'center');
}

function gangway(ctx: Ctx, state: StudioState, time: number, frame?: FrameOptions) {
  const preset = getDisplayPreset(state);
  const profile = ledProfile(state), dual = isDualRow(state);
  const { width, height } = getScreenSize('gangway', state);
  if (preset.id === '10A02') {
    const { active, appearance } = MATRIX_10A02_GANGWAY;
    const glass = ctx.createLinearGradient(0, 0, width * .52, height);
    glass.addColorStop(0, '#30302b');
    glass.addColorStop(.52, '#24241f');
    glass.addColorStop(1, '#1a1a17');
    panel(ctx, 3, 3, width - 6, height - 6, glass, 3);
    drawGangwayLed(ctx, state, time, width * active.left, active.top, width * active.width, active.height,
      { dual: false, appearance }, frame);
    return;
  }
  if (isLegacyLine6(preset.id) && !dual) { legacyGangway(ctx, state, time, width, frame); return; }
  const modern = profile === 'modern-single' || profile === 'modern-dual';
  if (modern) {
    // A continuous glass fascia conceals the LED housing on the photographed newer cars.
    const glass = ctx.createLinearGradient(0, 0, width, height);
    glass.addColorStop(0, '#0e1115'); glass.addColorStop(.4, '#040609'); glass.addColorStop(.72, '#13171c'); glass.addColorStop(1, '#07090b');
    panel(ctx, 4, 4, width - 8, height - 10, glass, 4);
    if (isAmberGlass(state)) {
      drawGangwayLed(ctx, state, time, 52, 35, width - 104, height - 72, undefined, frame);
    } else if (profile === 'modern-dual') {
      metroLogo(ctx, 78, height / 2, 37);
      drawGangwayLed(ctx, state, time, 151, 35, width - 216, height - 72, undefined, frame);
    } else drawGangwayLed(ctx, state, time, 52, 34, width - 104, height - 70, undefined, frame);
    return;
  }
  if (profile === 'large-dual') {
    panel(ctx, 8, 12, width - 16, height - 24, '#121313', 4);
    panel(ctx, 38, 20, width - 76, height - 40, '#232621', 2);
    const active = MATRIX_09A02.active;
    drawGangwayLed(ctx, state, time, active.x, active.y, width - active.x * 2, active.height, undefined, frame);
    return;
  }
  bezel(ctx, width, height, 29);
  if (preset.gangwayDisplay === 'none' || preset.id === '06C01') {
    const labelWidth = Math.min(1100, width - 116);
    label(ctx, '此车型早期未配置贯通道 LED', width / 2, 88, 25, '#7c8976', 500, labelWidth, 'center');
    label(ctx, 'NO GANGWAY DISPLAY FITTED · EARLY CONFIGURATION', width / 2, 118, 12, '#8d9987', 500, labelWidth, 'center');
    return;
  }
  panel(ctx, 32, 29, width - 64, height - 61, '#343b32', 8);
  panel(ctx, 38, 35, width - 76, height - 73, '#040704', 5);
  drawGangwayLed(ctx, state, time, 56, 41, width - 112, height - 84, undefined, frame);
  label(ctx, '上海地铁  SHANGHAI METRO', width / 2, height - 14, 9, '#737d71', 600, 300, 'center');
}

function metroLogo(ctx: Ctx, x: number, y: number, radius: number) {
  ctx.save();
  ctx.strokeStyle = '#c92c48'; ctx.lineWidth = radius * .17;
  ctx.beginPath(); ctx.arc(x, y, radius, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(x - radius * .78, y + radius * .17); ctx.lineTo(x - radius * .33, y - radius * .24);
  ctx.lineTo(x, y + radius * .08); ctx.lineTo(x + radius * .33, y - radius * .24); ctx.lineTo(x + radius * .78, y + radius * .17); ctx.stroke();
  line(ctx, x - radius * .95, y + radius * .35, x + radius * .95, y + radius * .35, '#c92c48', radius * .12);
  ctx.restore();
}

function backToBack(ctx: Ctx, state: StudioState, time: number, frame?: FrameOptions) {
  const { width } = getScreenSize('backToBack', state);
  const normal = state.serviceHold ? SERVICE_HOLD_MESSAGE : buildMessageParts(state);
  const messages = state.serviceHold ? normal
    : {chinese:state.backToBackMessageZh || normal.chinese, english:state.backToBackMessageEn || normal.english};
  const style = getBackToBackStyle(state);
  if (style === '10A02') {
    photoBackToBack10A02(ctx, state, time, width, messages, frame);
    return;
  }
  if (style === 'single' || style === 'monitor') {
    singleBackToBack(ctx, state, time, width, messages, frame);
    return;
  }
  const center = width / 2;
  // A shallow trapezoid represents the lower face of the suspended double-sided cabinet.
  const metal = ctx.createLinearGradient(0, 0, 0, 360);
  metal.addColorStop(0, '#eff0ec'); metal.addColorStop(.12, '#9ba3a3'); metal.addColorStop(.25, '#e4e7e3'); metal.addColorStop(.75, '#a7aeab'); metal.addColorStop(1, '#d2d9d4');
  ctx.fillStyle = metal; ctx.beginPath(); ctx.moveTo(17, 20); ctx.lineTo(width - 17, 20); ctx.lineTo(width - 90, 288); ctx.lineTo(90, 288); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#080a0d'; ctx.beginPath(); ctx.moveTo(36, 35); ctx.lineTo(width - 36, 35); ctx.lineTo(width - 102, 265); ctx.lineTo(102, 265); ctx.closePath(); ctx.fill();
  const pole = ctx.createLinearGradient(center - 23, 0, center + 21, 0);
  pole.addColorStop(0, '#7a8586'); pole.addColorStop(.35, '#edf0ed'); pole.addColorStop(.62, '#b9c3be'); pole.addColorStop(1, '#6b7879');
  ctx.fillStyle = pole; ctx.fillRect(center - 20, 288, 40, 72);
  ctx.fillStyle = '#a2ada8'; ctx.fillRect(center - 31, 287, 62, 8);
  if (state.backToBackEnabled === false) return;
  drawGangwayLed(ctx, state, time, 139, 62, width - 278, 175, {
    dual: true, scope: 'backToBack', messages,
  }, frame);
}

function photoBackToBack10A02(
  ctx: Ctx, state: StudioState, time: number, width: number,
  messages: NonNullable<LedOptions['messages']>, frame?: FrameOptions,
) {
  const metal = ctx.createLinearGradient(0, 7, 0, 353);
  metal.addColorStop(0, '#92938d');
  metal.addColorStop(.07, '#bdc0b8');
  metal.addColorStop(.48, '#a9aaa3');
  metal.addColorStop(.86, '#b7b8b0');
  metal.addColorStop(1, '#8a8c84');
  panel(ctx, 5, 7, width - 10, 346, metal, 17);
  const glass = ctx.createLinearGradient(0, 77, 0, 254);
  glass.addColorStop(0, '#262321');
  glass.addColorStop(.44, '#151513');
  glass.addColorStop(1, '#201b19');
  panel(ctx, width / 32, 77, width * 15 / 16, 177, glass, 2);
  if (state.backToBackEnabled === false) return;
  const { active, appearance } = MATRIX_10A02_BACK;
  drawGangwayLed(ctx, state, time, width * active.left, active.top, width * active.width, active.height,
    { dual: false, scope: 'backToBack', messages, appearance }, frame);
}

function singleBackToBack(
  ctx: Ctx, state: StudioState, time: number, width: number,
  messages: NonNullable<LedOptions['messages']>, frame?: FrameOptions,
) {
  // 图三的银灰壳体、内收的黑色玻璃和红色单行点阵。尺寸按照片比例近似。
  const metal = ctx.createLinearGradient(0, 20, 0, 305);
  metal.addColorStop(0, '#daddd9');
  metal.addColorStop(.23, '#8e9594');
  metal.addColorStop(.31, '#d3d7d6');
  metal.addColorStop(.79, '#939b9b');
  metal.addColorStop(1, '#c6ccca');
  ctx.beginPath();
  ctx.moveTo(15, 33);
  ctx.quadraticCurveTo(width * .5, -3, width - 15, 33);
  ctx.quadraticCurveTo(width - 6, 42, width - 16, 58);
  ctx.lineTo(width - 95, 303);
  ctx.quadraticCurveTo(width * .5, 323, 95, 303);
  ctx.lineTo(16, 58);
  ctx.quadraticCurveTo(6, 42, 15, 33);
  ctx.fillStyle = metal; ctx.fill();

  ctx.beginPath();
  ctx.moveTo(54, 91); ctx.lineTo(width - 54, 91);
  ctx.lineTo(width - 110, 256); ctx.lineTo(110, 256); ctx.closePath();
  ctx.fillStyle = '#0b0b0c'; ctx.fill();
  ctx.strokeStyle = '#383b39'; ctx.lineWidth = 3; ctx.stroke();

  const activeX = 107, activeY = 100, activeWidth = width - 214, activeHeight = 128;
  const photoRows = 32, pitch = activeHeight / photoRows;
  const monitorWidth = state.backToBackStyle === 'monitor'
    ? Math.round(activeWidth * .15 / pitch) * pitch : 0;
  if (state.backToBackEnabled !== false) {
    drawGangwayLed(ctx, state, time, activeX + monitorWidth, activeY, activeWidth - monitorWidth, activeHeight,
      {dual: false, photoSingle: true, scope:'backToBack', messages}, frame);
  }
  for (let index = 0; index < 6; index++) {
    circle(ctx, 134 + (width - 268) * index / 5, 243, 2.7, '#343a39', '#171919', 1);
  }
}

function videoFrame(ctx: Ctx, media: RenderMedia | undefined, x: number, y: number, w: number, h: number) {
  ctx.save(); round(ctx, x, y, w, h, 6); ctx.clip();
  ctx.fillStyle = '#252727'; ctx.fillRect(x, y, w, h);
  const source = media?.video;
  if (source) {
    const dimensions = source as unknown as { videoWidth?: number; videoHeight?: number; naturalWidth?: number; naturalHeight?: number; displayWidth?: number; displayHeight?: number; width?: number; height?: number };
    const width = dimensions.videoWidth || dimensions.naturalWidth || dimensions.displayWidth || dimensions.width || 0;
    const height = dimensions.videoHeight || dimensions.naturalHeight || dimensions.displayHeight || dimensions.height || 0;
    if (width > 0 && height > 0) {
      const scale = Math.max(w / width, h / height);
      ctx.drawImage(source, x + (w - width * scale) / 2, y + (h - height * scale) / 2, width * scale, height * scale);
    }
  } else {
    label(ctx, '上海地铁', x + w / 2, y + h / 2 - 1, 28, '#949a97', 400, w * .75, 'center', HEITI_FONT);
    label(ctx, 'SHANGHAI METRO', x + w / 2, y + h / 2 + 27, 14, '#757d79', 400, w * .75, 'center');
  }
  ctx.restore();
}

function serviceHoldLcd(ctx: Ctx, state: StudioState, x: number, y: number, w: number, h: number) {
  panel(ctx, x, y, w, h, state.serviceHoldBackground ?? HOLD_TEXT_STYLE.background, 5);
  const family = state.serviceHoldFont === 'mono' ? `Consolas, ${HEITI_FONT}`
    : state.serviceHoldFont === 'serif' ? SERIF_FONT : HEITI_FONT;
  const size = state.serviceHoldFontSize ?? HOLD_TEXT_STYLE.fontSize;
  const insetX = Math.round(w * .055);
  const insetY = Math.round(h * .085);
  drawLcdText(ctx, { x: x + insetX, y: y + insetY, width: w - 2 * insetX, height: h - 2 * insetY }, [
    { text: SERVICE_HOLD_MESSAGE.chinese, family, size, weight: 600 },
    { text: SERVICE_HOLD_MESSAGE.english, family, size: size * .7 },
  ], state.serviceHoldTextColor ?? HOLD_TEXT_STYLE.textColor, Math.min(32, h * .085));
}

function stationCard(ctx: Ctx, heading: string, headingEn: string, name: string, nameEn: string, x: number, y: number, w: number, h: number) {
  panel(ctx, x, y, w, h, '#fbfbf8', 7);
  const center = x + w / 2;
  const english = 'Arial, sans-serif';
  const width = w - 24;
  const headingTexts = [
    { text: heading, family: HEITI_FONT, size: 37 },
    { text: headingEn, family: english, size: 21 },
  ];
  const nameTexts = [
    { text: name, family: HEITI_FONT, size: 38 },
    { text: nameEn, family: english, size: 19 },
  ];
  if (headingTexts.every(text => lcdTextFits(ctx, text, width))) {
    label(ctx, heading, center, y + 47, 37, '#111', 400, width, 'center', HEITI_FONT);
    label(ctx, headingEn, center, y + 76, 21, '#111', 400, width, 'center', english);
  } else drawLcdText(ctx, { x: x + 12, y: y + 9, width, height: 78 }, headingTexts, '#111', 4);
  if (nameTexts.every(text => lcdTextFits(ctx, text, width))) {
    label(ctx, name, center, y + h * .66, 38, '#111', 400, width, 'center', HEITI_FONT);
    label(ctx, nameEn, center, y + h * .66 + 31, 19, '#111', 400, width, 'center', english);
  } else drawLcdText(ctx, { x: x + 12, y: y + 93, width, height: h - 105 }, nameTexts, '#111', 8);
}

/** Shared TV correction: left video, white station cards, and a white safety ticker. */
function tv(ctx: Ctx, state: StudioState, time: number, media?: FrameOptions) {
  panel(ctx, 3, 3, 954, 534, '#111313', 7);
  panel(ctx, 8, 8, 944, 524, '#242626', 3);
  if (state.serviceHold) {
    serviceHoldLcd(ctx, state, 15, 15, 930, 510);
    return;
  }
  const x = 15, y = 15, videoWidth = 649, rightX = 670, cardWidth = 275;
  videoFrame(ctx, media, x, y, videoWidth, 452);
  const showTerminal = shouldShowTerminal(state);
  const ringService = getPreset(state.presetId).line === '4' && !showTerminal;
  stationCard(ctx, state.phase==='arriving'&&(state.stationLabel??'下一站')==='下一站'?'当前站':state.stationLabel??'下一站', state.phase==='arriving'&&/^next station$/i.test(state.stationLabelEn??'Next station')?'Current Station':state.stationLabelEn??'Next station', state.nextStation, state.nextStationEn, rightX, y, cardWidth, showTerminal || ringService ? 249 : 510);
  if (showTerminal || ringService) stationCard(ctx, state.terminalLabel ?? '终点站', state.terminalLabelEn ?? 'Terminal Station', ringService ? `${getRingDirection(state)}运行` : state.terminal, ringService ? getRingDirection(state)==='内圈'?'Inner Circle':'Outer Circle' : getTerminalEnglish(state), rightX, 270, cardWidth, 255);
  ctx.save(); round(ctx, x, 473, videoWidth, 52, 6); ctx.clip();
  ctx.fillStyle = '#fbfbf8'; ctx.fillRect(x, 473, videoWidth, 52);
  ctx.font = `400 30px ${HEITI_FONT}`;
  ctx.textBaseline = 'middle'; ctx.textAlign = 'left'; ctx.fillStyle = '#111';
  const safety = '请先下后上，注意站台间隙；请将座位让给有需要的乘客；地铁内严禁乞讨、卖艺、兜售物品。';
  const layout = layoutMarquee([ctx.measureText(safety).width], videoWidth, 80, 'inline');
  for (const segment of visibleMarqueeSegments(layout, time, state.tvSpeed ?? state.speed, state.scrollStart, media)) {
    ctx.fillText(safety, x + segment.x, 500);
  }
  ctx.restore();
}

function inset(ctx: Ctx, x: number, y: number, w: number, scope: Exclude<ScreenScope, 'all'>, state: StudioState, time: number, media?: RenderMedia, maxHeight = Infinity) {
  const size = getScreenSize(scope, state);
  const scale = Math.min(w / size.width, maxHeight / size.height);
  ctx.save(); ctx.translate(x + (w - size.width * scale) / 2, y); ctx.scale(scale, scale);
  if (scope === 'overdoor') overdoor(ctx, state, time);
  else if (scope === 'gangway') gangway(ctx, state, time, media);
  else if (scope === 'backToBack') backToBack(ctx, state, time, media);
  else tv(ctx, state, time, media);
  ctx.restore();
}

function composite(ctx: Ctx, state: StudioState, time: number, media?: RenderMedia) {
  const preset = getPreset(state.presetId), route = getLine(preset.line);
  const style = getDisplayPreset(state);
  const wall = ctx.createLinearGradient(0, 0, 0, 1080);
  wall.addColorStop(0, '#dce2d8'); wall.addColorStop(0.5, '#e8ebe3'); wall.addColorStop(1, '#cdd6cb');
  ctx.fillStyle = wall; ctx.fillRect(0, 0, 1920, 1080);
  line(ctx, 32, 0, 32, 1080, '#ffffff65', 2); line(ctx, 1888, 0, 1888, 1080, '#b2bead', 2);
  label(ctx, '上海地铁 · 车载乘客信息系统', 75, 49, 22, '#375541', 600);
  const equipment = style.id === preset.id ? `${preset.name}  /  ${preset.alias}` : `${route.name} ${preset.name}  /  屏幕样式 ${style.name}`;
  label(ctx, equipment, 1844, 48, 17, '#6b7d6a', 500, 580, 'right');
  label(ctx, '01  门上线路图', 79, 88, 13, '#61765f', 600);
  inset(ctx, 72, 103, 1776, 'overdoor', state, time);
  label(ctx, '02  贯通道信息屏', 79, 449, 13, '#61765f', 600);
  const ledMaxHeight = 232;
  inset(ctx, 72, 462, 1096, 'gangway', state, time, media, ledMaxHeight);
  label(ctx, '03  背靠背信息屏', 1207, 449, 13, '#61765f', 600);
  inset(ctx, 1200, 462, 648, 'backToBack', state, time, media, ledMaxHeight);
  label(ctx, '04  门旁电视', 79, 718, 13, '#61765f', 600);
  inset(ctx, 72, 731, 554, 'tv', state, time, media);
  panel(ctx, 651, 733, 1191, 309, '#f2f5ec', 8);
  label(ctx, '列车运行信息', 683, 771, 18, '#31523b', 600);
  label(ctx, 'JOURNEY INFORMATION', 1808, 770, 10, '#8a9884', 600, 250, 'right');
  lineBadge(ctx, route.id, route.color, 684, 798, 49);
  label(ctx, state.nextStation, 753, 830, 37, '#204b32', 700, 450);
  label(ctx, state.nextStationEn, 754, 858, 16, '#698069', 400, 420);
  if (shouldShowTerminal(state)) {
    label(ctx, '终点站 TERMINAL', 1270, 810, 11, '#879781', 500);
    label(ctx, state.terminal, 1270, 841, 25, '#315b3c', 600, 320);
  }
  doorIcon(ctx, 1727, 800, 35, state.doorSide, '#54765a');
  label(ctx, `${state.doorSide === 'left' ? '左' : '右'}侧开门`, 1742, 865, 13, '#54765a', 500, 130, 'center');
  line(ctx, 684, 883, 1808, 883, '#d8e0d0');
  routeStrip(ctx, getVisibleStations(state), state, 716, 939, 1056, route.color);
  label(ctx, `运行方向：${route.id === '4' ? getRingDirection(state) : state.direction}`, 684, 1022, 12, '#82917b', 500, 850);
  label(ctx, 'SHANGHAI METRO', 1807, 1022, 10, '#8b9986', 600, 170, 'right');
}

/** 采用实际绘制用的字宽、间距和点阵区域计算滚动一遍的时长。静态画面返回 0。 */
export function getAdaptiveVisualDuration(state: StudioState, scope: ScreenScope): number {
  if (scope === 'overdoor' || typeof document === 'undefined') return 0;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  const ctx = canvas.getContext('2d');
  if (!ctx) return 0;
  const display = displayState(state);
  let duration = 0;
  const options: FrameOptions = { measureMarquee: seconds => { duration = Math.max(duration, seconds); } };
  if (scope === 'all' || scope === 'gangway') gangway(ctx, display, 0, options);
  if (scope === 'all' || scope === 'backToBack') backToBack(ctx, display, 0, options);
  if (scope === 'all' || scope === 'tv') tv(ctx, display, 0, options);
  return duration;
}

/** Draw a frame using only project state and elapsed seconds, shared by playback and export. */
export function renderScreen(canvas: HTMLCanvasElement, state: StudioState, time: number, scope: ScreenScope, media?: RenderMedia): void {
  state = displayState(state);
  const { width, height } = getScreenSize(scope, state);
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, width, height);
  ctx.imageSmoothingEnabled = true;
  const seconds = Number.isFinite(time) ? Math.max(0, time) : 0;
  ctx.save();
  if (scope === 'all') composite(ctx, state, seconds, media);
  else if (scope === 'overdoor') overdoor(ctx, state, seconds);
  else if (scope === 'gangway') gangway(ctx, state, seconds, media);
  else if (scope === 'backToBack') backToBack(ctx, state, seconds, media);
  else tv(ctx, state, seconds, media);
  ctx.restore();
}
