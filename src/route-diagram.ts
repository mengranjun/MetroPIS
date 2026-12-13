// Generic door/window displays reconstructed from Shanghai Metro cabin photographs.
// Hardware belongs to the chosen display. Names, direction and line colors belong to the service.
import {
  getLine, getPreset, getRingDirection, getRouteStops, getTerminalEnglish,
  getVisibleStations, shouldShowTerminal,
} from './data';
import type { MetroLine, Station, StudioState } from './model';
import { arrow, circle, doorIcon, label, line, metroLogo, panel, screw } from './screen-drawing';
import { getService16Name } from './service16';

type Ctx = CanvasRenderingContext2D;
const INK = '#161d25';
const ENGLISH = 'Arial, "Microsoft YaHei", sans-serif';
const PAPER = '#faf9f4';

function contrast(color: string) {
  const [r, g, b] = [1, 3, 5].map(i => {
    const c = parseInt(color.slice(i, i + 2), 16) / 255;
    return c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4;
  });
  return r * .2126 + g * .7152 + b * .0722 > .2 ? '#111924' : '#ffffff';
}

function interchange(station: Station) {
  return [...(station.transfers ?? []), ...(station.maglev ? ['磁浮'] : [])];
}

function transferColor(id: string) {
  return id === '磁浮' ? '#147e98' : getLine(id).color;
}

function badges(ctx: Ctx, ids: string[], x: number, y: number, width: number, circular: boolean) {
  const diameter = Math.min(circular ? 19 : 24, (width - 2) / ids.length - 2);
  ids.forEach((id, i) => {
    const center = x + (i - (ids.length - 1) / 2) * (diameter + 2);
    const color = transferColor(id);
    if (circular) circle(ctx, center, y, diameter / 2, color);
    else panel(ctx, center - diameter / 2, y - 9, diameter, 18, color, 1);
    label(ctx, id, center, y + 4, 12, contrast(color), 700, diameter - 2, 'center', ENGLISH);
  });
}

function logo(ctx: Ctx, x: number, y: number) {
  metroLogo(ctx, x, y, 15);
  label(ctx, '上海地铁', x + 23, y + 1, 17, INK, 700);
  label(ctx, 'Shanghai Metro', x + 23, y + 14, 10, INK, 500, 85, 'left', ENGLISH);
}

function routeLayout(state: StudioState) {
  const route = getLine(getPreset(state.presetId).line);
  const { stations: path, reverse: reversed } = getRouteStops(state);
  const selected = path.findIndex(s => s.zh === state.nextStation.trim());
  const custom = state.neighborMode === 'custom' || selected < 0;
  const stations = custom ? getVisibleStations(state) : path;
  const current = custom ? 1 : selected;
  const ring = route.id === '4';
  const reverse = !custom && reversed;
  const inset = custom ? 268 : Math.min(110, Math.max(60, 1440 / stations.length + 18));
  const step = (1440 - 2 * inset) / Math.max(1, stations.length - 1);
  const stops = stations.map((station, i) => ({
    station: i === current ? { ...station, zh: state.nextStation, en: state.nextStationEn } : station,
    x: stations.length === 1 ? 720 : inset + step * i,
    active: i === current, upper: i % 2 === 0,
    passed: !ring && (reverse ? i > current : i < current),
    transfers: interchange(station),
  }));
  return { route, stops, reverse, step, custom, ring };
}

type RouteLayout = ReturnType<typeof routeLayout>;

function englishCaption(ctx: Ctx, text: string, width: number) {
  // Preserve intentional padding in user-entered names.
  if (text !== text.trim() || !text.includes(' ')) return [text];
  ctx.font = '400 10px ' + ENGLISH;
  let longest = ctx.measureText(text).width;
  if (longest <= width) return [text];
  let split = -1;
  for (let i = text.indexOf(' '); i >= 0; i = text.indexOf(' ', i + 1)) {
    const span = Math.max(ctx.measureText(text.slice(0, i)).width, ctx.measureText(text.slice(i + 1)).width);
    if (span < longest) {
      longest = span;
      split = i;
    }
  }
  return split < 0 ? [text] : [text.slice(0, split), text.slice(split + 1)];
}

