import { expect, test, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';

const rate = 24_000;
const frames = rate / 5;

function tone(frequency: number) {
  const wav = Buffer.alloc(44 + frames * 2);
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
  wav.writeUInt32LE(frames * 2, 40);
  for (let index = 0; index < frames; index++) {
    wav.writeInt16LE(Math.round(Math.sin(index * frequency * 2 * Math.PI / rate) * 8_000), 44 + index * 2);
  }
  return wav;
}

async function installVoices(page: Page, languages: string[]) {
  await page.evaluate(async ({ languages, data }) => {
    const { saveVoiceProfile, selectVoiceProfile } = await import('/src/voice-profiles.ts');
    const bytes = Uint8Array.from(atob(data), char => char.charCodeAt(0));
    for (const language of languages) {
      await saveVoiceProfile({
        id: language, name: language, note: '', language,
        file: new File([bytes], 'reference.wav', { type: 'audio/wav' }), updatedAt: Date.now(),
        transcript: language === 'zh-CN' ? '参考录音。' : 'Reference voice.',
      }, false);
      await selectVoiceProfile(language, language);
    }
  }, { languages, data: tone(210).toString('base64') });
}

async function openWorkbench(page: Page) {
  await page.getByRole('tab', { name: '声音', exact: true }).click();
  await page.getByRole('button', { name: '打开音频工作台', exact: true }).click();
  return page.getByRole('dialog', { name: '音频素材与播报队列' });
}

function readFrequency(pcm: Buffer, block: number) {
  let crossings = 0;
  const start = (block * frames + 1_200) * 2;
  for (let at = start + 2; at < start + 2_400 * 2; at += 2) {
    if (pcm.readInt16LE(at - 2) <= 0 && pcm.readInt16LE(at) > 0) crossings++;
  }
  return crossings * rate / 2_400;
}

test('a JSON-only station card cannot audition a missing sample until a matching voice is available', async ({ page }) => {
  const requests: string[] = [];
  await page.route('**/api/voice-clone/status', r => r.fulfill({json:{configured:true,status:'ready'}}));
  await page.route('**/api/voice-clone', r => {
    requests.push(r.request().postDataJSON().text);
    return r.fulfill({contentType:'audio/wav',body:tone(720)});
  });
  await page.goto('/');
  const state = await page.evaluate(async () => {
    const { DEFAULT_STATE } = await import('/src/data.ts');
    return {...DEFAULT_STATE, transferMode:'off', pronunciations:[{
      line:'6', station:'世纪大道', readings:{'en-US':{text:'Sen tree Avenue',clipId:crypto.randomUUID()}},
    }]};
  });
  page.once('dialog', d => d.accept());
  await page.locator('input[type=file][accept*=".pisp"]').setInputFiles({
    name:'only-text.json', mimeType:'application/json', buffer:Buffer.from(JSON.stringify(state)),
  });
  const dialog = await openWorkbench(page);
  await dialog.getByLabel('批量导入音频文件').setInputFiles({name:'next.wav',mimeType:'audio/wav',buffer:tone(300)});
  await dialog.getByRole('button',{name:'加入队列 next.wav'}).click();
  await dialog.getByLabel('第 1 项备注').fill('Next station');
  await dialog.getByLabel('用 AI 补读',{exact:true}).check();
  await dialog.locator('summary').filter({hasText:'分段试听与重做'}).click();
  const plan = dialog.getByRole('list',{name:'实际播报顺序'});
  const ai = plan.locator('li').filter({has:page.getByText('Sen tree Avenue',{exact:true})});
  await expect(ai).toContainText('本机缺少发音卡录音');
  await expect(ai.getByRole('button',{name:/试听/})).toHaveCount(0);
  // Keep the ordinary station-prefix recording available in a partial mix.
  await expect(plan.getByRole('button',{name:'试听实录片段 Next station'})).toBeVisible();
  expect(requests).toEqual([]);
  await installVoices(page,['en-US']);
  await expect(ai).toContainText('用所选音色生成');
  await ai.getByRole('button',{name:'试听AI片段 Sen tree Avenue'}).click();
  await expect(dialog.getByLabel('音频试听 Sen tree Avenue')).toBeVisible();
  expect(requests).toEqual(['Sen tree Avenue']);
});

test('individual A/B auditions generate only one phrase and the adopted take is used by WAV, project and MP4', async ({page},testInfo) => {
  const requests:string[]=[];
  const notes=['下一站','终点站','开右边门'];
  await page.route('**/api/voice-clone/status',route=>route.fulfill({json:{configured:true,status:'ready'}}));
  await page.route('**/api/voice-clone',route=>{
    const {text}=route.request().postDataJSON();
    requests.push(text);
    return route.fulfill({contentType:'audio/wav',body:tone(text==='世纪大道' ? requests.filter(s=>s===text).length===1 ? 700 : 1200 : 900)});
  });
  await page.goto('/'); await installVoices(page,['zh-CN']);
  const dialog=await openWorkbench(page);
  await dialog.getByLabel('批量导入音频文件').setInputFiles({name:'prefix.wav',mimeType:'audio/wav',buffer:tone(300)});
  for (const [i,note] of notes.entries()) {
    await dialog.getByRole('button',{name:'加入队列 prefix.wav'}).click();
    await dialog.getByLabel(`第 ${i+1} 项备注`).fill(note);
  }
  await dialog.getByLabel('用 AI 补读',{exact:true}).check();
  await dialog.locator('summary').filter({hasText:'分段试听与重做'}).click();
  const plan=dialog.getByRole('list',{name:'实际播报顺序'});
  await expect(plan.locator('li strong')).toHaveText(['下一站','世纪大道','终点站','开右边门','可换乘2号线，4号线，9号线。']);
  await expect(plan.locator('li').filter({hasText:'当前场景不是终点'})).toContainText('跳过');
  const current=plan.getByRole('button',{name:'试听AI片段 世纪大道',exact:true});
  await current.click(); await expect(dialog.getByLabel('音频试听 世纪大道')).toBeVisible();
  expect(requests).toEqual(['世纪大道']);
  await plan.getByRole('button',{name:'重做 AI 片段 世纪大道'}).click();
  await expect(plan.getByRole('button',{name:'采用新版'})).toBeVisible();
  await current.click(); await plan.getByRole('button',{name:'听新版'}).click();
  await plan.getByRole('button',{name:'采用新版'}).click();
  await expect(plan).toContainText('已采用队列片段');
  expect(requests).toEqual(['世纪大道','世纪大道']);
  const pending=page.waitForEvent('download');
  await dialog.getByRole('button',{name:'下载队列 WAV'}).click();
  const wave=await readFile(await(await pending).path());
  expect(Math.abs(readFrequency(wave.subarray(44),1)-1200)).toBeLessThanOrEqual(10);
  await dialog.getByRole('button',{name:'合成并应用到动画'}).click();
  await expect(dialog.getByText('队列已应用到动画',{exact:true})).toBeVisible();
  await page.keyboard.press('Escape');
  const pack=page.waitForEvent('download');await page.getByRole('button',{name:'保存完整项目',exact:true}).click();
  const saved=await readFile(await(await pack).path());
  const manifest=JSON.parse(saved.toString('utf8',8,8+saved.readUInt32LE(4)));
  expect(manifest.library.assets.some((a:{id:string})=>a.id===manifest.library.queue[0].aiTakes[0].assetId)).toBe(true);
  await page.getByRole('button',{name:'放大连接处屏幕'}).click();await page.getByRole('button',{name:'导出此屏幕'}).click();
  await page.getByLabel('导出时长模式').selectOption('custom');await page.getByLabel('自定义导出时长').fill('3');
  const movie=page.waitForEvent('download');await page.getByRole('button',{name:'生成 MP4'}).click();
  const path=testInfo.outputPath('adopted.mp4');await(await movie).saveAs(path);
  const pcm=execFileSync(process.env.FFMPEG_PATH || 'ffmpeg',['-v','error','-i',path,'-map','0:a:0','-ac','1','-ar',String(rate),'-f','s16le','-']);
  expect(Math.abs(readFrequency(pcm,1)-1200)).toBeLessThanOrEqual(20);
  expect(requests).toEqual(['世纪大道','世纪大道','可换乘2号线，4号线，9号线。']);
});

test('planned wait counts a replaced recording once even when it anchors two AI phrases', async ({ page }) => {
  await page.route('**/api/voice-clone/status', route => route.fulfill({ json: { configured: true, status: 'ready' } }));
  await page.route('**/api/voice-clone', route => route.fulfill({ contentType: 'audio/wav', body: tone(500) }));
  await page.goto('/');
  await installVoices(page, ['zh-CN']);
  const dialog = await openWorkbench(page);
  await dialog.getByLabel('批量导入音频文件').setInputFiles({ name: '左侧.wav', mimeType: 'audio/wav', buffer: tone(300) });
  await dialog.getByRole('button', { name: '加入队列 左侧.wav' }).click();
  await dialog.getByLabel('第 1 项备注').fill('开左边门');
  await dialog.getByLabel('第 1 项等待秒数').fill('3');
  await dialog.getByLabel('用 AI 补读', { exact: true }).check();
  const summary = dialog.locator('.aw-queue-summary');
  await expect(summary).toContainText('计划等待 3.0 秒');
  await expect(summary).toContainText('AI 补读 2 段');
  const download = page.waitForEvent('download');
  await dialog.getByRole('button', { name: '下载队列 WAV' }).click();
  const wav = await readFile(await (await download).path());
  const bytesPerSecond = wav.readUInt32LE(28);
  expect(wav.subarray(44, 44 + 3 * bytesPerSecond).every(byte => byte === 0)).toBe(true);
  expect(wav.subarray(44 + 3 * bytesPerSecond, 44 + 3.1 * bytesPerSecond).some(byte => byte !== 0)).toBe(true);
});

test('mixed queue reads only bilingual gaps in recording order and exports the same audio', async ({ page }, testInfo) => {
  const recordings = [
    ['01.wav', '本次列车终点站', 300], ['02.wav', '下一站', 400], ['03.wav', 'This train terminates at', 500],
    ['04.wav', 'Next station', 600], ['05.wav', 'Doors will open on the right', 700],
  ] as const;
  const segments = new Map([
    ['港城路', 800], ['世纪大道', 900], ['开右边门。', 1000], ['可换乘2号线，4号线，9号线。', 1250],
    ['Gangcheng Road', 1100], ['Century Avenue', 1200], ['You can transfer to Line 2, Line 4 and Line 9.', 1350],
  ]);
  const requests: string[] = [];
  await page.route('**/api/voice-clone/status', route => route.fulfill({ json: { configured: true, status: 'ready' } }));
  await page.route('**/api/voice-clone', route => {
    const { text } = route.request().postDataJSON();
    requests.push(text);
    expect(segments.has(text)).toBe(true);
    return route.fulfill({ contentType: 'audio/wav', body: tone(segments.get(text)!) });
  });
  await page.goto('/');
  await installVoices(page, ['zh-CN', 'en-US']);
  const dialog = await openWorkbench(page);
  await dialog.getByLabel('批量导入音频文件').setInputFiles(recordings.map(([name, , frequency]) => ({
    name, mimeType: 'audio/wav', buffer: tone(frequency),
  })));
  await expect(dialog.getByTestId('audio-asset-row')).toHaveCount(5);
  for (const [index, [name, role]] of recordings.entries()) {
    await dialog.getByRole('button', { name: '加入队列 ' + name, exact: true }).click();
    await dialog.getByRole('textbox', { name: `第 ${index + 1} 项备注` }).fill(role);
  }
  const toggle = dialog.getByLabel('用 AI 补读', { exact: true });
  await expect(toggle).not.toBeChecked();
  await toggle.check();
  const queueWav = page.waitForEvent('download');
  await dialog.getByRole('button', { name: '下载队列 WAV', exact: true }).click();
  const wav = await readFile(await (await queueWav).path());
  expect(requests).toEqual([...segments.keys()]);
  const frequencies = [300, 800, 400, 900, 1000, 1250, 500, 1100, 600, 1200, 700, 1350];
  frequencies.forEach((frequency, index) => expect(Math.abs(readFrequency(wav.subarray(44), index) - frequency)).toBeLessThanOrEqual(10));

  await dialog.getByRole('button', { name: '合成并应用到动画', exact: true }).click();
  await expect(dialog.getByText('队列已应用到动画', { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: '试听混合播报', exact: true }).click();
  await expect(page.getByRole('button', { name: '暂停试听', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '暂停试听', exact: true }).click();

  await page.getByRole('button', { name: '放大连接处屏幕' }).click();
  await page.getByRole('button', { name: '导出此屏幕' }).click();
  await page.getByLabel('导出时长模式').selectOption('custom');
  await page.getByLabel('自定义导出时长').fill('3');
  const video = page.waitForEvent('download');
  await page.getByRole('button', { name: '生成 MP4' }).click();
  const videoPath = testInfo.outputPath('mixed-queue.mp4');
  await (await video).saveAs(videoPath);
  const pcm = execFileSync(process.env.FFMPEG_PATH || 'ffmpeg', [
    '-nostdin', '-v', 'error', '-i', videoPath, '-map', '0:a:0', '-ac', '1', '-ar', String(rate), '-f', 's16le', '-',
  ]);
  frequencies.forEach((frequency, index) => expect(Math.abs(readFrequency(pcm, index) - frequency)).toBeLessThanOrEqual(20));
  let tailPeak = 0;
  for (let at = Math.round(2.7 * rate) * 2; at + 1 < pcm.length; at += 2) {
    tailPeak = Math.max(tailPeak, Math.abs(pcm.readInt16LE(at)));
  }
  expect(tailPeak).toBeLessThan(200);
  expect(requests).toHaveLength(7);

  const pack = page.waitForEvent('download');
  await page.getByRole('button', { name: '保存完整项目', exact: true }).click();
  const saved = await readFile(await (await pack).path());
  expect(saved.toString('ascii', 0, 4)).toBe('PISP');
  const manifest = JSON.parse(saved.toString('utf8', 8, 8 + saved.readUInt32LE(4))) as {
    library: { aiSupplement: { next?: boolean }; queue: { note?: string }[] };
  };
  expect(manifest.library.aiSupplement).toEqual({ next: true });
  expect(manifest.library.queue.map(item => item.note)).toEqual(recordings.map(([, role]) => role));
});

test('missing speech leaves the recording playable and a timeline fills each actual scene once', async ({ page }, testInfo) => {
  const requests: string[] = [];
  await page.route('**/api/voice-clone/status', route => route.fulfill({ json: { configured: true, status: 'ready' } }));
  await page.route('**/api/voice-clone', route => {
    const { text } = route.request().postDataJSON();
    requests.push(text);
    return route.fulfill({ contentType: 'audio/wav', body: tone(990) });
  });
  await page.goto('/');
  await installVoices(page, ['zh-CN']);
  const dialog = await openWorkbench(page);
  const recording = [{ name: 'prefix.wav', mimeType: 'audio/wav', buffer: tone(340) }];
  await dialog.getByLabel('批量导入音频文件').setInputFiles(recording);
  await dialog.getByRole('button', { name: '加入队列 prefix.wav', exact: true }).click();
  await dialog.getByRole('textbox', { name: '第 1 项备注' }).fill('下一站');
  await dialog.getByRole('button', { name: '加入队列 prefix.wav', exact: true }).click();
  await dialog.getByRole('textbox', { name: '第 2 项备注' }).fill('Next stop');
  await dialog.getByLabel('用 AI 补读', { exact: true }).check();
  await dialog.getByRole('tab', { name: '到站播报队列', exact: true }).click();
  await expect(dialog.getByLabel('用 AI 补读', { exact: true })).not.toBeChecked();
  await dialog.getByRole('button', { name: '加入队列 prefix.wav', exact: true }).click();
  await dialog.getByRole('textbox', { name: '第 1 项备注' }).fill('已到达');
  await dialog.getByLabel('用 AI 补读', { exact: true }).check();
  await dialog.getByRole('button', { name: '合成并应用到动画', exact: true }).click();
  await expect(dialog.getByText('队列已应用到动画', { exact: true })).toBeVisible();
  await expect(dialog.getByText(/英文站名「Century Avenue」/).first()).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('mixed-queue-workbench.png') });
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('queue-audio-status')).toContainText('英文站名');
  await page.getByRole('button', { name: '连续报站', exact: true }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: '下载混合播报 WAV', exact: true }).click();
  const audio = await readFile(await (await download).path());
  expect(audio.readUInt16LE(22)).toBe(2);
  // The prepared playhead and the downloaded WAV share the third scene's actual start.
  await page.getByRole('button', { name: /预览第 3 段/ }).click();
  const thirdScene = Number(await page.getByRole('slider', { name: '播放进度' }).inputValue());
  const stereoAt = (seconds: number) => audio.readInt16LE(44 + Math.round(seconds * rate) * 4);
  expect(Math.abs(stereoAt(.0125))).toBeGreaterThan(2000);
  const samples = Array.from({ length: 1200 }, (_, sample) => stereoAt(thirdScene + .025 + sample / rate));
  expect(Math.max(...samples.map(Math.abs))).toBeGreaterThan(2000);
  expect(requests).toEqual(['世纪大道', '开右边门。', '可换乘2号线，4号线，9号线。', '源深体育中心']);
});

