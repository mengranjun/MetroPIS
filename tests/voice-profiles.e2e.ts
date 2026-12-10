import { expect, test, type Locator, type Page } from '@playwright/test';

function referenceAudio(name: string, seconds = 4, rate = 48_000, channels = 2) {
  const blockAlign = channels * 2;
  const dataBytes = rate * seconds * blockAlign;
  const buffer = Buffer.alloc(44 + dataBytes);
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + dataBytes, 4);
  buffer.write('WAVEfmt ', 8);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(channels, 22);
  buffer.writeUInt32LE(rate, 24);
  buffer.writeUInt32LE(rate * blockAlign, 28);
  buffer.writeUInt16LE(blockAlign, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataBytes, 40);
  for (let frame = 0; frame < rate * seconds; frame++) {
    const sample = Math.round(Math.sin(frame * 2 * Math.PI * 440 / rate) * 5000);
    for (let channel = 0; channel < channels; channel++) {
      buffer.writeInt16LE(sample, 44 + frame * blockAlign + channel * 2);
    }
  }
  return { name, mimeType: 'audio/wav', buffer };
}

async function openVoiceProfiles(page: Page) {
  const navigation = page.getByRole('navigation', { name: '工作台视图' });
  if (await navigation.isVisible()) await navigation.getByRole('button', { name: '场景设置' }).click();
  await page.getByRole('tab', { name: '声音', exact: true }).click();
  const panel = page.getByRole('region', { name: '自定义音色资料' });
  await expect(panel).toBeVisible();
  return panel;
}

async function addProfile(section: Locator, language: '中文' | '英语', name: string, transcript: string, note: string) {
  await section.getByRole('button', { name: `添加${language}音色` }).click();
  await section.getByLabel('音色名称').fill(name);
  const audioFile = language === '中文' ? referenceAudio(`${name}.wav`, 4, 24_000, 1) : referenceAudio(`${name}.wav`);
  await section.getByLabel('参考录音').setInputFiles(audioFile);
  await section.getByLabel('参考原文').fill(transcript);
  await section.getByLabel('备注（可选）').fill(note);
  await expect(section.locator('audio')).toBeVisible();
  await section.getByRole('button', { name: '保存音色' }).click();
  const selector = section.getByRole('combobox', { name: `${language}音色` });
  await expect(selector.getByRole('option', { name, exact: true })).toBeAttached();
  return selector;
}

test('leaving the sound tab parks the draft with its recording until it is resumed or discarded', async ({ page }) => {
  await page.goto('/');
  const section = (await openVoiceProfiles(page)).getByRole('group', { name: '中文音色' });
  await section.getByRole('button', { name: '添加中文音色' }).click();
  await section.getByLabel('音色名称').fill('待比较音色');
  await section.getByLabel('参考录音').setInputFiles(referenceAudio('draft.wav', 4, 24000, 1));
  await section.getByLabel('参考原文').fill('下一站世纪大道。');
  await expect(section.locator('audio')).toBeVisible();
  await page.getByRole('tab', { name: '动画', exact: true }).click();
  await page.getByRole('tab', { name: '声音', exact: true }).click();
  await expect(section.getByText('未保存的中文音色 · 待比较音色')).toBeVisible();
  await section.getByRole('button', { name: '继续填写' }).click();
  await expect(section.getByLabel('音色名称')).toHaveValue('待比较音色');
  await expect(section.getByLabel('参考原文')).toHaveValue('下一站世纪大道。');
  await expect(section.locator('audio')).toBeVisible();
  await page.getByRole('tab', { name: '线路车型' }).click();
  await page.getByRole('tab', { name: '声音', exact: true }).click();
  await section.getByRole('button', { name: '放弃草稿' }).click();
  await section.getByRole('button', { name: '添加中文音色' }).click();
  await expect(section.getByLabel('参考原文')).toHaveValue('');
  await expect(section.locator('audio')).toHaveCount(0);
});