function caption(
  ctx: Ctx, station: Station, x: number, baseline: number, width: number, size: number, color: string, bold: boolean, upper: boolean,
) {
  const lines = englishCaption(ctx, station.en, width);
  if (lines.length === 2) baseline -= upper ? 5 : 1;
  label(ctx, station.zh, x, baseline, size, color, bold ? 700 : 500, width, 'center');
  const fontSize = lines.length === 2 ? 10 : size >= 20 ? 14 : 11;
  ctx.font = '400 ' + fontSize + 'px ' + ENGLISH;
  lines.forEach((text, i) => ctx.fillText(text, x, baseline + fontSize + 3 + i * 11, width));
}

function destination(state: StudioState, route: MetroLine) {
  const terminal = shouldShowTerminal(state), ring = route.id === '4';
  const zh = terminal ? state.terminal : ring ? getRingDirection(state) : state.direction;
  const en = terminal ? getTerminalEnglish(state) : ring ? (zh === '内圈' ? 'Inner Circle' : 'Outer Circle')
    : getTerminalEnglish({ ...state, terminal: state.direction, terminalEn: '' });
  return { zh, en, title: terminal ? '终点站' : '行车方向', titleEn: terminal ? 'Terminal' : 'Direction' };
}

function lcdHeader(ctx: Ctx, state: StudioState, route: MetroLine, twoRows: boolean) {
  const ink = contrast(route.color);
  ctx.fillStyle = route.color;
  ctx.fillRect(19, 16, 1402, 50);
  ctx.fillStyle = '#fff';
  ctx.fillRect(19, 16, 155, 50);
  logo(ctx, 49, 41);
  label(ctx, route.name, 245, 41, 22, ink, 700, 128, 'center');
  const service = route.id === '16' ? getService16Name(state) : route.id === '4' ? getRingDirection(state) : '';
  label(ctx, 'Line ' + route.id + (service ? ' · ' + service : ''), 245, 57, 13, ink, 600, 125, 'center', ENGLISH);

  const highlight = twoRows ? '#fff' : '#151c24';
  ctx.fillStyle = twoRows ? '#bd2539' : '#fff';
  ctx.beginPath();
  ctx.moveTo(313, 16);
  ctx.lineTo(twoRows ? 885 : 871, 16);
  ctx.lineTo(871, 66);
  ctx.lineTo(twoRows ? 327 : 313, 66);
  ctx.fill();
  const arriving = state.phase === 'arriving';
  label(ctx, arriving ? '到站  Now at' : '下一站  Next station', 337, 47, 16, highlight, 600, 150);
  label(ctx, state.nextStation, 677, 41, 26, highlight, 700, 369, 'center');
  label(ctx, state.nextStationEn, 677, 59, 15, highlight, 500, 369, 'center', ENGLISH);

  const { zh, en, title, titleEn } = destination(state, route);
  label(ctx, title, 934, 40, 17, ink, 600, 100, 'center');
  label(ctx, titleEn, 934, 55, 11, ink, 400, 100, 'center', ENGLISH);
  label(ctx, zh, 1112, 40, 20, ink, 700, 242, 'center');
  label(ctx, en, 1112, 56, 12, ink, 500, 242, 'center', ENGLISH);
  line(ctx, 1244, 24, 1244, 58, ink, 1);
  doorIcon(ctx, 1268, 28, 26, state.doorSide, ink);
  label(ctx, state.doorSide === 'left' ? '左侧开门' : '右侧开门', 1358, 40, 17, ink, 700, 104, 'center');
  label(ctx, state.doorSide === 'left' ? 'Doors on left' : 'Doors on right', 1358, 55, 11, ink, 500, 104, 'center', ENGLISH);
}

function lcdCabinet(ctx: Ctx) {
  const housing = ctx.createLinearGradient(0, 0, 0, 260);
  housing.addColorStop(0, '#3d4245');
  housing.addColorStop(.1, '#21262b');
  housing.addColorStop(.9, '#15191d');
  housing.addColorStop(1, '#303438');
  panel(ctx, 2, 2, 1436, 256, housing, 6);
  panel(ctx, 14, 11, 1412, 238, '#070808', 2);
  ctx.fillStyle = '#f7f9fc';
  ctx.fillRect(19, 16, 1402, 228);
}

