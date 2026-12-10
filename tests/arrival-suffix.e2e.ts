import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test, type Locator, type Page } from '@playwright/test';

const rate = 24_000;
const frames = rate / 5;

// Every recording and AI phrase has a different tone so that text order and
// the actual mixed bytes can be checked independently.
function tone(hz: number) {
  const out = Buffer.alloc(44 + frames * 2);
  out.write('RIFF'); out.writeUInt32LE(out.length - 8, 4); out.write('WAVEfmt ', 8);
  out.writeUInt32LE(16, 16); out.writeUInt16LE(1, 20); out.writeUInt16LE(1, 22);
  out.writeUInt32LE(rate, 24); out.writeUInt32LE(rate * 2, 28);
  out.writeUInt16LE(2, 32); out.writeUInt16LE(16, 34);
  out.write('data', 36); out.writeUInt32LE(frames * 2, 40);
  for (let i = 0; i < frames; i++) out.writeInt16LE(Math.round(9000 * Math.sin(2 * Math.PI * hz * i / rate)), 44 + 2 * i);
  return out;
}

async function openArrival(page: Page, recordings: [string, number][], terminal = false) {
  const requests: string[] = [];
  const sounds: Record<string,number> = {
    '世纪大道': 900, '开右边门。': 1000, 'Century Avenue': 1100,
    'Doors will open on the right.': 1200, '港城路': 1300,
  };
  await page.route('**/api/voice-clone/status', route => route.fulfill({json:{configured:true,status:'ready'}}));
  await page.route('**/api/voice-clone', route => {
    const {text} = route.request().postDataJSON();
    requests.push(text);
    return route.fulfill({contentType:'audio/wav', body:tone(sounds[text] ?? 1600)});
  });
  await page.goto('/');
  await page.evaluate(async data => {
    const { saveVoiceProfile, selectVoiceProfile } = await import('/src/voice-profiles.ts');
    const bytes = Uint8Array.from(atob(data), c => c.charCodeAt(0));
    for (const language of ['zh-CN','en-US']) {
      await saveVoiceProfile({id:language, language, name:language, transcript:'Reference', note:'', updatedAt:1,
        file:new File([bytes], 'voice.wav', {type:'audio/wav'})}, false);
      await selectVoiceProfile(language, language);
    }
  }, tone(200).toString('base64'));
  if (terminal) await page.getByLabel('车站名称', {exact:true}).fill('港城路');
  await page.getByRole('button', {name:'到站',exact:true}).click();
  await page.getByLabel('换乘信息模式').selectOption('off');
  await page.getByRole('tab', {name:'声音',exact:true}).click();
  await page.getByRole('button', {name:'打开音频工作台',exact:true}).click();
  const dialog = page.getByRole('dialog', {name:'音频素材与播报队列'});
  await expect(dialog.getByRole('tab', {name:'到站播报队列'})).toHaveAttribute('aria-selected','true');
  await dialog.getByLabel('批量导入音频文件').setInputFiles(recordings.map(([, hz], i) => ({
    name:`arrival-${i}.wav`, mimeType:'audio/wav', buffer:tone(hz),
  })));
  for (const [i, [note]] of recordings.entries()) {
    await dialog.getByRole('button', {name:`加入队列 arrival-${i}.wav`,exact:true}).click();
    await dialog.getByLabel(`第 ${i + 1} 项备注`, {exact:true}).fill(note);
  }
  await dialog.getByLabel('用 AI 补读', {exact:true}).check();
  await dialog.locator('summary').filter({hasText:'分段试听与重做'}).click();
  const order = dialog.getByRole('list', {name:'实际播报顺序'}).locator('li strong');
  return {dialog, order, requests};
}

async function checkWav(page: Page, dialog: Locator, expected: number[]) {
  const pending = page.waitForEvent('download');
  await dialog.getByRole('button', {name:'下载队列 WAV'}).click();
  const wav = await readFile(await (await pending).path());
  expect(wav.length).toBe(44 + expected.length * frames * 2);
  for (const [block, hz] of expected.entries()) {
    const start = 44 + block * frames * 2;
    let cycles = 0;
    for (let at = start + 2; at < start + frames * 2; at += 2) {
      if (wav.readInt16LE(at - 2) <= 0 && wav.readInt16LE(at) > 0) cycles++;
    }
    expect(Math.abs(cycles * rate / frames - hz)).toBeLessThanOrEqual(5);
  }
  return wav;
}

test('a lone 到了 recording receives the station before it and door prompt after it', async ({page}) => {
  const {dialog, order, requests} = await openArrival(page, [['到了',300]]);
  await expect(order).toHaveText(['世纪大道','到了','开右边门。']);
  await checkWav(page, dialog, [900,300,1000]);
  expect(requests).toEqual(['世纪大道','开右边门。']);
});

test('Chinese suffix and English prefix keep opposite name placement in WAV and applied playback', async ({page}) => {
  const {dialog, order, requests} = await openArrival(page, [['到了',300],['开右边门',400],["We're now at",500],['Doors open on the right',600]]);
  await expect(order).toHaveText(['世纪大道','到了','开右边门',"We're now at",'Century Avenue','Doors open on the right']);
  const wav = await checkWav(page,dialog,[900,300,400,500,1100,600]);
  await dialog.getByRole('button',{name:'合成并应用到动画'}).click();
  await expect(dialog.getByText('队列已应用到动画',{exact:true})).toBeVisible();
  await page.keyboard.press('Escape');
  await page.evaluate(() => {
    const original = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      if (this instanceof HTMLAudioElement && this.src.startsWith('blob:')) {
        const hash = fetch(this.src).then(r => r.arrayBuffer()).then(bytes => crypto.subtle.digest('SHA-256', bytes))
          .then(bytes => Array.from(new Uint8Array(bytes), n => n.toString(16).padStart(2,'0')).join(''));
        Object.assign(window, { playedArrivalHash: hash });
      }
      return original.call(this);
    };
  });
  await page.getByRole('button',{name:'试听混合播报',exact:true}).click();
  await expect.poll(() => page.evaluate(() => (window as Window & {playedArrivalHash?:Promise<string>}).playedArrivalHash))
    .toBe(createHash('sha256').update(wav).digest('hex'));
  expect(requests).toEqual(['世纪大道','Century Avenue']);
});

test('a recorded terminal marker and 到了 enclose a single spoken destination', async ({page}) => {
  const {dialog, order, requests} = await openArrival(page, [['终点站',400],['到了',300]],true);
  await expect(order).toHaveText(['终点站','港城路','到了','开右边门。']);
  await checkWav(page,dialog,[400,1300,300,1000]);
  expect(requests).toEqual(['港城路','开右边门。']);
});
