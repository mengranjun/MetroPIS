import { expect, test } from '@playwright/test';
import { writeFile } from 'node:fs/promises';

test('09A02 保留原版绿色箭头，英文从箭尾下一列开始，细字只改变上行', async ({ page }, testInfo) => {
  await page.goto('/');
  const frames = await page.evaluate(async () => {
    const { DEFAULT_STATE } = await import('/src/data.ts');
    const { renderScreen } = await import('/src/renderer.ts');
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    return [false, true].map(thinChineseLed => {
      renderScreen(canvas, { ...DEFAULT_STATE, presetId: '09A02', phase: 'arriving', arrowPosition: 'left',
        nextStation: '肇嘉浜路', nextStationEn: 'Zhaojiabang Road', terminal: '曹路', direction: '曹路', thinChineseLed }, 0, 'gangway');
      const { data } = ctx.getImageData(48, 24, 1344, 168);
      const arrow: number[] = [], zh: number[] = [], en: number[] = [];
      for (let row = 0; row < 24; row++) for (let col = 0; col < 192; col++) {
        const i = ((row * 7 + 3) * 1344 + col * 7 + 3) * 4;
        if (data[i] < 160 && data[i + 1] > 180) arrow.push(col);
        if (data[i] > 180) (row < 16 ? zh : en).push(row * 192 + col);
      }
      return { image: canvas.toDataURL(), arrow, zh, en };
    });
  });
  for (const [i, frame] of frames.entries()) {
    await writeFile(testInfo.outputPath(i ? 'thin.png' : 'regular.png'), Buffer.from(frame.image.split(',')[1], 'base64'));
  }
  const [regular, thin] = frames;
  expect([Math.min(...regular.arrow), Math.max(...regular.arrow)]).toEqual([2, 14]);
  expect(Array.from({ length: 13 }, (_, i) => regular.arrow.filter(col => col === i + 2).length))
    .toEqual([2, 4, 6, 8, 10, 12, 14, 16, 6, 6, 6, 6, 6]);
  expect(Math.min(...regular.en.map(p => p % 192))).toBe(15);
  expect(thin.arrow).toEqual(regular.arrow);
  expect(thin.en).toEqual(regular.en);
  expect(thin.zh.length).toBeGreaterThan(150);
  expect(thin.zh.length).toBeLessThan(regular.zh.length);
  const columns = new Set(thin.zh.map(p => p % 192));
  // Six 16-column cells, one column between characters and a half-width stop.
  // A radical can also leave empty columns inside the glyph (e.g. 到).
  for (let i = 0; i < 6; i++) {
    const start = 41 + i * 17;
    expect([...columns].some(col => col >= start && col < start + 16)).toBe(true);
    expect(columns.has(start + 16)).toBe(false);
  }
  expect(thin.zh.filter(p => p % 192 >= 143)).toHaveLength(8);
});

test('原生双行屏的中英文都能滚到箭尾邻列，另一端用到最后一列', async ({ page }) => {
  await page.goto('/');
  const samples = await page.evaluate(async () => {
    const { DEFAULT_STATE } = await import('/src/data.ts');
    const { renderScreen } = await import('/src/renderer.ts');
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    const results = [];
    for (const presetId of ['09A02', '09A03', '09A04', '06C04']) {
      const measured = presetId === '09A02', logo = presetId === '06C04';
      const x = measured ? 48 : logo ? 151 : 52, y = measured ? 24 : 35;
      const pitch = measured ? 7 : 4.2, rows = measured ? 24 : 40;
      const cols = Math.floor((measured ? 1344 : logo ? 1224 : 1336) / pitch);
      for (const arrowPosition of ['left', 'right', 'both', 'none'] as const) {
        const slot = measured ? 12 : 10;
        const low = arrowPosition === 'left' || arrowPosition === 'both' ? slot : 0;
        const high = cols - 1 - (arrowPosition === 'right' || arrowPosition === 'both' ? slot : 0);
        const edges = [[cols, -1], [cols, -1]];
        for (let step = 0; step < 10; step++) {
          renderScreen(canvas, { ...DEFAULT_STATE, presetId, arrowPosition, arrowMode: 'steady',
            speed: pitch, arrowShaftLength: 4, arrowHeadLength: 6, displayMode: 'bilingual-scroll',
            terminalArrivalMode: 'on', terminalNextZh: '田'.repeat(36), terminalNextEn: 'M'.repeat(60),
            thinChineseLed: true, ledTextColor: '#ff00ff' }, step, 'gangway');
          const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
          for (let row = 0; row < rows; row++) for (let col = 0; col < cols; col++) {
            const i = (Math.floor(y + (row + .5) * pitch) * canvas.width + Math.floor(x + (col + .5) * pitch)) * 4;
            if (data[i] < 200 || data[i + 2] < 200) continue;
            const edge = edges[Number(row >= (measured ? 17 : 23))];
            edge[0] = Math.min(edge[0], col);
            edge[1] = Math.max(edge[1], col);
          }
        }
        results.push({ presetId, arrowPosition, edges, low, high });
      }
    }
    return results;
  });
  for (const { presetId, arrowPosition, edges, low, high } of samples) {
    expect(edges, presetId + '/' + arrowPosition).toEqual([[low, high], [low, high]]);
  }
});

