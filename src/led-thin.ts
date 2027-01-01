import { THIN_LED_GLYPHS } from './led-thin-glyphs';

export const LED_INK_THRESHOLD = 108;
const NATIVE_ROWS = 12;
const GLYPH_GAP = 2;
const HAN_EXTRA_COLUMNS = 1;
const IDEOGRAPH = /^\p{Ideographic}/u;
const SMALL_MARK = /^[。，、：；]$/u;
const FALLBACK_SCALE = 4;
const FALLBACK_FONT = '"Microsoft YaHei", "PingFang SC", "Noto Sans CJK SC", "Segoe UI Emoji", sans-serif';
const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : undefined;

interface Glyph {
  width: number;
  rows: readonly number[];
}

interface ThinLedText {
  width: number;
  gap: number;
  space: number;
  draw(ctx: CanvasRenderingContext2D, x: number, y: number, from: number, to: number): void;
}

interface ThinLedLayoutOptions {
  maxWidth?: number;
  widthReferenceHeight?: number;
  style?: '09A02' | '10A02-back';
}

const glyphCache = new Map<string, Glyph>();
const layoutCache = new Map<string, ThinLedText>();
let fallbackCanvas: HTMLCanvasElement | undefined;
let strikeCanvas: HTMLCanvasElement | undefined;
const strikeCache = new Map<string, number[] | undefined>();

// SimSun supplies hand-fitted monochrome bitmaps at these sizes on Windows.
// Only accept a real one-bit strike. Thresholding an antialiased substitute
// can erase an entire stroke, so other platforms use the bundled dot font.
function readStrike(character: string, size: 14 | 16) {
  const key = size + character;
  if (strikeCache.has(key)) return strikeCache.get(key);
  const canvas = strikeCanvas ??= document.createElement('canvas');
  if (canvas.width !== size) canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.clearRect(0, 0, size, size);
  ctx.font = `400 ${size}px SimSun, "宋体", serif`;
  ctx.fillText(character, 0, size - 2);
  const { data } = ctx.getImageData(0, 0, size, size);
  const rows = Array<number>(size).fill(0);
  let monochrome = true;
  for (let y = 0; y < size && monochrome; y++) for (let x = 0; x < size; x++) {
    const alpha = data[(y * size + x) * 4 + 3];
    if (alpha === 255) rows[y] |= 1 << (size - 1 - x);
    else if (alpha) { monochrome = false; break; }
  }
  const result = monochrome && rows.some(Boolean) ? rows : undefined;
  if (strikeCache.size >= 1024) strikeCache.clear();
  strikeCache.set(key, result);
  return result;
}

function readGlyph(character: string): Glyph {
  const cached = glyphCache.get(character);
  if (cached) return cached;
  const stored = THIN_LED_GLYPHS[character];
  const glyph = stored
    ? { width: parseInt(stored[0], 16), rows: Array.from({ length: NATIVE_ROWS }, (_, row) => parseInt(stored.slice(1 + row * 3, 4 + row * 3), 16)) }
    : rasterizeFallback(character);
  if (glyphCache.size >= 1024) glyphCache.clear();
  glyphCache.set(character, glyph);
  return glyph;
}

function rasterizeFallback(character: string): Glyph {
  const size = NATIVE_ROWS * FALLBACK_SCALE;
  const canvas = fallbackCanvas ??= document.createElement('canvas');
  if (canvas.width !== size) canvas.width = size;
  if (canvas.height !== size) canvas.height = size;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.clearRect(0, 0, size, size);
  ctx.font = `400 ${size}px ${FALLBACK_FONT}`;
  const metrics = ctx.measureText(character);
  const width = Math.max(1, Math.min(NATIVE_ROWS, Math.round(metrics.width / FALLBACK_SCALE)));
  const rows = Array<number>(NATIVE_ROWS).fill(0);
  if (!character.trim()) return { width, rows };

  const left = metrics.actualBoundingBoxLeft;
  const inkWidth = left + metrics.actualBoundingBoxRight;
  const inkHeight = metrics.actualBoundingBoxAscent + metrics.actualBoundingBoxDescent;
  const boxWidth = width * FALLBACK_SCALE;
  const scale = Math.min(1, (boxWidth - 1) / Math.max(1, inkWidth), (size - 1) / Math.max(1, inkHeight));
  const baseline = Math.max(metrics.actualBoundingBoxAscent * scale,
    Math.min(10 * FALLBACK_SCALE, size - metrics.actualBoundingBoxDescent * scale));
  ctx.save();
  ctx.translate((boxWidth - inkWidth * scale) / 2 + left * scale, baseline);
  ctx.scale(scale, scale);
  ctx.fillText(character, 0, 0);
  ctx.restore();

  const { data } = ctx.getImageData(0, 0, size, size);
  let brightest = 0;
  let brightestRow = 0;
  let brightestColumn = 0;
  for (let row = 0; row < NATIVE_ROWS; row++) {
    for (let col = 0; col < width; col++) {
      let ink = 0;
      for (let dy = 0; dy < FALLBACK_SCALE; dy++) {
        for (let dx = 0; dx < FALLBACK_SCALE; dx++) {
          const index = ((row * FALLBACK_SCALE + dy) * size + col * FALLBACK_SCALE + dx) * 4 + 3;
          ink += data[index];
        }
      }
      if (ink >= LED_INK_THRESHOLD * FALLBACK_SCALE ** 2) rows[row] |= 1 << (NATIVE_ROWS - 1 - col);
      if (ink > brightest) {
        brightest = ink;
        brightestRow = row;
        brightestColumn = col;
      }
    }
  }
  // Small marks survive downsampling. A genuinely unavailable glyph is signalled by the replacement character.
  if (!rows.some(Boolean)) {
    if (!brightest && character !== '�') return readGlyph('�');
    rows[brightestRow] = 1 << (NATIVE_ROWS - 1 - brightestColumn);
  }
  return { width, rows };
}

