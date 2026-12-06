/** 校验站名语音合成请求，限制并发及超时，并调用本机语音引擎。 */
import express from 'express';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';

const errorWithStatus=(status,message)=>Object.assign(new Error(message),{status});
const aborted=()=>errorWithStatus(499,'系统语音合成已取消。');
const noUsableVoiceExitCode=2;

/** Installed Windows voices, plain Unicode via stdin, WAV returned without playing. */
export function synthesizeSpeech(input, signal) {
  if(signal?.aborted)return Promise.reject(signal.reason||aborted());
  if(process.platform!=='win32')return Promise.reject(errorWithStatus(503,'本机系统语音合成目前需要 Windows，请导入实录或将不匹配项设为跳过。'));
  return new Promise((resolve,reject)=>{
    const binary=join(process.env.SystemRoot||'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
    const child=spawn(binary,['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',fileURLToPath(new URL('./speech.ps1',import.meta.url))],{windowsHide:true,shell:false,stdio:['pipe','pipe','ignore']});
    const chunks=[];let size=0,overflow=false;
    const cancel=()=>child.kill('SIGKILL');
    signal?.addEventListener('abort',cancel,{once:true});
    const cleanup=()=>signal?.removeEventListener('abort',cancel);
    child.stdout.on('data',chunk=>{size+=chunk.length;if(size>32*1024*1024){overflow=true;child.kill('SIGKILL');}else chunks.push(chunk);});
    child.stdin.on('error',()=>{});
    child.once('error',()=>{cleanup();reject(errorWithStatus(503,'无法启动本机系统语音，请确认 Windows PowerShell 可用。'));});
    child.once('close',code=>{
      cleanup();
      if(signal?.aborted){reject(signal.reason||aborted());return;}
      if(overflow){reject(errorWithStatus(413,'生成的系统语音过长，请缩短替代文字。'));return;}
      if(code===noUsableVoiceExitCode){reject(errorWithStatus(503,`本机没有可用于 ${input.language} 的系统语音，请安装对应语言的 Windows 语音包、将该项设为跳过或导入录音。`));return;}
      if(code!==0){reject(errorWithStatus(503,'本机系统语音生成失败，请改为跳过或导入录音。'));return;}
      const wave=Buffer.from(Buffer.concat(chunks).toString('ascii').trim(),'base64');
      if(wave.length<44||wave.toString('ascii',0,4)!=='RIFF'||wave.toString('ascii',8,12)!=='WAVE'){reject(errorWithStatus(503,'系统语音没有生成有效 WAV，请重试。'));return;}
      resolve(wave);
    });
    child.stdin.end(JSON.stringify(input),'utf8');
    if(signal?.aborted)cancel();
  });
}

export function installSpeechRoutes(app,{synthesize=synthesizeSpeech,timeoutMs=30000,maxConcurrent=2}={}) {
  const jobs=new Set();let disposed=false;
  const parse=express.json({limit:'16kb',strict:true});
  app.post('/api/speech',(req,res,next)=>{
    if(!req.is('application/json')){res.status(415).json({error:'系统语音请求需要 JSON。'});return;}
    parse(req,res,error=>{if(error)res.status(error.status===413?413:400).json({error:'系统语音请求格式无效或文字过长。'});else next();});
  },async(req,res)=>{
    if(disposed){res.status(503).json({error:'系统语音服务正在关闭。'});return;}
    const {text,language='zh-CN'}=req.body||{};
    if(typeof text!=='string'||!text.trim()||text.length>2000||/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(text)||typeof language!=='string'||!/^[a-z]{2,3}(?:-[a-z0-9]{2,8}){0,3}$/i.test(language)){
      res.status(400).json({error:'请输入1–2000字的有效替代文字与语言代码。'});return;
    }
    if(jobs.size>=maxConcurrent){res.status(429).json({error:'系统语音正在生成，请稍后重试。'});return;}
    const controller=new AbortController();let finish;
    const job={controller,done:new Promise(resolve=>{finish=resolve;})};jobs.add(job);
    const timer=setTimeout(()=>controller.abort(errorWithStatus(504,'系统语音合成超时，请缩短文字后重试。')),timeoutMs);
    const disconnect=()=>{if(!res.writableFinished)controller.abort(aborted());};
    res.once('close',disconnect);req.once('aborted',disconnect);
    try {
      const wave=await new Promise((resolve,reject)=>{
        const cancel=()=>reject(controller.signal.reason||aborted());
        controller.signal.addEventListener('abort',cancel,{once:true});
        Promise.resolve().then(()=>synthesize({text,language},controller.signal)).then(resolve,reject).finally(()=>controller.signal.removeEventListener('abort',cancel));
      });
      if(!controller.signal.aborted&&!res.destroyed)res.type('audio/wav').send(wave);
    } catch(error){if(!res.destroyed&&!res.headersSent)res.status(error.status||503).json({error:error.message||'系统语音生成失败。'});}
    finally{clearTimeout(timer);res.off('close',disconnect);req.off('aborted',disconnect);jobs.delete(job);finish();}
  });
  return async()=>{disposed=true;for(const job of jobs)job.controller.abort(aborted());await Promise.allSettled([...jobs].map(job=>job.done));};
}
