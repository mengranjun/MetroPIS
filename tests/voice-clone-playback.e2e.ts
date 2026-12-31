import { expect, test, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';

function tone(seconds: number, frequency = 440): Buffer {
  const rate = 24_000;
  const samples = Math.round(rate * seconds);
  const wav = Buffer.alloc(44 + samples * 2);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(samples * 2, 40);
  for (let frame = 0; frame < samples; frame++) {
    wav.writeInt16LE(Math.round(Math.sin(2 * Math.PI * frequency * frame / rate) * 6000), 44 + frame * 2);
  }
  return wav;
}

async function installVoices(page: Page, languages: Array<'zh-CN' | 'en-US'>) {
  await page.evaluate(async ({ bytes, languages }) => {
    const fileBytes = Uint8Array.from(atob(bytes), value => value.charCodeAt(0));
    const { saveVoiceProfile, selectVoiceProfile } = await import('/src/voice-profiles.ts');
    for (const language of languages) {
      await saveVoiceProfile({
        id: language, language, name: language, note: '自动化测试',
        transcript: language === 'zh-CN' ? '测试参考语音。' : 'Test reference voice.',
        file: new File([fileBytes], 'voice.wav', { type: 'audio/wav' }), updatedAt: Date.now(),
      }, false);
      await selectVoiceProfile(language, language);
    }
  }, { bytes: tone(4).toString('base64'), languages });
}

test('selected Mandarin and English voices drive playback and reuse the same track for MP4', async ({ page }, testInfo) => {
  const requests: Array<{ language: 'zh-CN' | 'en-US'; text: string; referenceText: string }> = [];
  await page.route('**/api/voice-clone/status', route => route.fulfill({ json: { configured: true, status: 'ready' } }));
  await page.route('**/api/voice-clone', route => {
    const body = route.request().postDataJSON();
    requests.push(body);
    return route.fulfill({ contentType: 'audio/wav', body: tone(.8, body.language === 'zh-CN' ? 440 : 750) });
  });
  await page.goto('/');
  await installVoices(page, ['zh-CN', 'en-US']);
  await page.getByRole('tab', { name: '声音', exact: true }).click();
  await page.getByLabel('自动播报引擎').selectOption('clone');
  await page.getByRole('switch', { name: '开启声音' }).click();
  await page.getByRole('button', { name: '播放', exact: true }).click();
  await expect(page.getByRole('button', { name: '暂停', exact: true })).toBeVisible();
  await expect(page.getByRole('slider', { name: '播放进度' })).not.toHaveValue('0');
  expect(requests).toHaveLength(2);
  expect(requests[0]).toMatchObject({ language: 'zh-CN', text: expect.stringContaining('世纪大道'), referenceText: '测试参考语音。' });
  expect(requests[1]).toMatchObject({ language: 'en-US', text: expect.stringContaining('Century Avenue'), referenceText: 'Test reference voice.' });
  await page.getByRole('button', { name: '暂停', exact: true }).click();
  await page.getByRole('button', { name: '放大连接处屏幕' }).click();
  await page.getByRole('button', { name: '导出此屏幕' }).click();
  await page.getByLabel('导出时长模式').selectOption('custom');
  await page.getByLabel('自定义导出时长').fill('3');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: '生成 MP4' }).click();
  const path = testInfo.outputPath('clone-voice.mp4');
  await (await download).saveAs(path);
  expect(requests).toHaveLength(2);
  const samples = execFileSync(process.env.FFMPEG_PATH || 'ffmpeg', [
    '-nostdin', '-v', 'error', '-i', path, '-map', '0:a:0', '-ac', '1', '-ar', '8000', '-f', 's16le', '-',
  ]);
  function peak(start: number, end: number) {
    let max = 0;
    for (let i = Math.floor(start * 8000) * 2; i + 1 < Math.min(samples.length, end * 16000); i += 2)
      max = Math.max(max, Math.abs(samples.readInt16LE(i)));
    return max;
  }
  expect(peak(.2, .6)).toBeGreaterThan(500);
  expect(peak(1.3, 1.7)).toBeGreaterThan(500);
});