test('stores separate reusable reference audio, transcripts, and selections in the browser', async ({ page }) => {
  await page.goto('/');
  const panel = await openVoiceProfiles(page);
  const chinese = panel.getByRole('group', { name: '中文音色' });
  const english = panel.getByRole('group', { name: '英语音色' });
  const chineseSelector = await addProfile(chinese, '中文', '普通话 1', '各位乘客，欢迎乘车。', '男声、室内录制');
  await addProfile(chinese, '中文', '普通话 2', '各位乘客，下一站龙阳路。', '另一段录音');
  const englishSelector = await addProfile(english, '英语', 'English 1', 'Please mind the gap.', 'English sample');
  await chineseSelector.selectOption({ label: '普通话 1' });
  await englishSelector.selectOption({ label: 'English 1' });
  await expect(chinese.getByText('男声、室内录制')).toBeVisible();
  await expect(english.getByText('English sample')).toBeVisible();

  await page.reload();
  await openVoiceProfiles(page);
  await expect(chineseSelector.locator('option:checked')).toHaveText('普通话 1');
  await expect(englishSelector.locator('option:checked')).toHaveText('English 1');
  await expect(chinese.getByText('男声、室内录制')).toBeVisible();
  await expect(english.getByText('English sample')).toBeVisible();
  const wave = await english.locator('audio').evaluate(async (audio: HTMLAudioElement) => {
    const encoded = await (await fetch(audio.src)).arrayBuffer();
    const view = new DataView(encoded);
    return [view.getUint16(22, true), view.getUint32(24, true), view.getUint16(34, true), view.getUint32(40, true)];
  });
  expect(wave).toEqual([1, 24_000, 16, 4 * 24_000 * 2]);
  await english.locator('audio').evaluate(async (audio: HTMLAudioElement) => {
    audio.muted = true;
    await audio.play();
  });
  await expect.poll(() => english.locator('audio').evaluate((audio: HTMLAudioElement) => audio.currentTime)).toBeGreaterThan(0);

  await english.getByRole('button', { name: '编辑音色' }).click();
  await expect(english.getByLabel('参考原文')).toHaveValue('Please mind the gap.');
  await english.getByLabel('备注（可选）').fill('Updated English note');
  await english.getByRole('button', { name: '保存音色' }).click();
  await expect(english.getByText('Updated English note')).toBeVisible();

  await chinese.getByRole('button', { name: '删除音色' }).click();
  await chinese.getByRole('button', { name: '确认删除' }).click();
  await expect(chineseSelector).toHaveValue('');
  await expect(chineseSelector.getByRole('option', { name: '普通话 1', exact: true })).toHaveCount(0);
  await expect(chineseSelector.getByRole('option', { name: '普通话 2', exact: true })).toBeAttached();
  await expect(englishSelector.locator('option:checked')).toHaveText('English 1');
});

test('rejects empty and out-of-range reference recordings in the mobile sidebar', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const chinese = (await openVoiceProfiles(page)).getByRole('group', { name: '中文音色' });
  await chinese.getByRole('button', { name: '添加中文音色' }).click();
  const openFilePicker = page.waitForEvent('filechooser');
  await chinese.getByText('选择录音', { exact: true }).click();
  expect(await (await openFilePicker).element().getAttribute('type')).toBe('file');
  await chinese.getByLabel('参考录音').setInputFiles({ name: 'empty.wav', mimeType: 'audio/wav', buffer: Buffer.alloc(0) });
  await expect(chinese.getByRole('alert')).toHaveText('参考录音为空，请重新选择。');
  await chinese.getByLabel('参考录音').setInputFiles(referenceAudio('short.wav', 2));
  await expect(chinese.getByRole('alert')).toHaveText('参考录音须为 3–20 秒。');
  await chinese.getByLabel('参考录音').setInputFiles(referenceAudio('long.wav', 21));
  await expect(chinese.getByRole('alert')).toHaveText('参考录音须为 3–20 秒。');
  expect(await chinese.evaluate(element => element.scrollWidth)).toBeLessThanOrEqual(await chinese.evaluate(element => element.clientWidth));
});

test('refreshes active references when another tab deletes its selected audio', async ({ page, context }) => {
  await page.goto('/');
  const first = (await openVoiceProfiles(page)).getByRole('group', { name: '中文音色' });
  const selector = await addProfile(first, '中文', '共享音色', '测试另一页的音色同步。', '会被删除的音色');
  await selector.selectOption({ label: '共享音色' });
  await expect(first.getByText('会被删除的音色')).toBeVisible();

  const otherPage = await context.newPage();
  await otherPage.goto('/');
  const other = (await openVoiceProfiles(otherPage)).getByRole('group', { name: '中文音色' });
  await expect(other.getByText('会被删除的音色')).toBeVisible();
  await other.getByRole('button', { name: '删除音色' }).click();
  await other.getByRole('button', { name: '确认删除' }).click();
  await expect(other.getByRole('combobox')).toHaveValue('');
  await expect(selector).toHaveValue('');
  await expect(first.locator('audio')).toHaveCount(0);
});
