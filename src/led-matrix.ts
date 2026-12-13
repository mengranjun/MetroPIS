// Each physical display retains just its current text mask and the unlit lamp board.
// The two displays alternate during preview and export, with different native pitches.
import { LED_INK_THRESHOLD } from './led-thin';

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

export function drawLampMatrix(ctx: Ctx, mask: Ctx, grid: Grid, color: string, glow?: string) {
  const { cols, rows } = grid;
  drawUnlitBoard(ctx, grid);
  const pixels = mask.getImageData(0, 0, cols, rows).data;
  ctx.save();
  ctx.fillStyle = color;
  if (glow) {
    ctx.shadowColor = glow;
    ctx.shadowBlur = grid.pitch * .85;
  }
  ctx.beginPath();
  for (let row = 0; row < rows; row++) for (let col = 0; col < cols; col++) {
    if (pixels[(row * cols + col) * 4 + 3] >= LED_INK_THRESHOLD) lamp(ctx, grid, col, row);
  }
  ctx.fill();
  ctx.restore();
}
