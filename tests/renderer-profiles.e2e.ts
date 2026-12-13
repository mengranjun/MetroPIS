/** 验证环线、折叠线路图、邻站卡和连续灯带等车型版式。 */
import {test,expect} from '@playwright/test';
import {writeFile} from 'node:fs/promises';

test('04A02 shows a closed two-row ring and follows the selected circulation',async({page}, testInfo)=>{
  await page.goto('/');
  const result=await page.evaluate(async()=>{
    const {DEFAULT_STATE}=await import('/src/data.ts');const {renderScreen}=await import('/src/renderer.ts');
    const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d')!;
    const text:string[]=[];const draw=ctx.fillText.bind(ctx);
    ctx.fillText=((value:string,...args:any[])=>{text.push(value);(draw as any)(value,...args);}) as typeof ctx.fillText;
    renderScreen(canvas,{...DEFAULT_STATE,presetId:'04A02',direction:'内圈',ringDirection:'inner',terminal:'宜山路'},0,'overdoor');
    const pixels=ctx.getImageData(0,0,canvas.width,canvas.height).data;
    const purple=(x:number,y:number)=>{const p=(y*canvas.width+x)*4;return pixels[p]>55&&pixels[p]<160&&pixels[p+1]<95&&pixels[p+2]>90;};
    const rowSpans:number[]=[];
    for(let y=85;y<210;y++){let count=0;for(let x=70;x<1375;x++)if(purple(x,y))count++;if(count>900)rowSpans.push(y);}
    let closure=0;for(let y=115;y<184;y++)if(purple(1360,y))closure++;
    const image=canvas.toDataURL(),inner=text.includes('内圈');
    text.length=0;renderScreen(canvas,{...DEFAULT_STATE,presetId:'04A02',direction:'外圈',terminal:'宜山路'},0,'overdoor');
    return {ringRows:rowSpans.length>1&&Math.max(...rowSpans)-Math.min(...rowSpans)>50,closed:closure>50,inner,outer:text.includes('外圈'),image};
  });
  expect(result.ringRows).toBe(true);expect(result.closed).toBe(true);expect(result.inner).toBe(true);expect(result.outer).toBe(true);
  await writeFile(testInfo.outputPath('profile-04A02-ring.png'),Buffer.from(result.image.split(',')[1],'base64'));
});

test('08C04 draws both halves of its folded full route',async({page}, testInfo)=>{
  await page.goto('/');
  const result=await page.evaluate(async()=>{
    const {DEFAULT_STATE}=await import('/src/data.ts');const {renderScreen}=await import('/src/renderer.ts');
    const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d')!;const text:string[]=[];const draw=ctx.fillText.bind(ctx);
    ctx.fillText=((value:string,...args:any[])=>{text.push(value);(draw as any)(value,...args);}) as typeof ctx.fillText;
    renderScreen(canvas,{...DEFAULT_STATE,presetId:'08C04',nextStation:'人民广场',direction:'沈杜公路',terminal:'沈杜公路'},0,'overdoor');
    const pixels=ctx.getImageData(0,0,canvas.width,canvas.height).data;const spans:number[]=[];
    for(let y=85;y<210;y++){let count=0;for(let x=70;x<1375;x++){const p=(y*canvas.width+x)*4;if(pixels[p]<70&&pixels[p+1]>90&&pixels[p+1]<200&&pixels[p+2]>150)count++;}if(count>900)spans.push(y);}
    return {twoRows:spans.length>1&&Math.max(...spans)-Math.min(...spans)>50,first:text.includes('市光路'),last:text.includes('沈杜公路'),image:canvas.toDataURL()};
  });
  expect(result.twoRows).toBe(true);expect(result.first).toBe(true);expect(result.last).toBe(true);
  await writeFile(testInfo.outputPath('profile-08C04-folded.png'),Buffer.from(result.image.split(',')[1],'base64'));
});

