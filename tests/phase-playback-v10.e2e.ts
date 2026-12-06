/** 切换实际报站队列，验证站名替代语音和 MP4 音轨。 */
import {test,expect,type Page} from '@playwright/test';
async function seed(page:Page,stationOnly=false,speak=false){
 await page.route('**/',route=>route.fulfill({contentType:'text/html',headers:{'Cache-Control':'no-store'},body:'<!doctype html><html><body></body></html>'}));await page.goto('/');
 await page.evaluate(async({stationOnly,speak})=>{
  const e=await import('/src/audio-library.ts');
  function tone(frequency:number){const c=24000,frames=6000,bytes=new ArrayBuffer(44+frames*2),v=new DataView(bytes);function text(at:number,value:string){for(let i=0;i<value.length;i++)v.setUint8(at+i,value.charCodeAt(i));}text(0,'RIFF');v.setUint32(4,bytes.byteLength-8,true);text(8,'WAVEfmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,c,true);v.setUint32(28,c*2,true);v.setUint16(32,2,true);v.setUint16(34,16,true);text(36,'data');v.setUint32(40,frames*2,true);for(let i=0;i<frames;i++)v.setInt16(44+i*2,Math.sin(i*frequency*Math.PI*2/c)*6000,true);return new File([bytes],`${frequency}.wav`,{type:'audio/wav'});}
  const assets=await e.importAudioFiles([tone(440),tone(880)]);
  const queue=[{...e.createAudioQueueItem(assets[0].id),phase:'next',...(stationOnly?{station:'世纪大道',mismatch:speak?'speak':'skip'}:{})},{...e.createAudioQueueItem(assets[1].id),phase:'arriving'}] as Parameters<typeof e.saveAudioLibrary>[0]['queue'];
  await e.saveAudioLibrary({assets,queue});
 },{stationOnly,speak});await page.unroute('**/');
 await page.addInitScript(()=>{const w=window as any;w.queueAudios=[];w.queueSpeeches=[];w.queueStarts=[];const NativeAudio=window.Audio;window.Audio=function(url?:string){const a=new NativeAudio(url),play=a.play.bind(a);a.play=()=>{w.queueStarts.push(a.currentTime);return play();};w.queueAudios.push(a);return a;} as typeof Audio;speechSynthesis.speak=u=>w.queueSpeeches.push(u.text);});await page.goto('/?phase-playback-v10');
}
async function apply(page:Page){await page.getByRole('tab',{name:'声音',exact:true}).click();await page.getByRole('button',{name:'打开音频工作台',exact:true}).click();const dialog=page.getByRole('dialog',{name:'音频素材与播报队列'});await dialog.getByRole('button',{name:'合成并应用到动画',exact:true}).click();await expect(dialog.getByText('队列已应用到动画',{exact:true})).toBeVisible();await page.keyboard.press('Escape');}
async function frequency(page:Page){return page.evaluate(async()=>{try{const audio=(window as any).queueAudios.at(-1);if(!audio?.src)return 0;const buffer=await(await fetch(audio.src)).arrayBuffer(),v=new DataView(buffer);let crossings=0;for(let i=1;i<2400;i++)if(v.getInt16(44+(i-1)*2,true)<=0&&v.getInt16(44+i*2,true)>0)crossings++;return crossings*10;}catch{return 0;}});}

test('applied phase queues switch actual source and MP4 follows the arrival track',async({page}, testInfo)=>{
 await seed(page);await apply(page);await expect.poll(()=>frequency(page)).toBe(440);
 await page.getByRole('button',{name:'播放',exact:true}).click();await page.getByRole('tab',{name:'线路车型',exact:true}).click();await page.getByRole('button',{name:'到站',exact:true}).click();
 await expect.poll(()=>frequency(page)).toBe(880);expect(await page.evaluate(()=>(window as any).queueAudios.slice(0,-1).every((a:HTMLAudioElement)=>a.paused))).toBe(true);
 await page.getByRole('tab',{name:'动画',exact:true}).click();await page.getByLabel('动画时长',{exact:true}).fill('3');await page.getByRole('button',{name:'放大连接处屏幕',exact:true}).click();await page.getByRole('button',{name:'导出此屏幕',exact:true}).click();
 await page.getByLabel('导出时长模式').selectOption('custom');
 const pending=page.waitForEvent('download');await page.getByRole('button',{name:'生成 MP4',exact:true}).click();await(await pending).saveAs(testInfo.outputPath('phase-arrival-v10.mp4'));
});
test('a mismatched station skips its recording and never falls back to the full default announcement',async({page})=>{
 await seed(page,true);await apply(page);await expect.poll(()=>frequency(page)).toBe(440);await page.getByRole('button',{name:'播放',exact:true}).click();await page.getByRole('tab',{name:'线路车型',exact:true}).click();await page.getByLabel('车站名称',{exact:true}).fill('龙阳路');await page.getByRole('tab',{name:'声音',exact:true}).click();await expect(page.getByTestId('queue-audio-status')).toContainText('无可用片段');
 expect(await page.evaluate(()=>(window as any).queueAudios.every((a:HTMLAudioElement)=>a.paused))).toBe(true);expect(await page.evaluate(()=>(window as any).queueSpeeches)).toEqual([]);
});
test('station mismatch speaks the current station name and stale speech cannot replace a newer phase',async({page})=>{
 await seed(page,true,true);await apply(page);const spoken:string[]=[];let release:(()=>void)|undefined;
 await page.route('**/api/speech',async route=>{spoken.push(route.request().postDataJSON().text);await new Promise<void>(resolve=>{release=resolve;});await route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:'held old request'})}).catch(()=>{});});
 await page.getByRole('tab',{name:'线路车型',exact:true}).click();await page.getByLabel('车站名称',{exact:true}).fill('龙阳路');await expect.poll(()=>spoken).toEqual(['龙阳路']);await page.getByRole('button',{name:'到站',exact:true}).click();await expect.poll(()=>frequency(page)).toBe(880);release?.();await page.getByRole('tab',{name:'声音',exact:true}).click();await expect(page.getByTestId('queue-audio-status')).toContainText('到站播报队列');await expect.poll(()=>frequency(page)).toBe(880);
});


