import { expect,test } from '@playwright/test';

function wav(sample:number) {
  const data = Buffer.alloc(44 + 2400 * 2);
  for (const [offset,tag] of [[0,'RIFF'],[8,'WAVEfmt '],[36,'data']] as const) data.write(tag,offset);
  data.writeUInt32LE(data.length-8,4);data.writeUInt32LE(16,16);data.writeUInt16LE(1,20);data.writeUInt16LE(1,22);
  data.writeUInt32LE(24000,24);data.writeUInt32LE(48000,28);data.writeUInt16LE(2,32);data.writeUInt16LE(16,34);data.writeUInt32LE(4800,40);
  for(let i=44;i<data.length;i+=2)data.writeInt16LE(sample,i);
  return data;
}

test('station cards compare fresh takes, adopt exact audio for AI and queue, and travel in a complete project',async({page,browser}, info)=>{
  const posts:string[]=[];
  await page.route('**/api/voice-clone/status',r=>r.fulfill({json:{configured:true,status:'ready'}}));
  await page.route('**/api/voice-clone',r=>{
    posts.push(r.request().postDataJSON().text);
    return r.fulfill({contentType:'audio/wav',body:wav(posts.length*1000)});
  });
  await page.goto('/');
  await page.evaluate(async data=>{
    const {saveVoiceProfile,selectVoiceProfile}=await import('/src/voice-profiles.ts');
    const bytes=Uint8Array.from(atob(data),c=>c.charCodeAt(0));
    await saveVoiceProfile({id:'voice-en',name:'English test',note:'',language:'en-US',transcript:'Voice',updatedAt:1,
      file:new File([bytes],'v.wav',{type:'audio/wav'})},false);
    await selectVoiceProfile('en-US','voice-en');
  },wav(100).toString('base64'));
  await page.getByRole('tab',{name:'声音',exact:true}).click();
  await page.getByText('站名发音卡',{exact:true}).click();
  await page.getByLabel('英文朗读名',{exact:true}).fill('Sen tree Avenue');
  await page.getByRole('button',{name:'生成英文样本 A'}).click();
  await page.getByRole('button',{name:'试听英文样本 A'}).click();
  await expect(page.getByLabel('发音样本播放器')).toBeVisible();
  await page.getByRole('button',{name:'生成英文样本 B'}).click();
  await page.getByRole('button',{name:'采用英文样本 B'}).click();
  await expect(page.getByRole('button',{name:/试听已采用的英文样本/})).toBeVisible();
  expect(posts).toEqual(['Sen tree Avenue','Sen tree Avenue']);
  await page.getByRole('tab',{name:'动画',exact:true}).click();
  await expect(page.getByLabel('发音样本播放器')).toHaveCount(0);
  const rendered = await page.evaluate(async()=>{
    const s=JSON.parse(localStorage.getItem('sh-pis-studio-v1')!);
    const {prepareClonedScene}=await import('/src/voice-clone.ts');
    const {loadVoiceProfiles,getActiveVoiceProfiles}=await import('/src/voice-profiles.ts');
    const {prepareQueueAudio}=await import('/src/mixed-queue-audio.ts');
    const {getSceneAudioContext}=await import('/src/timeline-audio.ts');
    const {loadPronunciationClip}=await import('/src/pronunciation-clips.ts');
    const p=getActiveVoiceProfiles(await loadVoiceProfiles()),id=s.pronunciations[0].readings['en-US'].clipId;
    const stored=await loadPronunciationClip(id);
    const pure=await prepareClonedScene({...s,transferMode:'off',aiSpeechTemplates:{[s.presetId]:{nextEn:'{stationEn}'}}},p,new AbortController().signal);
    const prefix = new Uint8Array(await stored!.arrayBuffer());
    for(let i=44;i<prefix.length;i++)prefix[i]=0;
    const ctx=getSceneAudioContext({...s,transferMode:'off'});
    const mixed=await prepareQueueAudio({aiSupplement:{next:true},assets:[{id:'a',name:'next.wav',importedAt:0,lastModified:0,blob:new Blob([prefix]),
      metadata:{note:'',language:'',line:'',preset:'',recordedAt:''}}],queue:[{assetId:'a', id:'row',enabled:true,volume:1,delayBefore:0,note:'Next station'}]},
      {...ctx,doorSide:undefined}, {profiles:{}});
    return {id,spoken:s.pronunciations[0].readings['en-US'].text,display:s.nextStationEn,
      pure:new DataView(await pure!.file.arrayBuffer()).getInt16(44,true),
      mixed:new DataView(await mixed.file!.arrayBuffer()).getInt16(44+4800+64,true),missing:mixed.missing};
  });
  expect(rendered).toMatchObject({spoken:'Sen tree Avenue',display:'Century Avenue',pure:2000,missing:[]});
  expect(Math.abs(rendered.mixed-2000)).toBeLessThan(2);
  expect(posts).toHaveLength(2);
  const pending=page.waitForEvent('download');
  await page.getByRole('button',{name:'保存完整项目',exact:true}).click();
  const path=info.outputPath('station.pisp');await (await pending).saveAs(path);
  const fresh=await browser.newContext({baseURL:new URL(page.url()).origin});
  try {
    const target=await fresh.newPage();await target.goto('/');
    target.once('dialog',d=>d.accept());
    await target.locator('input[type=file][accept*=".pisp"]').setInputFiles(path);
    await expect(target.getByRole('status').filter({hasText:'完整项目已载入'})).toBeVisible();
    const value=await target.evaluate(async id=>{
      const {loadPronunciationClip}=await import('/src/pronunciation-clips.ts');
      return new DataView(await (await loadPronunciationClip(id))!.arrayBuffer()).getInt16(44,true);
    },rendered.id);
    expect(value).toBe(2000);
  }finally{await fresh.close();}
});

