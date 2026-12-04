import { expect, test } from '@playwright/test';

test('10A02 displays its photographed gangway and offers a persistent fourth back-to-back style', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('运营线路', { exact: true }).selectOption('10');
  await page.getByRole('button', { name: /^10A02/ }).click();

  const gangway = page.locator('canvas.canvas-gangway');
  const back = page.locator('canvas.canvas-backToBack');
  const style = page.getByLabel('背靠背屏幕样式', { exact: true });
  await expect(gangway).toHaveAttribute('width', '1440');
  await expect(gangway).toHaveAttribute('height', '216');
  await expect(back).toHaveAttribute('width', '1280');
  await expect(back).toHaveAttribute('height', '360');
  await expect(style.locator('option:checked')).toHaveText('样式四·10A02型');

  await page.getByRole('tab', { name: '动画' }).click();
  await expect(page.getByLabel('开门箭头位置')).toHaveValue('none');
  await style.selectOption('monitor');
  await style.selectOption({ label: '样式四·10A02型' });
  await page.reload();
  await expect(style.locator('option:checked')).toHaveText('样式四·10A02型');
  await page.getByRole('button', { name: '放大背靠背屏幕' }).click();
  await expect(page.getByRole('dialog').locator('canvas')).toHaveAttribute('height', '360');
});

test('10A02 LED colors, matrices and single-row movement correspond to the two photo layouts', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const { DEFAULT_STATE } = await import('/src/data.ts');
    const { getAdaptiveVisualDuration, renderScreen } = await import('/src/renderer.ts');
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    const scene = {
      ...DEFAULT_STATE, presetId: '10A02', arrowPosition: 'none' as const, backToBackStyle: '10A02' as const,
      gangwayLanguage: 'en' as const, backToBackMessageZh: '本次列车终点站虹桥火车站。', transferMode: 'off' as const,
      ordinaryTemplates: { '10A02': { nextEn: 'Doors will open on the left.' } },
    };
    const rgb = (x: number, y: number) => [...ctx.getImageData(x, y, 1, 1).data].slice(0, 3);
    const occupied = (x: number, y: number, width: number, height: number, amber: boolean) => {
      const { data } = ctx.getImageData(x, y, width, height);
      let count = 0;
      for (let i = 0; i < data.length; i += 4) {
        const [r, g, b] = data.subarray(i, i + 3);
        if (amber ? r > 210 && g > 140 && g > b + 55 : r > 150 && r > 2 * g && r > 2 * b) count++;
      }
      return count;
    };

    const fonts: string[] = [];
    const fillText = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function(text, x, y, maxWidth) {
      if (text.startsWith('Doors will open')) fonts.push(this.font);
      if (maxWidth === undefined) fillText.call(this, text, x, y);
      else fillText.call(this, text, x, y, maxWidth);
    };
    let red = 0, redOutside = 0, fascia: number[] = [], moves = false;
    try {
      renderScreen(canvas, scene, 0, 'gangway');
      red = occupied(224, 80, 1152, 84, false);
      redOutside = occupied(0, 0, 224, 216, false) + occupied(224, 164, 1152, 52, false);
      fascia = rgb(80, 120);
      const first = canvas.toDataURL();
      renderScreen(canvas, scene, .3, 'gangway');
      moves = first !== canvas.toDataURL();
    } finally {
      CanvasRenderingContext2D.prototype.fillText = fillText;
    }

    renderScreen(canvas, scene, 0, 'backToBack');
    const amber = occupied(240, 112, 960, 120, true);
    const amberOnLeft = occupied(40, 112, 200, 120, true);
    const shell = rgb(30, 180);
    const blankGlass = rgb(130, 180);

    renderScreen(canvas, { ...scene, scrollStart: 'blank' }, 0, 'backToBack');
    const pitch = 7.5;
    const sample = (col: number, row: number) => rgb(
      Math.floor(240 + (col + .5) * pitch), Math.floor(112 + (row + .5) * pitch),
    );
    return {
      fonts, red, redOutside, fascia, moves, amber, amberOnLeft, shell, blankGlass,
      firstDot: sample(0, 0), lastDot: sample(127, 15), outsideDot: sample(128, 15),
      duration: getAdaptiveVisualDuration(scene, 'backToBack'),
    };
  });
  expect(result.fonts.some(font => font.includes('Courier New'))).toBe(true);
  expect(result.red).toBeGreaterThan(500);
  expect(result.redOutside).toBe(0);
  expect(Math.max(...result.fascia)).toBeLessThan(60);
  expect(result.moves).toBe(true);
  expect(result.amber).toBeGreaterThan(500);
  expect(result.amberOnLeft).toBe(0);
  expect(Math.min(...result.shell)).toBeGreaterThan(110);
  expect(Math.max(...result.blankGlass)).toBeLessThan(42);
  expect(result.lastDot).toEqual(result.firstDot);
  expect(result.outsideDot).not.toEqual(result.lastDot);
  expect(result.duration).toBeGreaterThan(0);
});