test('continuous AI announcements use each stage template and extend the original segment durations', async ({ page }) => {
  const texts: string[] = [];
  await page.route('**/api/voice-clone/status', route => route.fulfill({ json: { configured: true, status: 'ready' } }));
  await page.route('**/api/voice-clone', route => {
    texts.push(route.request().postDataJSON().text);
    return route.fulfill({ contentType: 'audio/wav', body: tone(10) });
  });
  await page.goto('/');
  await installVoices(page, ['zh-CN']);
  await page.getByRole('tab', { name: '声音', exact: true }).click();
  await page.getByLabel('自动播报引擎').selectOption('clone');
  await page.getByRole('switch', { name: '开启声音' }).click();
  await page.getByText('AI 朗读文本', { exact: true }).click();
  await page.getByLabel('AI 中文朗读文本').fill('仅用于单场景。');
  await page.getByText('编辑 AI 普通报站模板', { exact: true }).click();
  await page.getByLabel('AI 下一站中文模板').fill('语音预告：{station}。{transfer}');
  await page.getByLabel('AI 到站中文模板').fill('语音到站：{station}。');
  await page.getByRole('button', { name: '连续报站', exact: true }).click();
  await expect(page.getByLabel('AI 中文朗读文本')).toHaveCount(0);
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: '下载 AI 播报 WAV' }).click();
  await download;
  expect(Number(await page.getByRole('slider', { name: '播放进度' }).getAttribute('max'))).toBeGreaterThanOrEqual(40);
  expect(await page.getByLabel('片段时长（秒）').inputValue()).toBe('0.1');
  expect(texts).toEqual([
    '语音预告：世纪大道。可换乘2号线，4号线，9号线。', '语音到站：世纪大道。可换乘2号线，4号线，9号线。',
    expect.stringMatching(/^语音预告：源深体育中心。/), '语音到站：源深体育中心。',
  ]);
});

test('single-scene AI text is saved independently and screen edits leave generation running', async ({ page }, testInfo) => {
  const requests: Array<{ text: string; language: 'zh-CN' | 'en-US' }> = [];
  const chinese = Promise.withResolvers<void>(), english = Promise.withResolvers<void>();
  await page.route('**/api/voice-clone/status', route => route.fulfill({ json: { configured: true, status: 'ready' } }));
  await page.route('**/api/voice-clone', async route => {
    const body = route.request().postDataJSON();
    requests.push(body);
    await (body.language === 'zh-CN' ? chinese.promise : english.promise);
    await route.fulfill({ contentType: 'audio/wav', body: tone(.75) });
  });
  try {
    await page.goto('/');
    await installVoices(page, ['zh-CN', 'en-US']);
    await page.getByRole('button', { name: '编辑完整文案' }).click();
    await page.getByLabel('完整滚动文案覆盖').fill('屏显专用文本甲');
    await page.getByRole('tab', { name: '声音', exact: true }).click();
    await page.getByLabel('自动播报引擎').selectOption('clone');
    await page.getByText('AI 朗读文本', { exact: true }).click();
    await page.getByLabel('AI 中文朗读文本').fill('中文朗读专用。');
    await page.getByLabel('AI 英文朗读文本').fill('Independent English announcement.');
    await page.getByText('编辑 AI 普通报站模板', { exact: true }).click();
    await page.getByLabel('AI 下一站中文模板').fill('保存测试 {station}。');
    await expect(page.locator('.message-preview')).toHaveText('屏显专用文本甲');
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: '下载 AI 播报 WAV' }).click();
    const bar = page.getByRole('progressbar', { name: 'AI 语音生成进度' });
    await expect(bar).toBeInViewport();
    await expect.poll(() => requests.length).toBe(1);
    await page.getByRole('button', { name: '编辑完整文案' }).click();
    await page.getByLabel('完整滚动文案覆盖').fill('屏显专用文本乙');
    await expect(bar).toBeVisible();
    chinese.resolve();
    await expect(bar).toHaveAttribute('aria-valuenow', '1');
    await page.screenshot({ path: testInfo.outputPath('ai-generation-progress.png') });
    const desktop = page.viewportSize()!;
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(bar).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole('button', { name: '取消生成' })).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: testInfo.outputPath('ai-generation-mobile.png') });
    await page.setViewportSize(desktop);
    english.resolve();
    expect((await download).suggestedFilename()).toBe('世纪大道站-预备-AI音频-6号线.wav');
    expect(requests.map(request => [request.language, request.text])).toEqual([
      ['zh-CN', '中文朗读专用。'], ['en-US', 'Independent English announcement.'],
    ]);
    await page.reload();
    await expect(page.locator('.message-preview')).toHaveText('屏显专用文本乙');
    await page.getByRole('tab', { name: '声音', exact: true }).click();
    await page.getByText('AI 朗读文本', { exact: true }).click();
    await expect(page.getByLabel('AI 中文朗读文本')).toHaveValue('中文朗读专用。');
    await page.getByText('编辑 AI 普通报站模板', { exact: true }).click();
    await expect(page.getByLabel('AI 下一站中文模板')).toHaveValue('保存测试 {station}。');
  } finally {
    chinese.resolve();
    english.resolve();
  }
});