test('16A01 keeps a three-station view with door and service information',async({page}, testInfo)=>{
  await page.goto('/');
  const result=await page.evaluate(async()=>{
    const {DEFAULT_STATE}=await import('/src/data.ts');const {renderScreen}=await import('/src/renderer.ts');
    const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d')!;const text:string[]=[];const lamps:number[]=[];
    const draw=ctx.fillText.bind(ctx),arc=ctx.arc.bind(ctx);
    ctx.fillText=((value:string,...args:any[])=>{text.push(value);(draw as any)(value,...args);}) as typeof ctx.fillText;
    ctx.arc=((x:number,y:number,r:number,...args:any[])=>{if(y>100&&y<190&&r>=15)lamps.push(x);(arc as any)(x,y,r,...args);}) as typeof ctx.arc;
    renderScreen(canvas,{...DEFAULT_STATE,presetId:'16A01',nextStation:'周浦东',nextStationEn:'Zhoupu East',terminal:'滴水湖',direction:'滴水湖'},0,'overdoor');
    return {lamps:lamps.length,stations:['罗山路','周浦东','鹤沙航城'].every(s=>text.includes(s)),service:text.some(t=>t.includes('普通车')),doors:text.some(t=>/开[左右]边门/.test(t)),terminal:text.some(t=>t.includes('滴水湖')),image:canvas.toDataURL()};
  });
  expect(result.lamps).toBe(3);expect(result.stations).toBe(true);expect(result.service).toBe(true);expect(result.doors).toBe(true);expect(result.terminal).toBe(true);
  await writeFile(testInfo.outputPath('profile-16A01-local.png'),Buffer.from(result.image.split(',')[1],'base64'));
});

test('continuous indicator maps light the track between stations while 06C03 uses single lamps',async({page})=>{
  await page.goto('/');
  const result=await page.evaluate(async()=>{
    const {DEFAULT_STATE,getRouteStations}=await import('/src/data.ts');const {renderScreen}=await import('/src/renderer.ts');
    const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d')!;let lamps=0;const arc=ctx.arc.bind(ctx);
    ctx.arc=((x:number,y:number,r:number,...args:any[])=>{if(y>=95&&y<=190&&r>=1&&r<=3)lamps++;(arc as any)(x,y,r,...args);}) as typeof ctx.arc;
    const counts:Record<string,number>={};
    for(const id of ['02A03','02A04','04A01','10A01','13A01','06C03']){lamps=0;const state={...DEFAULT_STATE,presetId:id};state.nextStation=getRouteStations(state)[2].zh;renderScreen(canvas,state,0,'overdoor');counts[id]=lamps;}
    return counts;
  });
  expect(result['02A03']).toBeGreaterThan(50);expect(result['02A04']).toBeGreaterThan(50);expect(result['04A01']).toBeGreaterThan(50);expect(result['10A01']).toBeGreaterThan(50);expect(result['13A01']).toBeGreaterThan(50);expect(result['06C03']).toBe(0);
});

test('01A06 uses five local stops, a door graphic and separate transfer/arrival cards',async({page}, testInfo)=>{
  await page.goto('/');
  const result=await page.evaluate(async()=>{
    const {DEFAULT_STATE}=await import('/src/data.ts');const {renderScreen}=await import('/src/renderer.ts');
    const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d')!;const text:string[]=[];let lamps=0;
    const draw=ctx.fillText.bind(ctx),arc=ctx.arc.bind(ctx);
    ctx.fillText=((value:string,...args:any[])=>{text.push(value);(draw as any)(value,...args);}) as typeof ctx.fillText;
    ctx.arc=((x:number,y:number,r:number,...args:any[])=>{if(y>120&&y<160&&r>=5&&r<=10)lamps++;(arc as any)(x,y,r,...args);}) as typeof ctx.arc;
    renderScreen(canvas,{...DEFAULT_STATE,presetId:'01A06',phase:'arriving',nextStation:'  汉中路',nextStationEn:'  Hanzhong Road',terminal:'  富锦路',direction:'富锦路'},0,'overdoor');
    const first={lamps,arrival:text.includes('到达站'),transfer:text.some(t=>t.includes('12 / 13')),paddedName:text.includes('  汉中路'),door:text.includes('本侧开门'),image:canvas.toDataURL()};
    text.length=0;lamps=0;
    renderScreen(canvas,{...DEFAULT_STATE,presetId:'01A06',nextStation:'富锦路',nextStationEn:'Fujin Road',terminal:'富锦路',direction:'富锦路'},0,'overdoor');
    return {...first,endLamps:lamps,endIncluded:text.includes('富锦路')};
  });
  expect(result.lamps).toBe(5);expect(result.arrival).toBe(true);expect(result.transfer).toBe(true);expect(result.paddedName).toBe(true);expect(result.door).toBe(true);expect(result.endLamps).toBe(5);expect(result.endIncluded).toBe(true);
  await writeFile(testInfo.outputPath('profile-01A06-local.png'),Buffer.from(result.image.split(',')[1],'base64'));
});

