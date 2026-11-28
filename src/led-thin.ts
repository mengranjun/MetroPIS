// 将低分辨率中文笔画收细为点阵骨架，保留交叉点和端点。
export const LED_INK_THRESHOLD = 108;

export function thinLedInk(pixels: Uint8ClampedArray, width: number, height: number): Uint8Array {
  // 加一圈空白，使靠近视口边缘的像素也能使用同一套邻域规则。
  const stride = width + 2;
  const ink = new Uint8Array(stride * (height + 2));
  for (let row = 0; row < height; row++) {
    for (let col = 0; col < width; col++) {
      ink[(row + 1) * stride + col + 1] = Number(pixels[(row * width + col) * 4 + 3] >= LED_INK_THRESHOLD);
    }
  }

  // Zhang–Suen 两步删边。每一步先标记再删除，避免逐点更新切断笔画。
  const remove: number[] = [];
  let changed: boolean;
  do {
    changed = false;
    for (const firstPass of [true, false]) {
      for (let row = 1; row <= height; row++) {
        for (let col = 1; col <= width; col++) {
          const p = row * stride + col;
          if (!ink[p]) continue;
          const n = ink[p - stride], ne = ink[p - stride + 1], e = ink[p + 1], se = ink[p + stride + 1];
          const s = ink[p + stride], sw = ink[p + stride - 1], w = ink[p - 1], nw = ink[p - stride - 1];
          const neighbors = n + ne + e + se + s + sw + w + nw;
          if (neighbors < 2 || neighbors > 6) continue;
          const transitions =
            (1 - n) * ne + (1 - ne) * e + (1 - e) * se + (1 - se) * s +
            (1 - s) * sw + (1 - sw) * w + (1 - w) * nw + (1 - nw) * n;
          if (transitions !== 1) continue;
          const keep = firstPass ? n * e * s || e * s * w : n * e * w || n * s * w;
          if (!keep) remove.push(p);
        }
      }
      // A standalone 2×2 dot can be marked in full. Keep one lamp for punctuation.
      for (const p of remove) ink[p] = 2;
      for (const p of remove) {
        const isolatedSquare = ink[p + 1] === 2 && ink[p + stride] === 2 && ink[p + stride + 1] === 2 &&
          !ink[p - 1] && !ink[p - stride] && !ink[p + 2] && !ink[p + stride + 2] &&
          !ink[p + stride - 1] && !ink[p + 2 * stride] && !ink[p + 2 * stride + 1] &&
          !ink[p - stride - 1] && !ink[p - stride + 1] && !ink[p - stride + 2] &&
          !ink[p + 2 * stride - 1] && !ink[p + 2 * stride + 2];
        if (isolatedSquare) ink[p] = 1;
      }
      for (const p of remove) {
        if (ink[p] === 2) { ink[p] = 0; changed = true; }
      }
      remove.length = 0;
    }
  } while (changed);

  const result = new Uint8Array(width * height);
  for (let row = 0; row < height; row++) {
    const start = (row + 1) * stride + 1;
    result.set(ink.subarray(start, start + width), row * width);
  }
  return result;
}