test('an uncached MP4 export shows a cancelable AI generation status inside its dialog', async ({ page }) => {
  const release = Promise.withResolvers<void>();
  await page.route('**/api/voice-clone/status', route => route.fulfill({ json: { configured: true, status: 'ready' } }));
  await page.route('**/api/voice-clone', async route => {
    await release.promise;
    await route.fulfill({ contentType: 'audio/wav', body: tone(.75) }).catch(() => {});
  });
  try {
    await page.goto('/');
    await installVoices(page, ['zh-CN']);
    await page.getByRole('tab', { name: '声音', exact: true }).click();
    await page.getByLabel('自动播报引擎').selectOption('clone');
    await page.getByRole('switch', { name: '开启声音' }).click();
    await page.getByRole('button', { name: '导出视频' }).click();
    const dialog = page.getByRole('dialog', { name: '导出视频' });
    await dialog.getByRole('button', { name: '生成 MP4' }).click();
    const bar = dialog.getByRole('progressbar', { name: 'AI 语音生成进度' });
    await expect(bar).toBeInViewport();
    await dialog.getByRole('button', { name: '取消生成' }).click();
    await expect(bar).toHaveCount(0);
    await expect(dialog.getByRole('button', { name: '生成 MP4' })).toBeEnabled();
  } finally { release.resolve(); }
});

test('muted AI timeline plays visually without a saved voice or a synthesis request', async ({ page }) => {
  let synthesisRequests = 0;
  await page.route('**/api/voice-clone', route => { synthesisRequests++; return route.abort(); });
  await page.goto('/');
  await page.getByRole('tab', { name: '声音', exact: true }).click();
  await page.getByLabel('自动播报引擎').selectOption('clone');
  await page.getByRole('switch', { name: '开启声音' }).click();
  await page.getByRole('button', { name: '连续报站', exact: true }).click();
  await page.getByRole('button', { name: '关闭声音', exact: true }).click();
  await page.getByRole('button', { name: '播放', exact: true }).click();
  await expect(page.getByRole('button', { name: '暂停', exact: true })).toBeVisible();
  await expect(page.getByRole('slider', { name: '播放进度' })).not.toHaveValue('0');
  expect(synthesisRequests).toBe(0);
});

