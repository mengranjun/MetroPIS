/** 验证全车型的输入保存、箭头留位、共享电视导出及早期硬件配置。 */
import {test,expect} from '@playwright/test';
import {readFile,mkdir} from 'node:fs/promises';

test('speed number input accepts 1–800 and preserves a committed value',async({page})=>{
  await page.goto('/');await page.getByRole('tab',{name:'动画',exact:true}).click();
  const speed=page.getByRole('spinbutton',{name:'滚动速度',exact:true});
  await expect(speed).toHaveValue('354');
  for(const value of ['1','800','354']) {await speed.fill(value);await speed.press('Tab');await expect(speed).toHaveValue(value);}
  await speed.fill('900');await speed.press('Tab');await expect(speed).toHaveValue('800');
  await speed.fill('');await speed.press('Tab');await expect(speed).toHaveValue('800');
  await page.reload();await page.getByRole('tab',{name:'动画',exact:true}).click();await expect(speed).toHaveValue('800');
});

test('free direction, padded names, terminal English and captions survive saving',async({page})=>{
  await page.goto('/');
  await page.getByLabel('运营线路',{exact:true}).selectOption('18');
  await expect(page.locator('datalist#directions option').first()).toHaveAttribute('value','康文路');
  await page.getByLabel('行车方向',{exact:true}).fill('  自定义方向');
  await page.getByLabel('本次终点站',{exact:true}).fill('  我的终点');
  await page.getByLabel('终点站英文',{exact:true}).fill('  My Terminal');
  await page.getByLabel('车站名称',{exact:true}).fill('  世纪大道');
  await page.getByLabel('英文站名',{exact:true}).fill('  Century Avenue');
  await page.getByLabel('行车方向',{exact:true}).fill('康文路');
  await expect(page.getByLabel('本次终点站',{exact:true})).toHaveValue('  我的终点');
  await page.getByRole('button',{name:'高级文字设置'}).click();
  await page.getByLabel('车站字段标题',{exact:true}).fill('  到达站');
  await page.getByLabel('终点字段标题',{exact:true}).fill('  本次终点');
  const downloaded=page.waitForEvent('download');await page.getByRole('button',{name:'保存项目',exact:true}).click();
  const file=await downloaded;const path=await file.path();const json=JSON.parse(await readFile(path!,'utf-8'));
  expect(json).toMatchObject({direction:'康文路',nextStation:'  世纪大道',nextStationEn:'  Century Avenue',terminal:'  我的终点',terminalEn:'  My Terminal',stationLabel:'  到达站',terminalLabel:'  本次终点'});
  await page.reload();await expect(page.getByLabel('车站名称',{exact:true})).toHaveValue('  世纪大道');
  await expect(page.getByLabel('本次终点站',{exact:true})).toHaveValue('  我的终点');
});

test('all LED arrow configurations have a uniform lattice with no vertical seam',async({page})=>{
  await page.goto('/');
  const failures=await page.evaluate(async()=>{
    const {PRESETS,DEFAULT_STATE}=await import('/src/data.ts');const {renderScreen}=await import('/src/renderer.ts');
    const errors:string[]=[];const canvas=document.createElement('canvas');
    for(const preset of PRESETS){
      if(preset.id==='06C01'||preset.gangwayDisplay==='none'||(preset.ledProfile&&preset.ledProfile!=='classic')) continue;
      for(const arrowPosition of ['left','right','both','hidden']){
        renderScreen(canvas,{...DEFAULT_STATE,presetId:preset.id,customMessage:'X',speed:500,phase:'arriving',arrowPosition},1,'gangway');
        const legacy=['06C02','06C03'].includes(preset.id);const x=legacy?57:56;const y=legacy?37:44;const width=legacy?1326:1328;
        const pixels=canvas.getContext('2d')!.getImageData(x,y,width,1).data;
        const centers:number[]=[];let start=-1;
        for(let i=0;i<width;i++){
          const lit=pixels[i*4+1]>30;
          if(lit&&start<0)start=i;
          if(!lit&&start>=0){centers.push((start+i-1)/2);start=-1;}
        }
        if(centers.length<100){errors.push(`${preset.id}/${arrowPosition}:missing grid`);continue;}
        const maxGap=Math.max(...centers.slice(1).map((center,i)=>center-centers[i]));
        if(maxGap>8)errors.push(`${preset.id}/${arrowPosition}:gap ${maxGap}`);
      }
    }return errors;
  });
  expect(failures).toEqual([]);
});