test('adopting another take only changes the station inside a full AI sentence',async({page})=>{
  const posts:string[]=[];
  await page.route('**/api/voice-clone/status',r=>r.fulfill({json:{configured:true,status:'ready'}}));
  await page.route('**/api/voice-clone',r=>{
    posts.push(r.request().postDataJSON().text);
    return r.fulfill({contentType:'audio/wav',body:wav(1000*posts.length)});
  });
  await page.goto('/');
  const result=await page.evaluate(async({one,two})=>{
    const {prepareClonedScene}=await import('/src/voice-clone.ts');
    const {savePronunciationClips}=await import('/src/pronunciation-clips.ts');
    const {DEFAULT_STATE}=await import('/src/data.ts');
    const file=(s:string)=>new File([Uint8Array.from(atob(s),c=>c.charCodeAt(0))],'test.wav',{type:'audio/wav'});
    const profiles={'en-US': {id:'profile',name:'speaker',note:'',language:'en-US',transcript:'sample',updatedAt:1,file:file(one)}};
    const make=async(data:string)=>{
      const id=crypto.randomUUID();await savePronunciationClips([{id,blob:file(data)}]);
      const state={...DEFAULT_STATE, transferMode:'off',aiSpeechTemplates:{[DEFAULT_STATE.presetId]:{nextEn:'Approaching {stationEn}. Exit right.'}},
        pronunciations:[{line:'6',station:'世纪大道',readings:{'en-US':{text:'Century',clipId:id}}}]};
      const out=await prepareClonedScene(state,profiles,new AbortController().signal);
      const v=new DataView(await out!.file.arrayBuffer());
      return [0,1,2].map(block=>v.getInt16(44+4800*block+64,true));
    };
    return [await make(one),await make(two)];
  },{one:wav(4000).toString('base64'),two:wav(6000).toString('base64')});
  expect(posts).toEqual(['Approaching','. Exit right.']);
  expect(result).toEqual([[1000,4000,2000],[1000,6000,2000]]);
});