test('16A01 uses 到站 for its station heading in the arrival playback phase',async({page})=>{
  await page.goto('/');
  const result=await page.evaluate(async()=>{
    const {DEFAULT_STATE}=await import('/src/data.ts');const {renderScreen}=await import('/src/renderer.ts');
    const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d')!;const text:string[]=[];const draw=ctx.fillText.bind(ctx);
    ctx.fillText=((value:string,...args:any[])=>{text.push(value);(draw as any)(value,...args);}) as typeof ctx.fillText;
    renderScreen(canvas,{...DEFAULT_STATE,presetId:'16A01',phase:'arriving',nextStation:'周浦东',nextStationEn:'Zhoupu East'},0,'overdoor');
    return {arrival:text.some(t=>t.includes('到站')),next:text.some(t=>t.includes('下一站'))};
  });
  expect(result.arrival).toBe(true);expect(result.next).toBe(false);
});

test('padded custom station names keep the active marker in local and generic LCD profiles',async({page})=>{
  await page.goto('/');
  const result=await page.evaluate(async()=>{
    const {DEFAULT_STATE}=await import('/src/data.ts');const {renderScreen}=await import('/src/renderer.ts');
    const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d')!;let active=0;const text:string[]=[];
    const draw=ctx.fillText.bind(ctx),arc=ctx.arc.bind(ctx);let model='';
    ctx.fillText=((value:string,...args:any[])=>{text.push(value);(draw as any)(value,...args);}) as typeof ctx.fillText;
    ctx.arc=((x:number,y:number,r:number,...args:any[])=>{if(r===(model==='16A01'?22:9))active++;(arc as any)(x,y,r,...args);}) as typeof ctx.arc;
    const failures:string[]=[];
    for(model of ['01A06','16A01','14A01'])for(const nextStation of ['我的站','  我的站']){
      active=0;text.length=0;renderScreen(canvas,{...DEFAULT_STATE,presetId:model,nextStation,nextStationEn:'  My Station'},0,'overdoor');
      if(active!==1||!text.some(t=>t.includes(nextStation)))failures.push(`${model}/${JSON.stringify(nextStation)}:${active}`);
    }
    return failures;
  });
  expect(result).toEqual([]);
});

test('04A02 keeps a custom terminal visible alongside its circulation',async({page})=>{
  await page.goto('/');
  const result=await page.evaluate(async()=>{
    const {DEFAULT_STATE}=await import('/src/data.ts');const {renderScreen}=await import('/src/renderer.ts');
    const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d')!;const text:string[]=[];const draw=ctx.fillText.bind(ctx);
    ctx.fillText=((value:string,...args:any[])=>{text.push(value);(draw as any)(value,...args);}) as typeof ctx.fillText;
    renderScreen(canvas,{...DEFAULT_STATE,presetId:'04A02',direction:'内圈',ringDirection:'inner',showTerminal:true,terminal:'  我的终点'},0,'overdoor');
    return {terminal:text.some(t=>t.includes('  我的终点')),circulation:text.includes('内圈')};
  });
  expect(result.terminal).toBe(true);expect(result.circulation).toBe(true);
});

test('16A01 marks both preceding stations as passed at either terminal',async({page})=>{
  await page.goto('/');
  const result=await page.evaluate(async()=>{
    const {DEFAULT_STATE}=await import('/src/data.ts');const {renderScreen}=await import('/src/renderer.ts');
    const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d')!;const frames:number[][][]=[];
    for(const terminal of ['滴水湖','龙阳路']){
      renderScreen(canvas,{...DEFAULT_STATE,presetId:'16A01',nextStation:terminal,terminal,direction:terminal},0,'overdoor');
      frames.push([185,430,675].map(x=>Array.from(ctx.getImageData(x,143,1,1).data).slice(0,3)));
    }
    return frames;
  });
  for(const frame of result)expect(frame).toEqual([[205,69,70],[205,69,70],[227,186,57]]);
});