test('retries AI gaps on the next playback after the local service recovers', async ({ page }) => {
  let available = false;
  const requests: string[] = [];
  await page.route('**/api/voice-clone/status', route => route.fulfill({
    json: { configured: available, status: available ? 'ready' : 'unavailable', message: available ? '' : '本地服务暂不可用' },
  }));
  await page.route('**/api/voice-clone', route => {
    requests.push(route.request().postDataJSON().text);
    return route.fulfill({ contentType: 'audio/wav', body: tone(940) });
  });
  await page.goto('/');
  await installVoices(page, ['zh-CN']);
  const dialog = await openWorkbench(page);
  await dialog.getByLabel('批量导入音频文件').setInputFiles({ name: 'retry.wav', mimeType: 'audio/wav', buffer: tone(350) });
  await dialog.getByRole('button', { name: '加入队列 retry.wav', exact: true }).click();
  await dialog.getByRole('textbox', { name: '第 1 项备注' }).fill('下一站');
  await dialog.getByLabel('用 AI 补读', { exact: true }).check();
  await dialog.getByRole('button', { name: '合成并应用到动画', exact: true }).click();
  await expect(dialog.getByText('队列已应用到动画', { exact: true })).toBeVisible();
  expect(requests).toHaveLength(0);
  await page.keyboard.press('Escape');

  const queueStatus = page.getByTestId('queue-audio-status');
  await expect(queueStatus).toContainText('本地服务暂不可用');
  available = true;
  await page.getByRole('button', { name: '试听混合播报', exact: true }).click();
  await expect(page.getByRole('button', { name: '暂停试听', exact: true })).toBeVisible();
  await expect(queueStatus).toContainText('混合队列已就绪');
  expect(requests).toEqual(['世纪大道', '开右边门。', '可换乘2号线，4号线，9号线。']);
});

