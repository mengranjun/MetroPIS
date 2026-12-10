import { describe, expect, test } from 'vitest';
import { removeAudioAsset, validateAudioLibrary, type AudioAsset, type AudioLibraryState, type AudioQueueContext, type AudioQueueItem } from '../src/audio-library';
import { DEFAULT_STATE } from '../src/data';
import { IS_PAGES_BUILD } from '../src/deployment';
import { createProjectPackage, readProjectPackage } from '../src/project-package';
import { getQueueSpeechCue, planQueueSpeech } from '../src/queue-speech-plan';

const context: AudioQueueContext = {
  phase: 'next', station: '世纪大道', stationEn: 'Century Avenue', terminal: '港城路', terminalEn: 'Gangcheng Road',
  doorSide: 'right', messageZh: '', messageEn: '',
};
const row = (id: string, overrides: Partial<AudioQueueItem> = {}): AudioQueueItem => ({
  id, assetId: id, enabled: true, delayBefore: 0, volume: 1, ...overrides,
});
const asset = (id: string, note = '', language = ''): AudioAsset => ({
  id, name: `${id}.wav`, blob: new Blob(['recorded']), importedAt: 1, lastModified: 1,
  metadata: { line: '', preset: '', recordedAt: '', note, language },
});
const library = (queue: AudioQueueItem[], aiSupplement = { next: true }): AudioLibraryState => ({
  assets: queue.map(item => asset(item.assetId)), queue, aiSupplement,
});
const transfer = {
  afterPrefix: { chinese: '2号线、4号线和9号线。', english: 'Line 2, Line 4 and Line 9.' },
  full: { chinese: '可换乘2号线、4号线和9号线。', english: 'You can transfer to Line 2, Line 4 and Line 9.' },
  beforeDoor: false,
};

describe('queue speech cues', () => {
  test.each([
    ['到了！', 'station-suffix', 'zh-CN'], ['站，到了。', 'station-suffix', 'zh-CN'],
    ['前方站', 'station-prefix', 'zh-CN'], ['列车即将到达', 'station-prefix', 'zh-CN'],
    ['本次列车开往', 'terminal-prefix', 'zh-CN'], ['This train is bound for', 'terminal-prefix', 'en-US'],
    ['We are arriving at', 'station-prefix', 'en-US'],
    ['可换乘：', 'transfer-prefix', 'zh-CN'], ['You can transfer.', 'transfer-prefix', 'en-US'],
    ['YOU CAN TRANSFER TO', 'transfer-prefix', 'en-US'], ['完整换乘播报', 'transfer-complete', 'zh-CN'],
    ['Complete transfer announcement', 'transfer-complete', 'en-US'],
    ['终点站', 'terminal-marker', 'zh-CN'], ['终点站：', 'terminal-marker', 'zh-CN'],
    ['The terminal station', 'terminal-marker', 'en-US'], ['Terminus', 'terminal-marker', 'en-US'],
    ['本次列车终点站', 'terminal-prefix', 'zh-CN'], ['This train terminates at', 'terminal-prefix', 'en-US'],
  ])('identifies %s without confusing a destination with a terminal stop', (note, role, language) => {
    expect(getQueueSpeechCue(row('cue', { note }))).toEqual({ role, language });
  });
  test('uses whole short aliases and falls back to the asset note only if the queue note is blank', () => {
    const recorded = asset('stop', '下一站', '中文');
    expect(getQueueSpeechCue(row('stop', { note: '  Ｎｅｘｔ   station： ' }), recorded))
      .toEqual({ role: 'station-prefix', language: 'en-US' });
    expect(getQueueSpeechCue(row('stop', { note: '已 到达。' }), recorded))
      .toEqual({ role: 'station-prefix', language: 'zh-CN' });
    expect(getQueueSpeechCue(row('stop', { note: '  ' }), recorded))
      .toEqual({ role: 'station-prefix', language: 'zh-CN' });
    expect(getQueueSpeechCue(row('stop', { note: '下一站上海火车站原版，待裁剪' }), recorded)).toBeUndefined();
  });

  test('the manual 到了 role defaults to Chinese unless the recording specifies another language', () => {
    const ending = row('clip', { announcementRole: 'station-suffix' });
    expect(getQueueSpeechCue(ending, asset('clip'))?.language).toBe('zh-CN');
    expect(getQueueSpeechCue(ending, asset('clip', '', 'English'))?.language).toBe('en-US');
    expect(getQueueSpeechCue({ ...ending, announcementLanguage: 'en-US' }, asset('clip', '到了'))?.language).toBe('en-US');
  });
  test('explicit role, language and disabling take priority over note inference', () => {
    const recorded = asset('stop', '下一站', '中文');
    expect(getQueueSpeechCue(row('stop', { announcementRole: 'terminal-complete', announcementLanguage: 'en-US' }), recorded))
      .toEqual({ role: 'terminal-complete', language: 'en-US' });
    expect(getQueueSpeechCue(row('stop', { announcementRole: 'none' }), recorded)).toBeUndefined();
    expect(getQueueSpeechCue(row('stop', { announcementRole: 'terminal-complete' }), asset('stop'))).toBeUndefined();
  });
});

