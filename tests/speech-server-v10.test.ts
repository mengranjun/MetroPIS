/** 验证本机语音接口及 Windows 语音合成行为。 */
import {afterEach, describe, expect, test, vi} from 'vitest';
import type {Server} from 'node:http';
import {createApp} from '../server/index.mjs';

const running:{app:any;server:Server}[]=[];
async function serve(options:Record<string,unknown>={}){
 const app=await createApp({serveFrontend:false,...options});
 const server=await new Promise<Server>(resolve=>{const listener=app.listen(0,'127.0.0.1',()=>resolve(listener));});
 running.push({app,server});const address=server.address();if(!address||typeof address==='string')throw Error('No address');
 return `http://127.0.0.1:${address.port}`;
}
afterEach(async()=>{for(const {app,server} of running.splice(0)){await app.locals.dispose();server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));}});
const post=(url:string,body:unknown,signal?:AbortSignal)=>fetch(`${url}/api/speech`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal});

describe('local speech audio for station fallback',()=>{
 test('validates text and same-origin access before synthesizing',async()=>{
  const synthesize=vi.fn();const url=await serve({speechSynthesize:synthesize});
  for(const body of [{text:''},{text:'x'.repeat(2001)},{text:4},{text:'hello',language:'not-a-language!'},{text:'x\u0000'}])expect((await post(url,body)).status).toBe(400);
  const foreign=await fetch(`${url}/api/speech`,{method:'POST',headers:{'Content-Type':'application/json',Origin:'https://foreign.example'},body:JSON.stringify({text:'站名'})});expect(foreign.status).toBe(403);expect(synthesize).not.toHaveBeenCalled();
 });
 test('passes literal Unicode and shell-looking text as data and returns a WAV',async()=>{
  const wav=Buffer.alloc(46);wav.write('RIFF');wav.write('WAVE',8);
  const synthesize=vi.fn(async()=>wav);const url=await serve({speechSynthesize:synthesize});
  const text='巨峰路 "Current Station" $(never-run)';const response=await post(url,{text,language:'zh-CN'});
  expect(response.status).toBe(200);expect(response.headers.get('Content-Type')).toContain('audio/wav');expect(Buffer.from(await response.arrayBuffer())).toEqual(wav);
  expect(synthesize.mock.calls[0][0]).toEqual({text,language:'zh-CN'});
 });
 test('returns a useful system voice error instead of a silent success',async()=>{
  const url=await serve({speechSynthesize:async()=>{throw Error('此语言没有可用的系统语音，请改为跳过或导入录音。');}});
  const response=await post(url,{text:'当前站'});expect(response.status).toBe(503);expect((await response.json()).error).toMatch(/系统语音/);
 });
 test('times out synthesis and aborts its pending operation',async()=>{
  let aborted=false;const url=await serve({speechTimeoutMs:30,speechSynthesize:(_input:unknown,signal:AbortSignal)=>new Promise((_resolve,reject)=>signal.addEventListener('abort',()=>{aborted=true;reject(signal.reason);},{once:true}))});
  const response=await post(url,{text:'当前站'});expect(response.status).toBe(504);expect(aborted).toBe(true);
 });
 test('cancels a synthesis when its client disconnects',async()=>{
  let started=false,aborted=false;const url=await serve({speechSynthesize:(_input:unknown,signal:AbortSignal)=>new Promise((_resolve,reject)=>{started=true;signal.addEventListener('abort',()=>{aborted=true;reject(signal.reason);},{once:true});})});
  const controller=new AbortController();const pending=post(url,{text:'当前站'},controller.signal).catch(()=>undefined);
  await vi.waitFor(()=>expect(started).toBe(true));controller.abort();await pending;await vi.waitFor(()=>expect(aborted).toBe(true));
 });
 test.skipIf(process.platform!=='win32')('identifies the requested language when Windows has no usable voice',async()=>{
  const url=await serve();
  const response=await post(url,{text:'Station announcement',language:'zxx'});
  expect(response.status).toBe(503);
  expect((await response.json()).error).toMatch(/zxx.*系统语音.*导入录音/);
 });
 test.skipIf(process.platform!=='win32')('synthesizes actual Chinese and English system speech without playing to speakers',async()=>{
  const url=await serve();for(const [text,language] of [['龙阳路','zh-CN'],['Current Station: Longyang Road.','en-US']]){
   const response=await post(url,{text,language});expect(response.status,await response.clone().text().then(t=>t.slice(0,200))).toBe(200);
   const wav=Buffer.from(await response.arrayBuffer());expect(wav.subarray(0,4).toString()).toBe('RIFF');expect(wav.subarray(8,12).toString()).toBe('WAVE');expect(wav.length).toBeGreaterThan(1000);
  }
 },20000);
});
