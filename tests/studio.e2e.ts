/** 覆盖工作台编辑、预览、全目录渲染、移动端布局和 MP4 导出。 */
import { test, expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';

function wav(seconds: number) {
  const samples = Math.round(48000 * seconds);
  const audio = Buffer.alloc(44 + samples * 2);
  audio.write('RIFF',0);audio.writeUInt32LE(audio.length-8,4);audio.write('WAVEfmt ',8);audio.writeUInt32LE(16,16);audio.writeUInt16LE(1,20);audio.writeUInt16LE(1,22);audio.writeUInt32LE(48000,24);audio.writeUInt32LE(96000,28);audio.writeUInt16LE(2,32);audio.writeUInt16LE(16,34);audio.write('data',36);audio.writeUInt32LE(audio.length-44,40);
  for(let i=0;i<samples;i++) audio.writeInt16LE(Math.round(Math.sin(2*Math.PI*440*i/48000)*3500),44+i*2);
  return audio;
}

test('editor, synchronized screens, custom text and focused preview', async ({page}, testInfo) => {
  const errors: string[] = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto('/');
  await expect(page.getByRole('heading',{name:'让下一站，动起来。'})).toBeVisible();
  await expect(page.locator('canvas')).toHaveCount(4);
  const before = await page.locator('canvas').nth(1).evaluate((c:HTMLCanvasElement) => c.toDataURL());
  await page.getByRole('button',{name:'播放',exact:true}).click();
  await expect.poll(() => page.getByRole('slider',{name:'播放进度'}).inputValue()).not.toBe('0');
  await page.getByRole('button',{name:'暂停',exact:true}).click();
  const after = await page.locator('canvas').nth(1).evaluate((c:HTMLCanvasElement) => c.toDataURL());
  expect(after).not.toBe(before);
  await page.getByLabel('车站名称',{exact:true}).fill('民生路');
  await expect(page.getByLabel('英文站名',{exact:true})).toHaveValue('Minsheng Road');
  await page.getByLabel('行车方向',{exact:true}).fill('东方体育中心');
  await expect(page.getByLabel('本次终点站',{exact:true})).toHaveValue('东方体育中心');
  await page.getByRole('button',{name:'06C04',exact:false}).click();
  await expect(page.locator('.hardware-tag').first()).toContainText('LCD');
  await page.getByRole('button',{name:'放大连接处屏幕'}).click();
  await expect(page.getByRole('dialog',{name:'单屏放大'})).toBeVisible();
  await page.getByRole('button',{name:'关闭放大'}).click();
  await page.getByRole('button',{name:'06C02',exact:false}).click();
  await page.getByLabel('车站名称',{exact:true}).fill('世纪大道');
  await page.getByLabel('行车方向',{exact:true}).fill('港城路');
  await page.evaluate(() => window.scrollTo(0,0));
  await page.getByRole('heading',{name:'让下一站，动起来。'}).click();
  await page.screenshot({path:testInfo.outputPath('studio-desktop.png'),fullPage:true});
  await page.getByLabel('运营线路',{exact:true}).selectOption('14');
  await expect(page.getByLabel('车站名称',{exact:true})).not.toHaveValue('世纪大道');
  await page.getByRole('tab',{name:'动画',exact:true}).click();
  await page.getByLabel('开门箭头位置',{exact:true}).selectOption('both');
  await page.getByRole('tab',{name:'声音',exact:true}).click();
  await expect(page.getByRole('button',{name:'试听系统语音'})).toBeVisible();
  expect(errors).toEqual([]);
});

test('all screens export a real silent MP4', async ({page}, testInfo) => {
  await page.goto('/');
  await page.getByRole('tab',{name:'动画',exact:true}).click();
  await page.getByLabel('动画时长',{exact:true}).fill('3');
  await page.getByRole('button',{name:'导出视频',exact:true}).click();
  await page.getByLabel('导出时长模式').selectOption('custom');
  const download = page.waitForEvent('download');
  await page.getByRole('button',{name:'生成 MP4',exact:true}).click();
  const file = await download;
  await file.saveAs(testInfo.outputPath('pis-demo-silent.mp4'));
  await expect(page.getByRole('dialog',{name:'导出视频'})).not.toBeVisible();
});

test('single-screen MP4 plays audio during the initial blank second and projects save', async ({page}, testInfo) => {
  await page.goto('/');
  await page.locator('input[type=file][accept="audio/*"]').setInputFiles({name:'test-tone.wav',mimeType:'audio/wav',buffer:wav(4)});
  await page.getByRole('tab',{name:'动画',exact:true}).click();
  await page.getByLabel('滚动开始位置').selectOption('blank');
  await page.getByLabel('动画时长',{exact:true}).fill('3');
  await page.getByRole('button',{name:'放大连接处屏幕'}).click();
  await page.getByRole('button',{name:'导出此屏幕',exact:true}).click();
  await page.getByLabel('导出时长模式').selectOption('custom');
  const download = page.waitForEvent('download');
  await page.getByRole('button',{name:'生成 MP4',exact:true}).click();
  const audioPath = testInfo.outputPath('pis-demo-audio.mp4');
  await (await download).saveAs(audioPath);
  const samples = execFileSync(process.env.FFMPEG_PATH || 'ffmpeg', ['-nostdin', '-v', 'error', '-i', audioPath,
    '-map', '0:a:0', '-af', 'aresample=async=1:first_pts=0', '-t', '0.5', '-ac', '1', '-ar', '8000', '-f', 's16le', '-'], {windowsHide:true});
  let peak = 0;
  for (let i = 0; i + 1 < samples.length; i += 2) peak = Math.max(peak, Math.abs(samples.readInt16LE(i)));
  expect(peak).toBeGreaterThan(500);
  const project = page.waitForEvent('download'); await page.getByRole('button',{name:'保存项目',exact:true}).click();
  expect((await project).suggestedFilename()).toContain('.json');
});

test('narrow viewport has no horizontal overflow and controls remain usable', async ({page}, testInfo) => {
  await page.setViewportSize({width:390,height:844});
  await page.goto('/');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await expect(page.getByRole('button',{name:'导入项目',exact:true})).toBeVisible();
  await page.getByRole('button',{name:'放大电视屏幕'}).click();
  await expect(page.getByRole('dialog',{name:'单屏放大'})).toBeVisible();
  await page.getByRole('button',{name:'关闭放大'}).click();
  await page.screenshot({path:testInfo.outputPath('studio-mobile.png'),fullPage:true});
});

test('every catalog model renders all five screen scopes', async ({page}) => {
  await page.goto('/');
  const total = await page.evaluate(async () => {
    const {PRESETS,DEFAULT_STATE,selectPreset} = await import('/src/data.ts');
    const {renderScreen} = await import('/src/renderer.ts');
    const canvas = document.createElement('canvas');
    for (const preset of PRESETS) {
      const state = selectPreset(DEFAULT_STATE,preset.id);
      for (const scope of ['all','overdoor','gangway','tv','backToBack']) renderScreen(canvas,state,4,scope);
    }
    return PRESETS.length;
  });
  expect(total).toBe(57);
});

test('ring directions preserve terminal and short audio keeps looping with the timeline', async ({page}) => {
  await page.addInitScript(() => {
    const NativeAudio = window.Audio;
    window.Audio = function (url?: string) { const audio = new NativeAudio(url); (window as unknown as { testAudio:HTMLAudioElement }).testAudio = audio; return audio; } as typeof Audio;
  });
  await page.goto('/');
  await page.getByLabel('运营线路',{exact:true}).selectOption('4');
  await expect(page.getByLabel('行车方向',{exact:true})).toHaveValue('外圈');
  await page.getByLabel('行车方向',{exact:true}).fill('内圈');
  await expect(page.getByLabel('本次终点站',{exact:true})).toHaveValue('宜山路');
  await page.locator('input[type=file][accept="audio/*"]').setInputFiles({name:'short-tone.wav',mimeType:'audio/wav',buffer:wav(1)});
  await page.getByRole('tab',{name:'动画',exact:true}).click();
  await page.getByLabel('动画时长',{exact:true}).fill('3');
  await page.getByRole('button',{name:'播放',exact:true}).click();
  await expect.poll(() => page.evaluate(() => { const audio=(window as unknown as {testAudio:HTMLAudioElement}).testAudio; return audio.loop && !audio.paused && audio.currentTime > .1; })).toBe(true);
  await page.waitForTimeout(3500);
  const audio = await page.evaluate(() => { const a=(window as unknown as {testAudio:HTMLAudioElement}).testAudio; return {loop:a.loop,paused:a.paused,time:a.currentTime}; });
  const visualTime = +(await page.getByRole('slider',{name:'播放进度'}).inputValue());
  expect(audio.paused).toBe(false); expect(audio.loop).toBe(true);
  expect(Math.abs(audio.time - visualTime % 1)).toBeLessThan(.2);
  await page.getByRole('button',{name:'暂停',exact:true}).click();
  expect(await page.evaluate(() => (window as unknown as {testAudio:HTMLAudioElement}).testAudio.paused)).toBe(true);
});