function fitGlyphRows(glyph: Glyph, height: number, ideograph: boolean): number[] {
  const rows = Array<number>(height).fill(0);
  const first = glyph.rows.findIndex(Boolean);
  let last = glyph.rows.length - 1;
  while (last > first && !glyph.rows[last]) last--;
  // 10A02 背靠背屏原有字模上下对齐，短笔画和标点保留原位置。
  if (!ideograph || first < 0 || last - first < 3) {
    glyph.rows.forEach((bits, index) => {
      const start = Math.floor(index * height / NATIVE_ROWS);
      const end = Math.max(start + 1, Math.floor((index + 1) * height / NATIVE_ROWS));
      for (let row = start; row < end; row++) rows[row] |= bits;
    });
    return rows;
  }

  let previousRow = 0;
  for (let index = first; index <= last; index++) {
    const bits = glyph.rows[index];
    const targetRow = Math.round((index - first) * (height - 1) / (last - first));
    if (targetRow > previousRow + 1) {
      // 只延伸相邻行连通的竖笔和斜笔，让横笔保持单点厚。
      const connection = glyph.rows[index - 1] & (bits | (bits << 1) | (bits >> 1));
      for (let row = previousRow + 1; row < targetRow; row++) rows[row] = connection;
    }
    rows[targetRow] |= bits;
    previousRow = targetRow;
  }
  return rows;
}

// Map lit points once, then join only neighbours that form a stroke. Copying
// whole columns would fatten verticals and fill small counters in 嘉、路、曹.
function fitThinGlyph(character: string, glyph: Glyph, columns: number, height: number) {
  // A scaled single-line glyph can span more than 32 lamps. Never pack its output into a JS bit mask.
  const pixels = new Uint8Array(columns * height);
  // Keep punctuation at its original size and on the baseline, including
  // the four-by-four hollow stop. It should not widen with Han characters.
  if (SMALL_MARK.test(character) && columns >= 6 && height >= NATIVE_ROWS) {
    const offset = Math.floor((columns - 6) / 2);
    glyph.rows.forEach((bits, y) => {
      for (let x = 0; x < 6; x++) {
        if (bits & (1 << (NATIVE_ROWS - 1 - x))) pixels[(height - NATIVE_ROWS + y) * columns + offset + x] = 1;
      }
    });
    return pixels;
  }
  const size = Math.min(columns, height) >= 16 ? 16 : 14;
  const strike = IDEOGRAPH.test(character) && columns >= 14 && height >= 14
    ? readStrike(character, size) : undefined;
  const source = strike ?? glyph.rows;
  const stride = strike ? size : NATIVE_ROWS;
  const width = strike ? size : SMALL_MARK.test(character) ? 6 : glyph.width;
  const lit = (x: number, y: number) => x >= 0 && x < width && y < source.length && (source[y] & (1 << (stride - 1 - x)));
  const mapX = (x: number) => Math.round(x * (columns - 1) / Math.max(1, width - 1));
  const mapY = (y: number) => Math.round(y * (height - 1) / Math.max(1, source.length - 1));
  for (let y = 0; y < source.length; y++) for (let x = 0; x < width; x++) {
    if (!lit(x, y)) continue;
    const left = mapX(x), top = mapY(y);
    pixels[top * columns + left] = 1;
    if (lit(x + 1, y)) {
      for (let dx = 1; dx < mapX(x + 1) - left; dx++) pixels[top * columns + left + dx] = 1;
    }
    if (lit(x, y + 1)) {
      for (let r = top + 1; r < mapY(y + 1); r++) pixels[r * columns + left] = 1;
    } else {
      // A diagonal is a stroke only if it is not the corner of an L.
      for (const next of [x - 1, x + 1]) {
        if (lit(next, y) || !lit(next, y + 1)) continue;
        const dx = mapX(next) - left, dy = mapY(y + 1) - top;
        const steps = Math.max(Math.abs(dx), dy);
        for (let i = 1; i < steps; i++) {
          pixels[(top + Math.round(i * dy / steps)) * columns + left + Math.round(i * dx / steps)] = 1;
        }
      }
    }
  }
  return pixels;
}

