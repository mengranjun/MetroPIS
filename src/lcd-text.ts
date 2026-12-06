// 在 LCD 卡片和通告页内按实际字体度量换行，保留词组并平衡每行宽度。
interface LcdText {
  text: string;
  family: string;
  size: number;
  weight?: number;
}

interface LcdTextBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

type Measure = (text: string) => number;
type TextRun = { before: string; text: string };

const graphemeSegmenter = typeof Intl.Segmenter === 'function'
  ? new Intl.Segmenter(undefined, { granularity: 'grapheme' })
  : undefined;
function graphemes(value: string): string[] {
  return graphemeSegmenter
    ? Array.from(graphemeSegmenter.segment(value), part => part.segment)
    : [...value];
}

function breakableRuns(value: string, width: number, measure: Measure): TextRun[] {
  const runs: TextRun[] = [];
  let before = '';
  const pieces = value.match(/\s+|[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}，、。！？；：…）》」】]|[^\s\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}，、。！？；：…）》」】]+/gu) ?? [];
  for (const piece of pieces) {
    if (/^\s+$/u.test(piece)) {
      before = piece;
      continue;
    }
    const last = runs.at(-1);
    if (last && !before && /^[，、。！？；：…）》」】]$/u.test(piece)) last.text += piece;
    else runs.push({ before, text: piece });
    before = '';
  }
  return runs.flatMap(run => {
    // 人工输入的超宽单词也需要有断行机会。
    if (measure(run.text) <= width) return [run];
    return graphemes(run.text).map((text, index) => ({ before: index === 0 ? run.before : '', text }));
  });
}

export function wrapLcdText(value: string, width: number, measure: Measure): string[] {
  if (measure(value) <= width) return [value];
  const runs = breakableRuns(value, width, measure);
  const plans = new Array<{ cost: number; line: string; next: number }>(runs.length + 1);
  plans[runs.length] = { cost: 0, line: '', next: runs.length };
  for (let start = runs.length - 1; start >= 0; start--) {
    let best = { cost: Infinity, line: runs[start].text, next: start + 1 };
    let line = '';
    for (let end = start; end < runs.length; end++) {
      line += end === start ? runs[end].text : runs[end].before + runs[end].text;
      const used = measure(line);
      if (used > width && end !== start) break;
      // 优先选择多字或多词行。行数相同再选更均匀的断行。
      const orphan = end === start && runs.length > 1;
      const unused = Math.max(0, 1 - used / width);
      const cost = 1 + unused * unused + (orphan ? 4 : 0) + plans[end + 1].cost;
      if (cost < best.cost) best = { cost, line, next: end + 1 };
    }
    plans[start] = best;
  }
  const lines: string[] = [];
  for (let index = 0; index < runs.length; index = plans[index].next)
    lines.push(plans[index].line);
  return lines;
}

function font(text: LcdText, size: number) {
  return `${text.weight ?? 400} ${size}px ${text.family}`;
}

export function lcdTextFits(ctx: CanvasRenderingContext2D, text: LcdText, width: number): boolean {
  ctx.font = font(text, text.size);
  return ctx.measureText(text.text).width <= width;
}

function layoutLcdText(ctx: CanvasRenderingContext2D, texts: LcdText[], width: number, height: number, gap: number) {
  const content = texts.filter(text => text.text.trim());
  function layout(scale: number) {
    let total = Math.max(0, content.length - 1) * gap;
    const groups = content.map(text => {
      const size = Math.max(1, Math.floor(text.size * scale * 2) / 2);
      ctx.font = font(text, size);
      const lines = wrapLcdText(text.text, width, value => ctx.measureText(value).width);
      const lineHeight = size * 1.22;
      total += lines.length * lineHeight;
      return { font: ctx.font, lines, lineHeight };
    });
    return { groups, total };
  }
  const preferred = layout(1);
  if (preferred.total <= height) return preferred;
  let minimum = 0, maximum = 1;
  let best = layout(minimum);
  for (let i = 0; i < 8; i++) {
    const scale = (minimum + maximum) / 2;
    const candidate = layout(scale);
    if (candidate.total <= height) {
      minimum = scale;
      best = candidate;
    } else maximum = scale;
  }
  return best;
}

const lcdLayouts = new Map<string, ReturnType<typeof layoutLcdText>>();

/** 绘制以盒子为中心的多段文字。只在按推荐字号换行后仍放不下时缩小字号。 */
export function drawLcdText(ctx: CanvasRenderingContext2D, box: LcdTextBox, texts: LcdText[], color: string, gap: number) {
  ctx.save();
  ctx.beginPath(); ctx.rect(box.x, box.y, box.width, box.height); ctx.clip();
  const key = JSON.stringify([texts, box.width, box.height, gap]);
  let layout = lcdLayouts.get(key);
  if (!layout) {
    layout = layoutLcdText(ctx, texts, box.width, box.height, gap);
    if (lcdLayouts.size >= 128) lcdLayouts.clear();
    lcdLayouts.set(key, layout);
  }
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const center = box.x + box.width / 2;
  let top = box.y + (box.height - layout.total) / 2;
  for (const group of layout.groups) {
    ctx.font = group.font;
    for (const line of group.lines) {
      ctx.fillText(line, center, top + group.lineHeight / 2);
      top += group.lineHeight;
    }
    top += gap;
  }
  ctx.restore();
}
