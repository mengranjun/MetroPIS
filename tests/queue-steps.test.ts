import { describe, expect, test } from 'vitest';
import { referencedAudioAssetIds, removeAudioAsset, validateAudioLibrary, type AudioAsset, type AudioLibraryState, type AudioQueueContext } from '../src/audio-library';
import { buildQueueSteps, queueTakeKey, setQueueTake } from '../src/queue-steps';

const asset = (id: string): AudioAsset => ({ id, name: id, blob:new Blob(['sample']), importedAt:0, lastModified:0,
  metadata:{line:'',preset:'',language:'',recordedAt:'',note:''} });
const notes = ['下一站','终点站','可换乘','开左边门','开右边门'];
const library: AudioLibraryState = {assets:notes.map(asset), queue: notes.map(note => ({
  id:note, assetId:note, note, enabled:true, volume:1, delayBefore:0,
})), aiSupplement:{next:true}};
const context: AudioQueueContext = { lineId:'6', station:'源深体育中心', stationEn:'Yuanshen Sports Center', phase:'next',
  doorSide:'right', messageZh:'',messageEn:'' };

test('one ordered plan identifies generated names and explains every filtered recording', () => {
  const plan=buildQueueSteps(library,context);
  expect(plan.steps.map(step => step.type === 'ai' ? [step.type,step.speech.text] : [step.type,step.label,step.reason])).toEqual([
    ['recording','下一站',undefined],['ai','源深体育中心'],['skip','终点站','当前场景不是终点'],
    ['skip','可换乘','当前场景没有换乘提示'],['skip','开左边门','开门方向与当前场景不符'],['recording','开右边门',undefined],
  ]);
});

test('adopted takes are scoped to the row, station, line and exact speech and survive packaging references', () => {
  const findAi = (lib: AudioLibraryState, scene=context) => buildQueueSteps(lib,scene).steps.find(step=>step.type==='ai')!;
  const step=findAi(library), key=queueTakeKey(context,step.speech);
  const saved=setQueueTake(library,step.item.id,key,{...asset('candidate'),queueGenerated:true});
  expect(findAi(saved).take?.id).toBe('candidate');
  for (const scene of [{...context,lineId:'7'},{...context,station:'另一站'}]) expect(findAi(saved,scene).take).toBeUndefined();
  expect(referencedAudioAssetIds(saved.queue).has('candidate')).toBe(true);
  const reset=setQueueTake(saved,step.item.id,key);
  expect(reset.assets.some(value=>value.id==='candidate')).toBe(false);
  const removed=removeAudioAsset(saved,'candidate');
  expect(() => validateAudioLibrary(removed)).not.toThrow();
  expect(findAi(removed).take).toBeUndefined();
  expect(() => validateAudioLibrary({...saved,assets:library.assets})).toThrow('素材已丢失');
});

describe('arrival suffixes in a mixed queue', () => {
  const arriving = { ...context, phase: 'arriving' as const, doorSide: undefined };
  const plan = (notes: string[], scene: AudioQueueContext = arriving) => buildQueueSteps({
    assets: notes.map((_, i) => asset(String(i))),
    queue: notes.map((note, i) => ({ id: String(i), assetId: String(i), note, enabled: true, volume: 1, delayBefore: 0, phase: 'arriving' as const })),
    aiSupplement: { arriving: true },
  }, scene).steps.filter(step => step.type !== 'skip').map(step => step.type === 'ai' ? 'AI ' + step.speech.text : step.label);
  test('an arrival ending needs its station BEFORE the recording, independently for each language', () => {
    expect(plan(['到了。', 'We are now at'])).toEqual(['AI 源深体育中心', '到了。', 'We are now at', 'AI Yuanshen Sports Center']);
    expect(plan(['到站了', 'has been reached'])).toEqual(['AI 源深体育中心', '到站了', 'AI Yuanshen Sports Center', 'has been reached']);
    expect(plan(['世纪大道到了', '铃声'])).toEqual(['世纪大道到了', '铃声']);
  });
  test('a station already supplied by a terminal marker, a prefix or a recording is not inserted twice', () => {
    expect(plan(['终点站', '到了'], { ...arriving, isTerminal: true })).toEqual(['终点站','AI 源深体育中心','到了']);
    expect(plan(['终点站', '到了'])).toEqual(['AI 源深体育中心','到了']);
    expect(plan(['到了'], { ...arriving, isTerminal: true })).toEqual(['AI 终点站，源深体育中心','到了']);
    expect(plan(['本站是','到了'])).toEqual(['本站是','AI 源深体育中心','到了']);
    expect(plan(['已含站名','到了'])).toEqual(['已含站名','到了']);
    expect(plan(['到了','到了'])).toEqual(['AI 源深体育中心','到了']);
  });
});
