import { THIN_LED_GLYPHS } from './led-thin-glyphs';

export const LED_INK_THRESHOLD = 108;
const NATIVE_ROWS = 12;
const GLYPH_GAP = 2;
const HAN_EXTRA_COLUMNS = 1;
const IDEOGRAPH = /^\p{Ideographic}/u;
const FALLBACK_SCALE = 4;
const FALLBACK_FONT = '"Microsoft YaHei", "PingFang SC", "Noto Sans CJK SC", "Segoe UI Emoji", sans-serif';
const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : undefined;

interface Glyph {
  width: number;
  rows: readonly number[];
  alignEdges?: boolean;
}

interface ThinLedText {
  width: number;
  draw(ctx: CanvasRenderingContext2D, x: number, y: number, from: number, to: number): void;
}

interface ThinLedLayoutOptions {
  maxWidth?: number;
  widthReferenceHeight?: number;
}

const glyphCache = new Map<string, Glyph>();
const layoutCache = new Map<string, ThinLedText>();
let fallbackCanvas: HTMLCanvasElement | undefined;

function readGlyph(character: string): Glyph {
  const cached = glyphCache.get(character);
  if (cached) return cached;
  const stored = THIN_LED_GLYPHS[character];
  const sourceGlyph = stored
    ? { width: parseInt(stored[0], 16), rows: Array.from({ length: NATIVE_ROWS }, (_, row) => parseInt(stored.slice(1 + row * 3, 4 + row * 3), 16)) }
    : rasterizeFallback(character);
  const first = sourceGlyph.rows.findIndex(Boolean);
  let last = sourceGlyph.rows.length - 1;
  while (last > first && !sourceGlyph.rows[last]) last--;
  // 短笔画和标点沿用原本的垂直位置，例如「一」和「。」。
  const glyph = IDEOGRAPH.test(character) && first >= 0 && last - first >= 3
    ? { width: sourceGlyph.width, rows: sourceGlyph.rows.slice(first, last + 1), alignEdges: true }
    : sourceGlyph;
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

function fitGlyphRows(glyph: Glyph, height: number): number[] {
  const rows = Array<number>(height).fill(0);
  if (!glyph.alignEdges) {
    glyph.rows.forEach((bits, index) => {
      const start = Math.floor(index * height / NATIVE_ROWS);
      const end = Math.max(start + 1, Math.floor((index + 1) * height / NATIVE_ROWS));
      for (let row = start; row < end; row++) rows[row] |= bits;
    });
    return rows;
  }

  const last = glyph.rows.length - 1;
  let previousRow = 0;
  glyph.rows.forEach((bits, index) => {
    const targetRow = Math.round(index * (height - 1) / last);
    if (targetRow > previousRow + 1) {
      // 只延伸相邻行连通的竖笔和斜笔，让横笔保持单点厚。
      const connection = glyph.rows[index - 1] & (bits | (bits << 1) | (bits >> 1));
      for (let row = previousRow + 1; row < targetRow; row++) rows[row] = connection;
    }
    rows[targetRow] |= bits;
    previousRow = targetRow;
  });
  return rows;
}

export function thinLedText(message: string, height: number, {
  maxWidth = Infinity, widthReferenceHeight = height,
}: ThinLedLayoutOptions = {}): ThinLedText {
  const key = `${height}/${widthReferenceHeight}/${maxWidth}/${message}`;
  const cached = layoutCache.get(key);
  if (cached) return cached;
  const source = message.normalize('NFC');
  const characters = segmenter ? Array.from(segmenter.segment(source), part => part.segment) : [...source];
  const widthScale = widthReferenceHeight / NATIVE_ROWS;
  const glyphs = characters.map(character => {
    const glyph = readGlyph(character);
    const ideograph = IDEOGRAPH.test(character);
    return { glyph, ideograph, advance: glyph.width * widthScale + (ideograph ? HAN_EXTRA_COLUMNS : 0) };
  });
  const totalAdvance = glyphs.reduce((sum, { advance }) => sum + advance, 0);
  const separators = Math.max(0, glyphs.length - 1);
  const requestedGap = thinLedGlyphGap(widthReferenceHeight);
  const width = Math.min(Math.round(totalAdvance) + separators * requestedGap, maxWidth);
  const gap = separators ? Math.max(0, Math.min(requestedGap, Math.floor((width - glyphs.length) / separators))) : 0;
  const scaleX = (width - separators * gap) / Math.max(1, totalAdvance);
  let position = 0;
  const positions = glyphs.map(({ glyph, ideograph, advance }, index) => {
    const left = Math.round(position * scaleX) + index * gap;
    position += advance;
    const right = Math.max(left + 1, Math.round(position * scaleX) + index * gap);
    const columns = right - left;
    // 把新增的一列分配到字身内部，避免它落在字模边缘的空白里。
    const snapColumn = ideograph && columns > glyph.width ? Math.round : Math.floor;
    return { glyphWidth: glyph.width, rows: fitGlyphRows(glyph, height), left, columns, snapColumn };
  });
  const layout: ThinLedText = {
    width,
    draw(ctx, x, y, from, to) {
      // Snap once for the entire string so horizontal motion cannot change any glyph.
      const origin = Math.round(x);
      const top = Math.round(y);
      for (const { glyphWidth, rows, left, columns, snapColumn } of positions) {
        const glyphX = origin + left;
        if (glyphX >= to) break;
        if (glyphX + columns <= from) continue;
        for (let row = 0; row < rows.length; row++) {
          const bits = rows[row];
          if (!bits) continue;
          for (let col = 0; col < glyphWidth; col++) {
            if (!(bits & (1 << (NATIVE_ROWS - 1 - col)))) continue;
            const start = glyphX + snapColumn(col * columns / glyphWidth);
            const end = glyphX + snapColumn((col + 1) * columns / glyphWidth);
            ctx.fillRect(start, top + row, Math.max(1, end - start), 1);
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

export function thinLedSpaceWidth(height: number): number {
  return Math.round(6 * height / NATIVE_ROWS) + thinLedGlyphGap(height);
}
