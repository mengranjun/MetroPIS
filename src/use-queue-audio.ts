/** 按当前站点和报站阶段生成音频，并取消已过期的准备任务。 */
import {useEffect,useState} from 'react';
import {renderAudioQueue,resolveAudioQueue,type AudioLibraryState,type AudioQueueContext} from './audio-library';

export interface AppliedQueueAudio {
  library:AudioLibraryState;
  context?:AudioQueueContext;
  file:File|null;
}
type Status='idle'|'preparing'|'ready'|'empty'|'error';
type Result={applied:AppliedQueueAudio;key:string;file:File|null;status:Status;error:string};

/** A result belongs to one immutable applied snapshot and scene. Old scenes never leak audio. */
export function useQueueAudio(applied:AppliedQueueAudio|null,context:AudioQueueContext){
  const key=JSON.stringify(context);
  const [result,setResult]=useState<Result|null>(null);
  const seed=applied&&JSON.stringify(applied.context)===key;
  const empty=applied&&!resolveAudioQueue(applied.library.queue,context).length;
  useEffect(()=>{
    // 场景或队列变化时丢弃旧快照，避免其中的音频 Blob 长期滞留内存。
    setResult(null);
    if(!applied||seed||empty)return;
    const controller=new AbortController();
    renderAudioQueue(applied.library.assets,applied.library.queue,controller.signal,undefined,context).then(file=>{
      if(!controller.signal.aborted)setResult({applied,key,file,status:'ready',error:''});
    }).catch(error=>{
      if(!controller.signal.aborted)setResult({applied,key,file:null,status:'error',error:error instanceof Error?error.message:'队列音源生成失败。'});
    });
    return()=>controller.abort();
  },[applied,key,seed,empty]);
  if(!applied)return{file:null,status:'idle' as Status,error:''};
  if(empty)return{file:null,status:'empty' as Status,error:''};
  if(seed)return{file:applied.file,status:applied.file?'ready' as Status:'empty' as Status,error:''};
  if(result?.applied===applied&&result.key===key)return result;
  return{file:null,status:'preparing' as Status,error:''};
}
