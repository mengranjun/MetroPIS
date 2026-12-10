import { expect, test } from 'vitest';
import { getAiSpeechTexts } from '../src/ai-speech';
import type { AudioLibraryState, AudioQueueContext } from '../src/audio-library';
import { DEFAULT_STATE, PRESETS, getLine, selectPreset } from '../src/data';
import { buildQueueSteps } from '../src/queue-steps';
import { getSceneAudioContext } from '../src/timeline-audio';

function makeLibrary(phase: AudioQueueContext['phase']): AudioLibraryState {
  const notes = phase === 'arriving'
    ? ['终点站', '到了', '可换乘', "We're now at", 'Terminal station', 'You can transfer to']
    : ['下一站', '终点站', '可换乘', 'Next station', 'Terminal station', 'You can transfer to'];
  const queue = notes.map(note => ({ id: note, assetId: note, note, phase, volume: 1, delayBefore: 0, enabled: true }));
  return {
    queue, aiSupplement: { [phase]: true },
    assets: queue.map(({ id }) => ({ id, name: id, importedAt: 0, lastModified: 0, blob: new Blob(['recording']),
      metadata: { line: '', preset: '', language: '', recordedAt: '', note: '' } })),
  };
}

test('both announcement engines agree with the station data across presets, branches, directions and phases', () => {
  const libraries = { next: makeLibrary('next'), arriving: makeLibrary('arriving') };
  for (const preset of PRESETS) {
    const line = getLine(preset.line);
    const routes = line.branches ?? [{ id: '', stations: line.stations }];
    for (const branch of routes) for (const reverse of [false, true]) {
      const stations = reverse ? [...branch.stations].reverse() : branch.stations;
      const destination = stations.at(-1)!.zh;
      const base = { ...selectPreset(DEFAULT_STATE, preset.id), routeBranch: branch.id, terminal: destination,
        direction: line.id === '4' ? (reverse ? '内圈' : '外圈') : destination };
      for (const station of stations) for (const phase of ['next', 'arriving'] as const) {
        const state = { ...base, phase, nextStation: station.zh, nextStationEn: station.en };
        const context = getSceneAudioContext(state);
        const plan = buildQueueSteps(libraries[phase], context);
        const speech = getAiSpeechTexts(state);
        const lines = [...new Set(branch.stations.filter(stop => stop.zh === station.zh).flatMap(stop => stop.transfers ?? []))]
          .filter(id => id !== line.id);
        const interchange = Boolean(lines.length || station.maglev);
        const terminal = line.id !== '4' && station.zh === destination;
        const location = [preset.id, branch.id, destination, station.zh, phase].filter(Boolean).join(' / ');
        const check = (ok: boolean, detail: string) => { if (!ok) throw Error(`${location} — ${detail}`); };
        check(context.isTerminal === terminal, 'incorrect terminal flag');
        check(Boolean(context.transfer?.full.chinese) === interchange, 'incorrect interchange flag');
        for (const [language, field, marker, prefix] of [
          ['zh-CN', 'chinese', '终点站', '可换乘'], ['en-US', 'english', 'Terminal station', 'You can transfer to'],
        ] as const) {
          const names = plan.steps.filter(step => step.type === 'ai' && step.speech.kind === 'station' && step.speech.language === language);
          const name = names[0];
          check(names.length === 1 && name.type === 'ai' && name.speech.text === (language === 'zh-CN' ? station.zh : station.en), language + ' station name missing or repeated');
          if (phase === 'arriving' && language === 'zh-CN') {
            const ending = plan.steps[plan.steps.indexOf(name) + 1];
            check(ending?.type === 'recording' && ending.item.note === '到了', 'station name must immediately precede 到了');
          }
          check(plan.queue.some(row => row.id === marker) === terminal, language + ' terminal recording');
          check(plan.queue.some(row => row.id === prefix) === Boolean(context.transfer?.afterPrefix[field]), language + ' transfer prefix');
          const fill = plan.insertions.filter(entry => entry.kind === 'transfer' && entry.language === language);
          check(fill.length === Number(interchange), language + ' number of AI transfer phrases');
          for (const id of lines) {
            const name = language === 'zh-CN' ? `${id}号线` : `Line ${id}`;
            // Line 2 must not match "Line 20" or the last digit in "12号线".
            const lineName = new RegExp(language === 'zh-CN' ? `(?:^|\\D)${id}号线` : `\\bLine ${id}\\b`);
            check(lineName.test(fill[0]?.text ?? ''), language + ' mixed cue missing ' + name);
            check(lineName.test(speech[language]), language + ' AI script missing ' + name);
          }
        }
      }
    }
  }
  // If presets were accidentally removed, an empty sweep would otherwise pass.
  expect(PRESETS.length).toBeGreaterThan(0);
});
