/** 检查 LED 英文在小数滚动位置仍保持相邻字母间隔。 */
import {test,expect} from '@playwright/test';

test('fractional scrolling keeps a visible unlit gap between r and i',async({page})=>{
  await page.goto('/');
  const result=await page.evaluate(async()=>{
    const {sevenRowEnglish}=await import('/src/led-font.ts');
    const canvas=document.createElement('canvas');canvas.width=30;canvas.height=7;
    const ctx=canvas.getContext('2d')!;
    sevenRowEnglish('ri')!.draw(ctx,.5,0);
    const p=ctx.getImageData(0,0,30,7).data;
    return [6,7].map(x=>Array.from({length:7},(_,y)=>p[(y*30+x)*4+3]).every(a=>a<108));
  });
  expect(result).toEqual([true,true]);
});