test('中文细字开关随屏幕样式显示并记住选择', async ({ page }) => {
  await page.goto('/');
  const animation = page.getByRole('tab', { name: '动画', exact: true });
  await animation.click();
  const line = page.getByLabel('样式线路', { exact: true });
  const preset = page.getByLabel('样式车型', { exact: true });
  const toggle = page.getByRole('switch', { name: '中文细字', exact: true });
  await line.selectOption('9');
  await preset.selectOption('09A02');
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  await toggle.click();
  await page.reload();
  await animation.click();
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  for (const id of ['09A03', '09A04']) {
    await preset.selectOption(id);
    await expect(toggle).toBeVisible();
  }
  await preset.selectOption('09A01');
  await expect(toggle).toHaveCount(0);
});

test('09A02 可在折叠状态下恢复旧箭头并保留红字和滚动速度', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('运营线路', { exact: true }).selectOption('9');
  await page.getByRole('button', { name: /09A02/ }).click();
  const animation = page.getByRole('tab', { name: '动画', exact: true });
  await animation.click();
  await page.getByLabel('滚动速度', { exact: true }).fill('500');
  await page.getByLabel('LED 文字颜色', { exact: true }).fill('#ff0000');
  await page.getByLabel('箭头颜色', { exact: true }).fill('#00ff00');
  const details = page.getByText('箭头外观', { exact: true });
  await details.click();
  const shaft = page.getByLabel('箭杆长度', { exact: true });
  const weight = page.getByLabel('箭杆粗细', { exact: true });
  const head = page.getByLabel('箭头三角形高度', { exact: true });
  await shaft.fill('6');
  await weight.fill('8');
  await head.fill('10');
  await page.reload();
  await animation.click();
  await expect(shaft).toBeHidden();
  await page.getByRole('button', { name: '恢复车型默认箭头' }).click();
  await page.reload();
  await animation.click();
  await details.click();
  await expect(shaft).toHaveValue('5');
  await expect(weight).toHaveValue('6');
  await expect(head).toHaveValue('8');
  await expect(page.getByLabel('箭头颜色', { exact: true })).toHaveValue('#78ee09');
  await expect(page.getByLabel('LED 文字颜色', { exact: true })).toHaveValue('#ff0000');
  await expect(page.getByLabel('滚动速度', { exact: true })).toHaveValue('500');
});

test('系统字形带抗锯齿时，内置字模放大后横竖仍为单点宽，滚动不变形', async ({ page }) => {
  await page.goto('/');
  const samples = await page.evaluate(async () => {
    const { thinLedText } = await import('/src/led-thin.ts');
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    const original = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function (text, ...args) {
      if (text === '日') this.fillRect(.5, .5, 1, 1);
      else original.call(this, text, ...args);
    };
    try {
      return [14, 16, 21].map(size => {
        const bitmap = thinLedText('日日', size, { nativeDual: true });
        const read = (x: number) => {
          ctx.clearRect(0, 0, bitmap.width, size);
          bitmap.draw(ctx, x, 0, 0, bitmap.width);
          const { data } = ctx.getImageData(0, 0, bitmap.width, size);
          return Array.from({ length: size }, (_, row) => Array.from({ length: bitmap.width }, (_, col) =>
            data[(row * bitmap.width + col) * 4 + 3] ? '#' : '.').join(''));
        };
        const rows = read(0);
        const shifted = read(-1);
        return {
          bars: rows.filter(line => line.includes('###')).length,
          stems: rows.filter(line => line.includes('#') && !line.includes('###')).map(line => line.split('#').length - 1),
          moves: shifted.every((line, i) => line === rows[i].slice(1) + '.'),
        };
      });
    } finally {
      CanvasRenderingContext2D.prototype.fillText = original;
    }
  });
  for (const sample of samples) {
    expect(sample.bars).toBe(3);
    expect(sample.stems.length).toBeGreaterThan(6);
    expect(new Set(sample.stems)).toEqual(new Set([4]));
    expect(sample.moves).toBe(true);
  }
});
