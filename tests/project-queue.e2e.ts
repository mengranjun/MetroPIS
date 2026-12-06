import { expect, test, type Page } from '@playwright/test';

function recording(name: string, frequency: number) {
  const sampleRate = 24_000;
  const samples = sampleRate / 5;
  const buffer = Buffer.alloc(44 + samples * 2);
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(buffer.length - 8, 4);
  buffer.write('WAVEfmt ', 8);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(samples * 2, 40);
  for (let index = 0; index < samples; index++) {
    buffer.writeInt16LE(Math.round(Math.sin(index * frequency * 2 * Math.PI / sampleRate) * 8_000), 44 + index * 2);
  }
  return { name, mimeType: 'audio/wav', buffer };
}

async function openWorkbench(page: Page) {
  await page.getByRole('tab', { name: '声音', exact: true }).click();
  await page.getByRole('button', { name: '打开音频工作台', exact: true }).click();
  return page.getByRole('dialog', { name: '音频素材与播报队列' });
}

test('a complete project restores both conditioned audio queues and preserves local recordings', async ({ page, browser }, testInfo) => {
  await page.goto('/');
  const source = await openWorkbench(page);
  const prepareName = '项目-预备播报.wav';
  const arrivalName = '项目-到站播报.wav';
  const unusedName = '项目-未使用素材.wav';
  const localName = '目标浏览器原有素材.wav';
  await source.getByLabel('批量导入音频文件').setInputFiles([
    recording(prepareName, 440), recording(arrivalName, 880), recording(unusedName, 220),
  ]);
  await expect(source.getByTestId('audio-asset-row')).toHaveCount(3);
  await source.getByRole('button', { name: `加入队列 ${prepareName}`, exact: true }).click();
  await source.getByLabel('第 1 项站点', { exact: true }).fill('世纪大道');
  await source.getByLabel('第 1 项等待秒数', { exact: true }).fill('0.3');
  await source.getByRole('tab', { name: '到站播报队列', exact: true }).click();
  await source.getByRole('button', { name: `加入队列 ${arrivalName}`, exact: true }).click();
  await source.getByLabel('第 1 项站点', { exact: true }).fill('源深体育中心');
  await source.getByLabel('第 1 项音量百分比', { exact: true }).fill('65');
  await source.getByRole('button', { name: '合成并应用到动画', exact: true }).click();
  await expect(source.getByText('队列已应用到动画', { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');

  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: '保存完整项目', exact: true }).click();
  const download = await pending;
  const path = testInfo.outputPath(download.suggestedFilename());
  await download.saveAs(path);

  const fresh = await browser.newContext({ baseURL: new URL(page.url()).origin });
  try {
    const target = await fresh.newPage();
    await target.goto('/');
    const localWorkbench = await openWorkbench(target);
    await localWorkbench.getByLabel('批量导入音频文件').setInputFiles(recording(localName, 660));
    await localWorkbench.getByRole('button', { name: `加入队列 ${localName}`, exact: true }).click();
    await expect(localWorkbench.getByText('已保存到此浏览器', { exact: true })).toBeVisible();
    await target.keyboard.press('Escape');

    target.once('dialog', dialog => dialog.accept());
    await target.locator('input[type=file][accept*=".pisp"]').setInputFiles(path);
    await expect(target.getByRole('status').filter({ hasText: '完整项目已载入' })).toBeVisible();
    const queueStatus = target.getByTestId('queue-audio-status');
    await expect(queueStatus).toContainText('预备播报队列 · 已就绪');

    const restored = await openWorkbench(target);
    await expect(restored.getByTestId('audio-asset-row')).toHaveCount(3);
    for (const name of [localName, prepareName, arrivalName]) {
      await expect(restored.getByTestId('audio-asset-row').filter({ hasText: name })).toHaveCount(1);
    }
    await expect(restored.getByTestId('audio-asset-row').filter({ hasText: unusedName })).toHaveCount(0);
    await expect(restored.getByTestId('audio-queue-row')).toHaveText([new RegExp(prepareName)]);
    await expect(restored.getByLabel('第 1 项站点', { exact: true })).toHaveValue('世纪大道');
    await expect(restored.getByLabel('第 1 项等待秒数', { exact: true })).toHaveValue('0.3');

    await restored.getByRole('tab', { name: '到站播报队列', exact: true }).click();
    await expect(restored.getByTestId('audio-queue-row')).toHaveText([new RegExp(arrivalName)]);
    await expect(restored.getByLabel('第 1 项站点', { exact: true })).toHaveValue('源深体育中心');
    await expect(restored.getByLabel('第 1 项音量百分比', { exact: true })).toHaveValue('65');
    await restored.getByRole('button', { name: '合成并应用到动画', exact: true }).click();
    await expect(restored.getByText('队列已应用到动画', { exact: true })).toBeVisible();
    await target.keyboard.press('Escape');

    const scenario = target.getByRole('tab', { name: '线路车型', exact: true });
    const sound = target.getByRole('tab', { name: '声音', exact: true });
    await scenario.click();
    await target.getByRole('button', { name: '到站', exact: true }).click();
    await sound.click();
    await expect(queueStatus).toContainText('到站播报队列 · 无可用片段');
    await scenario.click();
    await target.getByLabel('车站名称', { exact: true }).fill('源深体育中心');
    await sound.click();
    await expect(queueStatus).toContainText('到站播报队列 · 已就绪');
  } finally {
    await fresh.close();
  }
});
