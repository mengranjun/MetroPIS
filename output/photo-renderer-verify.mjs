/** 根据像素抽样和断言复核连接处屏与电视的实拍修正。 */
import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
const browser=await chromium.launch({channel:'chrome',headless:true});
const page=await browser.newPage();
const errors=[];page.on('pageerror',e=>errors.push(e.message));
await page.goto('http://127.0.0.1:5173/');
const results=await page.evaluate(async()=>{
 const {renderScreen}=await import('/src/renderer.ts');
 const {DEFAULT_STATE,PRESETS,selectPreset}=await import('/src/data.ts');
 const image=document.createElement('canvas');image.width=320;image.height=180;
 const paint=image.getContext('2d');paint.fillStyle='#e81123';paint.fillRect(0,0,320,180);paint.fillStyle='#01a7ea';paint.fillRect(140,0,40,180);
 const sample=(c,x,y)=>Array.from(c.getContext('2d').getImageData(x,y,1,1).data).slice(0,3);
 const c=document.createElement('canvas');
 renderScreen(c,DEFAULT_STATE,0,'tv',{video:image});
 const videoCenter=sample(c,339,240),videoLeft=sample(c,25,240),card=sample(c,690,230),ticker=sample(c,25,479);
 const crop=(doorSide)=>{renderScreen(c,{...DEFAULT_STATE,doorSide},8,'gangway');return Array.from(c.getContext('2d').getImageData(1307,34,80,110).data)};
 const arrowLeft=crop('left'),arrowRight=crop('right');const differences=[];for(let i=0;i<arrowLeft.length;i++)if(arrowLeft[i]!==arrowRight[i])differences.push({i,a:arrowLeft[i],b:arrowRight[i]});const lampMask=p=>Array.from({length:126},(_,i)=>{const col=i%9,row=Math.floor(i/9);const x=Math.round(41+(col-4)*6.875),y=Math.round(55+(row-6.5)*6.875);return p[(y*80+x)*4+1]>180;});const fixedArrow=JSON.stringify(lampMask(arrowLeft))===JSON.stringify(lampMask(arrowRight));const arrowDiff=differences.slice(0,20);
 const green=(position)=>{renderScreen(c,{...DEFAULT_STATE,arrowPosition:position},0,'gangway');let count=0;const p=c.getContext('2d').getImageData(0,0,c.width,c.height).data;for(let i=0;i<p.length;i+=4)if(p[i]<150&&p[i+1]>180&&p[i+2]<70)count++;return count;};
 const visibleGreen=green('right'),hiddenGreen=green('hidden'),bothGreen=green('both');
 renderScreen(c,DEFAULT_STATE,0,'all',{video:image});
 const compositeVideo=sample(c,268,870);
 let scopes=0;for(const preset of PRESETS)for(const scope of ['all','overdoor','gangway','tv']){renderScreen(c,selectPreset(DEFAULT_STATE,preset.id),4,scope);scopes++;}
 return{videoCenter,videoLeft,card,ticker,fixedArrow,visibleGreen,hiddenGreen,bothGreen,compositeVideo,scopes};
});
assert.deepEqual(results.videoCenter,[1,167,234]);
assert.deepEqual(results.videoLeft,[232,17,35]);
assert.deepEqual(results.card,[251,251,248]);
assert.deepEqual(results.ticker,[251,251,248]);
assert.equal(results.fixedArrow,true);
assert(results.visibleGreen>100);assert.equal(results.hiddenGreen,0);assert.equal(results.bothGreen,results.visibleGreen*2);
assert.deepEqual(results.compositeVideo,[1,167,234]);assert.equal(results.scopes,224);assert.deepEqual(errors,[]);
console.log(JSON.stringify({passed:true,...results,errors},null,2));
await browser.close();




