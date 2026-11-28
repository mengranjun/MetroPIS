/** 逐车型验证背靠背屏中英文本的滚动对齐。 */
import {test,expect} from '@playwright/test';

test('all models keep scrolling back-to-back text origins aligned across repeats',async({page})=>{
  await page.goto('/');
  const errors=await page.evaluate(async()=>{
    const {DEFAULT_STATE,PRESETS}=await import('/src/data.ts');const {renderScreen}=await import('/src/renderer.ts');
    const canvas=document.createElement('canvas');const original=CanvasRenderingContext2D.prototype.fillText;
    const zh='田'.repeat(60),en='M'.repeat(120),errors:string[]=[];let calls:Array<{text:string;x:number}>=[];
    CanvasRenderingContext2D.prototype.fillText=function(text,x,y,width){calls.push({text,x});if(width===undefined)original.call(this,text,x,y);else original.call(this,text,x,y,width);};
    try{for(const preset of PRESETS)for(const time of [0,3,20,40]){
      calls=[];renderScreen(canvas,{...DEFAULT_STATE,presetId:preset.id,phase:'next',displayMode:'bilingual-scroll',speed:500,backToBackMessageZh:zh,backToBackMessageEn:en},time,'backToBack');
      const a=calls.find(c=>c.text===zh),b=calls.find(c=>c.text===en);
      if(a&&b&&Math.abs(a.x-b.x)>.001)errors.push(`${preset.id}/${time}: ${a.x} != ${b.x}`);
    }}finally{CanvasRenderingContext2D.prototype.fillText=original;}
    return errors;
  });
  expect(errors).toEqual([]);
});