test('a delayed audio start preserves the beginning of a prepared announcement', async ({ page }) => {
  await page.addInitScript(() => {
    const play = HTMLMediaElement.prototype.play;
    const currentTime = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'currentTime')!;
    const source = (media: HTMLMediaElement) => media instanceof HTMLAudioElement && media.src.startsWith('blob:');
    const trace = { requestedAt: 0, release: () => {}, seeks: [] as number[], audio: null as HTMLAudioElement | null };
    const loaded = new Promise<void>(resolve => { trace.release = resolve; });
    Object.assign(globalThis, { delayedPreviewAudio: trace });
    Object.defineProperty(HTMLMediaElement.prototype, 'currentTime', {
      ...currentTime,
      set(this: HTMLMediaElement, value: number) {
        if (source(this)) trace.seeks.push(value);
        currentTime.set!.call(this, value);
      },
    });
    HTMLMediaElement.prototype.play = function () {
      if (!source(this)) return play.call(this);
      trace.audio = this as HTMLAudioElement;
      trace.requestedAt ||= performance.now();
      return loaded.then(() => play.call(this));
    };
  });
  type Trace = { requestedAt: number; release: () => void; seeks: number[]; audio: HTMLAudioElement | null };
  await page.route('**/api/voice-clone/status', route => route.fulfill({ json: { configured: true, status: 'ready' } }));
  await page.route('**/api/voice-clone', route => route.fulfill({ contentType: 'audio/wav', body: tone(3) }));
  await page.goto('/');
  await installVoices(page, ['zh-CN']);
  await page.getByRole('tab', { name: '声音', exact: true }).click();
  await page.getByLabel('自动播报引擎').selectOption('clone');
  await page.getByRole('switch', { name: '开启声音' }).click();
  await page.getByRole('button', { name: '播放', exact: true }).click();
  await page.waitForFunction(() => {
    const { requestedAt } = (globalThis as typeof globalThis & { delayedPreviewAudio: Trace }).delayedPreviewAudio;
    return requestedAt > 0 && performance.now() - requestedAt > 450;
  });
  const position = page.getByRole('slider', { name: '播放进度' });
  await expect(position).toHaveValue('0', { timeout: 250 });
  await page.evaluate(() => (globalThis as typeof globalThis & { delayedPreviewAudio: Trace }).delayedPreviewAudio.release());
  await expect(position).not.toHaveValue('0');
  await page.waitForFunction(() => (globalThis as typeof globalThis & { delayedPreviewAudio: Trace }).delayedPreviewAudio.audio!.currentTime > .3);
  const seeks = await page.evaluate(() => (globalThis as typeof globalThis & { delayedPreviewAudio: Trace }).delayedPreviewAudio.seeks);
  expect(seeks.every(value => value < .05)).toBe(true);
});

test('a short clone speaks once per single-scene cycle', async ({ page }) => {
  await page.addInitScript(() => {
    const original = HTMLMediaElement.prototype.play;
    const observed: HTMLAudioElement[] = [];
    Object.assign(globalThis, { observedClonePlayback: observed });
    HTMLMediaElement.prototype.play = function () {
      if (this instanceof HTMLAudioElement && this.src.startsWith('blob:')) observed.push(this);
      return original.call(this);
    };
  });
  await page.route('**/api/voice-clone/status', route => route.fulfill({ json: { configured: true, status: 'ready' } }));
  await page.route('**/api/voice-clone', route => route.fulfill({ contentType: 'audio/wav', body: tone(.4) }));
  await page.goto('/');
  await installVoices(page, ['zh-CN']);
  await page.getByRole('tab', { name: '声音', exact: true }).click();
  await page.getByLabel('自动播报引擎').selectOption('clone');
  await page.getByRole('switch', { name: '开启声音' }).click();
  await page.getByRole('button', { name: '播放', exact: true }).click();
  const playback = () => page.evaluate(() => {
    const seen = (globalThis as typeof globalThis & { observedClonePlayback: HTMLAudioElement[] }).observedClonePlayback;
    return { starts: seen.length, loop: seen.at(-1)?.loop, ended: seen.at(-1)?.ended };
  });
  await expect.poll(playback).toEqual({ starts: 1, loop: false, ended: true });
  await page.getByRole('slider', { name: '播放进度' }).fill('19.9');
  await expect.poll(async () => (await playback()).starts).toBe(2);
});