test('continuous strip names clear their interchange numbers even at long stations', async ({ page }) => {
  await page.goto('/');
  const overlaps = await page.evaluate(async () => {
    const { DEFAULT_STATE, selectPreset } = await import('/src/data.ts');
    const { renderScreen } = await import('/src/renderer.ts');
    const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d')!;
    const fill = ctx.fillText.bind(ctx);
    const errors: string[] = [];
    const bottom = new Map<number, number>();
    ctx.fillText = (text, ...args) => {
      const [x, y] = args;
      if (y > 120 && y < 230) {
        const metrics = ctx.measureText(text);
        if (y - metrics.actualBoundingBoxAscent < (bottom.get(x) ?? 0) - 1) errors.push(text);
        bottom.set(x, y + metrics.actualBoundingBoxDescent);
      }
      fill(text, ...args);
    };
    for (const id of ['01A05','02A03','10A01','13A01','14A01']) {
      bottom.clear();
      renderScreen(canvas, {...selectPreset(DEFAULT_STATE, id), displayPresetId:'02A03'}, 0, 'overdoor');
    }
    return errors;
  });
  expect(overlaps).toEqual([]);
});

test('manual neighbors with matching names keep their own captions and only the middle stop is active', async ({page}) => {
  await page.goto('/');
  const samples = await page.evaluate(async () => {
    const { DEFAULT_STATE } = await import('/src/data.ts');
    const { renderScreen } = await import('/src/renderer.ts');
    const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d')!;
    const fill = ctx.fillText.bind(ctx), arc = ctx.arc.bind(ctx);
    const text: string[] = [], active: number[] = [];
    ctx.fillText = (str, ...args) => { text.push(str); fill(str, ...args); };
    ctx.arc = (x,y,r,...args) => {
      if ((r === 9 || r === 22) && y >= 120 && y <= 155) active.push(x);
      arc(x,y,r,...args);
    };
    return ['01A06','16A01','02A03','04A02','02A05'].map(displayPresetId => {
      active.length = 0;
      text.length = 0;
      const scene = {...DEFAULT_STATE, displayPresetId, neighborMode:'custom' as const,
        previousStation:'同名站', nextStation:'同名站', followingStation:'同名站',
        previousStationEn:'Previous', nextStationEn:'Here', followingStationEn:'Following'};
      renderScreen(canvas, scene, 0, 'overdoor');
      return {displayPresetId, active:[...active], names:['Previous','Here','Following'].filter(s => text.includes(s))};
    });
  });
  for (const sample of samples) {
    expect(sample.active, sample.displayPresetId).toHaveLength(1);
    expect(sample.names, sample.displayPresetId).toHaveLength(3);
    if (sample.displayPresetId === '16A01') expect(sample.active[0]).toBe(430);
  }
});

test('a custom journey stays inside its information card in the combined export', async ({ page }) => {
  await page.goto('/');
  const boxes = await page.evaluate(async () => {
    const { DEFAULT_STATE } = await import('/src/data.ts');
    const { renderScreen } = await import('/src/renderer.ts');
    const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d')!;
    const fill = ctx.fillText.bind(ctx);
    const boxes: number[][] = [];
    ctx.fillText = (text, ...args) => {
      const [x,y,maxWidth] = args;
      if (y > 950 && text.includes('国际机场')) {
        const half = Math.min(maxWidth ?? Infinity, ctx.measureText(text).width) / 2;
        boxes.push([x - half, x + half]);
      }
      fill(text, ...args);
    };
    renderScreen(canvas, {...DEFAULT_STATE, neighborMode:'custom', previousStation:'国际机场第一航站楼',
      followingStation:'国际机场第二航站楼'}, 0, 'all');
    return boxes;
  });
  expect(boxes).toHaveLength(2);
  expect(boxes.every(([l, r]) => l > 651 && r < 1842)).toBe(true);
});
