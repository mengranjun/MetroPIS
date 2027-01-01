import { describe, expect, it } from 'vitest';
import { DEFAULT_STATE, selectPreset } from '../src/data';
import { checkTimeline } from '../src/timeline-preflight';
import { getRouteMismatches } from '../src/route-review';
import { buildQueueSteps, queueTakeKey, setQueueTake } from '../src/queue-steps';
import { getSceneAudioContext } from '../src/timeline-audio';
import type { AudioLibraryState } from '../src/audio-library';

const state = { ...DEFAULT_STATE, sound: true };
const segment = { id: 'test', station: '世纪大道', stationEn: 'Century Avenue', duration: 1, phase: 'next' as const };
const profile = { 'zh-CN': true, 'en-US': true };
const queue: AudioLibraryState = {
  aiSupplement: { next: true }, assets: [{ id: 'asset', name: '换乘整句.wav', blob: new Blob(['wav']), importedAt: 0, lastModified: 0,
    metadata: { note: '', recordedAt: '', language: '', line: '', preset: '' } }],
  queue: [{ id: 'q', assetId: 'asset', phase: 'next', enabled: true, volume: 1, delayBefore: 0, announcementRole: 'transfer-complete', announcementLanguage: 'zh-CN' }],
};
describe('continuous export checks', () => {
  it('uses the current service stops and retains the index of each affected scene', () => {
    const express = { ...selectPreset(state, '16A01'), serviceMode16: 'direct' as const };
    const clips = [' 龙阳路 ', '罗山路', '罗山路', '滴水湖'].map(station => ({ ...segment, station }));
    expect(getRouteMismatches(express, clips)).toEqual([1, 2]);
    expect(checkTimeline(express, clips, { kind: 'recording' }).filter(issue => issue.code === 'route')[0].indices).toEqual([1, 2]);
  });
  it('checks missing English station names even with silent audio, without asking for unneeded voices', () => {
    const result = checkTimeline(state, [{ ...segment, station: '试验站', stationEn: '', sound: false }], {kind: 'clone', voices: {}});
    expect(result.map(item => item.code)).toEqual(['route', 'english']);
    expect(checkTimeline(state, [segment], {kind: 'recording'})).toEqual([]);
  });
  it('only flags unvoiced languages with text in the AI template for this phase', () => {
    const template = { ...state, aiSpeechTemplates: { [state.presetId]: { nextEn: '' } }, aiSpeechText: { nextZh: '' } };
    expect(checkTimeline(template, [segment], {kind:'clone', voices:{}}).map(item=>item.code)).toEqual(['voice-zh-CN']);
    expect(checkTimeline(state, [segment], {kind:'clone', voices:profile})).toEqual([]);
    expect(checkTimeline(state, [segment], {kind:'clone', voices:{'zh-CN':true}, onlyLanguage:'zh-CN'})).toEqual([]);
  });
  it('flags complete recordings with no stop restriction for the actual phase, not unneeded languages', () => {
    const scenes = [segment, { ...segment, id: 'arrival', phase: 'arriving' as const }];
    const warnings = checkTimeline(state, scenes, {kind:'queue', library:queue, voices:profile});
    expect(warnings).toEqual([expect.objectContaining({code:'unbound-transfer', indices:[0]})]);
    expect(checkTimeline(state, scenes, {kind:'queue', library:{...queue,queue:[{...queue.queue[0],station:'世纪大道'}]},voices:profile})).toEqual([]);
    expect(checkTimeline(state, scenes.map(s=>({...s,volume:0})), {kind:'queue',library:queue,voices:{}})).toEqual([]);
  });
  it('only asks for a mixed voice if neither a station clip nor a saved take can play the gap', () => {
    const id = 'aa36923a-c79f-4a98-890f-ba3c1abd6b32';
    const scene = {...state, transferMode:'off' as const, pronunciations:[
      {line:'6', station:'世纪大道', readings:{'zh-CN':{text:'世纪大道',clipId:id}}},
    ]};
    const library: AudioLibraryState = {...queue, queue:[
      {...queue.queue[0],announcementRole:'station-prefix'}, {...queue.queue[0],id:'door',announcementRole:'door-right'},
    ]};
    const source = { kind:'queue' as const, library, voices:{} };
    expect(checkTimeline(scene,[segment],source).map(i=>i.code)).toEqual(['voice-zh-CN']);
    expect(checkTimeline(scene,[segment],source,new Set([id]))).toEqual([]);
    const context = getSceneAudioContext(scene);
    const speech = buildQueueSteps(library,context).insertions[0];
    const withTake = setQueueTake(library, 'q', queueTakeKey(context,speech), {...library.assets[0],id:'take'});
    expect(checkTimeline(scene,[segment],{...source,library:withTake})).toEqual([]);
  });
});