describe('mixed queue planning', () => {
  test.each([['You can transfer', 'to Line'], ['You can transfer to', 'Line'], ['', 'to Line']])(
    'completes the English recording "%s" without a missing or doubled preposition', (note, start) => {
      const queue = [row('zh', { note: '可换乘', volume: .6 }),
        row('en', { note, announcementLanguage: 'en-US', announcementRole: 'transfer-prefix' })];
      const plan = planQueueSpeech(library(queue), { ...context, transfer, doorSide: undefined });
      expect(plan.queue).toEqual(queue);
      expect(plan.insertions).toEqual([
        { afterId: 'zh', language: 'zh-CN', text: transfer.afterPrefix.chinese, kind: 'transfer', volume: .6, recordedPrefix: true },
        { afterId: 'en', language: 'en-US', text: transfer.afterPrefix.english.replace(/^Line/, start), kind: 'transfer', volume: 1, recordedPrefix: true },
      ]);
    });

  test('skips interchange recordings at ordinary stations, retains manually opted-out recordings and respects mixing off', () => {
    const queue = [row('prefix', { note: '可换乘' }), row('whole', { note: '完整换乘播报' }),
      row('independent', { note: 'You can transfer', announcementRole: 'none' })];
    expect(planQueueSpeech(library(queue), context)).toEqual({ queue: [queue[2]], insertions: [] });
    expect(planQueueSpeech(library(queue, { next: false }), context)).toEqual({ queue, insertions: [] });
  });

  test('uses the explicit exit guidance in place of an in-station prefix for exit-only transfers', () => {
    const queue = [row('exit', { note: 'You can transfer' })];
    const exit = { afterPrefix: { chinese: '', english: '' }, full: { chinese: '出站换乘。', english: 'Exit the station to change lines.' } };
    expect(planQueueSpeech(library(queue), { ...context, transfer: exit, doorSide: undefined })).toEqual({
      queue: [], insertions: [{ afterId: 'exit', kind: 'transfer', text: exit.full.english, language: 'en-US', volume: 1 }],
    });
  });

  test('drops a repeated transfer prefix that would otherwise play without any line names', () => {
    const queue = [row('first', { note: '可换乘' }), row('second', { note: '可换乘' })];
    const plan = planQueueSpeech(library(queue), { ...context, transfer, doorSide: undefined });
    expect(plan.queue).toEqual([queue[0]]);
    expect(plan.insertions.map(entry => [entry.afterId, entry.text])).toEqual([['first', transfer.afterPrefix.chinese]]);
  });

  test.each([true, false])('a complete transfer recording replaces the same-language prefix on either side (%s)', (prefixFirst) => {
    const whole = row('whole', { note: '完整换乘播报' });
    const prefix = row('prefix', { note: '可换乘' });
    const english = row('en', { note: 'You can transfer to' });
    const queue = [...(prefixFirst ? [prefix, whole] : [whole, prefix]), english];
    const plan = planQueueSpeech(library(queue), { ...context, transfer, doorSide: undefined });
    expect(plan.queue.map(item => item.id)).toEqual(['whole', 'en']);
    expect(plan.insertions.map(entry => [entry.afterId, entry.text])).toEqual([['en', transfer.afterPrefix.english]]);
  });

  test('fills a transfer after the last applicable recording even when the earlier wrong-door cue has its own replacement', () => {
    const queue = [row('wrong', { note: '开左边门' }), row('station', { note: '下一站' })];
    const plan = planQueueSpeech(library(queue), { ...context, transfer });
    expect(plan.insertions.map(entry => [entry.kind, entry.afterId])).toEqual([
      ['door', 'wrong'], ['station', 'station'], ['transfer', 'station'],
    ]);
  });

  test('only an applicable recorded transfer suppresses AI and only in its language', () => {
    const queue = [row('next-zh', { note: '下一站' }), row('zh', { note: '已含换乘线路' }),
      row('en', { note: 'Next station' }), row('wrong-en', { note: 'Complete transfer announcement', station: '另一个站' }),
      row('muted-en', { note: 'Complete transfer announcement', volume: 0 })];
    const plan = planQueueSpeech(library(queue), { ...context, transfer });
    expect(plan.insertions.filter(entry => entry.kind === 'transfer')).toEqual([
      { afterId: 'en', kind: 'transfer', text: transfer.full.english, language: 'en-US', volume: 1 },
    ]);
    expect(plan.insertions.filter(entry => entry.afterId === 'en').map(entry => entry.kind)).toEqual(['station', 'door', 'transfer']);
    const beforeDoor = planQueueSpeech(library(queue), { ...context, transfer: { ...transfer, beforeDoor: true } });
    expect(beforeDoor.insertions.filter(entry => entry.afterId === 'en').map(entry => entry.kind)).toEqual(['station', 'transfer', 'door']);
  });

  test('anchors the station name after the terminal word, without turning destination announcements into terminal-only recordings', () => {
    const queue = [row('destination', { note: '本次列车终点站' }), row('next', { note: '下一站' }),
      row('marker-zh', { note: '终点站' }), row('now', { note: 'Next stop' }), row('marker-en', { note: 'terminal station' })];
    const ordinary = planQueueSpeech(library(queue), { ...context, doorSide: undefined, isTerminal: false });
    expect(ordinary.queue.map(item => item.id)).toEqual(['destination', 'next', 'now']);
    expect(ordinary.insertions.map(insertion => [insertion.afterId, insertion.text])).toEqual([
      ['destination', '港城路'], ['next', '世纪大道'], ['now', 'Century Avenue'],
    ]);
    const terminal = planQueueSpeech(library(queue), { ...context, station: '港城路', stationEn: 'Gangcheng Road',
      isTerminal: true, doorSide: undefined });
    expect(terminal.queue).toEqual(queue);
    expect(terminal.insertions.map(insertion => [insertion.afterId, insertion.text])).toEqual([
      ['destination', '港城路'], ['marker-zh', '港城路'], ['marker-en', 'Gangcheng Road'],
    ]);
  });

  test('a terminal marker also works on its own; a complete station clip supplies the name', () => {
    const queue = [row('zh', { phase: 'arriving', note: '终点站' }), row('en', { phase: 'arriving', note: 'Terminal' }),
      row('name', { phase: 'arriving', note: '完整站名' })];
    const terminal = planQueueSpeech({ ...library(queue), aiSupplement: { arriving: true } },
      { ...context, phase: 'arriving', isTerminal: true, doorSide: undefined });
    expect(terminal.queue).toEqual(queue);
    expect(terminal.insertions.map(insertion => [insertion.afterId, insertion.text])).toEqual([['en', 'Century Avenue']]);
  });

  test('ordinary prefixes identify the terminal when no terminal recording exists, in either phase and language', () => {
    for (const phase of ['next', 'arriving'] as const) {
      const queue = [row('zh', { phase, note: phase === 'next' ? '下一站' : '已到达' }),
        row('en', { phase, note: phase === 'next' ? 'Next station' : 'We have arrived at' }),
        row('destination', { phase, note: 'This train terminates at' })];
      const plan = planQueueSpeech({ ...library(queue), aiSupplement: { [phase]: true } },
        { ...context, phase, station: '港城路', stationEn: 'Gangcheng Road', isTerminal: true, doorSide: undefined });
      expect(plan.insertions.map(entry => [entry.afterId, entry.kind, entry.text])).toEqual([
        ['zh', 'station', '终点站，港城路'], ['en', 'station', 'the terminal station, Gangcheng Road'],
        ['destination', 'terminal', 'Gangcheng Road'],
      ]);
    }
  });

  test('a complete terminal sentence or station recording also prevents synthesizing the terminal label twice', () => {
    const queue = [row('zh', { note: '下一站' }), row('whole', { note: '终点站整句' }),
      row('en', { note: 'Next station' }), row('name', { note: 'Full station name' })];
    const plan = planQueueSpeech(library(queue), { ...context, station: '港城路', stationEn: 'Gangcheng Road',
      isTerminal: true, doorSide: undefined });
    expect(plan.insertions).toEqual([]);
  });

  test('suppressed interchange cues between the next-station and terminal words do not split them', () => {
    const queue = [row('next', { note: '下一站' }), row('skip', { note: '可换乘' }), row('marker', { note: '终点站' })];
    const plan = planQueueSpeech(library(queue), { ...context, isTerminal: true, doorSide: undefined });
    expect(plan.queue.map(item => item.id)).toEqual(['next', 'marker']);
    expect(plan.insertions.map(entry => entry.afterId)).toEqual(['marker']);
  });

  test('does not repeat a terminal marker or synthesize the name already recorded for this terminal', () => {
    const queue = [row('first', { note: '终点站' }), row('again', { note: '终点站' }), row('recorded-name', { note: '完整终点站名' }),
      row('english', { note: 'Terminal station' })];
    const plan = planQueueSpeech(library(queue), { ...context, station: '港城路', stationEn: 'Gangcheng Road',
      isTerminal: true, doorSide: undefined });
    expect(plan.queue.map(item => item.id)).toEqual(['first', 'recorded-name', 'english']);
    expect(plan.insertions.map(entry => [entry.afterId, entry.text])).toEqual([['english', 'Gangcheng Road']]);
    // A forced terminal announcement can still name a different station.
    const forced = planQueueSpeech(library(queue), { ...context, isTerminal: true, doorSide: undefined });
    expect(forced.insertions[0]).toMatchObject({ afterId: 'first', text: '世纪大道' });
  });
  test('adds current and terminal names after matching prefixes in their own languages', () => {
    const queue = [row('start', { note: '下一站', volume: 0.65 }), row('terminal', { note: 'This train terminates at' }),
      row('switch-phase', { phase: 'arriving', note: '已到达' }), row('same-door-zh', { note: '开右边门' }),
      row('same-door-en', { note: 'Doors will open on the right' })];
    const plan = planQueueSpeech(library(queue), context);
    expect(plan.queue.map(item => item.id)).toEqual(['start', 'terminal', 'same-door-zh', 'same-door-en']);
    expect(plan.insertions).toEqual([
      { afterId: 'start', language: 'zh-CN', text: '世纪大道', kind: 'station', volume: 0.65 },
      { afterId: 'terminal', language: 'en-US', text: 'Gangcheng Road', kind: 'terminal', volume: 1 },
    ]);
  });

  test('counts one matched audible complete recording and ignores off-phase, muted and substituted recordings for duplicate suppression', () => {
    const queue = [row('prefix-zh', { note: '下一站' }), row('prefix-zh-again', { note: '下一站' }),
      row('prefix-en', { note: 'Next station' }), row('complete-zh', { note: '完整站名', station: ' 世纪大道 ' }),
      row('other-station-en', { announcementRole: 'station-complete', announcementLanguage: 'en-US', station: '人民广场', mismatch: 'speak' }),
      row('muted-en', { announcementRole: 'station-complete', announcementLanguage: 'en-US', volume: 0 }),
      row('off-phase-en', { phase: 'arriving', announcementRole: 'station-complete', announcementLanguage: 'en-US' })];
    const plan = planQueueSpeech(library(queue), { ...context, doorSide: undefined });
    // Only the local edition can substitute system speech for a mismatched recording.
    expect(plan.queue.some(item => item.id === 'other-station-en')).toBe(!IS_PAGES_BUILD);
    expect(plan.insertions).toEqual([
      { afterId: 'prefix-en', language: 'en-US', text: 'Century Avenue', kind: 'station', volume: 1 },
    ]);
    const noComplete = planQueueSpeech(library(queue.filter(item => item.id !== 'complete-zh')), { ...context, doorSide: undefined });
    expect(noComplete.insertions.map(insertion => insertion.afterId)).toEqual(['prefix-zh', 'prefix-en']);
  });

  test('replaces only the wrong-side prompt and appends one missing door prompt per known audible language', () => {
    const queue = [row('zh-wrong-door', { note: '开左边门', volume: 0.7 }), row('en-recorded'), row('unknown'),
      row('muted', { volume: 0, announcementLanguage: 'zh-CN' })];
    const mixed = { ...library(queue), assets: [asset('zh-wrong-door'), asset('en-recorded', 'welcome', 'en'), asset('unknown'), asset('muted')] };
    const plan = planQueueSpeech(mixed, context);
    expect(plan.queue.map(item => item.id)).toEqual(['en-recorded', 'unknown', 'muted']);
    expect(plan.insertions).toEqual([
      { afterId: 'zh-wrong-door', language: 'zh-CN', text: '开右边门。', kind: 'door', volume: 0.7 },
      { afterId: 'en-recorded', language: 'en-US', text: 'Doors will open on the right.', kind: 'door', volume: 1 },
    ]);
    expect(planQueueSpeech({ ...mixed, aiSupplement: { next: false } }, context))
      .toEqual({ queue, insertions: [] });
  });

  test('retains a valid wrong-side recording when mixing is off and skips disabled or unmatched cues independently per phase', () => {
    const queue = [row('next', { note: '开左边门' }), row('arrival-disabled', { enabled: false, phase: 'arriving', note: '已到达' }),
      row('arrival-unknown', { phase: 'arriving' }), row('arrival-unmatched', { phase: 'arriving', station: '陆家嘴', note: '已到达' })];
    const mixed = { ...library(queue), aiSupplement: { arriving: true } };
    expect(planQueueSpeech(mixed, context)).toEqual({ queue: [queue[0]], insertions: [] });
    expect(planQueueSpeech(mixed, { ...context, phase: 'arriving' })).toEqual({ queue: [queue[2]], insertions: [] });
  });

  test('keeps a recording marked to opt out and schedules no automatic supplement for it', () => {
    const queue = [row('unrelated', { note: '开左边门', announcementRole: 'none' })];
    expect(planQueueSpeech(library(queue), context)).toEqual({ queue, insertions: [] });
  });
});

