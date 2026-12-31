/** 在模拟 GitHub Pages 的仓库子目录验证静态构建和浏览器导出。 */
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import express from 'express';

const repository = fileURLToPath(new URL('../', import.meta.url));
const vite = fileURLToPath(new URL('../node_modules/vite/bin/vite.js', import.meta.url));
const mount = '/pis-pages-test';

test.use({ actionTimeout:15_000 });

function silentWav() {
  const sampleRate = 8000;
  const dataBytes = sampleRate / 5;
  const bytes = Buffer.alloc(44 + dataBytes);
  bytes.write('RIFF', 0);
  bytes.writeUInt32LE(bytes.length - 8, 4);
  bytes.write('WAVEfmt ', 8);
  bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(1, 20);
  bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(sampleRate, 24);
  bytes.writeUInt32LE(sampleRate * 2, 28);
  bytes.writeUInt16LE(2, 32);
  bytes.writeUInt16LE(16, 34);
  bytes.write('data', 36);
  bytes.writeUInt32LE(dataBytes, 40);
  return bytes;
}

test('GitHub Pages 子目录可显示及保存场景，并导出实际可播放的 WebM', async ({ page }, testInfo) => {
  const output = testInfo.outputPath('pages-dist');
  execFileSync(process.execPath, [vite, 'build', '--mode', 'pages', '--outDir', output, '--logLevel', 'error'], { cwd:repository, windowsHide:true });

  const app = express();
  app.use(mount, express.static(output));
  const server = app.listen(0, '127.0.0.1');

  try {
    await once(server, 'listening');
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('静态测试服务器没有 TCP 地址。');
    const origin = `http://127.0.0.1:${address.port}`;
    const backendRequests: string[] = [];
    const failedAssets: string[] = [];
    const errors: string[] = [];
    page.on('request', request => {
      if (new URL(request.url()).pathname.includes('/api/')) backendRequests.push(request.url());
    });
    page.on('response', response => {
      if (response.status() >= 400 && !new URL(response.url()).pathname.endsWith('/favicon.ico'))
        failedAssets.push(`${response.status()} ${response.url()}`);
    });
    page.on('pageerror', error => errors.push(error.message));

    const [videoResponse] = await Promise.all([
      page.waitForResponse(response => response.url().endsWith('/media/pis-placeholder.mp4')),
      page.goto(`${origin}${mount}/`),
    ]);
    await expect(page.locator('canvas')).toHaveCount(4);
    expect(videoResponse.url()).toBe(`${origin}${mount}/media/pis-placeholder.mp4`);
    expect(videoResponse.ok()).toBe(true);

    await page.getByRole('button', {name:'播放', exact:true}).click();
    await expect(page.getByRole('slider', {name:'播放进度'})).not.toHaveValue('0');
    await page.getByRole('button', {name:'暂停', exact:true}).click();
    const station = page.getByLabel('车站名称', {exact:true});
    await station.fill('网页测试站');
    await page.reload();
    await expect(station).toHaveValue('网页测试站');

    await page.getByRole('tab', {name:'声音', exact:true}).click();
    await expect(page.getByLabel('自动播报引擎').getByRole('option', { name: /Qwen3-TTS/ })).toBeDisabled();
    const help = page.getByRole('region', { name:'AI 克隆语音使用说明' });
    await expect(help).toContainText('网页版无法运行 Qwen3-TTS');
    await expect(help.getByRole('link', { name:'项目仓库' })).toHaveAttribute('href', 'https://github.com/mengranjun/MetroPIS');
    await help.locator('summary').click();
    await expect(help.getByText('启动PIS.cmd', {exact:true})).toBeVisible();
    await expect(help.getByRole('link', { name:'模型安装指南' })).toHaveAttribute('href', /docs\/qwen-voice\.md/);
    await expect(help).toContainText('http://127.0.0.1:5173');
    await expect(page.getByRole('button', {name:'刷新 AI 语音服务状态'})).toHaveCount(0);
    await page.getByRole('button', {name:'单独导出 AI 音频…'}).click();
    const dialogAI = page.getByRole('dialog', {name:'导出 AI 音频'});
    await expect(dialogAI.getByRole('region', {name:'AI 克隆语音使用说明'})).toBeVisible();
    await dialogAI.getByRole('button', {name:'关闭导出 AI 音频'}).click();
    await page.getByText('站名发音卡', { exact: true }).click();
    await expect(page.getByRole('button', { name: '生成并导出英文朗读名' })).toBeDisabled();
    await page.getByRole('button', {name:'打开音频工作台'}).click();
    const workbench = page.getByRole('dialog', {name:'音频素材与播报队列'});
    await expect(workbench.getByText('已保存到此浏览器', {exact:true})).toBeVisible();
    await workbench.getByLabel('批量导入音频文件').setInputFiles({name:'静态站音频.wav',mimeType:'audio/wav',buffer:silentWav()});
    await workbench.getByRole('button', {name:'加入队列 静态站音频.wav', exact:true}).click();
    const mismatch = workbench.getByLabel('第 1 项站点不匹配时', {exact:true});
    await expect(mismatch.getByRole('option', {name:'系统语音替代实录（本地版）'})).toBeDisabled();
    await expect(mismatch).toHaveValue('skip');
    await workbench.getByRole('button', {name:'关闭音频工作台'}).click();

    await page.getByRole('button', {name:'放大连接处屏幕'}).click();
    await page.getByRole('button', {name:'导出此屏幕'}).click();
    const dialog = page.getByRole('dialog', {name:'导出视频'});
    await dialog.getByLabel('导出时长模式').selectOption('custom');
    await dialog.getByLabel('自定义导出时长').fill('3');
    await dialog.getByLabel('导出帧率', {exact:true}).fill('24');
    const downloadEvent = page.waitForEvent('download');
    await dialog.getByRole('button', {name:'生成 WebM', exact:true}).click();
    const download = await downloadEvent;
    expect(download.suggestedFilename()).toBe('网页测试站-预备-视频-6号线.webm');
    const bytes = await readFile(await download.path());
    expect(bytes.subarray(0, 4).toString('hex')).toBe('1a45dfa3');
    const size = await page.evaluate(async encoded => {
      const data = Uint8Array.from(atob(encoded), value => value.charCodeAt(0));
      const url = URL.createObjectURL(new Blob([data], {type:'video/webm'}));
      const video = document.createElement('video');
      try {
        await new Promise<void>((resolve, reject) => {
          video.addEventListener('loadeddata', () => resolve(), {once:true});
          video.addEventListener('error', () => reject(new Error('Chrome 无法解码导出的 WebM。')), {once:true});
          video.src = url;
        });
        return [video.videoWidth, video.videoHeight];
      } finally {
        URL.revokeObjectURL(url);
      }
    }, bytes.toString('base64'));
    expect(size[0]).toBeGreaterThan(0);
    expect(size[1]).toBeGreaterThan(0);

    await expect(dialog).toBeHidden();
    // A static screen makes the explicit minimum duration the timing constraint for this export.
    await page.evaluate(() => {
      const state = JSON.parse(localStorage.getItem('sh-pis-studio-v1')!);
      localStorage.setItem('sh-pis-studio-v1', JSON.stringify({ ...state, presetId: '06C01', backToBackEnabled: false }));
    });
    await page.reload();
    await page.getByRole('button', { name: '连续报站', exact: true }).click();
    const editor = page.getByRole('region', { name: '连续报站分镜' });
    for (let index = 1; index <= 4; index++) {
      await editor.getByRole('button', { name: new RegExp(`^预览第 ${index} 段`) }).click();
      const duration = editor.getByRole('spinbutton', { name: '片段时长（秒）' });
      await duration.fill('0.5');
      await duration.press('Tab');
    }
    await page.getByRole('button', { name: '导出视频', exact: true }).click();
    await expect(dialog.getByText('按分镜时长导出')).toBeVisible();
    await dialog.getByLabel('导出帧率', { exact: true }).fill('24');
    await expect(dialog.getByText(/2 秒 · 24 FPS/)).toBeVisible();
    const timelineDownload = page.waitForEvent('download');
    await dialog.getByRole('button', { name: '生成 WebM', exact: true }).click();
    const timeline = await timelineDownload;
    expect(timeline.suggestedFilename()).toBe('连续报站-视频-6号线.webm');
    expect((await readFile(await timeline.path())).subarray(0, 4).toString('hex')).toBe('1a45dfa3');

    await page.addInitScript(() => {
      const pending: SpeechSynthesisUtterance[] = [];
      Object.defineProperty(window, 'speechSynthesis', { value: {
        cancel: () => { pending.length = 0; },
        speak: (utterance: SpeechSynthesisUtterance) => pending.push(utterance),
      } });
      Object.assign(window, {
        completeTimelineSpeech: () => {
          for (const utterance of pending.splice(0)) utterance.dispatchEvent(new Event('end'));
        },
      });
    });
    await page.evaluate(() => {
      const state = JSON.parse(localStorage.getItem('sh-pis-studio-v1')!);
      localStorage.setItem('sh-pis-studio-v1', JSON.stringify({ ...state, sound: true, timelineCooldownSeconds: 1 }));
    });
    await page.reload();
    await page.getByRole('button', { name: '播放', exact: true }).click();
    const slider = page.getByRole('slider', { name: '播放进度' });
    await expect.poll(async () => Number(await slider.inputValue())).toBeGreaterThan(.7);
    const cooldown = page.getByRole('status').filter({ hasText: '切换冷却中' });
    await expect(cooldown).toHaveCount(0);
    await page.evaluate(() => (window as Window & { completeTimelineSpeech: () => void }).completeTimelineSpeech());
    await expect(cooldown).toBeVisible();
    await expect(editor.getByRole('button', { name: /^预览第 2 段/ })).toHaveAttribute('aria-current', 'step');
    expect(backendRequests).toEqual([]);
    expect(failedAssets).toEqual([]);
    expect(errors).toEqual([]);
  } finally {
    // Chrome may leave a speculative TCP connection with no HTTP request. It can
    // outlive all assertions because Playwright closes the page after this test returns.
    await new Promise<void>((resolve, reject) => {
      server.close(error => error ? reject(error) : resolve());
      server.closeAllConnections();
    });
  }
});
