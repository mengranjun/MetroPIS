/** 验证阶段队列的拖放、状态保存、试听、下载和静音应用。 */
import { test, expect, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';

test.use({ actionTimeout: 15_000 });

function wav(frequency = 440, seconds = .2) {
  const sampleRate = 24000, samples = Math.round(sampleRate * seconds), buffer = Buffer.alloc(44 + samples * 2);
  buffer.write('RIFF'); buffer.writeUInt32LE(buffer.length - 8, 4); buffer.write('WAVEfmt ', 8);
  buffer.writeUInt32LE(16, 16); buffer.writeUInt16LE(1, 20); buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24); buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32); buffer.writeUInt16LE(16, 34); buffer.write('data', 36); buffer.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i++) buffer.writeInt16LE(Math.round(Math.sin(i * frequency * 2 * Math.PI / sampleRate) * 10000), 44 + i * 2);
  return buffer;
}

async function openWorkbench(page: Page) {
  await page.getByRole('tab', { name: '声音', exact: true }).click();
  await page.getByRole('button', { name: '打开音频工作台', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '音频素材与播报队列' });
  await expect(dialog.getByText('已保存到此浏览器', { exact: true })).toBeVisible();
  return dialog;
}

// Catches dropping onto the footer/queue after the top dropzone has scrolled out,
// and a bubbling child drop importing the same files twice.
test('the whole scrolled workbench accepts one import for each bubbling drop', async ({ page }) => {
  await page.setViewportSize({ width: 720, height: 720 });
  await page.goto('/');
  const dialog = await openWorkbench(page);
  const transfer = await page.evaluateHandle(bytes => {
    const data = new DataTransfer();
    data.items.add(new File([Uint8Array.from(bytes)], 'whole-window.wav', { type: 'audio/wav' }));
    return data;
  }, [...wav()]);
  await dialog.locator('.aw-body').evaluate(element => { element.scrollTop = element.scrollHeight; });
  await dialog.locator('.aw-footer').dispatchEvent('drop', { dataTransfer: transfer });
  await expect(dialog.getByTestId('audio-asset-row')).toHaveCount(1);
  await expect(dialog.getByText('已保存到此浏览器', { exact: true })).toBeVisible();
  await dialog.getByTestId('audio-import-dropzone').dispatchEvent('drop', { dataTransfer: transfer });
  await expect(dialog.getByTestId('audio-asset-row')).toHaveCount(2);
  await expect(dialog.getByText('已保存到此浏览器', { exact: true })).toBeVisible();
  await expect.poll(() => page.evaluate(async () => (await (await import('/src/audio-library.ts')).loadAudioLibrary()).assets.length)).toBe(2);
});

// Catches a legacy queue being lost on immediate tab change and visible indices
// being used as global array indices when the other phase is interleaved.
test('legacy items stay in next and phase-local reorder and clear preserve the other queue', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(async bytes => {
    const engine = await import('/src/audio-library.ts');
    const assets = await engine.importAudioFiles(['legacy.wav', 'arrival.wav', 'next-two.wav'].map(name => new File([Uint8Array.from(bytes)], name, { type: 'audio/wav' })));
    await engine.saveAudioLibrary({ assets, queue: [
      engine.createAudioQueueItem(assets[0].id),
      { ...engine.createAudioQueueItem(assets[1].id), phase: 'arriving' },
      { ...engine.createAudioQueueItem(assets[2].id), phase: 'next' },
    ] });
  }, [...wav()]);
  await page.reload();
  const dialog = await openWorkbench(page);
  await dialog.getByRole('tab', { name: '到站播报队列', exact: true }).click();
  await expect(dialog.getByTestId('audio-queue-row')).toHaveCount(1);
  await expect(dialog.getByTestId('audio-queue-row')).toContainText('arrival.wav');
  await dialog.getByRole('tab', { name: '预备播报队列', exact: true }).click();
  await expect(dialog.getByTestId('audio-queue-row')).toHaveCount(2);
  await dialog.getByRole('button', { name: '上移第 2 项', exact: true }).click();
  await expect(dialog.getByTestId('audio-queue-row').first()).toContainText('next-two.wav');
  await dialog.getByRole('button', { name: '清空队列', exact: true }).click();
  await expect(dialog.getByTestId('audio-queue-row')).toHaveCount(0);
  await dialog.getByRole('tab', { name: '到站播报队列', exact: true }).click();
  await expect(dialog.getByTestId('audio-queue-row')).toContainText('arrival.wav');
  await expect(dialog.getByTestId('audio-asset-row')).toHaveCount(3);
  await expect(dialog.getByText('已保存到此浏览器', { exact: true })).toBeVisible();
  await page.reload();
  await openWorkbench(page);
  await expect(dialog.getByTestId('audio-queue-row')).toHaveCount(0);
  await dialog.getByRole('tab', { name: '到站播报队列', exact: true }).click();
  await expect(dialog.getByTestId('audio-queue-row')).toContainText('arrival.wav');
});