function fitPhotoGlyph(glyph: Glyph, columns: number, height: number, ideograph: boolean) {
  const pixels = new Uint8Array(columns * height);
  const snap = ideograph && columns > glyph.width ? Math.round : Math.floor;
  fitGlyphRows(glyph, height, ideograph).forEach((bits, row) => {
    for (let col = 0; col < glyph.width; col++) {
      if (!(bits & (1 << (NATIVE_ROWS - 1 - col)))) continue;
      const start = snap(col * columns / glyph.width);
      const end = snap((col + 1) * columns / glyph.width);
      pixels.fill(1, row * columns + start, row * columns + Math.max(start + 1, end));
    }
  });
  return pixels;
}

export function thinLedText(message: string, height: number, {
  maxWidth = Infinity, widthReferenceHeight = height, style = '09A02',
}: ThinLedLayoutOptions = {}): ThinLedText {
  const reference = style === '09A02';
  const key = `${style}/${height}/${widthReferenceHeight}/${maxWidth}/${message}`;
  const cached = layoutCache.get(key);
  if (cached) return cached;
  const source = message.normalize('NFC');
  const characters = segmenter ? Array.from(segmenter.segment(source), part => part.segment) : [...source];
  const widthScale = widthReferenceHeight / NATIVE_ROWS;
  const glyphs = characters.map(character => {
    const glyph = readGlyph(character);
    const ideograph = IDEOGRAPH.test(character);
    const width = reference && SMALL_MARK.test(character) ? 6 : glyph.width;
    return { character, glyph, ideograph, advance: width * widthScale + (ideograph && !reference ? HAN_EXTRA_COLUMNS : 0) };
  });
  const totalAdvance = glyphs.reduce((sum, { advance }) => sum + advance, 0);
  const separators = Math.max(0, glyphs.length - 1);
  const requestedGap = reference ? 1 : thinLedGlyphGap(widthReferenceHeight);
  const width = Math.min(Math.round(totalAdvance) + separators * requestedGap, maxWidth);
  const gap = separators ? Math.max(0, Math.min(requestedGap, Math.floor((width - glyphs.length) / separators))) : 0;
  const scaleX = (width - separators * gap) / Math.max(1, totalAdvance);
  let position = 0;
  const positions = glyphs.map(({ character, glyph, ideograph, advance }, index) => {
    const left = Math.round(position * scaleX) + index * gap;
    position += advance;
    const right = Math.max(left + 1, Math.round(position * scaleX) + index * gap);
    const columns = right - left;
    const pixels = reference ? fitThinGlyph(character, glyph, columns, height) : fitPhotoGlyph(glyph, columns, height, ideograph);
    return { pixels, left, columns };
  });
  const layout: ThinLedText = {
    width, gap, space: Math.round(6 * widthScale) + requestedGap,
    draw(ctx, x, y, from, to) {
      // Snap once for the entire string so horizontal motion cannot change any glyph.
      const origin = Math.round(x);
      const top = Math.round(y);
      for (const { pixels, left, columns } of positions) {
        const glyphX = origin + left;
        if (glyphX >= to) break;
        if (glyphX + columns <= from) continue;
        for (let row = 0; row < height; row++) {
          for (let col = 0; col < columns; col++) {
            if (pixels[row * columns + col]) ctx.fillRect(glyphX + col, top + row, 1, 1);
          }
        }
      }
    },
  };
  if (layoutCache.size >= 8) layoutCache.clear();
  layoutCache.set(key, layout);
  return layout;
}

function thinLedGlyphGap(height: number): number {
  return Math.max(1, Math.round(GLYPH_GAP * height / NATIVE_ROWS));
}
