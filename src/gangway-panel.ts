import type { GangwayPanel } from './display-profiles';
import { circle, line, metroLogo, panel } from './screen-drawing';

// Reference details and the limits of the reconstructions are in docs/shared-screens.md.
export function drawSharedPanel(ctx: CanvasRenderingContext2D, style: GangwayPanel, w: number, h: number) {
  const face = ctx.createLinearGradient(0, 0, 0, h);
  if (style === 'inset') {
    // Painted end wall with a small recessed window, as on the early Line 3 cars.
    face.addColorStop(0, '#989995');
    face.addColorStop(.05, '#c4c4bf');
    face.addColorStop(.63, '#dfded8');
    face.addColorStop(.91, '#c7c7c2');
    face.addColorStop(1, '#858685');
    panel(ctx, 1, 1, w - 2, h - 2, face, 3);
    line(ctx, 2, h - 8, w - 2, h - 8, '#71716e', 2);
    line(ctx, 2, h - 6, w - 2, h - 6, '#eeeee8');
    panel(ctx, 46, 33, w - 92, h - 68, '#efeee9', 2);
    panel(ctx, 46, 31, w - 92, h - 68, '#484744', 2);
    panel(ctx, 48, 34, w - 96, h - 72, '#100c0e', 1);
  } else if (style === 'black') {
    // Flat dark plate, exposed fasteners and a shallow lip around the matrix.
    face.addColorStop(0, '#38393a');
    face.addColorStop(.05, '#222222');
    face.addColorStop(.77, '#191919');
    face.addColorStop(1, '#101011');
    panel(ctx, 2, 2, w - 4, h - 4, face, 7);
    panel(ctx, 48, 34, w - 96, h - 68, '#393735', 3);
    panel(ctx, 48, 32, w - 96, h - 68, '#080808', 3);
    for (const x of [24, w - 24]) for (const y of [27, h - 27]) {
      circle(ctx, x, y, 7, '#121213', '#404040');
      circle(ctx, x, y - 1, 5, '#242425');
      line(ctx, x - 3, y + 2, x + 3, y - 3, '#0b0b0c', 2);
    }
  } else {
    // Continuous smoked glass with a shaded top edge and the small end mark.
    const glass = ctx.createLinearGradient(0, h, w, 0);
    glass.addColorStop(0, '#16191d');
    glass.addColorStop(.21, '#0d0f13');
    glass.addColorStop(.45, '#1f2227');
    glass.addColorStop(.68, '#0b0d11');
    glass.addColorStop(1, '#1c1e23');
    panel(ctx, 2, 2, w - 4, h - 4, glass, 3);
    line(ctx, 4, 5, w - 4, 5, '#36393d', 2);
    metroLogo(ctx, 28, h / 2, 15);
  }
  const glass = style === 'glass';
  ctx.fillStyle = glass ? '#0e0f12' : style === 'inset' ? '#090708' : '#151513';
  ctx.fillRect(56, 41, w - 112, h - 84);
  return {
    dotRadius: glass ? .35 : .38,
    unlit: glass ? '#202124' : style === 'inset' ? '#2d2122' : '#393932',
    serifEnglish: style === 'black',
  };
}
