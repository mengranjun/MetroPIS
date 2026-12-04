import { devices, expect, test } from '@playwright/test';

test.use({ ...devices['Pixel 7'], channel: 'chrome' });

test('a saved large font keeps distinct, unclipped LED rows after a mobile reload', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(async () => {
    const { DEFAULT_STATE } = await import('/src/data.ts');
    localStorage.setItem('sh-pis-studio-v1', JSON.stringify({
      ...DEFAULT_STATE, presetId: '06C04', fontScale: 1.6, arrowPosition: 'none', transferMode: 'off',
      ordinaryTemplates: { '06C04': { nextZh: '本次列车终点站港城路', nextEn: 'Next station: Pengpu Xincun.' } },
    }));
  });
  await page.reload();

  const canvas = page.locator('.gangway-stage .canvas-gangway');
  await expect(canvas).toHaveAttribute('height', '240');
  const inspectRows = () => canvas.evaluate((screen: HTMLCanvasElement) => {
    const { width, height } = screen;
    const pixels = screen.getContext('2d')!.getImageData(0, 0, width, height).data;
    return Array.from({ length: 40 }, (_, row) => {
      const y = Math.floor(35 + (row + .5) * 4.2);
      for (let x = 151; x < width - 65; x++) {
        const index = (y * width + x) * 4;
        if (pixels[index] === 255 && pixels[index + 1] === 75 && pixels[index + 2] === 72) return true;
      }
      return false;
    });
  });
  await expect.poll(async () => (await inspectRows()).filter(Boolean).length).toBeGreaterThan(20);

  const rows = await inspectRows();
  for (const boundary of [0, 1, 21, 22, 23, 24, 38, 39]) expect(rows[boundary], `lamp row ${boundary}`).toBe(false);

  await page.reload();
  await expect.poll(inspectRows).toEqual(rows);
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('sh-pis-studio-v1')!));
  expect(stored).toMatchObject({ presetId: '06C04', fontScale: 1.6 });
});
