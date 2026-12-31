/** 验证 09A02 双行点阵尺寸、字形、箭头和到站滚动。 */
import { test, expect } from '@playwright/test';
import { writeFile } from 'node:fs/promises';

test('09A02 draws the measured 24-row lamp lattice inside a shallower gangway frame', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const { DEFAULT_STATE } = await import('/src/data.ts');
    const { renderScreen } = await import('/src/renderer.ts');
    const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d')!;
    renderScreen(canvas, { ...DEFAULT_STATE, presetId: '09A02', arrowPosition: 'hidden', scrollStart: 'blank' }, 0, 'gangway');
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    // Inspect the displayed lamps, including when the unlit grid is reused.
    const centers = (length: number, offset: (i: number) => number) => {
      const result: number[] = [];
      let start = -1;
      for (let i = 0; i < length; i++) {
        const pixel = offset(i);
        const unlit = data[pixel + 1] > 40 && data[pixel + 1] > data[pixel] + 6;
        if (unlit && start < 0) start = i;
        if (!unlit && start >= 0) {
          result.push((start + i) / 2);
          start = -1;
        }
      }
      return result;
    };
    const xs = centers(canvas.width, x => (27 * canvas.width + x) * 4);
    const ys = centers(canvas.height, y => (y * canvas.width + 51) * 4);
    return { width: canvas.width, height: canvas.height, columns: xs.length, rows: ys.length,
      xPitch: xs[1] - xs[0], yPitch: ys[1] - ys[0], first: [xs[0], ys[0]], last: [xs.at(-1), ys.at(-1)] };
  });
  expect(result).toEqual({ width: 1440, height: 216, columns: 192, rows: 24, xPitch: 7, yPitch: 7, first: [51.5, 27.5], last: [1388.5, 188.5] });
});

test('09A02 renders larger Chinese ink, a blank separating row, and seven-row English ink', async ({ page }, testInfo) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const { DEFAULT_STATE } = await import('/src/data.ts');
    const { renderScreen } = await import('/src/renderer.ts');
    const canvas = document.createElement('canvas');
    renderScreen(canvas, { ...DEFAULT_STATE, presetId: '09A02', phase: 'arriving', displayMode: 'bilingual-static',
      arrowPosition: 'hidden', nextStation: '桂林路', nextStationEn: 'Guilin Road' }, 0, 'gangway');
    const ctx = canvas.getContext('2d')!, occupied: number[] = [];
    for (let row = 0; row < 24; row++) {
      let count = 0;
      for (let col = 13; col < 179; col++) {
        const p = ctx.getImageData(Math.floor(48 + (col + .5) * 7), Math.floor(24 + (row + .5) * 7), 1, 1).data;
        if (p[0] > 150 && p[1] > 100 && p[2] < 150) count++;
      }
      if (count) occupied.push(row);
    }
    return { occupied, image: canvas.toDataURL() };
  });
  const chinese = result.occupied.filter(row => row < 16), english = result.occupied.filter(row => row > 16);
  expect(chinese.length).toBeGreaterThanOrEqual(15);
  expect(chinese.at(-1)! - chinese[0] + 1).toBe(16);
  expect(result.occupied).not.toContain(16);
  expect(english).toEqual([17, 18, 19, 20, 21, 22, 23]);
  await writeFile(testInfo.outputPath('09a02-measured-matrix.png'), Buffer.from(result.image.split(',')[1], 'base64'));
});

test('09A02 uses its own horizontal arrow and blinking preserves each selected text window', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const { DEFAULT_STATE } = await import('/src/data.ts');
    const { renderScreen } = await import('/src/renderer.ts');
    const canvas = document.createElement('canvas');
    canvas.getContext('2d', { willReadFrequently: true });
    const sample = (presetId: string, time: number, doorSide: 'left' | 'right' = 'left', arrowPosition: 'left' | 'right' | 'both' | 'hidden' = 'left') => {
      renderScreen(canvas, { ...DEFAULT_STATE, presetId, phase: 'arriving', doorSide, arrowPosition,
        displayMode: presetId === '09A02' ? 'bilingual-static' : 'normal', speed: 0, nextStation: '桂林路', nextStationEn: 'Guilin Road' }, time, 'gangway');
      const ctx = canvas.getContext('2d')!, data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      const pitch = presetId === '09A02' ? 7 : 110 / 16, x = presetId === '09A02' ? 48 : 57, y = presetId === '09A02' ? 24 : 34;
      const points: number[][] = [];
      for (let row = 0; row < (presetId === '09A02' ? 24 : 16); row++) for (let col = 0; col < (presetId === '09A02' ? 26 : 13); col++) {
        const p = (Math.floor(y + (row + .5) * pitch) * canvas.width + Math.floor(x + (col + .5) * pitch)) * 4;
        if (data[p] < 160 && data[p + 1] > 180 && data[p + 2] < 80) points.push([col, row]);
      }
      const minX = Math.min(...points.map(p => p[0])), minY = Math.min(...points.map(p => p[1]));
      const text = ctx.getImageData(230, 24, 980, 168).data;
      let hash = 2166136261;
      for (const channel of text) hash = Math.imul(hash ^ channel, 16777619) >>> 0;
      return { points: points.map(p => [p[0] - minX, p[1] - minY]), hash };
    };
    const classic = sample('06C02', 0), on = sample('09A02', 0), otherDoor = sample('09A02', 0, 'right');
    const blink = [1.49, 1.5, 2.99, 3].map(t => sample('09A02', t).points.length);
    const hashes = (['left', 'right', 'both', 'hidden'] as const).map(position => [0, 1.5].map(t => sample('09A02', t, 'left', position).hash));
    return { classic: classic.points, down: on.points, otherDoor: otherDoor.points, blink, hashes };
  });
  expect(result.down.length).toBeGreaterThan(30);
  expect(result.down).not.toEqual(result.classic);
  expect(result.otherDoor).toEqual(result.down);
  expect(result.blink).toEqual([result.down.length, 0, 0, result.down.length]);
  for (const [on, off] of result.hashes) expect(off).toBe(on);
  expect(result.hashes[2]).toEqual(result.hashes[3]);
});