function drawLcd(ctx: Ctx, state: StudioState, time: number, layout: RouteLayout) {
  const { route, stops, reverse, step, custom } = layout;
  lcdHeader(ctx, state, route, false);
  const y = 153;
  for (let i = 1; i < stops.length; i++) {
    const before = stops[i - 1], after = stops[i];
    const color = (reverse ? before : after).passed ? '#a2a9b3' : route.color;
    line(ctx, before.x, y, after.x, y, color, 8);
    const count = Math.max(1, Math.floor((step - 22) / 20));
    for (let j = 0; j < count; j++) {
      const x = before.x + 11 + (step - 22) * (j + .5) / count;
      arrow(ctx, x, y, 7, reverse ? 'left' : 'right', contrast(color));
    }
  }
  for (const { station, x, upper, active, passed, transfers } of stops) {
    const color = passed ? '#9da4ad' : route.color;
    const pulse = active && (state.phase === 'arriving' || Math.floor(time * 2) % 2 === 0);
    if (active) circle(ctx, x, y, 14, pulse ? '#fce396' : '#fef4d5');
    circle(ctx, x, y, active ? 9 : transfers.length ? 7 : 6, active ? '#f8ca35' : '#fff', active ? '#b52b20' : color, active ? 3 : 2);
    const available = Math.min(step * 2 - 6, 2 * (Math.min(x, 1440 - x) - 24));
    const size = custom ? 24 : Math.min(19, Math.max(16, step * .41));
    caption(ctx, station, x, upper ? 116 : 189, available, size,
      active ? '#bd271e' : passed ? '#616872' : INK, active || transfers.length > 0, upper);
    if (transfers.length) badges(ctx, transfers, x, upper ? 83 : 225, available, false);
  }
}

function lcdSidePanel(ctx: Ctx, state: StudioState, route: MetroLine) {
  const { zh, en, title, titleEn } = destination(state, route);
  logo(ctx, 50, 45);
  const service = route.id === '16' ? getService16Name(state) : route.id === '4' ? getRingDirection(state) : '';
  panel(ctx, 36, 70, 131, 22, route.color, 2);
  label(ctx, route.name + '  ' + (service || 'Line ' + route.id), 101, 86, 14, contrast(route.color), 700, 127, 'center');
  label(ctx, state.phase === 'arriving' ? '到站  Now at' : '下一站  Next station', 101, 108, 12, INK, 500, 135, 'center');
  label(ctx, state.nextStation, 101, 130, 20, '#b11d26', 700, 135, 'center');
  label(ctx, state.nextStationEn, 101, 144, 11, INK, 400, 135, 'center', ENGLISH);
  label(ctx, title + '  ' + titleEn, 101, 164, 12, INK, 500, 135, 'center');
  label(ctx, zh, 101, 183, 17, INK, 700, 135, 'center');
  label(ctx, en, 101, 197, 11, INK, 400, 135, 'center', ENGLISH);
  doorIcon(ctx, 52, 209, 18, state.doorSide, INK);
  label(ctx, state.doorSide === 'left' ? '左侧开门' : '右侧开门', 87, 223, 14, INK, 600);
}