// Catches adding to the wrong phase or dropping station/speech fields on save.
test('new items target the selected phase and station speech rules persist', async ({ page }) => {
  await page.goto('/');
  const dialog = await openWorkbench(page);
  await dialog.getByLabel('批量导入音频文件').setInputFiles({ name: 'rules.wav', mimeType: 'audio/wav', buffer: wav() });
  await expect(dialog.getByTestId('audio-asset-row')).toHaveCount(1);
  await dialog.getByRole('button', { name: '加入队列 rules.wav', exact: true }).click();
  await dialog.getByRole('tab', { name: '到站播报队列', exact: true }).click();
  await expect(dialog.getByTestId('audio-queue-row')).toHaveCount(0);
  await dialog.getByRole('button', { name: '加入队列 rules.wav', exact: true }).click();
  await dialog.getByLabel('第 1 项终点标签', { exact: true }).check();
  await dialog.getByLabel('第 1 项站点', { exact: true }).fill(' 世纪大道 ');
  await dialog.getByLabel('第 1 项站点不匹配时', { exact: true }).selectOption('speak');
  await expect(dialog.getByLabel('第 1 项语音替代文本', { exact: true })).toHaveAttribute('placeholder', '{station}');
  await expect(dialog.getByLabel('第 1 项语音替代语言', { exact: true })).toHaveValue('zh-CN');
  await expect(dialog.getByText(/\{stationEn\}/)).toBeVisible();
  await dialog.getByLabel('第 1 项语音替代文本', { exact: true }).fill('Next: {stationEn}');
  await dialog.getByLabel('第 1 项语音替代语言', { exact: true }).selectOption('en-US');
  await expect(dialog.getByText('已保存到此浏览器', { exact: true })).toBeVisible();
  await page.reload();
  await openWorkbench(page);
  await expect(dialog.getByTestId('audio-queue-row')).toHaveCount(1);
  await expect(dialog.getByLabel('第 1 项站点', { exact: true })).toHaveValue('');
  await dialog.getByRole('tab', { name: '到站播报队列', exact: true }).click();
  await expect(dialog.getByLabel('第 1 项终点标签', { exact: true })).toBeChecked();
  await expect(dialog.getByLabel('第 1 项站点', { exact: true })).toHaveValue(' 世纪大道 ');
  await expect(dialog.getByLabel('第 1 项站点不匹配时', { exact: true })).toHaveValue('speak');
  await expect(dialog.getByLabel('第 1 项语音替代文本', { exact: true })).toHaveValue('Next: {stationEn}');
  await expect(dialog.getByLabel('第 1 项语音替代语言', { exact: true })).toHaveValue('en-US');
});

// Catches preview/download compiling both phases and selecting an editing tab
// silently replacing the actual scene phase used for application.
test('downloads preview the selected phase while apply follows the actual scene and keeps both queues', async ({ page }) => {
  await page.goto('/');
  const dialog = await openWorkbench(page);
  await dialog.getByLabel('批量导入音频文件').setInputFiles([
    { name: 'next.wav', mimeType: 'audio/wav', buffer: wav(440, .2) },
    { name: 'arriving.wav', mimeType: 'audio/wav', buffer: wav(660, .6) },
  ]);
  await expect(dialog.getByTestId('audio-asset-row')).toHaveCount(2);
  await dialog.getByRole('button', { name: '加入队列 next.wav', exact: true }).click();
  await dialog.getByRole('tab', { name: '到站播报队列', exact: true }).click();
  await dialog.getByRole('button', { name: '加入队列 arriving.wav', exact: true }).click();
  const downloading = page.waitForEvent('download');
  await dialog.getByRole('button', { name: '下载队列 WAV', exact: true }).click();
  const rendered = await readFile((await (await downloading).path())!);
  expect(rendered.readUInt32LE(40) / 2 / rendered.readUInt32LE(24)).toBeCloseTo(.6, 2);
  await page.evaluate(() => {
    const original = URL.createObjectURL;
    (window as any).appliedQueueSeconds = [];
    URL.createObjectURL = function (value) {
      if (value instanceof File && value.type === 'audio/wav') void value.arrayBuffer().then(buffer => {
        const data = new DataView(buffer);
        (window as any).appliedQueueSeconds.push(data.getUint32(40, true) / 2 / data.getUint32(24, true));
      });
      return original.call(URL, value);
    };
  });
  await dialog.getByRole('button', { name: '合成并应用到动画', exact: true }).click();
  await expect(dialog.getByText('队列已应用到动画', { exact: true })).toBeVisible();
  await expect.poll(() => page.evaluate(() => (window as any).appliedQueueSeconds.at(-1))).toBeCloseTo(.2, 2);
  await expect.poll(() => page.evaluate(async () => {
    const rows = (await (await import('/src/audio-library.ts')).loadAudioLibrary()).queue;
    return rows.map(item => item.phase);
  })).toEqual(['next', 'arriving']);
  await page.keyboard.press('Escape');
  await page.getByRole('tab', { name: '线路车型', exact: true }).click();
  await page.getByRole('button', { name: '到站', exact: true }).click();
  await openWorkbench(page);
  await expect(dialog.getByRole('tab', { name: '到站播报队列', exact: true })).toHaveAttribute('aria-selected', 'true');
  await expect.poll(() => page.evaluate(() => (window as any).appliedQueueSeconds.at(-1))).toBeCloseTo(.6, 2);
});

