import { buildMessageParts, displayState, getLine, getPreset, getTerminalEnglish, getVisibleStations, getRouteStations, getRingDirection, shouldShowTerminal, isLegacyLine6, isTerminalArrival } from './data';
import { DISPLAY_PROFILES } from './display-profiles';
import { layoutMarquee, marqueePlacements } from './marquee';
import { alignedBackMarquees } from './back-alignment';
import type { MarqueeLayout } from './marquee';
import { sevenRowEnglish } from './led-font';
import type { LedProfile, ScreenScope, Station, StudioState } from './model';

type Ctx = CanvasRenderingContext2D;
const FONT = '"Microsoft YaHei", "PingFang SC", "Noto Sans CJK SC", Arial, sans-serif';
const HEITI_FONT = 'SimHei, "黑体", "Microsoft YaHei", "PingFang SC", "Noto Sans CJK SC", sans-serif';
const SERIF_FONT = 'SimSun, "宋体", "Times New Roman", serif';
export interface RenderMedia { video?: CanvasImageSource }
const sizes: Record<ScreenScope, { width: number; height: number }> = {
  overdoor: { width: 1440, height: 260 },
  gangway: { width: 1440, height: 180 },
  tv: { width: 960, height: 540 },
  backToBack: { width: 1280, height: 360 },
  all: { width: 1920, height: 1080 },
};
// Photo-derived reconstruction, not a claimed exact hardware specification.
// See docs/09a02-matrix-measurement.md for the count and perspective uncertainty.
const MATRIX_09A02 = {
  width: 1440, height: 216, rows: 24,
  active: { x: 48, y: 24, width: 1344, height: 168 },
  chinese: { top: 0, rows: 16 }, english: { top: 17, rows: 7 },
};
let ledMask: HTMLCanvasElement | undefined;

function ledProfile(state: StudioState): LedProfile {
  const preset = getPreset(state.presetId);
  return preset.ledProfile ?? DISPLAY_PROFILES[preset.id]?.ledProfile ?? 'classic';
}

function isDualRow(state: StudioState): boolean {
  return Boolean(state.displayMode && state.displayMode !== 'normal') || ['large-dual', 'modern-dual'].includes(ledProfile(state));
}

