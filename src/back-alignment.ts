import {layoutMarquee,type MarqueeLayout} from './marquee';

/** Equal-speed rows begin together each cycle; the shorter row waits after leaving. */
export function alignedBackMarquees(widths:readonly [number,number],viewportWidth:number,gaps:readonly [number,number],englishOffset=0):[MarqueeLayout,MarqueeLayout] {
  const zh=layoutMarquee([widths[0]],viewportWidth,gaps[0]);
  const en=layoutMarquee([widths[1]],viewportWidth,gaps[1]);
  if(!zh.period||!en.period)return [zh,en];
  const offset=Number.isFinite(englishOffset)?Math.max(0,englishOffset):0;
  const period=Math.max(zh.period,en.period+offset);
  return [{...zh,period,gap:period-zh.segments[0].width},{...en,period,gap:period-en.segments[0].width-offset,segments:en.segments.map(s=>({...s,start:s.start+offset}))}];
}
