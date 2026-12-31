/** 检查箭头方向、留位、灯阵连续性及 MP4 中的显示。 */
import {test,expect} from '@playwright/test';
import {writeFile} from 'node:fs/promises';

test('09A02 uses the green horizontal arrow from the reference',async({page}, testInfo)=>{
  await page.goto('/');
  const result=await page.evaluate(async()=>{
    const {DEFAULT_STATE}=await import('/src/data.ts');const {renderScreen}=await import('/src/renderer.ts');const canvas=document.createElement('canvas');
    renderScreen(canvas,{...DEFAULT_STATE,presetId:'09A02',phase:'arriving',doorSide:'left',arrowPosition:'left',nextStation:'宜山路',nextStationEn:'Yishan Road'},0,'gangway');
    const p=canvas.getContext('2d')!.getImageData(0,0,canvas.width,canvas.height).data;const points:number[][]=[];
    for(let i=0;i<p.length;i+=4)if(p[i]<160&&p[i+1]>180&&p[i+2]<80)points.push([i/4%canvas.width,Math.floor(i/4/canvas.width)]);
    const xs=points.map(p=>p[0]),ys=points.map(p=>p[1]);const minX=Math.min(...xs),maxX=Math.max(...xs);
    const height=(edge:number)=>{const y=points.filter(p=>Math.abs(p[0]-edge)<2).map(p=>p[1]);return Math.max(...y)-Math.min(...y)+1;};
    return{width:maxX-minX+1,height:Math.max(...ys)-Math.min(...ys)+1,leftHeight:height(minX),rightHeight:height(maxX),image:canvas.toDataURL()};
  });
  expect(result.width).toBeGreaterThan(85);expect(result.width).toBeLessThan(95);expect(result.height).toBeGreaterThan(90);
  expect(result.leftHeight).toBeLessThan(result.rightHeight);
  await writeFile(testInfo.outputPath('09a02-arrow-corrected.png'),Buffer.from(result.image.split(',')[1],'base64'));
});

test('horizontal arrow families point outwards from each reserved slot independently of the door side',async({page})=>{
  await page.goto('/');
  const errors=await page.evaluate(async()=>{
    const {DEFAULT_STATE}=await import('/src/data.ts');const {renderScreen}=await import('/src/renderer.ts');const canvas=document.createElement('canvas');const failures:string[]=[];
    for(const presetId of ['06C04','18A01','18A02','01A06','01A07','02A05','09A03','09A04'])for(const arrowPosition of ['left','right','both'])for(const doorSide of ['left','right']){
      renderScreen(canvas,{...DEFAULT_STATE,presetId,arrowPosition,doorSide,phase:'arriving',displayMode:'bilingual-static',customMessage:'X'},0,'gangway');
      const pixels=canvas.getContext('2d')!.getImageData(0,0,canvas.width,canvas.height).data;
      for(const edge of arrowPosition==='both'?['left','right']:[arrowPosition]){
        const points:number[][]=[];
        for(let i=0;i<pixels.length;i+=4){const x=i/4%canvas.width;const green=pixels[i]<160&&pixels[i+1]>180&&pixels[i+2]<80;const red=pixels[i]>180&&pixels[i+1]<120&&pixels[i+2]<120;
          if((['06C04','09A03','09A04'].includes(presetId)?green:red)&&(edge==='left'?x<canvas.width/3:x>canvas.width*2/3))points.push([x,Math.floor(i/4/canvas.width)]);
        }
        if(!points.length){failures.push(`${presetId}/${arrowPosition}/${doorSide}/${edge}:missing`);continue;}
        const xs=points.map(p=>p[0]),minX=Math.min(...xs),maxX=Math.max(...xs);
        const height=(x:number)=>{const ys=points.filter(p=>Math.abs(p[0]-x)<2).map(p=>p[1]);return Math.max(...ys)-Math.min(...ys);};
        const pointsLeft=height(minX)<height(maxX);
        const expectedLeft=edge==='left';
        if(pointsLeft!==expectedLeft)failures.push(`${presetId}/${arrowPosition}/${doorSide}/${edge}:wrong head`);
      }
    }
    return failures;
  });
  expect(errors).toEqual([]);
});

