import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';

// Give each 100 ms response a different PCM value so a download reveals both
// the order of synthesis and whether the original take was actually reused.
function wav(sample: number, quietMs = 0) {
  const bytes = Buffer.alloc(44 + 4800 + quietMs * 48);
  bytes.write('RIFF', 0);
  bytes.writeUInt32LE(bytes.length - 8, 4);
  bytes.write('WAVEfmt ', 8);
  bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(1, 20);
  bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(24000, 24);
  bytes.writeUInt32LE(48000, 28);
  bytes.writeUInt16LE(2, 32);
  bytes.writeUInt16LE(16, 34);
  bytes.write('data', 36);
  bytes.writeUInt32LE(bytes.length - 44, 40);
  for (let i = 44; i < 44 + 4800; i += 2) bytes.writeInt16LE(sample, i);
  return bytes;
}

function expectParts(bytes: Buffer, samples: number[]) {
  expect(bytes.toString('ascii', 0, 4)).toBe('RIFF');
  expect(bytes.readUInt32LE(40)).toBe(bytes.length - 44);
  expect(bytes.readUInt32LE(40) / bytes.readUInt32LE(28)).toBeCloseTo(samples.length / 10, 4);
  for (const [i, sample] of samples.entries()) {
    expect(Math.abs(bytes.readInt16LE(44 + 4800 * i + 2400) - sample)).toBeLessThan(2);
  }
}

async function openCard(page: Page) {
  const requests: { text: string; language: string; referenceText: string }[] = [];
  await page.route('**/api/voice-clone/status', route => route.fulfill({ json: { configured: true, status: 'ready' } }));
  await page.route('**/api/voice-clone', route => {
    const { text, language, referenceText } = route.request().postDataJSON();
    requests.push({ text, language, referenceText });
    if (text === '金侨路。金侨路。') {
      const take = wav(1000, 1100);
      take.fill(Buffer.from([0xe8, 3]), 44, 44 + 400 * 48);
      take.fill(Buffer.from([0xd0, 7]), 44 + 800 * 48);
      return route.fulfill({ contentType: 'audio/wav', body: take });
    }
    const quietMs = text === '高宝路。' ? 30 : 0;
    return route.fulfill({ contentType: 'audio/wav', body: wav(1000 * requests.length, quietMs) });
  });
  await page.goto('/');
  await page.evaluate(async data => {
    const { saveVoiceProfile, selectVoiceProfile } = await import('/src/voice-profiles.ts');
    const bytes = Uint8Array.from(atob(data), c => c.charCodeAt(0));
    for (const language of ['zh-CN', 'en-US']) {
      await saveVoiceProfile({
        id: language, language, name: language, transcript: language === 'en-US' ? 'My English voice.' : '中文音色。',
        file: new File([bytes], 'reference.wav', { type: 'audio/wav' }), note: '', updatedAt: 1,
      }, false);
      await selectVoiceProfile(language, language);
    }
  }, wav(100).toString('base64'));
  await page.getByLabel('车站名称', { exact: true }).fill('金桥路');
  await page.getByRole('tab', { name: '声音', exact: true }).click();
  await page.getByText('站名发音卡', { exact: true }).click();
  return requests;
}

async function download(page: Page, name: string) {
  const [saved] = await Promise.all([
    page.waitForEvent('download', { timeout: 10000 }),
    page.getByRole('button', { name, exact: true }).click(),
  ]);
  return { filename: saved.suggestedFilename(), bytes: await readFile(await saved.path()) };
}

async function exportEnglishAnnouncement(page: Page) {
  await page.getByLabel('自动播报引擎').selectOption('clone');
  await page.getByText('编辑 AI 普通报站模板', { exact: true }).click();
  await page.getByLabel('AI 下一站中文模板').fill('');
  await page.getByLabel('AI 下一站英文模板').fill('Next station: {stationEn}.');
  return download(page, '下载 AI 播报 WAV');
}

