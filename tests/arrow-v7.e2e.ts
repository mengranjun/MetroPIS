/** 检查水平箭头的箭杆形状及朝向屏幕边缘的规则。 */
import {test,expect} from '@playwright/test';
test('horizontal indicators use an extended shaft and point to their own screen edge',async({page})=>{
 await page.goto('/');const result=await page.evaluate(async()=>{const {DEFAULT_STATE}=await import('/src/data.ts');const {renderScreen}=await import('/src/renderer.ts');const c=document.createElement('canvas'),ctx=c.getContext('2d')!;const all=[];
 for(const presetId of ['06C04'])for(const side of ['left','right']){const is02=presetId==='09A02',pitch=is02?7:4.2,x=is02?48:151,y=is02?24:35,cols=is02?192:Math.floor(1224/4.2),rows=is02?24:40;
 renderScreen(c,{...DEFAULT_STATE,presetId,phase:'arriving',arrowMode:'steady',arrowPosition:side,customMessage:'X'} as typeof DEFAULT_STATE,0,'gangway');const p=ctx.getImageData(0,0,c.width,c.height).data,mat=[];
 for(let row=0;row<16;row++){let line='';for(let col=0;col<22;col++){const start=side==='left'?2:cols-24;const i=(Math.floor(y+(Math.floor((rows-16)/2)+row+.5)*pitch)*c.width+Math.floor(x+(start+col+.5)*pitch))*4;line+=p[i]<160&&p[i+1]>180&&p[i+2]<80?'1':'0';}mat.push(line)}all.push({presetId,side,mat});}return all});
 for(const {presetId,side,mat} of result){const center=mat[7];expect(center,`${presetId}/${side}`).toBe('1'.repeat(22));const sample=side==='right'?mat.map(x=>x.slice(0,14)):mat.map(x=>x.slice(8));expect(sample.filter(x=>x==='1'.repeat(14)).length).toBe(4);expect(mat[0].split('1').length-1).toBeLessThan(4)}
});
