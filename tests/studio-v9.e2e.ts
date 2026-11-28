/** 检查侧栏尺寸、16 号线运行模式、英文字形和音频导出。 */
import {test,expect} from '@playwright/test';

test('sidebar can be resized by dragging and preserves its width',async({page})=>{
 await page.goto('/');const handle=page.getByRole('separator',{name:'调整场景设置宽度'});
 await expect(handle).toBeVisible({timeout:3000});const before=(await page.locator('.sidebar').boundingBox())!;
 const rect=(await handle.boundingBox())!;await page.mouse.move(rect.x+rect.width/2,rect.y+80);await page.mouse.down();await page.mouse.move(rect.x+rect.width/2+90,rect.y+80);await page.mouse.up();
 await expect.poll(async()=>(await page.locator('.sidebar').boundingBox())!.width).toBeGreaterThan(before.width+60);
 const after=(await page.locator('.sidebar').boundingBox())!.width;await page.reload();expect((await page.locator('.sidebar').boundingBox())!.width).toBeCloseTo(after,0);
});

test('line16 modes select valid stops and update door PIS service labels',async({page})=>{
 await page.goto('/');await page.getByLabel('运营线路',{exact:true}).selectOption('16');
 await page.getByLabel('16号线运行模式',{exact:true}).selectOption('express');
 await expect(page.locator('.message-preview')).toContainText('本次列车是大站车');
 await expect(page.locator('.message-preview')).toContainText('临港大道');
 await page.getByLabel('16号线运行模式',{exact:true}).selectOption('direct');
 await expect(page.getByLabel('车站名称',{exact:true})).toHaveValue('滴水湖');
 await expect(page.locator('.message-preview')).toContainText('本次列车是直达车');
 await page.getByRole('button',{name:'到站',exact:true}).click();
 await expect(page.locator('.message-preview')).toContainText('到了');
 await expect(page.locator('.message-preview')).not.toContainText('下一站');
});

test('all line16 vehicles show the service name and direct-service endpoints span the route',async({page})=>{
 await page.goto('/');const frames=await page.evaluate(async()=>{
  const {DEFAULT_STATE,PRESETS}=await import('/src/data.ts');const {renderScreen}=await import('/src/renderer.ts');const c=document.createElement('canvas'),ctx=c.getContext('2d')!,text=ctx.fillText.bind(ctx),arc=ctx.arc.bind(ctx);
  let words:string[]=[],stops:number[]=[];
  ctx.fillText=((value:string,...args:any[])=>{words.push(value);(text as any)(value,...args);}) as typeof ctx.fillText;
  ctx.arc=((x:number,y:number,r:number,...args:any[])=>{if(y===143&&(r===19||r===22))stops.push(x);(arc as any)(x,y,r,...args);}) as typeof ctx.arc;
  return PRESETS.filter(p=>p.line==='16').flatMap(preset=>(['local','express','direct'] as const).map(serviceMode16=>{words=[];stops=[];renderScreen(c,{...DEFAULT_STATE,presetId:preset.id,serviceMode16,nextStation:'滴水湖',nextStationEn:'Dishui Lake',terminal:'滴水湖',direction:'滴水湖'},0,'overdoor');return{presetId:preset.id,serviceMode16,words:[...words],stops:[...stops]};}));
 });for(const f of frames){expect(f.words).toContain(f.serviceMode16==='direct'?'直达车':f.serviceMode16==='express'?'大站车':'普通车');if(f.serviceMode16==='direct')expect(f.stops).toEqual([185,675]);}
});

test('lowercase l has a right-facing foot distinct from I and 1',async({page})=>{
 await page.goto('/');const result=await page.evaluate(async()=>{
  const {sevenRowEnglish}=await import('/src/led-font.ts');const c=document.createElement('canvas');c.width=30;c.height=7;const ctx=c.getContext('2d')!;sevenRowEnglish('lI1')!.draw(ctx,0,0);const p=ctx.getImageData(0,6,30,1).data;
  return [0,7,14].map(start=>Array.from({length:5},(_,i)=>p[(start+i)*4+3]>100?'1':'0').join(''));
 });expect(result[0]).toBe('00111');expect(result[0]).not.toBe(result[1]);expect(result[0]).not.toBe(result[2]);
});

test('a composed announcement queue exports into the MP4 audio track',async({page})=>{
 await page.goto('/');await page.getByRole('tab',{name:'声音',exact:true}).click();await page.getByRole('button',{name:'打开音频工作台',exact:true}).click();
 const samples=4800,wav=Buffer.alloc(44+samples*2);wav.write('RIFF');wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(24000,24);wav.writeUInt32LE(48000,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(samples*2,40);for(let i=0;i<samples;i++)wav.writeInt16LE(Math.round(Math.sin(i*Math.PI*2*440/24000)*6000),44+i*2);
 const dialog=page.getByRole('dialog',{name:'音频素材与播报队列'});
 await dialog.getByLabel('批量导入音频文件').setInputFiles({name:'6号线-06C02-中文-下一站.wav',mimeType:'audio/wav',buffer:wav});
 await dialog.getByRole('button',{name:'加入队列 6号线-06C02-中文-下一站.wav',exact:true}).click();await dialog.getByLabel('第 1 项等待秒数').fill('0.2');
 const {mkdir}=await import('node:fs/promises');await mkdir('output',{recursive:true});await dialog.screenshot({path:'output/audio-workbench-v9.png'});
 await dialog.getByRole('button',{name:'合成并应用到动画',exact:true}).click();await expect(dialog.getByText('队列已应用到动画',{exact:true})).toBeVisible();await page.keyboard.press('Escape');
 await page.getByRole('tab',{name:'动画',exact:true}).click();await page.getByLabel('动画时长',{exact:true}).fill('3');
 await page.getByRole('button',{name:'放大连接处屏幕',exact:true}).click();await page.getByRole('button',{name:'导出此屏幕',exact:true}).click();
 await page.getByLabel('导出时长模式').selectOption('custom');
 const download=page.waitForEvent('download');await page.getByRole('button',{name:'生成 MP4',exact:true}).click();await(await download).saveAs('output/audio-queue-v9.mp4');
});