test('a delayed station fallback starts from the beginning after preparation',async({page})=>{
 await seed(page,true,true);await apply(page);await page.getByRole('button',{name:'播放',exact:true}).click();
 let release:()=>void=()=>{};let held=false;
 const bytes=await page.evaluate(async()=>[...new Uint8Array(await(await(await import('/src/audio-library.ts')).loadAudioLibrary()).assets[1].blob.arrayBuffer())]);
 await page.route('**/api/speech',async route=>{held=true;await new Promise<void>(resolve=>{release=resolve;});await route.fulfill({status:200,contentType:'audio/wav',body:Buffer.from(bytes)});});
 await page.getByRole('tab',{name:'线路车型',exact:true}).click();await page.getByLabel('车站名称',{exact:true}).fill('龙阳路');await expect.poll(()=>held).toBe(true);
 await page.waitForTimeout(1150);const before=await page.evaluate(()=>(window as any).queueStarts.length);release();
 await expect.poll(()=>page.evaluate(()=>(window as any).queueStarts.length)).toBeGreaterThan(before);
 expect(await page.evaluate(()=>(window as any).queueStarts.at(-1))).toBe(0);
});

test('real local system station speech is composed and included in MP4 export',async({page}, testInfo)=>{
 await seed(page,true,true);await apply(page);await page.getByRole('tab',{name:'线路车型',exact:true}).click();
 const pending=page.waitForResponse(response=>response.url().endsWith('/api/speech'));
 await page.getByLabel('车站名称',{exact:true}).fill('龙阳路');const response=await pending;expect(response.status()).toBe(200);
 const source=await response.body();expect(source.subarray(0,4).toString()).toBe('RIFF');expect(source.length).toBeGreaterThan(1000);
 const {writeFile}=await import('node:fs/promises');await writeFile(testInfo.outputPath('station-fallback-v10.wav'),source);
 await page.getByRole('tab',{name:'声音',exact:true}).click();await expect(page.getByTestId('queue-audio-status')).toContainText('已就绪');
 await page.getByRole('tab',{name:'动画',exact:true}).click();await page.getByLabel('动画时长',{exact:true}).fill('3');await page.getByRole('button',{name:'放大连接处屏幕',exact:true}).click();await page.getByRole('button',{name:'导出此屏幕',exact:true}).click();
 await page.getByLabel('导出时长模式').selectOption('custom');
 const download=page.waitForEvent('download');await page.getByRole('button',{name:'生成 MP4',exact:true}).click();await(await download).saveAs(testInfo.outputPath('station-fallback-v10.mp4'));
});