describe('mixed queue persistence', () => {
  test('retains explicit interchange and terminal marker purposes when saving and loading a full project', async () => {
    const items = (['transfer-prefix', 'transfer-complete', 'terminal-marker', 'terminal-prefix', 'station-suffix'] as const)
      .map((role, i) => row(String(i), { announcementRole: role, announcementLanguage: 'en-US' }));
    const restored = await readProjectPackage(createProjectPackage({ state: DEFAULT_STATE, library: library(items), queueApplied: true }));
    expect(restored.library?.queue).toEqual(items);
  });
  test('round-trips both phase options, including false, with queue note and overrides in a project package', async () => {
    const original = { ...library([row('recorded', { note: '下一站', announcementRole: 'station-prefix', announcementLanguage: 'zh-CN' })]),
      aiSupplement: { next: true, arriving: false } };
    const restored = await readProjectPackage(createProjectPackage({ state: DEFAULT_STATE, library: original, queueApplied: true }));
    expect(restored.library?.aiSupplement).toEqual({ next: true, arriving: false });
    expect(restored.library?.queue).toEqual(original.queue);
    expect(removeAudioAsset(restored.library!, 'recorded')).toEqual({ assets: [], queue: [], aiSupplement: original.aiSupplement });
  });

  test('rejects invalid options, notes, roles and languages on stored libraries', () => {
    const original = library([row('recorded')]);
    for (const override of [{ note: 3 }, { announcementLanguage: 'english' }, { announcementRole: 'first' }]) {
      const queue = [{ ...original.queue[0], ...override }] as AudioQueueItem[];
      expect(() => validateAudioLibrary({ ...original, queue })).toThrow('队列数据无效');
    }
    for (const aiSupplement of [null, [], { next: 'true' }, { other: true }]) {
      expect(() => validateAudioLibrary({ ...original, aiSupplement } as AudioLibraryState)).toThrow('补词');
    }
  });
});
