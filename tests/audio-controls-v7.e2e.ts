/** 检查声音开关、导入音频播放器与开门方向图标。 */
import { test, expect } from '@playwright/test';

const tone = () => {
  const samples = 48000 * 4, data = Buffer.alloc(44 + samples * 2);
  data.write('RIFF', 0); data.writeUInt32LE(data.length - 8, 4); data.write('WAVEfmt ', 8); data.writeUInt32LE(16, 16);
  data.writeUInt16LE(1, 20); data.writeUInt16LE(1, 22); data.writeUInt32LE(48000, 24); data.writeUInt32LE(96000, 28);
  data.writeUInt16LE(2, 32); data.writeUInt16LE(16, 34); data.write('data', 36); data.writeUInt32LE(data.length - 44, 40);
  return data;
};

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { speechCalls: string[]; speechCancels: number; testAudio: HTMLAudioElement };
    w.speechCalls = []; w.speechCancels = 0;
    speechSynthesis.speak = utterance => { w.speechCalls.push(utterance.text); };
    speechSynthesis.cancel = () => { w.speechCancels++; };
    const NativeAudio = window.Audio;
    window.Audio = function (url?: string) { const audio = new NativeAudio(url); w.testAudio = audio; return audio; } as typeof Audio;
  });
  await page.goto('/');
});

test('sound toggles while playing start and cancel synthesized announcements once per transition', async ({ page }) => {
  const calls = () => page.evaluate(() => (window as any).speechCalls.length);
  const cancels = () => page.evaluate(() => (window as any).speechCancels);
  await page.getByRole('button', { name: '播放', exact: true }).click();
  expect(await calls()).toBe(0);
  await page.getByRole('tab', { name: '声音', exact: true }).click();
  await page.getByRole('switch', { name: '开启声音', exact: true }).click();
  await expect.poll(calls).toBe(2);
  await page.getByLabel('音量', { exact: true }).fill('0.6');
  expect(await calls()).toBe(2);
  const beforeMute = await cancels();
  await page.getByRole('switch', { name: '开启声音', exact: true }).click();
  await expect.poll(cancels).toBeGreaterThan(beforeMute);
  await page.getByRole('switch', { name: '开启声音', exact: true }).click();
  await expect.poll(calls).toBe(4);
  const beforePause = await cancels();
  await page.getByRole('button', { name: '暂停', exact: true }).click();
  await expect.poll(cancels).toBeGreaterThan(beforePause);
  await page.getByRole('button', { name: '播放', exact: true }).click();
  await expect.poll(calls).toBe(6);
});

test('imported audio follows sound and playback controls without synthesized speech', async ({ page }) => {
  await page.getByRole('button', { name: '播放', exact: true }).click();
  await page.locator('input[type=file][accept="audio/*"]').setInputFiles({ name: 'tone.wav', mimeType: 'audio/wav', buffer: tone() });
  await page.getByRole('tab', { name: '声音', exact: true }).click();
  const paused = () => page.evaluate(() => (window as any).testAudio.paused);
  await expect.poll(paused).toBe(false);
  await page.getByRole('switch', { name: '开启声音', exact: true }).click();
  await expect.poll(paused).toBe(true);
  await page.getByRole('switch', { name: '开启声音', exact: true }).click();
  await expect.poll(paused).toBe(false);
  await page.getByRole('button', { name: '暂停', exact: true }).click();
  await expect.poll(paused).toBe(true);
  expect(await page.evaluate(() => (window as any).speechCalls)).toEqual([]);
});

test('inspector door icon reflects the selected opening side', async ({ page }) => {
  const icon = page.locator('dl.info-list div').filter({ has: page.getByText('开门方向', { exact: true }) }).locator('dd svg');
  await page.getByText('左侧开门', { exact: true }).click(); await expect(icon).toHaveClass(/lucide-arrow-left/);
  await page.getByText('右侧开门', { exact: true }).click(); await expect(icon).toHaveClass(/lucide-arrow-right/);
});
