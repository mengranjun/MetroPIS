// Each physical display retains just its current text mask and the unlit lamp board.
// The two displays alternate during preview and export, with different native pitches.
import { LED_INK_THRESHOLD } from './led-thin';
import { LED_LEVEL } from './model';

type Ctx = CanvasRenderingContext2D;
type Scope = 'gangway' | 'backToBack';

interface Grid {
  scope: Scope;
  cols: number;
  rows: number;
  pitch: number;
  rowPitch: number;
  radius: number;
  unlit?: string;
}

interface Surface {
  mask?: HTMLCanvasElement;
  board?: { key: string; canvas: HTMLCanvasElement };
}
const surfaces: Record<Scope, Surface> = { gangway: {}, backToBack: {} };

export function clearTextMask(scope: Scope, width: number, height: number) {
  const canvas = surfaces[scope].mask ??= document.createElement('canvas');
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx?.clearRect(0, 0, width, height);
  return ctx;
}

export function lamp(ctx: Ctx, grid: Grid, col: number, row: number) {
  const { pitch, rowPitch, radius } = grid;
  const px = (col + .5) * pitch, py = (row + .5) * rowPitch;
  ctx.moveTo(px + radius, py);
  if (pitch === rowPitch) ctx.arc(px, py, radius, 0, Math.PI * 2);
  else ctx.ellipse(px, py, radius, radius * rowPitch / pitch, 0, 0, Math.PI * 2);
}

function drawUnlitBoard(ctx: Ctx, grid: Grid) {
  const { scope, pitch, rowPitch, cols, rows, radius, unlit } = grid;
  if (!unlit) return;
  const key = [cols, rows, pitch, rowPitch, radius, unlit].join('/');
  const surface = surfaces[scope];
  if (surface.board?.key !== key) {
    const canvas = surface.board?.canvas ?? document.createElement('canvas');
    canvas.width = Math.ceil(cols * pitch);
    canvas.height = Math.ceil(rows * rowPitch);
    // A GPU board would migrate a readback canvas mid-frame on its first drawImage,
    // changing antialiasing even on the cabinet outside the LED area.
    const board = canvas.getContext('2d', { willReadFrequently: true });
    if (!board) return;
    board.fillStyle = unlit;
    board.beginPath();
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) lamp(board, grid, col, row);
    }
    board.fill();
    surface.board = { key, canvas };
  }
  ctx.drawImage(surface.board.canvas, 0, 0);
}

interface LampLight {
  color: string;
  glow?: string;
  brightness?: number;
  contrast?: number;
}

function scaleLight(color: string, factor: number) {
  if (factor === 1) return color;
  const rgb = [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16));
  const gain = Math.min(factor, 255 / Math.max(1, ...rgb));
  return '#' + rgb.map(channel => Math.round(channel * gain).toString(16).padStart(2, '0')).join('');
}

// Increase coverage of the bright cores against the unlit board. Leave a gap
// even on dense matrices, and never change the pitch or number of lamps.
export function litGrid(grid: Grid, contrast: number = LED_LEVEL.default) {
  if (contrast <= 100) return grid;
  const radius = grid.radius + (grid.pitch * .49 - grid.radius) * (contrast / 100 - 1);
  return { ...grid, radius };
}

/** 保留 RGB 比例。纯红等颜色已达通道上限时，用同色光晕增亮，保留车型原有的晕光。 */
export function fillLamps(ctx: Ctx, grid: Grid, light: LampLight) {
  const brightness = (light.brightness ?? LED_LEVEL.default) / 100;
  const contrast = (light.contrast ?? LED_LEVEL.default) / 100;
  if (!brightness || !contrast) return;
  const color = scaleLight(light.color, brightness * Math.max(1, contrast));
  const alpha = Math.min(1, contrast);
  ctx.save();
  ctx.fillStyle = color;
  if (brightness > 1) {
    ctx.shadowColor = color;
    ctx.shadowBlur = grid.pitch * .7;
    ctx.globalAlpha = alpha * (brightness - 1);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.shadowColor = 'transparent';
  }
  ctx.globalAlpha = alpha;
  if (light.glow) {
    ctx.shadowColor = scaleLight(light.glow, brightness);
    ctx.shadowBlur = grid.pitch * .85;
  }
  ctx.fill();
  ctx.restore();
}

export function drawLampMatrix(ctx: Ctx, mask: Ctx, grid: Grid, light: LampLight) {
  const { cols, rows } = grid;
  drawUnlitBoard(ctx, grid);
  const pixels = mask.getImageData(0, 0, cols, rows).data;
  const lit = litGrid(grid, light.contrast);
  ctx.beginPath();
  for (let row = 0; row < rows; row++) for (let col = 0; col < cols; col++) {
    if (pixels[(row * cols + col) * 4 + 3] >= LED_INK_THRESHOLD) lamp(ctx, lit, col, row);
  }
  fillLamps(ctx, grid, light);
}