test('Road can be isolated for one take, downloaded and reused verbatim after adoption', async ({ page }) => {
  const requests = await openCard(page);
  const reading = page.getByLabel('英文朗读名', { exact: true });
  const split = page.getByRole('checkbox', { name: 'Road 单独朗读' });
  await reading.fill('申ROAD');
  await split.uncheck();
  await page.getByRole('button', { name: '生成英文样本 A' }).click();
  const first = await download(page, '导出英文样本 A');
  expect(first.filename).toBe('金桥路站-英文朗读名-样本A-6号线.wav');
  expectParts(first.bytes, [1000]);

  await split.check();
  await expect(page.getByRole('button', { name: '采用英文样本 A' })).toBeDisabled();
  await page.getByRole('button', { name: '生成英文样本 B' }).click();
  const second = await download(page, '导出英文样本 B');
  expect(second.filename).toBe('金桥路站-英文朗读名-样本B-6号线.wav');
  expectParts(second.bytes, [2000, 3000]);
  expect(requests).toEqual([
    { text: '申ROAD', language: 'en-US', referenceText: 'My English voice.' },
    { text: '申', language: 'zh-CN', referenceText: 'My English voice.' },
    { text: 'Road', language: 'en-US', referenceText: 'My English voice.' },
  ]);

  await page.getByRole('button', { name: '采用英文样本 B' }).click();
  await expect(page.getByRole('button', { name: '导出已采用的英文样本' })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('英文站名', { exact: true })).toHaveValue('Jinqiao Road');
  await page.getByRole('tab', { name: '声音', exact: true }).click();
  await page.getByText('站名发音卡', { exact: true }).click();
  await expect(reading).toHaveValue('申ROAD');
  await expect(split).toBeChecked();
  const adopted = await download(page, '导出已采用的英文样本');
  expect(adopted.filename).toBe('金桥路站-英文朗读名-已采用-6号线.wav');
  expect(adopted.bytes.equals(second.bytes)).toBe(true);
  await page.getByText('自定义站名 WAV 命名', { exact: true }).click();
  await page.getByLabel('站名 WAV 命名模板', { exact: true }).fill('{line}_{station}_{version}_{lang}');
  const renamed = await download(page, '导出已采用的英文样本');
  expect(renamed.filename).toBe('6号线_金桥路_已采用_英文.wav');
  expect(renamed.bytes.equals(second.bytes)).toBe(true);

  const scene = await exportEnglishAnnouncement(page);
  expectParts(scene.bytes, [4000, 2000, 3000]);
  expect(requests.slice(3).map(request => request.text)).toEqual(['Next station:']);
});

test('a saved reading without a recording still splits Road inside an automatic announcement', async ({ page }) => {
  const requests = await openCard(page);
  await page.getByLabel('英文朗读名', { exact: true }).fill('金桥 Road');
  await page.getByRole('checkbox', { name: 'Road 单独朗读' }).check();
  await page.getByRole('button', { name: '保存英文朗读名', exact: true }).click();
  const scene = await exportEnglishAnnouncement(page);
  expectParts(scene.bytes, [1000, 2000, 3000]);
  expect(requests).toEqual([
    { text: 'Next station:', language: 'en-US', referenceText: 'My English voice.' },
    { text: '金桥', language: 'zh-CN', referenceText: 'My English voice.' },
    { text: 'Road', language: 'en-US', referenceText: 'My English voice.' },
  ]);
});

test('a cut-off Chinese take is retried before preview, download and adoption', async ({ page }) => {
  const requests = await openCard(page);
  const reading = page.getByLabel('中文朗读名', { exact: true });
  await reading.fill('高宝路');
  await page.getByRole('button', { name: '生成中文样本 A' }).click();
  await page.getByRole('button', { name: '试听中文样本 A' }).click();
  const player = page.getByLabel('发音样本播放器');
  await expect(player.getByRole('button', {name:'重播样本'})).toBeVisible();
  await expect(player).toContainText('0.28 / 0.28 秒');
  const take = await download(page, '导出中文样本 A');
  expect(take.bytes.equals(wav(2000, 180))).toBe(true);
  await page.getByRole('button', { name: '采用中文样本 A' }).click();
  const saved = await download(page, '导出已采用的中文样本');
  expect(saved.bytes.equals(take.bytes)).toBe(true);
  await expect(reading).toHaveValue('高宝路');
  expect(requests.map(request => request.text)).toEqual(['高宝路。高宝路。', '高宝路。']);
});

test('one-click export reads the draft only and leaves the saved station unchanged', async ({ page }) => {
  const requests = await openCard(page);
  await page.getByLabel('中文朗读名', { exact: true }).fill('金侨路');
  const chinese = await download(page, '生成并导出中文朗读名');
  expect(chinese.filename).toBe('金桥路站-中文朗读名-6号线.wav');
  expect(chinese.bytes.length).toBe(44 + 600 * 48);
  expect(chinese.bytes.readInt16LE(44 + 399 * 48)).toBe(1000);
  expect(chinese.bytes.subarray(44 + 400 * 48).every(sample => sample === 0)).toBe(true);
  await page.getByLabel('英文朗读名', { exact: true }).fill('申');
  await page.getByRole('checkbox', { name: 'Road 单独朗读' }).check();
  await page.getByRole('button', { name: '末尾添加 Road' }).click();
  await expect(page.getByLabel('英文朗读名', { exact: true })).toHaveValue('申 Road');
  const english = await download(page, '生成并导出英文朗读名');
  expect(english.filename).toBe('金桥路站-英文朗读名-6号线.wav');
  expectParts(english.bytes, [2000, 3000]);
  expect(requests).toEqual([
    { text: '金侨路。金侨路。', language: 'zh-CN', referenceText: '中文音色。' },
    { text: '申', language: 'zh-CN', referenceText: 'My English voice.' },
    { text: 'Road', language: 'en-US', referenceText: 'My English voice.' },
  ]);
  await page.reload();
  await page.getByRole('tab', { name: '声音', exact: true }).click();
  await page.getByText('站名发音卡', { exact: true }).click();
  await expect(page.getByLabel('中文朗读名', { exact: true })).toHaveValue('金桥路');
  await expect(page.getByLabel('英文朗读名', { exact: true })).toHaveValue('Jinqiao Road');
});