test('recognized transfer and terminal recordings play only in the matching scene in both languages', async ({ page }) => {
  const notes = ['下一站', '终点站', '可换乘', '开右边门', 'Next station', 'Terminal station', 'You can transfer', 'Doors open on the right'];
  const clips = notes.map((_, i) => 300 + i * 100);
  const requests: string[] = [];
  await page.route('**/api/voice-clone/status', route => route.fulfill({ json: { configured: true, status: 'ready' } }));
  await page.route('**/api/voice-clone', route => {
    const { text } = route.request().postDataJSON();
    requests.push(text);
    return route.fulfill({ contentType: 'audio/wav', body: tone(1500) });
  });
  await page.goto('/');
  await installVoices(page, ['zh-CN', 'en-US']);
  let dialog = await openWorkbench(page);
  for (const [i, note] of notes.entries()) {
    const name = `clip${i}.wav`;
    await dialog.getByLabel('批量导入音频文件').setInputFiles({ name, mimeType: 'audio/wav', buffer: tone(clips[i]) });
    await dialog.getByRole('button', { name: '加入队列 ' + name, exact: true }).click();
    await dialog.getByLabel(`第 ${i + 1} 项备注`).fill(note);
  }
  await dialog.getByLabel('用 AI 补读', { exact: true }).check();
  for (const i of [1, 5]) await expect(dialog.getByLabel(`第 ${i + 1} 项片段用途`).locator('option:checked')).toContainText('终点站提示');
  for (const i of [2, 6]) await expect(dialog.getByLabel(`第 ${i + 1} 项片段用途`).locator('option:checked')).toContainText('换乘前缀');
  const downloadBlocks = async () => {
    const pending = page.waitForEvent('download');
    await dialog.getByRole('button', { name: '下载队列 WAV' }).click();
    const wave = await readFile(await (await pending).path());
    const pcm = wave.subarray(44);
    return Array.from({ length: pcm.length / (2 * frames) }, (_, block) => Math.round(readFrequency(pcm, block) / 100) * 100);
  };
  // At Century Avenue the isolated terminal recordings (400/800 Hz) are silent.
  expect(await downloadBlocks()).toEqual([300, 1500, 500, 1500, 600, 700, 1500, 900, 1500, 1000]);
  expect(requests).toEqual(['世纪大道', '2号线，4号线，9号线', 'Century Avenue', 'to Line 2, Line 4 and Line 9']);

  // Force the non-interchange stop to be this train's terminus. Both marker clips must
  // precede the name, and neither the transfer recordings nor stale lines may be heard.
  await page.keyboard.press('Escape');
  await page.getByRole('tab', { name: '线路车型' }).click();
  await page.getByLabel('车站名称', { exact: true }).fill('源深体育中心');
  await page.getByLabel('终点到站模式').selectOption('on');
  dialog = await openWorkbench(page);
  requests.length = 0;
  expect(await downloadBlocks()).toEqual([300, 400, 1500, 600, 700, 800, 1500, 1000]);
  expect(requests).toEqual(['源深体育中心', 'Yuanshen Sports Center']);
});
