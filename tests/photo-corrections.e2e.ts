/** 对照 06C02／06C03 的 LED 和电视显示，检查播放和导出。 */
import { test, expect } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';

test('preview does not reset its LED position at the export duration boundary', async ({page}) => {
  await page.addInitScript(() => {
    const native = CanvasRenderingContext2D.prototype.fillText;
    const observations:Array<{x:number;at:number}> = [];
    (window as any).marqueeObservations = observations;
    CanvasRenderingContext2D.prototype.fillText = function(text:string,x:number,y:number,maxWidth?:number) {
      if (this.canvas.height===16 && text.startsWith('本次列车终点站')) observations.push({x,at:performance.now()});
      if (maxWidth === undefined) native.call(this,text,x,y); else native.call(this,text,x,y,maxWidth);
    };
  });
  await page.goto('/');
  await page.getByRole('tab',{name:'动画',exact:true}).click();
  await page.getByLabel('动画时长',{exact:true}).fill('3');
  await page.evaluate(() => {(window as any).marqueeObservations.length=0;});
  await page.getByRole('button',{name:'播放',exact:true}).click();
  await page.waitForTimeout(3400);
  await page.getByRole('button',{name:'暂停',exact:true}).click();
  const samples = await page.evaluate(() => (window as any).marqueeObservations as Array<{x:number;at:number}>);
  expect(samples.length).toBeGreaterThan(40);
  expect(samples.at(-1)!.x).toBeLessThan(-40);
  const forwardJumps = samples.slice(1).map((sample,i) => sample.x-samples[i].x);
  expect(Math.max(...forwardJumps)).toBeLessThan(1);
  await expect(page.getByRole('button',{name:'播放',exact:true})).toBeVisible();
});

test('06C02 and 06C03 share green down arrows and separated language phases', async ({page}) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const {DEFAULT_STATE,buildMessageParts} = await import('/src/data.ts');
    const {renderScreen} = await import('/src/renderer.ts');
    const summaries=[];
    for (const presetId of ['06C02','06C03']) {
      const canvas=document.createElement('canvas');
      renderScreen(canvas,{...DEFAULT_STATE,presetId,phase:'arriving'},0,'gangway');
      const pixels=canvas.getContext('2d')!.getImageData(0,0,canvas.width,canvas.height).data;
      let green=0;
      for(let i=0;i<pixels.length;i+=4) if(pixels[i+1]>180&&pixels[i]<160&&pixels[i+2]<80) green++;
      summaries.push({presetId,green,next:buildMessageParts({...DEFAULT_STATE,presetId}),arrived:buildMessageParts({...DEFAULT_STATE,presetId,phase:'arriving'})});
    }
    return summaries;
  });
  for (const summary of result) {
    expect(summary.green).toBeGreaterThan(300);
    expect(summary.next.chinese).toBe('本次列车终点站港城路。下一站世纪大道。开右边门。可换乘2号线，4号线，9号线。');
    expect(summary.next.english).toBe('Next station:Century Avenue.Doors will open on the right.You can transfer to Line 2, Line 4 and Line 9.');
    expect(summary.arrived.english).toBe("We're now at Century Avenue.");
  }
  await page.getByRole('button',{name:'到站',exact:true}).click();
  await expect(page.locator('.message-preview')).toContainText('世纪大道到了。');
});

