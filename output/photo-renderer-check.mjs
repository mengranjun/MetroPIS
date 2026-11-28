/** 生成实拍修正阶段的连接处屏和电视对照截图。 */
import { chromium } from '@playwright/test';
const browser = await chromium.launch({channel:'chrome',headless:true});
const page = await browser.newPage({viewport:{width:1460,height:1050}});
const errors=[]; page.on('pageerror',e=>errors.push(e.message));
await page.goto('http://127.0.0.1:5173/');
await page.evaluate(async()=>{
 const {renderScreen}=await import('/src/renderer.ts');
 const {DEFAULT_STATE}=await import('/src/data.ts');
 document.body.replaceChildren();document.body.style.cssText='margin:0;background:#ddd;display:grid;gap:16px;align-content:start;padding:10px;';
 for(const [scope,time] of [['gangway',0],['tv',0],['gangway',8]]){
 const c=document.createElement('canvas');renderScreen(c,DEFAULT_STATE,time,scope);c.dataset.scope=scope;c.style.cssText='display:block;max-width:100%;';document.body.append(c);
 }
});
await page.screenshot({path:'output/photo-renderer-check.png',fullPage:true});
console.log(JSON.stringify({errors}));
await browser.close();