function twoRowLcd(ctx: Ctx, state: StudioState, time: number, layout: RouteLayout, angled: boolean) {
  const { route, stops, reverse } = layout;
  if (angled) lcdSidePanel(ctx, state, route);
  else lcdHeader(ctx, state, route, true);
  const split = Math.ceil(stops.length / 2);
  const left = angled ? 253 : 85, right = angled ? 1320 : 1348;
  const top = angled ? 95 : 115, bottom = angled ? 165 : 185;
  const bendPassed = (reverse ? stops[split - 1] : stops[split]).passed;
  const rail = (passed: boolean) => passed ? '#bdc5cd' : route.color;
  ctx.lineWidth = angled ? 12 : 9;
  ctx.strokeStyle = rail(bendPassed);
  ctx.beginPath();
  ctx.arc(right, (top + bottom) / 2, (bottom - top) / 2, -Math.PI / 2, Math.PI / 2);
  ctx.stroke();

  for (const [row, items] of [stops.slice(0, split), stops.slice(split)].entries()) {
    const upper = row === 0;
    const y = upper ? top : bottom;
    const step = (right - left) / (items.length - 1);
    const sign = upper ? 1 : -1;
    const xAt = (i: number) => (upper ? left : right) + sign * step * i;
    for (let i = 1; i < items.length; i++) {
      const passed = items[reverse ? i - 1 : i].passed;
      const x = xAt(i - 1);
      line(ctx, x, y, xAt(i), y, rail(passed), angled ? 12 : 9);
      const count = Math.max(1, Math.floor((step - 14) / 21));
      for (let j = 1; j <= count; j++) {
        const color = angled ? passed ? '#be383b' : '#088353' : passed ? '#747f90' : contrast(route.color);
        arrow(ctx, x + sign * step * j / (count + 1), y, angled ? 11 : 8, upper !== reverse ? 'right' : 'left', color);
      }
    }
    items.forEach(({ station, transfers, passed, active }, i) => {
      const x = xAt(i);
      const width = Math.min(step - 6, 122);
      const color = active ? '#b51922' : passed ? '#596372' : INK;
      const pulse = active && (state.phase === 'arriving' || Math.floor(time * 2) % 2 === 0);
      if (transfers.length) {
        if (!angled) line(ctx, x, y, x, y + sign * 17, transferColor(transfers[0]), 4);
        badges(ctx, transfers, x, y + sign * 23, width, true);
      }
      if (pulse) circle(ctx, x, y, 13, '#ffdc79');
      const lamp = angled ? passed ? '#be383b' : '#088353' : rail(passed);
      circle(ctx, x, y, active ? 9 : angled ? 6 : 8, active ? '#f5ce39' : lamp, active ? '#bb3b2e' : '#59616f', 1.5);
      if (angled) {
        ctx.save();
        ctx.translate(x + sign * 3, y - sign * 17);
        ctx.rotate(-Math.PI / 5);
        const align = upper ? 'left' : 'right';
        label(ctx, station.zh, 0, -3, 16, color, active ? 700 : 500, 85, align);
        label(ctx, station.en, 0, 9, 10, color, 400, 85, align, ENGLISH);
        ctx.restore();
      } else {
        label(ctx, station.zh, x, upper ? 98 : 215, 16, color, active ? 700 : 500, width, 'center');
        label(ctx, station.en, x, upper ? 79 : 229, 10, color, 400, width, 'center', ENGLISH);
      }
    });
  }
}

function paperTransfer(ctx: Ctx, ids: string[], x: number, y: number, below: boolean, width: number) {
  const sign = below ? 1 : -1;
  const stem = Math.min(5, 14 / ids.length);
  ids.forEach((id, i) => {
    const cx = x + (i - (ids.length - 1) / 2) * stem;
    line(ctx, cx, y, cx, y + 51 * sign, transferColor(id), stem);
  });
  ctx.beginPath();
  ctx.moveTo(x - 8, y + sign * 50);
  ctx.lineTo(x + 8, y + sign * 50);
  ctx.lineTo(x, y + sign * 59);
  ctx.closePath();
  ctx.fillStyle = ids.length === 1 ? transferColor(ids[0]) : INK;
  ctx.fill();
  const metro = ids.filter(id => id !== '磁浮');
  const name = [metro.length ? metro.join('、') + '号线' : '', ids.includes('磁浮') ? '磁浮' : ''].filter(Boolean).join('、');
  const en = [metro.length ? 'Line ' + metro.join('/') : '', ids.includes('磁浮') ? 'Maglev' : ''].filter(Boolean).join(' / ');
  label(ctx, '换乘' + name, x, below ? 194 : 37, 13, INK, 700, width, 'center');
  label(ctx, en, x, below ? 206 : 49, 10, '#41464c', 400, width, 'center', ENGLISH);
}

