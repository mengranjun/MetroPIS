import { describe, test, expect } from 'vitest';
import { DEFAULT_STATE, buildMessageParts, parseProject } from '../src/data';
import { getAiSpeechRuns, getAiSpeechTexts } from '../src/ai-speech';
import { getSceneAudioContext } from '../src/timeline-audio';
import { createProjectPackage, readProjectPackage } from '../src/project-package';
import { parsePronunciations, updatePronunciation } from '../src/station-pronunciation';
import type { StationPronunciation } from '../src/model';
const clipId = '54ab30c6-3e1b-43b5-8986-9b325ad93145';
const card: StationPronunciation = {line:'6',station:'世纪大道',readings:{
  'en-US':{text:'Century Avenue station',clipId,voiceName:'My English'},'zh-CN':{text:'世纪大到'}}};
const state = {...DEFAULT_STATE,pronunciations:[card]};
describe('station pronunciations',()=>{
  test('keeps platform identities and interchange rules when substituting spoken names',()=>{
    const context = getSceneAudioContext(state);
    expect(context.station).toBe('世纪大道');
    expect(context.pronunciation?.station['en-US'].clipId).toBe(clipId);
    expect(getAiSpeechTexts(state)['zh-CN']).toMatch(/世纪大到.*2号线.*4号线.*9号线/);
    expect(buildMessageParts(state)).toEqual(buildMessageParts(DEFAULT_STATE));
    const other = {...state,presetId:'09A02'};
    expect(getAiSpeechTexts(other)['zh-CN']).not.toContain('世纪大到');
  });
  test('only template variables become approved clips, and raw overrides stay a single untouched phrase',()=>{
    const custom = {...state,transferMode:'off' as const,aiSpeechTemplates:{[state.presetId]:{nextEn:'Century Avenue station. {stationEn}, again {stationEn}.'}}};
    expect(getAiSpeechRuns(custom)['en-US']).toEqual([
      {text:'Century Avenue station. '},{text:'Century Avenue station',clipId},
      {text:', again '},{text:'Century Avenue station',clipId},{text:'.'},
    ]);
    expect(getAiSpeechRuns({...custom,aiSpeechText:{nextEn:'Century Avenue station.'}})['en-US']).toEqual([{text:'Century Avenue station.'}]);
    const dest = {...state, nextStation:'民生路',nextStationEn:'Minsheng Road',terminal:'世纪大道',
      aiSpeechTemplates:{[state.presetId]:{nextEn:'Terminating at {terminalEn}.'}}};
    expect(getAiSpeechRuns(dest)['en-US']).toContainEqual({text:'Century Avenue station',clipId});
  });
  test('round-trips readings independently in JSON and isolates portable media from the JSON manifest',async()=>{
    expect(parseProject(JSON.stringify(state)).pronunciations).toEqual(state.pronunciations);
    const blob = new Blob(['RIFFxxxxWAVEbytes'],{type:'audio/wav'});
    expect(()=>createProjectPackage({state})).toThrow('缺少引用');
    const out = await readProjectPackage(createProjectPackage({state,pronunciationClips:[{id:clipId,blob}]}));
    expect(out.state.pronunciations).toEqual(state.pronunciations);
    expect(await out.pronunciationClips![0].blob.text()).toBe(await blob.text());
    const onlyEnglish = updatePronunciation(state.pronunciations,'6','世纪大道','zh-CN');
    expect(onlyEnglish?.[0].readings['en-US']).toEqual(card.readings['en-US']);
    expect(updatePronunciation(onlyEnglish,'6','世纪大道','en-US')).toBeUndefined();
    expect(()=>parsePronunciations([card,card])).toThrow();
    expect(()=>parsePronunciations([{...card,readings:{'zh-CN':{text:'新',clipId:'not-an-id'}}}])).toThrow();
  });
  test('16号线直达、大站车的终点和中途停靠名单同样采用读音，换乘判断仍用原站名',()=>{
    const service = { ...DEFAULT_STATE, presetId:'16A01', terminal:'滴水湖', direction:'滴水湖', transferMode:'off' as const,
      pronunciations:['滴水湖','罗山路','临港大道'].map(station=>({line:'16',station,
        readings:{'zh-CN':{text:'试读'+station,clipId}}})) };
    const direct = {...service, serviceMode16:'direct' as const, nextStation:'滴水湖'};
    expect(getAiSpeechTexts(direct)['zh-CN']).toContain('终点站试读滴水湖。下一站终点站试读滴水湖');
    expect(getAiSpeechRuns(direct)['zh-CN'].filter(p=>p.clipId)).toHaveLength(2);
    const express = {...service,serviceMode16:'express' as const,nextStation:'罗山路'};
    const text = getAiSpeechTexts(express)['zh-CN'];
    expect(text).toContain('终点站试读滴水湖。中途停靠试读罗山路、新场、惠南、试读临港大道。');
    expect(text).toContain('请在试读罗山路、新场、惠南换乘。');
    expect(getAiSpeechRuns(express)['zh-CN'].filter(p=>p.clipId).map(p=>p.text)).toEqual([
      '试读滴水湖','试读罗山路','试读临港大道','试读罗山路','试读罗山路',
    ]);
    expect(buildMessageParts(express).chinese).not.toContain('试读');
    const onlyIntermediate = {...express,nextStation:'惠南',pronunciations:service.pronunciations.slice(1)};
    expect(getAiSpeechRuns(onlyIntermediate)['zh-CN'].filter(p=>p.clipId)).toHaveLength(3);
  });
});