test('standalone AI audio export works from sound tab, video export dialog, and timeline without changing engine', async ({ page }) => {
  const requests: Array<{ text: string; language: 'zh-CN' | 'en-US' }> = [];
  await page.route('**/api/voice-clone/status', route => route.fulfill({ json: { configured: true, status: 'ready' } }));
  await page.route('**/api/voice-clone', async route => {
    requests.push(route.request().postDataJSON());
    await route.fulfill({ contentType: 'audio/wav', body: tone(.5) });
  });

  await page.goto('/');
  await installVoices(page, ['zh-CN', 'en-US']);
  await page.getByRole('button', { name: '导出视频', exact: true }).click();
  await page.getByRole('dialog', { name: '导出视频' }).getByRole('button', { name: '仅导出 AI 音频' }).click();
  const dialog = page.getByRole('dialog', { name: '导出 AI 音频' });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('AI 音频导出语种').selectOption('zh-CN');
  const firstDownload = page.waitForEvent('download');
  await dialog.getByRole('button', { name: '导出 AI 音频 WAV' }).click();
  expect((await firstDownload).suggestedFilename()).toBe('世纪大道站-预备-AI音频-6号线.wav');
  await expect(dialog.getByRole('button', { name: '重新下载 WAV' })).toBeVisible();
  expect(requests.map(request => request.language)).toEqual(['zh-CN']);
  await dialog.getByRole('button', { name: '返回' }).click();

  await page.getByRole('tab', { name: '声音', exact: true }).click();
  await expect(page.getByLabel('自动播报引擎')).toHaveValue('system');
  await page.getByRole('button', { name: '单独导出 AI 音频…' }).click();
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: '返回' }).click();

  await page.getByRole('button', { name: '连续报站', exact: true }).click();
  await page.locator('#timeline-editor').getByRole('button', { name: '导出 AI 音频' }).click();
  await expect(dialog.getByLabel('AI 音频导出范围')).toHaveValue('timeline');
  await expect(dialog.getByLabel('AI 音频时间轴模式')).toHaveValue('compact');
  await dialog.getByRole('button', { name: '返回' }).click();
});

test('Line 22 video and WAV use the previewed filenames, including changes saved across dialogs', async ({ page }) => {
  await page.route('**/api/voice-clone/status', route => route.fulfill({ json: { configured: true, status: 'ready' } }));
  await page.route('**/api/voice-clone', route => route.fulfill({ contentType: 'audio/wav', body: tone(.5) }));
  await page.goto('/');
  await installVoices(page, ['en-US']);
  await page.getByLabel('运营线路', { exact: true }).selectOption('22');
  await page.getByLabel('车站名称', { exact: true }).fill('申江路');
  await page.getByRole('group', { name: '报站阶段' }).getByRole('button', { name: '到站', exact: true }).click();
  const open = page.getByRole('button', { name: '导出视频', exact: true });
  const panel = page.locator('.export-naming-panel');
  await open.click();
  await expect(panel.locator('summary')).toContainText('申江路站-到了-视频-22号线.mp4');
  await page.getByLabel('导出画面').selectOption('gangway');
  await page.getByLabel('导出时长模式').selectOption('custom');
  await page.getByLabel('自定义导出时长').fill('2');
  await page.getByLabel('导出帧率').fill('5');
  const mp4 = page.waitForEvent('download');
  await page.getByRole('button', { name: '生成 MP4', exact: true }).click();
  expect((await mp4).suggestedFilename()).toBe('申江路站-到了-视频-22号线.mp4');

  await open.click();
  await panel.locator('summary').click();
  await page.getByLabel('导出命名方案').selectOption('line-station-phase-type');
  await page.getByLabel('到站命名文字').fill('抵达');
  await expect(panel).toContainText('22号线-申江路站-抵达-视频.mp4');
  await page.getByRole('button', { name: '仅导出 AI 音频' }).click();
  await expect(panel.locator('summary')).toContainText('22号线-申江路站-抵达-AI音频.wav');
  await panel.locator('summary').click();
  await page.getByLabel('导出命名模板').fill('{stationUnit}_{phase}_{lang}_{type}');
  await expect(panel).toContainText('申江路站_抵达_英文_AI音频.wav');
  const audio = page.waitForEvent('download');
  await page.getByRole('button', { name: '导出 AI 音频 WAV', exact: true }).click();
  expect((await audio).suggestedFilename()).toBe('申江路站_抵达_英文_AI音频.wav');
  await page.reload();
  await open.click();
  await expect(panel.locator('summary')).toContainText('22号线-申江路站-抵达-视频.mp4');
  await page.getByRole('button', { name: '仅导出 AI 音频' }).click();
  await expect(panel.locator('summary')).toContainText('申江路站_抵达_英文_AI音频.wav');
});
