import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_STATE } from '../src/data';
import {
  applyNamingPreset, DEFAULT_EXPORT_NAMING, detectNamingPreset, EXPORT_NAMING_STORAGE_KEY,
  formatExportFilename, formatPronunciationFilename, getExportSubject, loadExportNaming,
  MAX_NAMING_LABEL_LENGTH, MAX_NAMING_TEMPLATE_LENGTH, saveExportNaming,
  type FormatExportFilenameInput,
} from '../src/export-naming';

const scene: FormatExportFilenameInput = {
  ...getExportSubject({
    ...DEFAULT_STATE, presetId: '22-TEMP-18A02', displayPresetId: '18A02', nextStation: '申江路', direction: '裕安',
  }),
  kind: 'audio', mode: 'scene', extension: 'wav', config: DEFAULT_EXPORT_NAMING,
};

describe('media export names', () => {
  it('names both announcement phases using the route line, independent of the display style', () => {
    const video = { ...scene, kind: 'video' as const, extension: 'mp4' };
    expect(formatExportFilename(scene)).toBe('申江路站-预备-AI音频-22号线.wav');
    expect(formatExportFilename(video)).toBe('申江路站-预备-视频-22号线.mp4');
    expect(formatExportFilename({ ...scene, phase: 'arriving' })).toBe('申江路站-到了-AI音频-22号线.wav');
    expect(formatExportFilename({ ...video, phase: 'arriving' })).toBe('申江路站-到了-视频-22号线.mp4');
    expect(formatExportFilename({ ...scene, station: '上海南站' })).toBe('上海南站-预备-AI音频-22号线.wav');
  });

  it('applies presets to both media and timelines while retaining chosen labels', () => {
    const config = applyNamingPreset({ ...scene.config, nextPhaseLabel: '下一站', videoTypeLabel: '画面' }, 'line-station-phase-type');
    expect(detectNamingPreset(config)).toBe('line-station-phase-type');
    expect(formatExportFilename({ ...scene, config })).toBe('22号线-申江路站-下一站-AI音频.wav');
    expect(formatExportFilename({ ...scene, config, mode: 'timeline', kind: 'video', extension: 'webm' }))
      .toBe('22号线-连续报站-画面.webm');
    expect(formatExportFilename({ ...scene, mode: 'timeline', typeLabelOverride: '混合播报' }))
      .toBe('连续报站-混合播报-22号线.wav');
  });

  it('keeps the original PIS and 上海地铁 presets available', () => {
    const config = applyNamingPreset(scene.config, 'default');
    expect(formatExportFilename({ ...scene, config, languageMode: 'en-US' }))
      .toBe('PIS-22-TEMP-18A02-申江路-AI英文.wav');
    expect(formatExportFilename({ ...scene, config, kind: 'video', scope: 'gangway', extension: 'MP4' }))
      .toBe('上海地铁-22-TEMP-18A02-申江路-gangway.mp4');
  });

  it('uses independent templates, token values and the supplied time', () => {
    const config = {
      ...scene.config,
      audioSceneTemplate: '{date}_{time} {station}往{direction}-{lang}-{type}',
      videoSceneTemplate: '{station}-{scopeName}-{phase}',
      audioTypeLabel: '录音', arrivalPhaseLabel: '到站',
    };
    expect(detectNamingPreset(config)).toBe('custom');
    expect(formatExportFilename({ ...scene, config, now: new Date(2025, 0, 3, 4, 5, 6), languageMode: 'zh-CN' }))
      .toBe('20250103_040506 申江路往裕安-中文-录音.wav');
    expect(formatExportFilename({ ...scene, config, kind: 'video', scopeName: '车门 / 车窗上方', phase: 'arriving', extension: '.webm' }))
      .toBe('申江路-车门 车窗上方-到站.webm');
    expect(formatExportFilename({ ...scene, config, mode: 'timeline' })).toBe('连续报站-录音-22号线.wav');
  });

  it('cleans path characters, duplicate extensions, blank names and Windows reserved names', () => {
    const render = (audioSceneTemplate: string) => formatExportFilename({
      ...scene, station: '  申:江/路?  ', config: { ...scene.config, audioSceneTemplate },
    });
    expect(render('../{stationUnit}\\--{phase}:*"<>|.WAV')).toBe('申江路站-预备.wav');
    expect(render('NUL')).toBe('_NUL.wav');
    expect(render('.../\\')).toBe('申江路站-预备-AI音频-22号线.wav');
    const long = render('路'.repeat(140));
    expect(new TextEncoder().encode(long).length).toBeLessThanOrEqual(255);
    expect(long).toMatch(/^路+\.wav$/);
  });
});

describe('station-only WAVs', () => {
  it('distinguishes languages, candidates and adopted versions without a scene phase', () => {
    const reading = { station: '金吉路', lineName: '9号线', language: 'en-US' } as const;
    expect(formatPronunciationFilename(reading)).toBe('金吉路站-英文朗读名-9号线.wav');
    expect(formatPronunciationFilename({ ...reading, version: 'A' })).toBe('金吉路站-英文朗读名-样本A-9号线.wav');
    expect(formatPronunciationFilename({ ...reading, language: 'zh-CN', version: 'B' })).toBe('金吉路站-中文朗读名-样本B-9号线.wav');
    expect(formatPronunciationFilename({ ...reading, station: '金/吉路站', version: '已采用' }))
      .toBe('金吉路站-英文朗读名-已采用-9号线.wav');
    expect(formatPronunciationFilename({ ...reading, template: '{line}_{station}_{version}_{lang}.wav' }))
      .toBe('9号线_金吉路_英文.wav');
    expect(formatPronunciationFilename({ ...reading, template: '{version}' })).toBe('金吉路站-英文朗读名-9号线.wav');
  });
});

describe('naming preferences', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('remembers changes across dialogs and handles outdated or invalid settings', () => {
    const storage = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (key: string) => storage.get(key), setItem: (key: string, value: string) => storage.set(key, value) });
    expect(loadExportNaming()).toEqual(DEFAULT_EXPORT_NAMING);
    const config = { ...DEFAULT_EXPORT_NAMING, nextPhaseLabel: '即将到站', audioSceneTemplate: '{line}-{type}' };
    saveExportNaming(config);
    expect(loadExportNaming()).toEqual(config);
    storage.set(EXPORT_NAMING_STORAGE_KEY, JSON.stringify({
      nextPhaseLabel: '路'.repeat(400), audioSceneTemplate: '名'.repeat(400), arrivalPhaseLabel: false,
    }));
    expect(loadExportNaming()).toEqual({
      ...DEFAULT_EXPORT_NAMING, nextPhaseLabel: '路'.repeat(MAX_NAMING_LABEL_LENGTH), audioSceneTemplate: '名'.repeat(MAX_NAMING_TEMPLATE_LENGTH),
    });
    storage.set(EXPORT_NAMING_STORAGE_KEY, 'bad JSON');
    expect(loadExportNaming()).toEqual(DEFAULT_EXPORT_NAMING);
  });
});
