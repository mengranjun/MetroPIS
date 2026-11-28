// 测试双行滚动的等速对齐、英文起点和共同暂停。
import {describe, expect, it} from 'vitest';
import {alignedBackMarquees} from '../src/back-alignment';
import {marqueePlacements} from '../src/marquee';

describe('back-to-back bilingual scrolling',()=>{
  it('starts each language together at the same speed, allowing the shorter line to finish first',()=>{
    const [zh,en]=alignedBackMarquees([350,900],1000,[1000,1000]);
    expect(zh.period).toBe(1900);expect(en.period).toBe(1900);
    expect(zh.gap).toBe(1550);expect(en.gap).toBe(1000);
    for(const t of [0,1,3]){
      expect(marqueePlacements(zh,t,100)[0].x).toBeCloseTo(-100*t);
      expect(marqueePlacements(en,t,100)[0].x).toBeCloseTo(-100*t);
    }
    expect(marqueePlacements(zh,3.6,100)).toEqual([]);
    expect(marqueePlacements(en,3.6,100)[0].x).toBe(-360);
  });
  it('aligns each repeat without jumping across multiple periods',()=>{
    const [zh,en]=alignedBackMarquees([350,900],1000,[1000,1000]);
    for(const cycle of [1,2,4]){
      for(const dt of [-.001,0,.001]){
        const t=cycle*19+dt;
        expect(marqueePlacements(zh,t,100)[0].x).toBeCloseTo(-dt*100);
        expect(marqueePlacements(en,t,100)[0].x).toBeCloseTo(-dt*100);
      }
    }
  });
  it('keeps both explicitly requested blank intervals, even when their font spaces differ',()=>{
    const [zh,en]=alignedBackMarquees([100,200],300,[600,320]);
    expect(zh.period).toBe(700);expect(en.period).toBe(700);
    expect(zh.period-100).toBeGreaterThanOrEqual(600);
    expect(en.period-200).toBeGreaterThanOrEqual(320);
  });
  it('keeps an English anchor offset while both rows share the full cycle',()=>{
    const [zh,en]=alignedBackMarquees([350,900],1000,[1000,1000],420);
    expect(zh.period).toBe(2320);expect(en.period).toBe(2320);
    expect(marqueePlacements(zh,0,100)[0].x).toBe(0);
    expect(marqueePlacements(en,0,100)[0].x).toBe(420);
    expect(marqueePlacements(zh,23.2,100)[0].x).toBeCloseTo(0);
    expect(marqueePlacements(en,23.2,100)[0].x).toBeCloseTo(420);
  });
  it('retains a natural independent cycle when one message is empty and tolerates invalid inputs',()=>{
    const [zh,en]=alignedBackMarquees([300,0],600,[0,0]);
    expect(zh.period).toBe(900);expect(en.period).toBe(0);
    expect(marqueePlacements(en,10,90)).toEqual([]);
    const [invalid]=alignedBackMarquees([Number.NaN,-1],600,[0,0]);
    expect(marqueePlacements(invalid,10,90)).toEqual([]);
  });

  it('adds a shared pause after the longer row and preserves the offset on repeat', () => {
    const [zh, en] = alignedBackMarquees([350,900], 1000, [1000,1000], 420, 100);
    const speed = 100;
    expect(zh.period).toBe(2420);
    expect(en.period).toBe(2420);
    expect(marqueePlacements(zh, 13.19, speed)).toEqual([]);
    expect(marqueePlacements(en, 13.19, speed)).not.toEqual([]);
    for (const row of [zh, en]) {
      expect(marqueePlacements(row, 13.2, speed)).toEqual([]);
      expect(marqueePlacements(row, 14.199, speed)).toEqual([]);
    }
    expect(marqueePlacements(zh, 14.201, speed)[0].x).toBeCloseTo(999.9);
    expect(marqueePlacements(en, 14.201, speed)).toEqual([]);
    expect(marqueePlacements(zh, 24.2, speed)[0].x).toBeCloseTo(0);
    expect(marqueePlacements(en, 24.2, speed)[0].x).toBeCloseTo(420);
  });
});
