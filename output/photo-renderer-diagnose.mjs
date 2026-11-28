/** 检查切换左右开门时 LED 尾部取样区域的像素变化。 */
import { chromium } from '@playwright/test';
const browser=await chromium.launch({channel:'chrome',headless:true});const page=await browser.newPage();await page.goto('http://127.0.0.1:5173/');
console.log(await page.evaluate(async()=>{const {renderScreen}=await import('/src/renderer.ts');const{DEFAULT_STATE}=await import('/src/data.ts');const c=document.createElement('canvas');const capture=side=>{renderScreen(c,{...DEFAULT_STATE,doorSide:side},8,'gangway');return Array.from(c.getContext('2d').getImageData(1307,34,80,110).data)};renderScreen(c,DEFAULT_STATE,0,'tv');const a=capture('left'),b=capture('right');const diff=[];for(let i=0;i<a.length;i+=4){if(a[i]!==b[i]||a[i+1]!==b[i+1]||a[i+2]!==b[i+2]){diff.push({x:1307+(i/4)%80,y:34+Math.floor(i/4/80),a:a.slice(i,i+4),b:b.slice(i,i+4)});}}return {length:diff.length,diff:diff.slice(0,10)};}));await browser.close();

