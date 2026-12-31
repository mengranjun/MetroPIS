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

/** 只调正在发光的灯点。保持 RGB 比例，纯红等已满量程的颜色用同色光晕表现增亮。 */
export function setLampLight(ctx: Ctx, grid: Grid, light: LampLight) {
  const brightness = (light.brightness ?? LED_LEVEL.default) / 100;
  const contrast = (light.contrast ?? LED_LEVEL.default) / 100;
  let color = light.color;
  if (brightness !== 1) {
    const rgb = [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16));
    const gain = Math.min(brightness, 255 / Math.max(1, ...rgb));
    color = '#' + rgb.map(channel => Math.round(channel * gain).toString(16).padStart(2, '0')).join('');
  }
  ctx.fillStyle = color;
  const boost = Math.max(0, brightness - 1);
  if (light.glow || boost) {
    ctx.shadowColor = light.glow && !boost ? light.glow : color;
    ctx.shadowBlur = grid.pitch * (light.glow ? .85 : .7);
    if (!light.glow) ctx.shadowColor = color + Math.round(boost * 255).toString(16).padStart(2, '0');
  }
  // Low contrast blends the lit lamps into the unlit board. High contrast gives
  // their solid cores more coverage even after video downsampling, without merging dots.
  ctx.globalAlpha = brightness === 0 ? 0 : Math.min(1, contrast);
  if (contrast <= 1) return grid;
  const radius = Math.min(grid.pitch * .49, grid.radius * Math.sqrt(contrast));
  return { ...grid, radius };
}

export function drawLampMatrix(ctx: Ctx, mask: Ctx, grid: Grid, light: LampLight) {
  const { cols, rows } = grid;
  drawUnlitBoard(ctx, grid);
  const pixels = mask.getImageData(0, 0, cols, rows).data;
  ctx.save();
  const lit = setLampLight(ctx, grid, light);
  ctx.beginPath();
  for (let row = 0; row < rows; row++) for (let col = 0; col < cols; col++) {
    if (pixels[(row * cols + col) * 4 + 3] >= LED_INK_THRESHOLD) lamp(ctx, lit, col, row);
  }
  ctx.fill();
  ctx.restore();
}