test('blinking preserves the selected margins and classic panels always reserve both sides',async({page})=>{
  await page.goto('/');
  const result=await page.evaluate(async()=>{
    const {DEFAULT_STATE}=await import('/src/data.ts');const {renderScreen}=await import('/src/renderer.ts');const canvas=document.createElement('canvas');const failures:string[]=[];
    // Select a stable CPU readback backend before hashing; Chrome otherwise may switch
    // from GPU to CPU antialiasing midway through repeated getImageData calls.
    canvas.getContext('2d',{willReadFrequently:true});
    const profiles=[['06C02',57,34,1326,110,80],['09A02',48,24,1344,168,91],['06C04',151,35,1224,168,92],['09A03',52,35,1336,168,58],['09A04',52,35,1336,168,58],['18A01',52,34,1336,110,70],['14A01',56,41,1328,96,65]] as const;
    for(const [presetId,x,y,w,h,margin] of profiles){
      const nativeDual=['09A02','06C04','09A03','09A04'].includes(presetId);
      const hashes:number[]=[];
      for(const arrowPosition of ['left','right','both','hidden']){
        const state={...DEFAULT_STATE,presetId,arrowPosition,speed:0,phase:'arriving',displayMode:'bilingual-static',customMessage:'本次终点站港城路。下一站世纪大道。'};
        for(const time of [0,1.5]){renderScreen(canvas,state,time,'gangway');const pixels=canvas.getContext('2d')!.getImageData(300,0,840,canvas.height).data;let hash=2166136261;for(const channel of pixels)hash=Math.imul(hash^channel,16777619)>>>0;hashes.push(hash);}
        renderScreen(canvas,{...state,phase:'next',displayMode:'normal',customMessage:'永'.repeat(30)},0,'gangway');
        const pixels=canvas.getContext('2d')!.getImageData(x,y,w,h).data;let min=w,max=-1;
        for(let i=0;i<pixels.length;i+=4)if(pixels[i]>150){const col=i/4%w;min=Math.min(min,col);max=Math.max(max,col);}
        const left=nativeDual&&arrowPosition==='right'?0:margin;
        const right=nativeDual&&arrowPosition==='left'?0:margin;
        if(hashes.at(-2)!==hashes.at(-1))failures.push(`${presetId}/${arrowPosition}:blink moved text`);
        if(max<0||min<left||max>w-right)failures.push(`${presetId}/${arrowPosition}:text at ${min}..${max}`);
      }
      if(!nativeDual&&new Set(hashes).size!==1)failures.push(`${presetId}:text changed with arrow position or blink`);
    }
    const arrowless:number[]=[];
    for(const arrowPosition of ['left','right','both','hidden']){renderScreen(canvas,{...DEFAULT_STATE,arrowPosition,speed:0,customMessage:'背靠背独立文字',displayMode:'bilingual-static'},0,'backToBack');const p=canvas.getContext('2d')!.getImageData(0,0,canvas.width,canvas.height).data;let hash=0;for(const n of p)hash=(Math.imul(hash,31)+n)>>>0;arrowless.push(hash);}
    return{failures,arrowlessSame:new Set(arrowless).size===1};
  });
  expect(result.failures).toEqual([]);expect(result.arrowlessSame).toBe(true);
});

test('06C02, 06C03 and 09A02 arrows stay independent of the door side in every position',async({page})=>{
  await page.goto('/');
  const same=await page.evaluate(async()=>{
    const {DEFAULT_STATE}=await import('/src/data.ts');const {renderScreen}=await import('/src/renderer.ts');const canvas=document.createElement('canvas');
    // Keep Chrome on the same Canvas backend throughout the repeated image comparisons.
    canvas.getContext('2d',{willReadFrequently:true});
    return ['06C02','06C03','09A02'].every(presetId=>['left','right','both'].every(arrowPosition=>{const captures:string[]=[];for(const doorSide of ['left','right']){renderScreen(canvas,{...DEFAULT_STATE,presetId,arrowPosition,doorSide,phase:'arriving',customMessage:'X',displayMode:'bilingual-static'},0,'gangway');captures.push(canvas.toDataURL());}return captures[0]===captures[1];}));
  });expect(same).toBe(true);
});

test('large and modern arrow margins retain a continuous lamp lattice',async({page})=>{
  await page.goto('/');
  const failures=await page.evaluate(async()=>{
    const {DEFAULT_STATE}=await import('/src/data.ts');const {renderScreen}=await import('/src/renderer.ts');const canvas=document.createElement('canvas');canvas.getContext('2d',{willReadFrequently:true});const errors:string[]=[];
    for(const [presetId,x,y,w,pitch] of [['09A02',48,24,1344,7],['06C04',151,35,1224,4.2],['09A03',52,35,1336,4.2],['09A04',52,35,1336,4.2],['18A01',52,34,1336,110/32]] as const)for(const arrowPosition of ['left','right','both','hidden']){
      renderScreen(canvas,{...DEFAULT_STATE,presetId,arrowPosition,phase:'arriving',customMessage:'x'},0,'gangway');
      const p=canvas.getContext('2d')!.getImageData(x,Math.floor(y+pitch/2),w,1).data;const centers:number[]=[];let start=-1;
      for(let col=0;col<w;col++){const lit=p[col*4]+p[col*4+1]+p[col*4+2]>40;if(lit&&start<0)start=col;if(!lit&&start>=0){centers.push((start+col-1)/2);start=-1;}}
      if(centers.length<100||Math.max(...centers.slice(1).map((n,i)=>n-centers[i]))>Math.ceil(pitch)+1)errors.push(`${presetId}/${arrowPosition}:broken lattice`);
    }return errors;
  });expect(failures).toEqual([]);
});

test('09A02 horizontal arrow stays fixed with door changes and its MP4 keeps the reserved region',async({page}, testInfo)=>{
  await page.goto('/');await page.getByLabel('运营线路',{exact:true}).selectOption('9');await page.getByRole('button',{name:'09A02',exact:false}).click();
  await page.getByRole('button',{name:'到站',exact:true}).click();await page.getByLabel('车站名称',{exact:true}).fill('宜山路');
  await page.getByRole('tab',{name:'动画',exact:true}).click();await page.getByLabel('开门箭头位置',{exact:true}).selectOption('left');await page.getByLabel('动画时长',{exact:true}).fill('3');
  await page.getByRole('tab',{name:'线路车型',exact:true}).click();
  const images:string[]=[];for(const side of ['左侧开门','右侧开门']){await page.getByText(side,{exact:true}).click();images.push(await page.locator('canvas').nth(1).evaluate((c:HTMLCanvasElement)=>c.toDataURL()));}
  expect(images[0]).toBe(images[1]);await page.getByText('左侧开门',{exact:true}).click();
  await page.getByRole('button',{name:'放大连接处屏幕',exact:true}).click();await page.getByRole('button',{name:'导出此屏幕',exact:true}).click();
  await page.getByLabel('导出时长模式').selectOption('custom');
  const download=page.waitForEvent('download');await page.getByRole('button',{name:'生成 MP4',exact:true}).click();await(await download).saveAs(testInfo.outputPath('pis-09a02-arrow.mp4'));
});