function diagramFooter(ctx: Ctx, state: StudioState, layout: RouteLayout, flashing: boolean) {
  const { route, reverse, ring } = layout;
  const color = route.color;
  line(ctx, 44, 214, 1396, 214, '#c2c5c2');
  panel(ctx, 48, 220, 90, 23, color, 1);
  label(ctx, route.name, 93, 237, 16, contrast(color), 700, 80, 'center');
  label(ctx, flashing ? '闪灯线路图' : '线路示意图', 150, 237, 15, INK, 600);
  label(ctx, 'Line ' + route.id + '   Route Map', 242, 237, 13, '#353941', 400, 188, 'left', ENGLISH);
  const direction = ring ? getRingDirection(state) + '运行' : route.id === '16' ? getService16Name(state) : '';
  if (direction) label(ctx, direction, 443, 237, 15, INK, 600, 120, 'center');
  if (flashing) {
    arrow(ctx, 567, 231, 24, 'left', reverse ? '#048354' : '#a7ada6');
    arrow(ctx, 601, 231, 24, 'right', reverse ? '#a7ada6' : '#048354');
    label(ctx, '列车行驶方向', 625, 236, 14, INK, 600);
    label(ctx, 'Travel direction', 720, 236, 12, INK, 400, 120, 'left', ENGLISH);
    if (shouldShowTerminal(state)) label(ctx, '往 ' + state.terminal + ' 方向', 875, 237, 15, INK, 600, 280);
  } else {
    circle(ctx, 612, 231, 6, PAPER, color, 3);
    label(ctx, '车站  Station', 629, 236, 14, INK);
    panel(ctx, 768, 220, 14, 22, INK, 7);
    panel(ctx, 771, 223, 8, 16, PAPER, 4);
    label(ctx, '换乘站  Interchange', 796, 236, 14, INK);
  }
  metroLogo(ctx, 1222, 231, 11);
  label(ctx, '上海地铁', 1241, 237, 15, INK, 700);
  label(ctx, 'Shanghai Metro', 1309, 237, 11, INK, 500, 88, 'left', ENGLISH);
}

function drawPrinted(ctx: Ctx, state: StudioState, time: number, layout: RouteLayout, flashing: boolean) {
  const { route, stops, step, custom } = layout;
  const y = 116;
  const metal = ctx.createLinearGradient(0, 0, 0, 260);
  metal.addColorStop(0, '#888d90');
  metal.addColorStop(.05, '#dededa');
  metal.addColorStop(.93, '#cecfcb');
  metal.addColorStop(1, '#898c8d');
  panel(ctx, 1, 1, 1438, 258, metal, 5);
  panel(ctx, 19, 9, 1402, 242, '#797e7d', 3);
  panel(ctx, 21, 11, 1398, 238, flashing ? '#f2f4f4' : PAPER, 2);
  if (flashing) for (const x of [34, 1406]) for (const sy of [25, 232]) screw(ctx, x, sy);

  line(ctx, stops[0].x, y, stops.at(-1)!.x, y, route.color, flashing ? 6 : 9);
  for (const { station, x, upper, active, passed, transfers } of stops) {
    const width = Math.min(step * 2 - 7, 2 * (Math.min(x, 1440 - x) - 26));
    const size = custom ? 25 : Math.min(19, Math.max(16, step * .4));
    caption(ctx, station, x, upper ? 78 : 153, width - (flashing ? 0 : 12), size, INK, transfers.length > 0, upper);
    if (flashing) {
      if (transfers.length) badges(ctx, transfers, x, upper ? 51 : 191, width, true);
      const blink = active && Math.floor(time * 2) % 2 === 0;
      const lamp = active ? blink ? '#ff4431' : '#632924' : passed ? '#ffe163' : '#78ef8a';
      circle(ctx, x, y, transfers.length ? 11 : 8, route.color);
      circle(ctx, x, y, 6, '#293a31');
      ctx.save();
      ctx.shadowColor = lamp;
      ctx.shadowBlur = blink ? 8 : 3;
      const lens = ctx.createRadialGradient(x - .6, y - .6, 0, x, y, 4.5);
      lens.addColorStop(0, !active || blink ? '#ffffd5' : lamp);
      lens.addColorStop(.7, lamp);
      circle(ctx, x, y, 4.5, lens);
      ctx.restore();
    } else if (transfers.length) {
      paperTransfer(ctx, transfers, x, y, upper, width);
      panel(ctx, x - 9, y - 15, 18, 30, '#16181a', 9);
      panel(ctx, x - 6, y - 12, 12, 24, PAPER, 6);
    } else circle(ctx, x, y, 7, PAPER, route.color, 4);
  }
  diagramFooter(ctx, state, layout, flashing);
}

export function drawSharedMap(ctx: Ctx, state: StudioState, time: number, style: 'lcd' | 'paper' | 'dots' | 'two-row' | 'angled') {
  const layout = routeLayout(state);
  if (style === 'paper' || style === 'dots') {
    drawPrinted(ctx, state, time, layout, style === 'dots');
    return;
  }
  lcdCabinet(ctx);
  if (style === 'lcd' || layout.stops.length < 6) drawLcd(ctx, state, time, layout);
  else twoRowLcd(ctx, state, time, layout, style === 'angled');
}