function isAmberGlass(state: StudioState): boolean {
  return state.presetId === '09A03' || state.presetId === '09A04';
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

export function getScreenSize(scope: ScreenScope, state?: StudioState): { width: number; height: number } {
  if (scope === 'gangway' && state && ledProfile(state) === 'large-dual') return { width: MATRIX_09A02.width, height: MATRIX_09A02.height };
  if (scope === 'gangway' && state && isDualRow(state)) return { width: 1440, height: 240 };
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

const DOWN_ARROW = [
  '000000000',
  '000111000', '000111000', '000111000', '000111000',
  '000111000', '000111000', '000111000', '000111000',
  '000111000', '111111111', '011111110', '001111100',
  '000111000', '000010000', '000000000',
];

interface LedOptions {
  legacy?: boolean;
  dual?: boolean;
  noArrow?: boolean;
  messages?: { chinese: string; english: string };
}

/** The text and fixed arrows share one continuous lamp lattice, including while the arrow is off. */
function drawGangwayLed(ctx: Ctx, state: StudioState, time: number, x: number, y: number, w: number, h: number, color: string, options: LedOptions = {}) {
  const profile = ledProfile(state);
  const modern = profile === 'modern-single' || profile === 'modern-dual';
  const measured09 = profile === 'large-dual' && !options.noArrow;
  const horizontalArrow = modern || measured09;
  const dual = options.dual ?? isDualRow(state);
  const rows = measured09 ? MATRIX_09A02.rows : dual ? 40 : modern ? 32 : 16, pitch = h / rows;
  const cols = Math.floor(w / pitch);
  const leftArrow = !options.noArrow && (state.arrowPosition === 'left' || state.arrowPosition === 'both');
  const rightArrow = !options.noArrow && (state.arrowPosition === 'right' || state.arrowPosition === 'both');
  const shaftWidth = measured09 ? 5 : isAmberGlass(state) ? 6 : 14;
  const shortArrow = measured09 || isAmberGlass(state);
  const arrowWidth = horizontalArrow ? shortArrow ? shaftWidth + 8 : 22 : DOWN_ARROW[0].length;
  const arrowRows = 16;
  const arrowPadding = 2;
  // The hardware reserves both end columns even when an indicator is off or hidden.
  const arrowSlot = options.noArrow ? 0 : horizontalArrow ? 26 : arrowWidth + arrowPadding * 2;
  const textStart = arrowSlot;
  const textEnd = cols - arrowSlot;
  const textColumns = textEnd - textStart, textWidth = textColumns * pitch;
  if (!ledMask) ledMask = document.createElement('canvas');
  if (ledMask.width !== cols) ledMask.width = cols;
  if (ledMask.height !== rows) ledMask.height = rows;
  const mask = ledMask.getContext('2d', { willReadFrequently: true });
  if (!mask) return;
  mask.clearRect(0, 0, cols, rows);
  const parts = options.messages ?? buildMessageParts(state);
  const typeface = profile === 'modern-single' ? SERIF_FONT : HEITI_FONT;
  let backLayouts: [MarqueeLayout, MarqueeLayout] | undefined;
  const drawTextRow = (message: string, top: number, rowHeight: number, fontSize: number, fixed: boolean, english = false) => {
    if (!message) return;
    mask.save();
    mask.beginPath(); mask.rect(textStart, top, textColumns, rowHeight); mask.clip();
    const requested = fontSize * state.fontScale;
    const rowTypeface = english && (measured09 || isAmberGlass(state)) ? 'Arial, sans-serif' : typeface;
    const bitmap = measured09 && english ? sevenRowEnglish(message) : undefined;
    if (bitmap) {
      const scaleY = fixed ? Math.min(state.fontScale, 1) : state.fontScale;
      const width = bitmap.width * state.fontScale;
      mask.fillStyle = '#fff';
      if (fixed) {
        const fittedWidth = Math.min(textColumns, width);
        bitmap.draw(mask, textStart + (textColumns - fittedWidth) / 2, top + (rowHeight - 7 * scaleY) / 2, fittedWidth / bitmap.width, scaleY);
      } else {
        const layout = backLayouts?.[1] ?? layoutMarquee([width * pitch], textWidth, textWidth + state.gap * 7 * state.fontScale * pitch);
        for (const segment of marqueePlacements(layout, time, state.speed)) bitmap.draw(mask, textStart + segment.x / pitch, top + (rowHeight - 7 * scaleY) / 2, state.fontScale, scaleY);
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
    }
    if (fixed) {
      // Preserve the lamp height when a complete sentence needs horizontal compression.
      if (!measured09) {
        const fit = Math.min(1, (rowHeight - 1) / requested);
        mask.font = `400 ${requested * fit}px ${rowTypeface}`;
      }
      const fittedWidth = Math.min(textColumns, mask.measureText(message).width);
      mask.fillText(message, textStart + (textColumns - fittedWidth) / 2, baseline, textColumns);
    } else {
      const layout = backLayouts?.[english ? 1 : 0] ?? layoutMarquee([mask.measureText(message).width * pitch], textWidth, textWidth + state.gap * mask.measureText(' ').width * pitch);
      for (const segment of marqueePlacements(layout, time, state.speed)) mask.fillText(message, textStart + segment.x / pitch, baseline);
    }
    mask.restore();
  };
  if (dual) {
    const fixedBoth = state.displayMode === 'bilingual-static';
    // The full terminal instruction is longer than a station arrival caption.
    // Scroll it in normal mode at its measured glyph size; explicit static modes still fit the whole sentence.
    const scrollTerminal = measured09 && isTerminalArrival(state) && !state.customMessage.trim();
    const fixedChinese = fixedBoth || state.displayMode === 'zh-static-en-scroll' || (state.displayMode !== 'bilingual-scroll' && profile === 'large-dual' && state.phase === 'arriving' && !scrollTerminal);
    if ((options.noArrow || measured09 || isAmberGlass(state)) && !fixedChinese && !fixedBoth && parts.chinese && parts.english) {
      mask.save();
      const setFont = (message:string, english:boolean) => {
        const size=(measured09 ? english ? 7 : 16 : english ? 15 : 21)*state.fontScale;
        const face=english && (measured09 || isAmberGlass(state)) ? 'Arial, sans-serif' : typeface;
        mask.font=`400 ${size}px ${face}`;
        if(measured09){const metric=mask.measureText(message),ink=metric.actualBoundingBoxAscent+metric.actualBoundingBoxDescent || size;mask.font=`400 ${size*size/ink}px ${face}`;}
      };
      setFont(parts.chinese,false);
      const zhWidth = mask.measureText(parts.chinese).width * pitch;
      const zhGap = textWidth + state.gap * mask.measureText(' ').width * pitch;
      let offset=0;
      if(!options.noArrow && isAmberGlass(state)){
        const terminal=state.terminal||state.direction, labelIndex=parts.chinese.indexOf('终点站');
        const nameIndex=terminal&&labelIndex>=0?parts.chinese.indexOf(terminal,labelIndex+3):-1;
        if(nameIndex>=0)offset=(mask.measureText(parts.chinese.slice(0,nameIndex)).width+mask.measureText(terminal).width/2)*pitch;
      }
      setFont(parts.english,true);
      const bitmap=measured09?sevenRowEnglish(parts.english):undefined;
      const enWidth=(bitmap?bitmap.width*state.fontScale:mask.measureText(parts.english).width)*pitch;
      const enGap=textWidth+state.gap*(bitmap?7*state.fontScale:mask.measureText(' ').width)*pitch;
      backLayouts = alignedBackMarquees([zhWidth, enWidth], textWidth, [zhGap, enGap], offset);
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
    mask.save(); mask.beginPath(); mask.rect(textStart, 0, textColumns, rows); mask.clip();
    mask.font = `400 ${(modern ? 30 : 15) * state.fontScale}px ${typeface}`;
    mask.textBaseline = 'middle'; mask.textAlign = 'left'; mask.fillStyle = '#fff';
    const messages = [parts.chinese, parts.english].filter(Boolean);
    const layout = layoutMarquee(messages.map(message => mask.measureText(message).width * pitch), textWidth, textWidth + state.gap * mask.measureText(' ').width * pitch);
    for (const segment of marqueePlacements(layout, time, state.speed)) mask.fillText(messages[segment.index], textStart + segment.x / pitch, rows / 2);
    mask.restore();
  }
  const pixels = mask.getImageData(0, 0, cols, rows).data;
  ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
  ctx.fillStyle = options.legacy ? '#151612' : modern || options.noArrow ? '#070809' : '#060906'; ctx.fillRect(x, y, w, h);
  const dot = (col: number, row: number) => {
    const px = x + (col + .5) * pitch, py = y + (row + .5) * pitch;
    ctx.moveTo(px + pitch * .34, py); ctx.arc(px, py, pitch * .34, 0, Math.PI * 2);
  };
  for (const lit of [false, true]) {
    ctx.fillStyle = lit ? color : options.legacy ? '#36392e' : modern || options.noArrow ? '#171515' : '#243023';
    ctx.beginPath();
    for (let row = 0; row < rows; row++) for (let col = 0; col < cols; col++) {
      if ((pixels[(row * cols + col) * 4 + 3] >= 108) === lit) dot(col, row);
    }
    ctx.fill();
  }
  // The arrow clock never changes the text clock or its reserved columns.
  if (arrowIsVisible(state, time)) {
    ctx.fillStyle = profile === 'modern-single' ? color : '#78ee09'; ctx.beginPath();
    const rowOffset = Math.floor((rows - arrowRows) / 2);
    for (const [edge, start] of [['left', leftArrow ? arrowPadding : null], ['right', rightArrow ? cols - arrowWidth - arrowPadding : null]] as const) {
      if (start === null) continue;
      if (horizontalArrow) {
        for (let row = 0; row < arrowRows; row++) for (let col = 0; col < arrowWidth; col++) {
          const active = shortArrow
            ? (col < shaftWidth && row >= 5 && row <= 10) || (col >= shaftWidth && Math.abs(row - 7.5) <= 7.5 - (col - shaftWidth))
            : (col < 14 && row >= 6 && row <= 9) || (col >= 14 && Math.abs(row - 7.5) <= 21.5 - col);
          const pointsLeft = edge === 'left';
          if (active) dot(start + (pointsLeft ? arrowWidth - col - 1 : col), row + rowOffset);
        }
      } else DOWN_ARROW.forEach((row, rowIndex) => [...row].forEach((cell, columnIndex) => {
        if (cell === '1') dot(start + columnIndex, rowIndex + rowOffset);
      }));
    }
    ctx.fill();
  }
  ctx.restore();
}

function legacyGangway(ctx: Ctx, state: StudioState, time: number) {
  panel(ctx, 3, 3, 1434, 174, '#101111', 3);
  panel(ctx, 5, 5, 1430, 170, '#171818', 2);
  panel(ctx, 52, 31, 1336, 116, '#151612', 1);
  drawGangwayLed(ctx, state, time, 57, 34, 1326, 110, getPreset(state.presetId).ledColor, { legacy: true });
  for (const sx of [24, 1416]) for (const sy of [22, 158]) {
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
    if (active) label(ctx, '下一站', x, 111, 13, color, 600, 400, 'center');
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
      if (station.transfers?.length) {
        const ty = Math.min(215, 139 + chars.length * (fontSize + 1));
        label(ctx, station.transfers.join('/'), x, ty, 8, route.color, 700, step - 3, 'center');
      }
    });
  }
  ctx.restore();
  label(ctx, flashing ? '闪灯线路图  ·  动态到站指示' : '上海轨道交通  ·  线路示意图', 42, 247, 10, '#737c70', 500);
  label(ctx, `${preset.name}    ${preset.alias}`, 1393, 247, 10, '#737c70', 400, 440, 'right');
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
    if (active) label(ctx, '下一站', px, y - 24, 12, dark ? '#eaf6ee' : color, 600, step * 0.92, 'center');
  });
}