test('TV has a moving placeholder, supports replacement, and exports actual video frames', async ({page}) => {
  const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto('/');
  await page.getByRole('button',{name:'播放',exact:true}).click();
  const tv=page.locator('canvas').nth(2);
  const crop=()=>tv.evaluate((canvas:HTMLCanvasElement)=>Array.from(canvas.getContext('2d')!.getImageData(40,40,580,390).data).reduce((hash,n,i)=>(hash+Math.imul(n,i+1))>>>0,0));
  await expect.poll(crop).not.toBe(0);
  const first=await crop();
  await expect.poll(crop).not.toBe(first);
  await page.getByRole('button',{name:'暂停',exact:true}).click();

  await mkdir('output',{recursive:true});
  execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-y','-f','lavfi','-i','color=c=0xc335a5:s=320x180:r=24:d=2','-c:v','libx264','-pix_fmt','yuv420p','output/my-tv-program.mp4'],{windowsHide:true});
  await page.locator('input[type=file][accept="video/*"]').setInputFiles('output/my-tv-program.mp4');
  await expect.poll(() => tv.evaluate((c:HTMLCanvasElement) => { const p=c.getContext('2d')!.getImageData(200,200,1,1).data;return p[0]>150&&p[1]<100&&p[2]>100; })).toBe(true);
  await page.getByRole('tab',{name:'动画',exact:true}).click();
  await expect(page.locator('.video-file-note')).toContainText('my-tv-program.mp4');
  await page.getByLabel('动画时长',{exact:true}).fill('3');
  await page.getByRole('button',{name:'放大电视屏幕'}).click();
  await page.getByRole('button',{name:'导出此屏幕',exact:true}).click();
  await page.getByLabel('导出时长模式').selectOption('custom');
  const download = page.waitForEvent('download');
  await page.getByRole('button',{name:'生成 MP4',exact:true}).click();
  await mkdir('output',{recursive:true});
  await (await download).saveAs('output/pis-tv-custom-video.mp4');
  await page.getByRole('button',{name:'恢复占位视频',exact:true}).click();
  await expect.poll(() => tv.evaluate((c:HTMLCanvasElement) => { const p=c.getContext('2d')!.getImageData(200,200,1,1).data;return p[0]>150&&p[1]<100&&p[2]>100; })).toBe(false);
  await page.getByRole('tab',{name:'线路车型',exact:true}).click();
  await page.evaluate(()=>window.scrollTo(0,0));
  await page.getByRole('heading',{name:'让下一站，动起来。'}).click();
  if (await page.getByRole('button',{name:'关闭提示',exact:true}).isVisible()) await page.getByRole('button',{name:'关闭提示',exact:true}).click();
  await page.screenshot({path:'output/studio-photo-corrected.png',fullPage:true});
  await page.getByRole('button',{name:'放大电视屏幕'}).click();
  await expect(page.locator('.modal-backdrop')).toHaveCSS('opacity','1');
  await page.screenshot({path:'output/tv-photo-corrected.png'});
  expect(errors).toEqual([]);
});

test('other models receive the shared white-card TV with a playing video', async ({page}) => {
  await page.goto('/');
  await page.getByLabel('运营线路',{exact:true}).selectOption('14');
  const tv=page.locator('canvas').nth(2);
  await expect.poll(()=>tv.evaluate((c:HTMLCanvasElement)=>{const p=c.getContext('2d')!.getImageData(900,120,1,1).data;return p[0]>240&&p[1]>240&&p[2]>240;})).toBe(true);
  await page.getByRole('button',{name:'播放',exact:true}).click();
  const hash=()=>tv.evaluate((c:HTMLCanvasElement)=>Array.from(c.getContext('2d')!.getImageData(40,40,550,390).data).reduce((h,n,i)=>(h+Math.imul(n,i+1))>>>0,0));
  const first=await hash();await expect.poll(hash).not.toBe(first);
});

test('paused duration clamp also seeks the TV video frame', async ({page}) => {
  await page.addInitScript(() => {
    const create = document.createElement.bind(document);
    (document as any).createElement = function(tag:string,...args:unknown[]) {const element=(create as any)(tag,...args);if(tag==='video') (window as any).observedVideo=element;return element;};
  });
  await page.goto('/');
  await expect.poll(()=>page.evaluate(()=>(window as any).observedVideo?.duration)).toBe(8);
  await page.getByRole('tab',{name:'动画',exact:true}).click();
  await page.getByRole('slider',{name:'播放进度'}).fill('10');
  await expect.poll(()=>page.evaluate(()=>(window as any).observedVideo.currentTime)).toBe(2);
  await page.getByRole('switch',{name:'循环播放',exact:true}).click();
  await page.getByLabel('动画时长',{exact:true}).fill('3');
  await expect(page.getByRole('slider',{name:'播放进度'})).toHaveValue('3');
  await expect.poll(()=>page.evaluate(()=>(window as any).observedVideo.currentTime)).toBe(3);
});