// Catches disabling apply merely because the selected/actual queue is empty,
// which would keep an already applied recording playing after all items skip.
test('an empty matching queue can still be applied as silence', async ({ page }) => {
  await page.goto('/');
  const dialog = await openWorkbench(page);
  await dialog.getByLabel('批量导入音频文件').setInputFiles({ name: 'other-station.wav', mimeType: 'audio/wav', buffer: wav() });
  await expect(dialog.getByTestId('audio-asset-row')).toHaveCount(1);
  await dialog.getByRole('button', { name: '加入队列 other-station.wav', exact: true }).click();
  await dialog.getByLabel('第 1 项站点', { exact: true }).fill('仅适用于另一站');
  await expect(dialog.getByRole('button', { name: '试听队列', exact: true })).toBeDisabled();
  await expect(dialog.getByRole('button', { name: '合成并应用到动画', exact: true })).toBeEnabled();
  await dialog.getByRole('button', { name: '合成并应用到动画', exact: true }).click();
  await expect(dialog.getByText('当前场景队列为空，已应用静音', { exact: true })).toBeVisible();
  await expect(dialog.getByTestId('audio-queue-row')).toHaveCount(1);
});

// Catches legacy metadata-derived speech language differing from the displayed
// choice, and {messageZh} preview expansion using the actual scene's phase.
test('arrival preview uses arrival text and the effective legacy speech language', async ({ page }) => {
  await page.goto('/');
  await openWorkbench(page);
  await page.keyboard.press('Escape');
  await page.evaluate(async bytes => {
    const engine = await import('/src/audio-library.ts');
    const assets = await engine.importAudioFiles([new File([Uint8Array.from(bytes)], 'legacy-English.wav', { type: 'audio/wav' })]);
    assets[0].metadata.language = '英文';
    await engine.saveAudioLibrary({ assets, queue: [{
      ...engine.createAudioQueueItem(assets[0].id), phase: 'arriving', station: '另一站', mismatch: 'speak', fallbackText: '{messageZh}',
    }] });
  }, [...wav()]);
  await page.reload();
  await page.route('**/api/speech', route => route.fulfill({ status: 200, contentType: 'audio/wav', body: wav(550) }));
  const dialog = await openWorkbench(page);
  await dialog.getByRole('tab', { name: '到站播报队列', exact: true }).click();
  const selectedLanguage = await dialog.getByLabel('第 1 项语音替代语言', { exact: true }).inputValue();
  const requested = page.waitForRequest(request => request.url().endsWith('/api/speech') && request.method() === 'POST');
  const downloading = page.waitForEvent('download');
  await dialog.getByRole('button', { name: '下载队列 WAV', exact: true }).click();
  const body = (await requested).postDataJSON() as { text: string; language: string };
  await downloading;
  expect.soft(body.language).toBe(selectedLanguage);
  expect.soft(selectedLanguage).toBe('en-US');
  expect.soft(body.text).toContain('到了');
  expect.soft(body.text).not.toContain('下一站');
  await expect(dialog.getByText('已保存到此浏览器', { exact: true })).toBeVisible();
  const storedLanguage = await page.evaluate(async () => (await (await import('/src/audio-library.ts')).loadAudioLibrary()).queue[0].fallbackLanguage);
  expect(storedLanguage).toBeUndefined();
});

// Catches a newly added English recording silently choosing an English fallback
// despite the confirmed default of saying the current Chinese station name.
test('new English recordings explicitly default replacement speech to Chinese', async ({ page }) => {
  await page.goto('/');
  await page.route('**/api/speech', route => route.fulfill({ status: 200, contentType: 'audio/wav', body: wav(550) }));
  const dialog = await openWorkbench(page);
  await dialog.getByLabel('批量导入音频文件').setInputFiles({ name: 'new-English.wav', mimeType: 'audio/wav', buffer: wav() });
  await expect(dialog.getByTestId('audio-asset-row')).toHaveCount(1);
  await dialog.getByRole('button', { name: '加入队列 new-English.wav', exact: true }).click();
  await dialog.getByLabel('第 1 项站点', { exact: true }).fill('另一站');
  await dialog.getByLabel('第 1 项站点不匹配时', { exact: true }).selectOption('speak');
  await expect(dialog.getByLabel('第 1 项语音替代语言', { exact: true })).toHaveValue('zh-CN');
  const requested = page.waitForRequest(request => request.url().endsWith('/api/speech') && request.method() === 'POST');
  const downloading = page.waitForEvent('download');
  await dialog.getByRole('button', { name: '下载队列 WAV', exact: true }).click();
  const body = (await requested).postDataJSON() as { text: string; language: string };
  await downloading;
  expect(body).toEqual({ text: '世纪大道', language: 'zh-CN' });
});