function lcdMap(ctx: Ctx, state: StudioState) {
  const route = getLine(getPreset(state.presetId).line);
  panel(ctx, 28, 27, 1384, 204, '#f1f5ed', 4);
  panel(ctx, 28, 27, 435, 204, route.color, 4);
  ctx.fillStyle = route.color; ctx.fillRect(445, 27, 18, 204);
  label(ctx, '下一站  Next station', 55, 66, 19, '#ffffffe0', 500, 370);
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
function foldedRouteMap(ctx: Ctx, state: StudioState, closed: boolean, continuous = false, time = 0) {
  const route = getLine(getPreset(state.presetId).line);
  const ordered = closed ? getRouteStations(state) : getRouteStations(state).reverse();
  const split = Math.ceil(ordered.length / 2), upper = ordered.slice(0,split), lower = ordered.slice(split);
  const top = 112, bottom = 186, left = 80, right = 1360;
  panel(ctx,28,27,1384,204,continuous?'#f8f7e9':'#f0f4fa',4);
  panel(ctx,28,27,1384,48,continuous?'#edeede':closed?'#39177b':'#27a6d7',4);
  const headerColor = continuous?'#384238':'#fff';
  lineBadge(ctx,route.id,route.color,43,34,32);
  label(ctx,route.name,88,57,19,headerColor,600,160);
  label(ctx,continuous?'环线线路图':`${state.phase==='arriving'?'到站':'下一站'}：${state.nextStation}`,300,56,22,headerColor,600,650);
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
  const forward = closed?circulation==='外圈':state.direction.trim()===getRouteStations(state)[0].zh;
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
  const route=getLine('1'),nearby=getVisibleStations(state);
  const current=nearby.findIndex(s=>s.zh.trim()===state.nextStation.trim());
  const start=Math.max(0,Math.min(current-2,nearby.length-5));
  const stations=nearby.slice(start,start+5);
  const interchange=route.stations.find(s=>s.zh===state.nextStation.trim())?.transfers;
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
  panel(ctx,1097,27,315,204,'#c82b3b',3);
  label(ctx,'轨道交通1号线',1254,59,25,'#fff',600,285,'center');
  label(ctx,'Rail Transit Line 1',1254,80,13,'#fff',400,280,'center');
  if (shouldShowTerminal(state)) label(ctx,`往 ${state.terminal}`,1254,118,21,'#fff',400,280,'center');
  panel(ctx,1110,137,288,80,'#f5f7f3',3);
  label(ctx,state.phase==='arriving'?'到达站':'下一站',1121,157,15,'#8b3941',400,95);
  label(ctx,state.nextStation,1254,186,28,'#b9263c',400,265,'center');
  label(ctx,state.nextStationEn,1254,208,12,'#783e46',400,265,'center');
}

function threeStationMap(ctx: Ctx, state: StudioState) {
  const ordered=getRouteStations(state);
  if(state.direction.trim()===ordered[0].zh)ordered.reverse();
  const index=ordered.findIndex(s=>s.zh===state.nextStation.trim());
  const start=Math.max(0,Math.min(index-1,ordered.length-3));
  const stations=state.neighborMode==='custom'||index<0?getVisibleStations(state).slice(0,3):ordered.slice(start,start+3);
  panel(ctx,28,27,1384,204,'#eaf6fb',4);
  panel(ctx,28,27,1384,57,'#168c7e',4);
  label(ctx,'16号线',47,53,18,'#fff',600,160);
  // Current project routes are all-stop services; express stopping patterns are not inferred from a photo.
  label(ctx,'普通车',255,52,19,'#f7edaa',600,200);
  label(ctx,'All-stop Train',255,71,11,'#e6f9ed',400,200);
  label(ctx,`下一站：${state.nextStation}`,500,52,21,'#fff',600,400);
  label(ctx,state.nextStationEn,500,72,12,'#fff',400,400);
  if (shouldShowTerminal(state)) {
    label(ctx,`终点站：${state.terminal}`,1377,52,20,'#fff',500,440,'right');
    label(ctx,getTerminalEnglish(state),1377,72,11,'#fff',400,440,'right');
  }
  line(ctx,185,143,675,143,'#a9ced7',8);
  const activeIndex=stations.findIndex(station=>station.zh.trim()===state.nextStation.trim());
  stations.forEach((station,i)=>{
    const x=185+i*245,active=i===activeIndex;
    circle(ctx,x,143,active?22:19,active?'#e3ba39':i<activeIndex?'#cd4546':'#36b379','#7cabb6',3);
    const caption=stationCaption(station,state);
    label(ctx,caption.zh,x,193,21,'#164b63',active?700:400,220,'center');
    label(ctx,caption.en,x,215,12,'#3f697b',400,220,'center');
  });
  doorIcon(ctx,870,112,45,state.doorSide,'#318a88');
  label(ctx,`开${state.doorSide==='left'?'左':'右'}边门`,888,194,18,'#245d65',500,260,'center');
  label(ctx,`Doors open on the ${state.doorSide}`,888,214,11,'#426a78',400,260,'center');
  panel(ctx,1083,91,312,128,'#d8f0f0',3);
  panel(ctx,1083,91,312,37,'#168c7e',3);
  label(ctx,'温馨提示  Notes',1239,117,19,'#fff',500,290,'center');
  label(ctx,'请将座位让给有需要的乘客',1239,158,17,'#285d72',400,285,'center');
  label(ctx,'Please offer your seat to those in need.',1239,184,11,'#426a78',400,280,'center');
}

function continuousIndicatorMap(ctx: Ctx, state: StudioState, time: number) {
  if(state.presetId==='04A01'){foldedRouteMap(ctx,state,true,true,time);return;}
  paperMap(ctx,state,time,false);
  if (usesNeighborTriplet(state)) return;
  const stations=getRouteStations(state),current=stations.findIndex(s=>s.zh===state.nextStation.trim());
  for(let x=67;x<=1374;x+=4)circle(ctx,x,107,1.6,'#bdc66c');
  if(current>=0)circle(ctx,67+1307*current/(stations.length-1),107,6,Math.floor(time*2)%2?'#6d231b':'#ff3f26','#6b795f');
}

function overdoor(ctx: Ctx, state: StudioState, time: number) {
  bezel(ctx, 1440, 260, 25);
  const preset = getPreset(state.presetId);
  if(preset.id==='01A06')localFiveStationMap(ctx,state);
  else if(preset.id==='04A02')foldedRouteMap(ctx,state,true);
  else if(preset.id==='08C04')foldedRouteMap(ctx,state,false);
  else if(preset.id==='16A01')threeStationMap(ctx,state);
  else if(['02A03','02A04','04A01','10A01','13A01'].includes(preset.id))continuousIndicatorMap(ctx,state,time);
  else if (preset.style === 'lcd') lcdMap(ctx, state);
  else paperMap(ctx, state, time, preset.style === 'dots');
}

function gangway(ctx: Ctx, state: StudioState, time: number) {
  const preset = getPreset(state.presetId);
  const profile = ledProfile(state), dual = isDualRow(state), height = getScreenSize('gangway', state).height;
  if (isLegacyLine6(state) && !dual) { legacyGangway(ctx, state, time); return; }
  const modern = profile === 'modern-single' || profile === 'modern-dual';
  if (modern) {
    // A continuous glass fascia conceals the LED housing on the photographed newer cars.
    const glass = ctx.createLinearGradient(0, 0, 1440, height);
    glass.addColorStop(0, '#0e1115'); glass.addColorStop(.4, '#040609'); glass.addColorStop(.72, '#13171c'); glass.addColorStop(1, '#07090b');
    panel(ctx, 4, 4, 1432, height - 10, glass, 4);
    line(ctx, 8, height - 8, 1432, height - 8, '#a1a8aa', 4);
    if (isAmberGlass(state)) {
      drawGangwayLed(ctx, state, time, 52, 35, 1336, height - 72, preset.ledColor);
    } else if (profile === 'modern-dual') {
      metroLogo(ctx, 78, height / 2, 37);
      drawGangwayLed(ctx, state, time, 151, 35, 1224, height - 72, '#ff4b48');
    } else drawGangwayLed(ctx, state, time, 52, 34, 1336, height - 70, '#ff5145');
    return;
  }
  if (profile === 'large-dual') {
    panel(ctx, 8, 12, 1424, height - 24, '#121313', 4);
    panel(ctx, 38, 20, 1364, height - 40, '#232621', 2);
    const active = MATRIX_09A02.active;
    drawGangwayLed(ctx, state, time, active.x, active.y, active.width, active.height, '#ffd06a');
    return;
  }
  bezel(ctx, 1440, height, 29);
  if (preset.gangwayDisplay === 'none' || preset.id === '06C01') {
    label(ctx, '此车型早期未配置贯通道 LED', 720, 88, 25, '#7c8976', 500, 1100, 'center');
    label(ctx, 'NO GANGWAY DISPLAY FITTED · EARLY CONFIGURATION', 720, 118, 12, '#8d9987', 500, 1100, 'center');
    return;
  }
  panel(ctx, 32, 29, 1376, height - 61, '#343b32', 8);
  panel(ctx, 38, 35, 1364, height - 73, '#040704', 5);
  drawGangwayLed(ctx, state, time, 56, 41, 1328, height - 84, preset.ledColor);
  label(ctx, '上海地铁  SHANGHAI METRO', 720, height - 14, 9, '#737d71', 600, 300, 'center');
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

function backToBack(ctx: Ctx, state: StudioState, time: number) {
  // A shallow trapezoid represents the lower face of the suspended double-sided cabinet.
  const metal = ctx.createLinearGradient(0, 0, 0, 360);
  metal.addColorStop(0, '#eff0ec'); metal.addColorStop(.12, '#9ba3a3'); metal.addColorStop(.25, '#e4e7e3'); metal.addColorStop(.75, '#a7aeab'); metal.addColorStop(1, '#d2d9d4');
  ctx.fillStyle = metal; ctx.beginPath(); ctx.moveTo(17, 20); ctx.lineTo(1263, 20); ctx.lineTo(1190, 288); ctx.lineTo(90, 288); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#080a0d'; ctx.beginPath(); ctx.moveTo(36, 35); ctx.lineTo(1244, 35); ctx.lineTo(1178, 265); ctx.lineTo(102, 265); ctx.closePath(); ctx.fill();
  const pole = ctx.createLinearGradient(617, 0, 661, 0);
  pole.addColorStop(0, '#7a8586'); pole.addColorStop(.35, '#edf0ed'); pole.addColorStop(.62, '#b9c3be'); pole.addColorStop(1, '#6b7879');
  ctx.fillStyle = pole; ctx.fillRect(620, 288, 40, 72);
  ctx.fillStyle = '#a2ada8'; ctx.fillRect(609, 287, 62, 8);
  if (state.backToBackEnabled === false) return;
  const normal = buildMessageParts(state);
  drawGangwayLed(ctx, state, time, 139, 62, 1002, 175, '#ff4b48', {
    dual: true, noArrow: true,
    messages: { chinese: state.backToBackMessageZh || normal.chinese, english: state.backToBackMessageEn || normal.english },
  });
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

function stationCard(ctx: Ctx, heading: string, headingEn: string, name: string, nameEn: string, x: number, y: number, w: number, h: number) {
  panel(ctx, x, y, w, h, '#fbfbf8', 7);
  const center = x + w / 2;
  label(ctx, heading, center, y + 47, 37, '#111', 400, w - 25, 'center', HEITI_FONT);
  label(ctx, headingEn, center, y + 76, 21, '#111', 400, w - 24, 'center', 'Arial, sans-serif');
  label(ctx, name, center, y + h * .66, 38, '#111', 400, w - 20, 'center', HEITI_FONT);
  label(ctx, nameEn, center, y + h * .66 + 31, 19, '#111', 400, w - 24, 'center', 'Arial, sans-serif');
}

/** Shared TV correction: left video, white station cards, and a white safety ticker. */
function tv(ctx: Ctx, state: StudioState, time: number, media?: RenderMedia) {
  panel(ctx, 3, 3, 954, 534, '#111313', 7);
  panel(ctx, 8, 8, 944, 524, '#242626', 3);
  const x = 15, y = 15, videoWidth = 649, rightX = 670, cardWidth = 275;
  videoFrame(ctx, media, x, y, videoWidth, 452);
  const showTerminal = shouldShowTerminal(state);
  const ringService = getPreset(state.presetId).line === '4' && !showTerminal;
  stationCard(ctx, state.stationLabel ?? '下一站', state.stationLabelEn ?? 'Next station', state.nextStation, state.nextStationEn, rightX, y, cardWidth, showTerminal || ringService ? 249 : 510);
  if (showTerminal || ringService) stationCard(ctx, state.terminalLabel ?? '终点站', state.terminalLabelEn ?? 'Terminal Station', ringService ? `${getRingDirection(state)}运行` : state.terminal, ringService ? getRingDirection(state)==='内圈'?'Inner Circle':'Outer Circle' : getTerminalEnglish(state), rightX, 270, cardWidth, 255);
  ctx.save(); round(ctx, x, 473, videoWidth, 52, 6); ctx.clip();
  ctx.fillStyle = '#fbfbf8'; ctx.fillRect(x, 473, videoWidth, 52);
  ctx.font = `400 30px ${HEITI_FONT}`;
  ctx.textBaseline = 'middle'; ctx.textAlign = 'left'; ctx.fillStyle = '#111';
  const safety = '请先下后上，注意站台间隙；请将座位让给有需要的乘客；地铁内严禁乞讨、卖艺、兜售物品。';
  const width = ctx.measureText(safety).width;
  const period = width + 80;
  const offset = Math.max(0, time) * Math.max(0, state.speed) % period;
  for (let tx = -offset; tx < videoWidth; tx += period) ctx.fillText(safety, x + tx, 500);
  ctx.restore();
}

function inset(ctx: Ctx, x: number, y: number, w: number, scope: Exclude<ScreenScope, 'all'>, state: StudioState, time: number, media?: RenderMedia) {
  const size = getScreenSize(scope, state);
  ctx.save(); ctx.translate(x, y); ctx.scale(w / size.width, w / size.width);
  if (scope === 'overdoor') overdoor(ctx, state, time);
  else if (scope === 'gangway') gangway(ctx, state, time);
  else if (scope === 'backToBack') backToBack(ctx, state, time);
  else tv(ctx, state, time, media);
  ctx.restore();
}

function composite(ctx: Ctx, state: StudioState, time: number, media?: RenderMedia) {
  const preset = getPreset(state.presetId), route = getLine(preset.line);
  const wall = ctx.createLinearGradient(0, 0, 0, 1080);
  wall.addColorStop(0, '#dce2d8'); wall.addColorStop(0.5, '#e8ebe3'); wall.addColorStop(1, '#cdd6cb');
  ctx.fillStyle = wall; ctx.fillRect(0, 0, 1920, 1080);
  line(ctx, 32, 0, 32, 1080, '#ffffff65', 2); line(ctx, 1888, 0, 1888, 1080, '#b2bead', 2);
  label(ctx, '上海地铁 · 车载乘客信息系统', 75, 49, 22, '#375541', 600);
  label(ctx, `${preset.name}  /  ${preset.alias}`, 1844, 48, 17, '#6b7d6a', 500, 580, 'right');
  label(ctx, '01  门上线路图', 79, 88, 13, '#61765f', 600);
  inset(ctx, 72, 103, 1776, 'overdoor', state, time);
  label(ctx, '02  贯通道信息屏', 79, 449, 13, '#61765f', 600);
  inset(ctx, 72, 462, 1096, 'gangway', state, time);
  label(ctx, '03  背靠背信息屏', 1207, 449, 13, '#61765f', 600);
  inset(ctx, 1200, 462, 648, 'backToBack', state, time);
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
  else if (scope === 'gangway') gangway(ctx, state, seconds);
  else if (scope === 'backToBack') backToBack(ctx, state, seconds);
  else tv(ctx, state, seconds, media);
  ctx.restore();
}
