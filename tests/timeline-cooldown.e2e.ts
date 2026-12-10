import { expect, test } from '@playwright/test';

function tone(seconds: number) {
  const rate = 24_000;
  const frames = Math.round(seconds * rate);
  const file = Buffer.alloc(44 + frames * 2);
  file.write('RIFF', 0);
  file.writeUInt32LE(file.length - 8, 4);
  file.write('WAVEfmt ', 8);
  file.writeUInt32LE(16, 16);
  file.writeUInt16LE(1, 20);
  file.writeUInt16LE(1, 22);
  file.writeUInt32LE(rate, 24);
  file.writeUInt32LE(rate * 2, 28);
  file.writeUInt16LE(2, 32);
  file.writeUInt16LE(16, 34);
  file.write('data', 36);
  file.writeUInt32LE(frames * 2, 40);
  for (let i = 0; i < frames; i++) file.writeInt16LE(Math.round(8000 * Math.cos(i * Math.PI / 24)), 44 + i * 2);
  return file;
}

test('continuous segments wait for the longer medium and scroll during a saved cooldown', async ({ page }) => {
  await page.goto('/');
  const visual = await page.evaluate(async () => {
    const { DEFAULT_STATE } = await import('/src/data.ts');
    const { getAdaptiveVisualDuration } = await import('/src/renderer.ts');
    const { getTimelineScene } = await import('/src/timeline.ts');
    const state = { ...DEFAULT_STATE, sound: true, loop: false, backToBackEnabled: false, scrollStart: 'blank' };
    const segments = [
      { id: 'one', station: '甲站', stationEn: 'A', phase: 'next', duration: 0.1, speed: 800, customMessage: '甲站' },
      { id: 'two', station: '乙站', stationEn: 'B', phase: 'next', duration: 0.1, speed: 260, customMessage: '欢迎乘坐列车，请留意门边空隙。' },
    ];
    localStorage.setItem('sh-pis-studio-v1', JSON.stringify({ ...state, mode: 'timeline', timeline: segments }));
    return segments.map(segment => getAdaptiveVisualDuration(getTimelineScene(state, segment), 'gangway'));
  });
  expect(visual[0]).toBeLessThan(4);
  expect(visual[1]).toBeGreaterThan(4);
  await page.reload();
  const cooldown = page.getByRole('spinbutton', { name: '切换冷却（秒）' });
  await cooldown.fill('1.2');
  await cooldown.press('Tab');
  await page.locator('input[type=file][accept="audio/*"]').setInputFiles({ name: 'tone.wav', mimeType: 'audio/wav', buffer: tone(4) });
  await page.getByRole('button', { name: '播放', exact: true }).click();
  const slider = page.getByRole('slider', { name: '播放进度' });
  await expect.poll(async () => Number(await slider.getAttribute('max'))).toBeCloseTo(4 + visual[1] + 2.4, 6);
  await page.getByRole('button', { name: '暂停', exact: true }).click();
  const screen = page.getByRole('img', { name: /^贯通道显示屏/ });
  const status = page.getByRole('status').filter({ hasText: '切换冷却中' });
  await slider.fill('3.95');
  await expect(screen).toHaveAccessibleName(/甲站/);
  await expect(status).toHaveCount(0);
  await slider.fill('4.1');
  await expect(status).toBeVisible();
  await expect(screen).toHaveAccessibleName(/甲站/);
  const start = await screen.evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL());
  await slider.fill('4.65');
  await expect.poll(() => screen.evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL())).not.toBe(start);
  await slider.fill('5.25');
  await expect(screen).toHaveAccessibleName(/乙站/);
  await expect(status).toHaveCount(0);
  await slider.fill('9.3');
  await expect(screen).toHaveAccessibleName(/乙站/);
  await expect(status).toHaveCount(0);
  await slider.fill(String(5.2 + visual[1] + .2));
  await expect(status).toBeVisible();
  await page.reload();
  await expect(cooldown).toHaveValue('1.2');
});
