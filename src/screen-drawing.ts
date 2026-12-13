// Canvas primitives shared by the dedicated and reference-based displays.
type Ctx = CanvasRenderingContext2D;
const FONT = '"Microsoft YaHei", "PingFang SC", "Noto Sans CJK SC", Arial, sans-serif';

export function round(ctx: Ctx, x: number, y: number, w: number, h: number, radius = 8) {
  const r = Math.min(radius, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function panel(ctx: Ctx, x: number, y: number, w: number, h: number, color: string | CanvasGradient, radius = 8) {
  round(ctx, x, y, w, h, radius);
  ctx.fillStyle = color;
  ctx.fill();
}

export function label(ctx: Ctx, value: string, x: number, y: number, size: number, color: string, weight = 400, width?: number, align: CanvasTextAlign = 'left', font = FONT) {
  ctx.font = `${weight} ${size}px ${font}`;
  if (width) {
    const measured = ctx.measureText(value).width;
    // Once small map captions reach 8 px, fit the rest horizontally using maxWidth.
    const minimum = Math.min(size, Math.max(8, size * .5));
    if (measured > width) ctx.font = `${weight} ${Math.max(minimum, size * width / measured)}px ${font}`;
  }
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = 'alphabetic';
  if (width) ctx.fillText(value, x, y, width);
  else ctx.fillText(value, x, y);
}

export function line(ctx: Ctx, x: number, y: number, x2: number, y2: number, color: string, width = 1) {
  ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x2, y2);
  ctx.lineWidth = width; ctx.strokeStyle = color; ctx.stroke();
}

export function circle(ctx: Ctx, x: number, y: number, r: number, fill: string | CanvasGradient, stroke?: string, width = 1) {
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fillStyle = fill; ctx.fill();
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = width; ctx.stroke(); }
}

export function screw(ctx: Ctx, x: number, y: number) {
  circle(ctx, x, y, 5, '#9c9b91', '#faf9ef');
  circle(ctx, x - 0.5, y - 0.5, 3.3, '#c9c8bd');
  line(ctx, x - 2.2, y + 1.8, x + 2.2, y - 1.8, '#777b75', 1.2);
}

export function bezel(ctx: Ctx, w: number, h: number, depth = 20) {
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

export function arrow(ctx: Ctx, x: number, y: number, size: number, direction: 'left' | 'right', color: string) {
  ctx.save(); ctx.translate(x, y); if (direction === 'left') ctx.scale(-1, 1);
  ctx.beginPath(); ctx.moveTo(-size * 0.46, -size * 0.15); ctx.lineTo(size * 0.06, -size * 0.15);
  ctx.lineTo(size * 0.06, -size * 0.43); ctx.lineTo(size * 0.49, 0);
  ctx.lineTo(size * 0.06, size * 0.43); ctx.lineTo(size * 0.06, size * 0.15);
  ctx.lineTo(-size * 0.46, size * 0.15); ctx.closePath(); ctx.fillStyle = color; ctx.fill(); ctx.restore();
}

export function doorIcon(ctx: Ctx, x: number, y: number, s: number, side: 'left' | 'right', color: string) {
  ctx.save(); ctx.strokeStyle = color; ctx.lineWidth = 2.3;
  ctx.strokeRect(x, y, s * 0.78, s);
  line(ctx, x + s * 0.39, y, x + s * 0.39, y + s, color, 1.6);
  ctx.fillStyle = color;
  ctx.fillRect(x + s * 0.1, y + s * 0.14, s * 0.2, s * 0.37);
  ctx.fillRect(x + s * 0.48, y + s * 0.14, s * 0.2, s * 0.37);
  arrow(ctx, x + (side === 'left' ? -s * 0.35 : s * 1.11), y + s * 0.52, s * 0.4, side, color);
  ctx.restore();
}

export function metroLogo(ctx: Ctx, x: number, y: number, radius: number) {
  ctx.save();
  ctx.strokeStyle = '#c92c48'; ctx.lineWidth = radius * .17;
  ctx.beginPath(); ctx.arc(x, y, radius, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(x - radius * .78, y + radius * .17); ctx.lineTo(x - radius * .33, y - radius * .24);
  ctx.lineTo(x, y + radius * .08); ctx.lineTo(x + radius * .33, y - radius * .24); ctx.lineTo(x + radius * .78, y + radius * .17); ctx.stroke();
  line(ctx, x - radius * .95, y + radius * .35, x + radius * .95, y + radius * .35, '#c92c48', radius * .12);
  ctx.restore();
}
