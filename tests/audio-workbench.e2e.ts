/** 验证工作台素材导入、编排、刷新保留及后台解码。 */
import { test, expect } from '@playwright/test';

function wav(frequency = 440, seconds = .2) {
  const sampleRate = 24000, samples = Math.round(sampleRate * seconds), buffer = Buffer.alloc(44 + samples * 2);
  buffer.write('RIFF'); buffer.writeUInt32LE(buffer.length - 8, 4); buffer.write('WAVEfmt ', 8);
  buffer.writeUInt32LE(16, 16); buffer.writeUInt16LE(1, 20); buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24); buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32); buffer.writeUInt16LE(16, 34); buffer.write('data', 36); buffer.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i++) buffer.writeInt16LE(Math.round(Math.sin(i * frequency * 2 * Math.PI / sampleRate) * 10000), 44 + i * 2);
  return buffer;
}

test('dropped audio, metadata and queue survive reload, then compile the selected timeline', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('tab', { name: '声音', exact: true }).click();
  await page.getByRole('button', { name: '打开音频工作台', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '音频素材与播报队列' });
  await dialog.getByLabel('批量备注', { exact: true }).fill('站台采集');
  const transfer = await page.evaluateHandle(({ a, b }) => {
    const data = new DataTransfer();
    data.items.add(new File([Uint8Array.from(a)], '北京-06C02-中文.wav', { type: 'audio/wav', lastModified: 1000 }));
    data.items.add(new File([Uint8Array.from(b)], '阿克苏-06C03-英文.wav', { type: 'audio/wav', lastModified: 2000 }));
    return data;
  }, { a: [...wav()], b: [...wav(660)] });
  await dialog.getByTestId('audio-import-dropzone').dispatchEvent('drop', { dataTransfer: transfer });
  await expect(dialog.getByTestId('audio-asset-row')).toHaveCount(2);
  await dialog.getByLabel('素材排序').selectOption('name-asc');
  await dialog.getByLabel('优先当前线路和车型').uncheck();
  await expect(dialog.getByTestId('audio-asset-row').first()).toContainText('阿克苏');
  await dialog.getByRole('button', { name: '编辑素材 北京-06C02-中文.wav', exact: true }).click();
  await expect(dialog.getByLabel('素材备注', { exact: true })).toHaveValue('站台采集');
  await dialog.getByLabel('素材备注', { exact: true }).fill('下行录音 · 保留');
  await dialog.getByRole('button', { name: '加入队列 北京-06C02-中文.wav', exact: true }).click();
  await dialog.getByRole('button', { name: '加入队列 阿克苏-06C03-英文.wav', exact: true }).click();
  await dialog.getByRole('button', { name: '加入队列 北京-06C02-中文.wav', exact: true }).click();
  await dialog.getByLabel('第 1 项等待秒数').fill('0.3');
  await dialog.getByLabel('启用第 2 项').uncheck();
  await dialog.getByLabel('第 3 项音量百分比').fill('50');
  await expect(dialog.getByText('已保存到此浏览器', { exact: true })).toBeVisible();
  await page.reload();
  await page.getByRole('tab', { name: '声音', exact: true }).click();
  await page.getByRole('button', { name: '打开音频工作台', exact: true }).click();
  await expect(dialog.getByLabel('素材备注', { exact: true })).toHaveValue('下行录音 · 保留');
  await expect(dialog.getByLabel('启用第 2 项')).not.toBeChecked();
  await expect(dialog.getByLabel('第 1 项等待秒数')).toHaveValue('0.3');
  await expect(dialog.getByLabel('第 3 项音量百分比')).toHaveValue('50');
  await expect(dialog.getByLabel('优先当前线路和车型')).not.toBeChecked();
  const downloading = page.waitForEvent('download');
  await dialog.getByRole('button', { name: '下载队列 WAV', exact: true }).click();
  const download = await downloading;
  const path = await download.path();
  expect(path).toBeTruthy();
  const { readFile } = await import('node:fs/promises');
  const rendered = await readFile(path!);
  expect(rendered.toString('ascii', 0, 4)).toBe('RIFF');
  expect(rendered.readUInt32LE(40) / 2 / rendered.readUInt32LE(24)).toBeCloseTo(.7, 1);
  await dialog.getByRole('button', { name: '合成并应用到动画', exact: true }).click();
  await expect(dialog.getByText('队列已应用到动画', { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).not.toBeVisible();
  await page.getByRole('button', { name: '导出视频', exact: true }).click();
  await expect(page.getByRole('dialog', { name: '导出视频' })).toContainText(/包含音频：.*\.wav/);
});

test('queue reordering, clearing and removing an asset keep unrelated recordings', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('tab', { name: '声音', exact: true }).click();
  await page.getByRole('button', { name: '打开音频工作台', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '音频素材与播报队列' });
  await dialog.getByLabel('批量导入音频文件').setInputFiles([
    { name: 'one.wav', mimeType: 'audio/wav', buffer: wav() },
    { name: 'two.wav', mimeType: 'audio/wav', buffer: wav(660) },
  ]);
  await expect(dialog.getByTestId('audio-asset-row')).toHaveCount(2);
  await dialog.getByRole('button', { name: '加入队列 one.wav', exact: true }).click();
  await dialog.getByRole('button', { name: '加入队列 two.wav', exact: true }).click();
  await dialog.getByRole('button', { name: '上移第 2 项', exact: true }).click();
  await expect(dialog.getByTestId('audio-queue-row').first()).toContainText('two.wav');
  await dialog.getByRole('button', { name: '清空队列', exact: true }).click();
  await expect(dialog.getByTestId('audio-queue-row')).toHaveCount(0);
  await expect(dialog.getByTestId('audio-asset-row')).toHaveCount(2);
  await dialog.getByRole('button', { name: '加入队列 one.wav', exact: true }).click();
  await dialog.getByRole('button', { name: '撤销', exact: true }).click();
  await expect(dialog.getByTestId('audio-queue-row')).toHaveText([/two\.wav/, /one\.wav/, /one\.wav/]);
  await dialog.getByRole('button', { name: '编辑素材 one.wav', exact: true }).click();
  await dialog.getByLabel('素材备注', { exact: true }).fill('切换页面也应保存');
  await page.keyboard.press('Escape');
  await page.getByRole('tab', { name: '线路车型', exact: true }).click();
  await page.getByRole('tab', { name: '声音', exact: true }).click();
  await page.getByRole('button', { name: '打开音频工作台', exact: true }).click();
  await expect(dialog.getByLabel('素材备注', { exact: true })).toHaveValue('切换页面也应保存');
  await dialog.getByRole('button', { name: '删除所选素材', exact: true }).click();
  await expect(dialog.getByTestId('audio-asset-row')).toHaveCount(1);
  await expect(dialog.getByTestId('audio-asset-row')).toContainText('two.wav');
  await dialog.getByLabel('素材备注', { exact: true }).fill('保留后续编辑');
  await dialog.getByRole('button', { name: '撤销', exact: true }).click();
  await expect(dialog.getByLabel('素材备注', { exact: true })).toHaveValue('保留后续编辑');
  await expect(dialog.getByTestId('audio-queue-row')).toHaveText([/two\.wav/, /one\.wav/, /one\.wav/]);
  await dialog.getByRole('button', { name: '编辑素材 one.wav', exact: true }).click();
  await expect(dialog.getByLabel('素材备注', { exact: true })).toHaveValue('切换页面也应保存');
});

