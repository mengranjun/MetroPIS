/** 检查 09A02 中英起点对齐与 09A03／09A04 的英文偏移。 */
import {test,expect} from '@playwright/test';

test('09A02 bilingual scrolling keeps a shared origin and cycle across long unequal texts',async({page})=>{
 await page.goto('/');const errors=await page.evaluate(async()=>{
  const {DEFAULT_STATE,buildMessageParts}=await import('/src/data.ts');const {renderScreen}=await import('/src/renderer.ts');
  const c=document.createElement('canvas'),nativeText=CanvasRenderingContext2D.prototype.fillText,nativeRect=CanvasRenderingContext2D.prototype.fillRect;
  const state={...DEFAULT_STATE,presetId:'09A02',phase:'next',nextStation:'田'.repeat(50),nextStationEn:'M'.repeat(100),terminalArrivalMode:'off',transferMode:'off',displayMode:'bilingual-scroll',speed:500,arrowPosition:'hidden'} as typeof DEFAULT_STATE;
  const chinese=buildMessageParts(state).chinese,errors:string[]=[];let zx:number|undefined,ex:number|undefined;
  CanvasRenderingContext2D.prototype.fillText=function(text,x,y,w){if(text===chinese)zx=x;if(w===undefined)nativeText.call(this,text,x,y);else nativeText.call(this,text,x,y,w);};
  CanvasRenderingContext2D.prototype.fillRect=function(x,y,w,h){if(this.canvas.width===192&&this.canvas.height===24&&y>=17&&y<24&&ex===undefined)ex=x;nativeRect.call(this,x,y,w,h);};
  try{for(const time of [0,3,20,40]){zx=undefined;ex=undefined;renderScreen(c,state,time,'gangway');if(zx!==undefined&&ex!==undefined&&Math.abs(zx-ex)>.01)errors.push(`${time}: ${zx} / ${ex}`);}}finally{CanvasRenderingContext2D.prototype.fillText=nativeText;CanvasRenderingContext2D.prototype.fillRect=nativeRect;}
  return errors;
 });expect(errors).toEqual([]);
});

test('09A03 and 09A04 English begins under the center of the Chinese terminal name',async({page})=>{
 await page.goto('/');const results=await page.evaluate(async()=>{
  const {DEFAULT_STATE,buildMessageParts}=await import('/src/data.ts');const {renderScreen}=await import('/src/renderer.ts');const c=document.createElement('canvas'),native=CanvasRenderingContext2D.prototype.fillText;
  let zh=0,en=0,expected=0;const out=[];
  try{for(const presetId of ['09A03','09A04']){
   const state={...DEFAULT_STATE,presetId,nextStation:'肇嘉浜路',nextStationEn:'Zhaojiabang Road',terminal:'曹路',phase:'next',transferMode:'off',displayMode:'bilingual-scroll',arrowPosition:'hidden'} as typeof DEFAULT_STATE;
   const parts=buildMessageParts(state);zh=0;en=0;expected=0;
   CanvasRenderingContext2D.prototype.fillText=function(text,x,y,w){if(text===parts.chinese){zh=x;expected=this.measureText('本次终点站曹').width;}if(text===parts.english)en=x;if(w===undefined)native.call(this,text,x,y);else native.call(this,text,x,y,w);};
   renderScreen(c,state,0,'gangway');out.push({presetId,zh,en,expected});
  }}finally{CanvasRenderingContext2D.prototype.fillText=native;}return out;
 });for(const row of results)expect(row.en-row.zh,row.presetId).toBeCloseTo(row.expected,1);
});
