/** 检查 09A02 中英起点对齐与 09A03／09A04 的英文偏移。 */
import {test,expect} from '@playwright/test';

test('09A02 aligns the visible English lamps with the Chinese origin across repeats', async ({page}) => {
  await page.goto('/');
  const samples = await page.evaluate(async () => {
    const { DEFAULT_STATE } = await import('/src/data.ts');
    const { renderScreen } = await import('/src/renderer.ts');
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    const state = {
      ...DEFAULT_STATE, presetId: '09A02', terminalArrivalMode: 'on', transferMode: 'off',
      terminalNextZh: '田'.repeat(48), terminalNextEn: 'M'.repeat(140),
      displayMode: 'bilingual-scroll', speed: 500, arrowPosition: 'hidden',
    } as const;
    let origin = NaN;
    const native = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function (text, x, y, width) {
      if (text === state.terminalNextZh) origin = x;
      if (width === undefined) native.call(this, text, x, y);
      else native.call(this, text, x, y, width);
    };
    try {
      // M lights the first and fifth columns of its top row, with a stride of seven.
      return [0, 3, 17, 32].map(time => {
        origin = NaN;
        renderScreen(canvas, state, time, 'gangway');
        const { data } = ctx.getImageData(48, 146, 1344, 1);
        const visible = Array.from({ length: 140 }, (_, i) => i + 26);
        const lit = visible.filter(col => data[(7 * col + 3) * 4] > 180);
        const expected = visible.filter(col => col >= origin && [0, 4].includes((col - origin) % 7));
        return { lit, expected };
      });
    } finally { CanvasRenderingContext2D.prototype.fillText = native; }
  });
  for (const { lit, expected } of samples) {
    expect(lit.length).toBeGreaterThan(25);
    expect(lit).toEqual(expected);
  }
});

test('09A03 and 09A04 English begins under the center of the Chinese terminal name',async({page})=>{
 await page.goto('/');const results=await page.evaluate(async()=>{
  const {DEFAULT_STATE,buildMessageParts}=await import('/src/data.ts');const {renderScreen}=await import('/src/renderer.ts');const c=document.createElement('canvas'),native=CanvasRenderingContext2D.prototype.fillText;
  let zh=0,en=0,expected=0;const out=[];
  try{for(const presetId of ['09A03','09A04']){
   const state={...DEFAULT_STATE,presetId,nextStation:'肇嘉浜路',nextStationEn:'Zhaojiabang Road',terminal:'曹路',phase:'next',transferMode:'off',displayMode:'bilingual-scroll',arrowPosition:'hidden'} as typeof DEFAULT_STATE;
   const parts=buildMessageParts(state);zh=0;en=0;expected=0;
   CanvasRenderingContext2D.prototype.fillText=function(text,x,y,w){if(text===parts.chinese){zh=x;expected=this.measureText('本次列车终点站曹').width;}if(text===parts.english)en=x;if(w===undefined)native.call(this,text,x,y);else native.call(this,text,x,y,w);};
   renderScreen(c,state,0,'gangway');out.push({presetId,zh,en,expected});
  }}finally{CanvasRenderingContext2D.prototype.fillText=native;}return out;
 });for(const row of results)expect(row.en-row.zh,row.presetId).toBeCloseTo(row.expected,1);
});

test('the two anchored rows advance together even at half-column rounding boundaries', async ({page}) => {
  await page.goto('/');
  const samples = await page.evaluate(async () => {
    const { DEFAULT_STATE, buildMessageParts } = await import('/src/data.ts');
    const { renderScreen } = await import('/src/renderer.ts');
    const canvas = document.createElement('canvas');
    const native = CanvasRenderingContext2D.prototype.fillText;
    const state = { ...DEFAULT_STATE, presetId:'09A03', speed:126, terminal:'曹路',
      nextStation:'肇嘉浜路', nextStationEn:'Zhaojiabang Road', transferMode:'off' as const };
    const parts = buildMessageParts(state);
    let zh = NaN, en = NaN;
    CanvasRenderingContext2D.prototype.fillText = function (str, ...args) {
      if (str === parts.chinese) zh = args[0];
      if (str === parts.english) en = args[0];
      native.call(this, str, ...args);
    };
    try {
      // At 4.2 px per column, 126 px/s advances a half column every 60 Hz frame.
      return Array.from({length:81}, (_, i) => {
        zh = en = NaN;
        renderScreen(canvas, state, i / 60, 'gangway');
        return {zh, en};
      });
    } finally { CanvasRenderingContext2D.prototype.fillText = native; }
  });
  expect(samples[0].en).toBeGreaterThan(samples[0].zh);
  expect(new Set(samples.map(s => s.en - s.zh)).size).toBe(1);
  for (const [i, frame] of samples.entries()) expect(frame.zh).toBe(samples[0].zh - Math.round(i / 2));
});