test('an import still decoding survives closing the workbench and switching tabs', async ({ page }) => {
  await page.addInitScript(() => {
    const state = window as unknown as { heldAudioImport: { started: boolean; closed: boolean; release?: () => Promise<void> } };
    state.heldAudioImport = { started: false, closed: false };
    const decode = AudioContext.prototype.decodeAudioData, close = AudioContext.prototype.close;
    AudioContext.prototype.decodeAudioData = function (buffer: ArrayBuffer) {
      state.heldAudioImport.started = true;
      return new Promise<AudioBuffer>((resolve, reject) => {
        state.heldAudioImport.release = async () => { await decode.call(this, buffer).then(resolve, reject); };
      });
    };
    AudioContext.prototype.close = async function () {
      await close.call(this);
      state.heldAudioImport.closed = true;
    };
  });
  await page.goto('/');
  await page.getByRole('tab', { name: '声音', exact: true }).click();
  await page.getByRole('button', { name: '打开音频工作台', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '音频素材与播报队列' });
  await expect(dialog.getByText('已保存到此浏览器', { exact: true })).toBeVisible();
  await dialog.getByLabel('批量导入音频文件').setInputFiles({ name: 'pending-06C02.wav', mimeType: 'audio/wav', buffer: wav(440, .4) });
  await expect.poll(() => page.evaluate(() => (window as any).heldAudioImport.started)).toBe(true);
  await page.keyboard.press('Escape');
  await page.getByRole('tab', { name: '线路车型', exact: true }).click();
  await page.evaluate(async () => { await (window as any).heldAudioImport.release(); });
  await expect.poll(() => page.evaluate(() => (window as any).heldAudioImport.closed)).toBe(true);
  await page.getByRole('tab', { name: '声音', exact: true }).click();
  await page.getByRole('button', { name: '打开音频工作台', exact: true }).click();
  await expect(dialog.getByTestId('audio-asset-row')).toHaveCount(1);
  await expect(dialog.getByTestId('audio-asset-row')).toContainText('pending-06C02.wav');
  await expect(dialog.getByText('已保存到此浏览器', { exact: true })).toBeVisible();
  await page.reload();
  await page.getByRole('tab', { name: '声音', exact: true }).click();
  await page.getByRole('button', { name: '打开音频工作台', exact: true }).click();
  await expect(dialog.getByTestId('audio-asset-row')).toContainText('pending-06C02.wav');
});