test('other-line TV exports the corrected shared layout to MP4',async({page})=>{
  await page.goto('/');await page.getByLabel('运营线路',{exact:true}).selectOption('3');
  await page.getByRole('tab',{name:'动画',exact:true}).click();await page.getByLabel('动画时长',{exact:true}).fill('3');
  await page.getByRole('button',{name:'放大电视屏幕'}).click();await page.getByRole('button',{name:'导出此屏幕',exact:true}).click();
  await page.getByLabel('导出时长模式').selectOption('custom');
  const download=page.waitForEvent('download');await page.getByRole('button',{name:'生成 MP4',exact:true}).click();
  await mkdir('output',{recursive:true});await(await download).saveAs('output/line3-shared-tv.mp4');
  await page.getByRole('tab',{name:'线路车型',exact:true}).click();await page.evaluate(()=>window.scrollTo(0,0));
  if(await page.getByRole('button',{name:'关闭提示',exact:true}).isVisible())await page.getByRole('button',{name:'关闭提示',exact:true}).click();
  await page.screenshot({path:'output/studio-all-model-corrected.png',fullPage:true});
});

test('LED indicators fit both edges and font scaling changes the rendered letters',async({page})=>{
  await page.goto('/');
  const result=await page.evaluate(async()=>{
    const {DEFAULT_STATE}=await import('/src/data.ts');const {renderScreen}=await import('/src/renderer.ts');
    const canvas=document.createElement('canvas');
    function count(arrowPosition:string){renderScreen(canvas,{...DEFAULT_STATE,presetId:'14A01',phase:'arriving',arrowPosition},0,'gangway');const p=canvas.getContext('2d')!.getImageData(0,0,canvas.width,canvas.height).data;let n=0;for(let i=0;i<p.length;i+=4)if(p[i]<160&&p[i+1]>180&&p[i+2]<80)n++;return n;}
    const left=count('left'),right=count('right');
    renderScreen(canvas,{...DEFAULT_STATE,presetId:'14A01',customMessage:'世纪大道',fontScale:1.1},0,'gangway');const small=canvas.toDataURL();
    renderScreen(canvas,{...DEFAULT_STATE,presetId:'14A01',customMessage:'世纪大道',fontScale:1.6},0,'gangway');
    return{left,right,sameFont:small===canvas.toDataURL()};
  });
  expect(result.left).toBeGreaterThan(100);expect(result.left).toBe(result.right);expect(result.sameFont).toBe(false);
});

test('researched early configurations render paper maps and omit unfitted gangway LEDs',async({page})=>{
  await page.goto('/');
  const errors=await page.evaluate(async()=>{
    const {DEFAULT_STATE,getRouteStations}=await import('/src/data.ts');const {renderScreen}=await import('/src/renderer.ts');
    const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d')!;const failures:string[]=[];
    const draw=ctx.fillText.bind(ctx);let texts:string[]=[];
    ctx.fillText=((value:string,...args:any[])=>{texts.push(value);(draw as any)(value,...args);}) as typeof ctx.fillText;
    for(const id of ['01A01','01A02','01A03','01A04','02A01','03A01','05C01','07A01','08C01','08C02','09A02','11A01','11A02','11A03','13A02','15A01','18A01']){
      texts=[];const state={...DEFAULT_STATE,presetId:id};state.nextStation=getRouteStations(state)[2].zh;renderScreen(canvas,state,0,'overdoor');
      if(!texts.some(t=>t.includes('线路示意图')))failures.push(`${id}:expected static map`);
    }
    for(const id of ['05C01','06C01','08C01','10A01']){
      texts=[];renderScreen(canvas,{...DEFAULT_STATE,presetId:id},0,'gangway');
      if(!texts.some(t=>t.includes('未配置')))failures.push(`${id}:invented gangway LED`);
    }
    return failures;
  });
  expect(errors).toEqual([]);
});