test('09A02 keeps each language movement rule in all four display modes', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const { DEFAULT_STATE } = await import('/src/data.ts');
    const { renderScreen } = await import('/src/renderer.ts');
    const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d', {willReadFrequently:true})!;
    const rows = [];
    for (const displayMode of ['normal', 'bilingual-scroll', 'zh-static-en-scroll', 'bilingual-static'] as const) for (const phase of ['next', 'arriving'] as const) {
      const state = { ...DEFAULT_STATE, presetId: '09A02', displayMode, phase, speed: 100 };
      const frames = [0, .2].map(time => {
        renderScreen(canvas, state, time, 'gangway');
        return [[24,112],[143,49]].map(([y,h])=>Array.from(ctx.getImageData(139,y,1162,h).data).reduce((hash,n)=>Math.imul(hash^n,16777619)>>>0,2166136261));
      });
      rows.push({ displayMode, phase, fixedZh: frames[0][0] === frames[1][0], fixedEn: frames[0][1] === frames[1][1] });
    }
    return rows;
  });
  for (const row of result) {
    expect(row.fixedZh).toBe(row.displayMode === 'zh-static-en-scroll' || row.displayMode === 'bilingual-static' || row.displayMode === 'normal' && row.phase === 'arriving');
    expect(row.fixedEn).toBe(row.displayMode === 'bilingual-static');
  }
});

test('generic LCD headings distinguish next and arrival phases', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const { DEFAULT_STATE } = await import('/src/data.ts');
    const { renderScreen } = await import('/src/renderer.ts');
    const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d')!, native = ctx.fillText.bind(ctx);
    let texts: string[] = [];
    ctx.fillText = ((value: string, ...rest: any[]) => { texts.push(value); (native as any)(value, ...rest); }) as typeof ctx.fillText;
    const frames = [];
    for (const presetId of ['14A01', '16A01']) for (const phase of ['next', 'arriving'] as const) {
      texts = []; renderScreen(canvas, { ...DEFAULT_STATE, presetId, phase }, 0, 'overdoor');
      frames.push({ presetId, phase, next: texts.some(t => t==='下一站  Next station'||t===`下一站：${DEFAULT_STATE.nextStation}`), arrival: texts.some(t => t==='到站  Now at'||t===`到站：${DEFAULT_STATE.nextStation}`) });
    }
    return frames;
  });
  for (const frame of result) { expect(frame.next).toBe(frame.phase==='next'); expect(frame.arrival).toBe(frame.phase==='arriving'); }
});

test('09A02 scrolls the complete terminal sentence in normal mode without squeezing its glyphs', async ({page})=>{
  await page.goto('/');
  const result=await page.evaluate(async()=>{
    const {DEFAULT_STATE,buildMessageParts}=await import('/src/data.ts');const {renderScreen}=await import('/src/renderer.ts');
    const canvas=document.createElement('canvas'),native=CanvasRenderingContext2D.prototype.fillText;
    let calls:Array<{text:string;x:number;width:number|undefined}>=[];
    CanvasRenderingContext2D.prototype.fillText=function(text,x,y,width){calls.push({text,x,width});if(width===undefined)native.call(this,text,x,y);else native.call(this,text,x,y,width);};
    try{return ['normal','zh-static-en-scroll','bilingual-static'].map(displayMode=>{
      const state={...DEFAULT_STATE,presetId:'09A02',phase:'arriving',nextStation:'曹路',nextStationEn:'Caolu',displayMode,speed:100} as typeof DEFAULT_STATE;
      const text=buildMessageParts(state).chinese;
      const frames=[0,.2].map(time=>{calls=[];renderScreen(canvas,state,time,'gangway');return calls.find(call=>call.text===text)!;});
      return{displayMode,text,a:frames[0],b:frames[1]};
    });}finally{CanvasRenderingContext2D.prototype.fillText=native;}
  });
  for(const row of result){
    expect(row.text).toContain('请全体乘客下车');
    expect(row.a.x===row.b.x).toBe(row.displayMode!=='normal');
    if(row.displayMode==='normal')expect(row.a.width).toBeUndefined();
  }
});