test('a second drop waits for the active decode and imports afterward', async ({ page }) => {
  await page.addInitScript(() => {
    const decode = AudioContext.prototype.decodeAudioData;
    let held = false;
    AudioContext.prototype.decodeAudioData = function (buffer: ArrayBuffer) {
      if (held) return decode.call(this, buffer);
      held = true;
      return new Promise<AudioBuffer>((resolve, reject) => {
        Object.assign(window, { finishFirstAudioDecode: () => decode.call(this, buffer).then(resolve, reject) });
      });
    };
  });
  await page.goto('/');
  await page.getByRole('tab', { name: '声音', exact: true }).click();
  await page.getByRole('button', { name: '打开音频工作台', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '音频素材与播报队列' });
  await dialog.getByLabel('批量备注', { exact: true }).fill('站台采集');
  await dialog.getByLabel('批量导入音频文件').setInputFiles({ name: 'first.wav', mimeType: 'audio/wav', buffer: wav() });
  await page.waitForFunction(() => 'finishFirstAudioDecode' in window);
  const transfer = await page.evaluateHandle(bytes => {
    const data = new DataTransfer();
    data.items.add(new File([Uint8Array.from(bytes)], 'second.wav', { type: 'audio/wav' }));
    return data;
  }, [...wav(660)]);
  await dialog.getByTestId('audio-import-dropzone').dispatchEvent('drop', { dataTransfer: transfer });
  await page.evaluate(() => (window as unknown as { finishFirstAudioDecode: () => Promise<void> }).finishFirstAudioDecode());
  const assets = dialog.getByTestId('audio-asset-row');
  await expect(assets).toHaveText([/first\.wav/, /second\.wav/]);
  await dialog.getByRole('button', { name: '编辑素材 second.wav', exact: true }).click();
  await expect(dialog.getByLabel('素材备注', { exact: true })).toHaveValue('站台采集');
});

test('narrow workbench leads from asset import to an editable station queue', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const settings = page.getByRole('navigation', { name: '工作台视图' }).getByRole('button', { name: '场景设置' });
  await settings.click();
  const stations = await page.getByLabel('车站名称', { exact: true }).evaluate((input: HTMLInputElement) => [...input.list!.options].map(option => option.value));
  await page.getByRole('tab', { name: '声音', exact: true }).click();
  await page.getByRole('button', { name: '打开音频工作台', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '音频素材与播报队列' });
  const queueView = dialog.getByRole('button', { name: '播报队列', exact: true });
  await expect(dialog.getByLabel('批量备注', { exact: true })).toBeHidden();
  await expect(dialog.getByRole('tablist', { name: '播报阶段队列' })).toBeHidden();
  await dialog.getByLabel('批量导入音频文件').setInputFiles({ name: 'station.wav', mimeType: 'audio/wav', buffer: wav() });
  const add = dialog.getByRole('button', { name: '加入队列 station.wav', exact: true });
  await expect(add).toContainText('加入队列');
  await add.click();
  await expect(queueView).toContainText('1');
  await queueView.click();
  await expect(dialog.getByRole('button', { name: '选择文件' })).toBeHidden();
  const next = dialog.getByRole('tab', { name: '预备播报队列' });
  const arriving = dialog.getByRole('tab', { name: '到站播报队列' });
  await next.press('ArrowRight');
  await expect(arriving).toBeFocused();
  await expect(arriving).toHaveAttribute('aria-selected', 'true');
  await arriving.press('Home');
  await expect(next).toBeFocused();
  await expect(arriving).toHaveAttribute('tabindex', '-1');
  const station = dialog.getByLabel('第 1 项站点', { exact: true });
  expect(await station.evaluate((input: HTMLInputElement) => [...input.list!.options].map(option => option.value))).toEqual(stations);
  const remove = dialog.getByRole('button', { name: '移除第 1 项' });
  expect((await remove.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  expect((await dialog.getByRole('button', { name: '清空队列' }).boundingBox())?.height).toBeGreaterThanOrEqual(44);
  await remove.click();
  await expect(dialog.getByTestId('audio-queue-row')).toHaveCount(0);
  await dialog.getByRole('button', { name: '撤销', exact: true }).click();
  await expect(dialog.getByTestId('audio-queue-row')).toContainText('station.wav');

  // Keep the speech request pending so the temporary cancel button can be checked.
  await page.route('**/api/speech', () => {});
  await station.fill('另一站');
  await dialog.getByLabel('第 1 项站点不匹配时', { exact: true }).selectOption('speak');
  await dialog.getByRole('button', { name: '合成并应用到动画' }).press('Enter');
  const cancel = dialog.getByRole('button', { name: '取消合成' });
  await expect(cancel).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('button', { name: '关闭音频工作台' })).toBeFocused();
  await cancel.click();
  await expect(cancel).toBeHidden();
});
