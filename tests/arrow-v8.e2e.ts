/** 核对 09A02 和 09A03／09A04 左右箭头的点阵形状。 */
import {test,expect} from '@playwright/test';

test('09A02 and 09A03/04 use their requested arrow matrices on either side',async({page})=>{
 await page.goto('/');const frames=await page.evaluate(async()=>{
  const {DEFAULT_STATE}=await import('/src/data.ts');const {renderScreen}=await import('/src/renderer.ts');
  const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d')!;const results=[];
  for(const presetId of ['09A02','09A03','09A04'])for(const arrowPosition of ['left','right']){
   const is02=presetId==='09A02', pitch=is02?7:4.2, x=is02?48:52,y=is02?24:35,cols=is02?192:Math.floor(1336/4.2),rows=is02?24:40;
   renderScreen(canvas,{...DEFAULT_STATE,presetId,phase:'arriving',arrowMode:'steady',arrowPosition,customMessage:'X'},0,'gangway');
   const p=ctx.getImageData(0,0,canvas.width,canvas.height).data,active:number[][]=[];
   for(let row=0;row<16;row++)for(let col=0;col<cols;col++){
    if(arrowPosition==='left'?col>=26:col<cols-26)continue;
    const i=(Math.floor(y+(Math.floor((rows-16)/2)+row+.5)*pitch)*canvas.width+Math.floor(x+(col+.5)*pitch))*4;
    if(p[i]<160&&p[i+1]>180&&p[i+2]<80)active.push([col,row]);
   }
   const min=Math.min(...active.map(p=>p[0])),max=Math.max(...active.map(p=>p[0]));
   const oriented=Array.from({length:16},(_,row)=>Array.from({length:max-min+1},(_,col)=>active.some(p=>p[1]===row&&p[0]===(arrowPosition==='right'?min+col:max-col))));
   results.push({presetId,arrowPosition,oriented});
  }return results;
 });
 for(const {presetId,oriented} of frames){
  const shaft=presetId==='09A02'?5:6;expect(oriented[7].length).toBe(shaft+8);
  for(let row=0;row<16;row++)for(let col=0;col<shaft;col++)expect(oriented[row][col]).toBe(row>=5&&row<=10);
  for(let col=0;col<8;col++)expect(oriented.reduce((n,row)=>n+Number(row[shaft+col]),0)).toBe(16-col*2);
 }
});
