/** 验证各车型的下一站标题和 4 号线电视双卡片。 */
import {test,expect} from '@playwright/test';
import {mkdir,writeFile} from 'node:fs/promises';

test('generated station markers use 下一站 in every screen profile',async({page})=>{
  await page.goto('/');
  const errors=await page.evaluate(async()=>{
    const {DEFAULT_STATE,PRESETS}=await import('/src/data.ts');const {renderScreen}=await import('/src/renderer.ts');const canvas=document.createElement('canvas');const ctx=canvas.getContext('2d')!;
    const native=CanvasRenderingContext2D.prototype.fillText;let words:string[]=[];
    CanvasRenderingContext2D.prototype.fillText=function(text,x,y,maxWidth){words.push(text);if(maxWidth===undefined)native.call(this,text,x,y);else native.call(this,text,x,y,maxWidth);};
    const failures:string[]=[];
    for(const preset of PRESETS)for(const scope of ['overdoor','gangway','backToBack','tv','all']){
      words=[];renderScreen(canvas,{...DEFAULT_STATE,presetId:preset.id,phase:'arriving',neighborMode:'custom',nextStation:'自定站',previousStation:'前站',followingStation:'后站'},0,scope);
      if(words.some(t=>t.includes('即将到站')))failures.push(`${preset.id}/${scope}`);
    }
    return failures;
  });expect(errors).toEqual([]);
});

test('line 4 TV keeps two cards and the shared fonts for terminal and circle service',async({page})=>{
  await page.goto('/');
  const result=await page.evaluate(async()=>{
    const {DEFAULT_STATE}=await import('/src/data.ts');const {renderScreen}=await import('/src/renderer.ts');const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d')!;
    const native=ctx.fillText.bind(ctx);let words:Array<{text:string;y:number;font:string}>=[];
    ctx.fillText=((text:string,x:number,y:number,maxWidth?:number)=>{words.push({text,y,font:ctx.font});if(maxWidth===undefined)native(text,x,y);else native(text,x,y,maxWidth);}) as typeof ctx.fillText;
    renderScreen(canvas,{...DEFAULT_STATE,nextStation:'杨树浦路',nextStationEn:'Yangshupu Road'},0,'tv');
    const sharedFont=words.find(w=>w.text==='杨树浦路')!.font,failures:string[]=[];let image='';
    for(const presetId of ['04A01','04A02'])for(const phase of ['next','arriving'])for(const ringDirection of ['inner','outer'])for(const showTerminal of [false,true]){
      const state={...DEFAULT_STATE,presetId,phase,ringDirection,showTerminal,nextStation:'杨树浦路',nextStationEn:'Yangshupu Road',terminal:' 自定终点 ',terminalEn:' My Terminal '};
      words=[];renderScreen(canvas,state,0,'tv');const names=words.map(w=>w.text);
      const expected=showTerminal?' 自定终点 ':ringDirection==='inner'?'内圈运行':'外圈运行';
      const expectedEn=showTerminal?' My Terminal ':ringDirection==='inner'?'Inner Circle':'Outer Circle';
      if(!names.includes('终点站')||!names.includes('Terminal Station')||!names.includes(expected)||!names.includes(expectedEn))failures.push(`${presetId}/${phase}/${ringDirection}/${showTerminal}:missing lower card`);
      const top=words.find(w=>w.text==='杨树浦路'),lower=words.find(w=>w.text===expected);
      if(!top||top.y>=264||top.font!==sharedFont||!lower||lower.y<=270||lower.font!==sharedFont)failures.push(`${presetId}/${phase}/${ringDirection}/${showTerminal}:layout or font`);
      if(!showTerminal&&names.some(t=>t.includes('自定终点')||t.includes('My Terminal')))failures.push('hidden terminal leaked');
      if(presetId==='04A02'&&phase==='arriving'&&ringDirection==='inner'&&!showTerminal)image=canvas.toDataURL();
    }
    words=[];renderScreen(canvas,{...DEFAULT_STATE,presetId:'04A02',showTerminal:false,stationLabel:'自定站字段',terminalLabel:'自定终点字段'},0,'tv');
    if(!words.some(w=>w.text==='自定站字段')||!words.some(w=>w.text==='自定终点字段'))failures.push('custom labels lost');
    const {createVideoSource}=await import('/src/video.ts');const source=await createVideoSource();
    try{renderScreen(canvas,{...DEFAULT_STATE,presetId:'04A02',phase:'arriving',ringDirection:'inner',showTerminal:false,nextStation:'杨树浦路',nextStationEn:'Yangshupu Road'},0,'tv',{video:source.element});image=canvas.toDataURL();}finally{source.dispose();}
    return{failures,image};
  });expect(result.failures).toEqual([]);await mkdir('output',{recursive:true});await writeFile('output/line4-tv-corrected.png',Buffer.from(result.image.split(',')[1],'base64'));
});
