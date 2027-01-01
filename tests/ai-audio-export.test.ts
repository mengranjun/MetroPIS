import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_STATE } from '../src/data';
import { applyNamingPreset, DEFAULT_EXPORT_NAMING, formatExportFilename } from '../src/export-naming';
import {
  getAiAudioNaming,
  countAudibleAiItems,
  exportStandaloneAiAudio,
  filterVoiceProfiles,
  getAiAudioPreview,
  resolveEffectiveLanguageMode,
} from '../src/ai-audio-export';
import type { TimelineSegment } from '../src/timeline';
import type { VoiceProfile, VoiceProfiles } from '../src/voice-profiles';

const mockVoice = vi.hoisted(() => ({
  readVoiceStatus: vi.fn(),
  prepareClonedScene: vi.fn(),
  prepareClonedSegments: vi.fn(),
}));

const mockTimelineAudio = vi.hoisted(() => ({
  prepareTimelineAudio: vi.fn(),
  prepareTimelinePlayback: vi.fn(),
}));

vi.mock('../src/voice-clone', () => mockVoice);
vi.mock('../src/timeline-audio', () => mockTimelineAudio);

function makeProfile(language: 'zh-CN' | 'en-US'): VoiceProfile {
  return {
    id: language,
    language,
    name: language === 'zh-CN' ? '中文音色' : '英文音色',
    transcript: language === 'zh-CN' ? '测试原文' : 'Sample transcript',
    note: '',
    file: new File(['wav'], `${language}.wav`, { type: 'audio/wav' }),
    updatedAt: 1,
  };
}

const zhProfile = makeProfile('zh-CN');
const enProfile = makeProfile('en-US');
const bothProfiles: VoiceProfiles = { 'zh-CN': zhProfile, 'en-US': enProfile };

const sampleSegments: TimelineSegment[] = [
  { id: 's1', station: '世纪大道', stationEn: 'Century Avenue', phase: 'next', duration: 0.1 },
  { id: 's2', station: '世纪大道', stationEn: 'Century Avenue', phase: 'arriving', duration: 0.1, sound: false },
  { id: 's3', station: '源深体育中心', stationEn: 'Yuanshen Stadium', phase: 'next', duration: 0.1, volume: 0.6 },
];

afterEach(() => {
  vi.clearAllMocks();
});

describe('ai-audio-export helpers', () => {
  it('filters profiles and resolves effective language mode', () => {
    expect(filterVoiceProfiles(bothProfiles, 'zh-CN')).toEqual({ 'zh-CN': zhProfile });
    expect(filterVoiceProfiles(bothProfiles, 'en-US')).toEqual({ 'en-US': enProfile });
    expect(filterVoiceProfiles({ 'zh-CN': zhProfile }, 'en-US')).toEqual({});
    expect(resolveEffectiveLanguageMode(bothProfiles, 'both')).toBe('both');
    expect(resolveEffectiveLanguageMode({ 'zh-CN': zhProfile }, 'both')).toBe('zh-CN');
    expect(resolveEffectiveLanguageMode({ 'zh-CN': zhProfile }, 'en-US')).toBeNull();
  });

  it('retains the original naming preset and sanitizes the station name', () => {
    const original = applyNamingPreset(DEFAULT_EXPORT_NAMING, 'default');
    const scene = { ...DEFAULT_STATE, nextStation: '世纪/大道:东*' };
    expect(formatExportFilename(getAiAudioNaming(scene, 'scene', 'both', original))).toBe('PIS-06C02-世纪大道东-AI音频.wav');
    expect(formatExportFilename(getAiAudioNaming({ ...scene, nextStation: '' }, 'scene', 'zh-CN', original))).toBe('PIS-06C02-单场景-AI中文.wav');
    expect(formatExportFilename(getAiAudioNaming(scene, 'timeline', 'en-US', original))).toBe('PIS-06C02-连续报站-AI英文.wav');
  });

  it('previews timeline segments without leaking single-scene overrides or global mute', () => {
    const state = {
      ...DEFAULT_STATE,
      sound: false,
      volume: 0,
      aiSpeechText: { nextZh: '仅限单场景', nextEn: 'Scene only' },
    };
    const sceneItems = getAiAudioPreview(state, sampleSegments, 'scene');
    expect(sceneItems).toHaveLength(1);
    expect(sceneItems[0].zh).toBe('仅限单场景');

    const timelineItems = getAiAudioPreview(state, sampleSegments, 'timeline');
    expect(timelineItems.map(item => item.muted)).toEqual([false, true, false]);
    expect(timelineItems[0].zh).not.toBe('仅限单场景');
    expect(timelineItems[0].zh).toContain('世纪大道');
    expect(countAudibleAiItems(timelineItems, { 'zh-CN': zhProfile })).toBe(2);
  });
});

describe('exportStandaloneAiAudio', () => {
  it('exports single-scene audio for the selected language only', async () => {
    const clipFile = new File(['abc'], 'clip.wav', { type: 'audio/wav' });
    mockVoice.prepareClonedScene.mockResolvedValue({ file: clipFile, seconds: 2.4 });
    const signal = new AbortController().signal;

    const result = await exportStandaloneAiAudio({
      state: { ...DEFAULT_STATE, nextStation: '世纪大道' },
      segments: sampleSegments,
      scope: 'scene',
      languageMode: 'zh-CN',
      timingMode: 'compact',
      gapSeconds: 0.5,
      cooldown: 0,
      profiles: bothProfiles,
      serviceConfigured: true,
      signal,
      onProgress: vi.fn(),
      onMixing: vi.fn(),
    });

    expect(mockVoice.prepareClonedScene).toHaveBeenCalledWith(
      expect.objectContaining({ nextStation: '世纪大道' }),
      { 'zh-CN': zhProfile },
      signal,
      expect.any(Function),
    );
    expect(result.filename).toBe('世纪大道站-预备-AI音频-6号线.wav');
    expect(result.file.name).toBe(result.filename);
    expect(result.seconds).toBe(2.4);
    expect(result.skippedCount).toBe(0);
  });

  it('concatenates compact timeline clips with inter-segment gaps and skips muted segments', async () => {
    const clip1 = { file: new File(['1'], '1.wav', { type: 'audio/wav' }), seconds: 2 };
    const clip3 = { file: new File(['3'], '3.wav', { type: 'audio/wav' }), seconds: 3.5 };
    const merged = new File(['merged'], 'PIS-连续报站.wav', { type: 'audio/wav' });
    mockVoice.prepareClonedSegments.mockResolvedValue([clip1, null, clip3]);
    mockTimelineAudio.prepareTimelineAudio.mockResolvedValue(merged);
    const signal = new AbortController().signal;

    const result = await exportStandaloneAiAudio({
      state: { ...DEFAULT_STATE, sound: false, volume: 0 },
      segments: sampleSegments,
      scope: 'timeline',
      languageMode: 'both',
      timingMode: 'compact',
      gapSeconds: 0.5,
      cooldown: 2,
      profiles: bothProfiles,
      serviceConfigured: true,
      signal,
      onProgress: vi.fn(),
      onMixing: vi.fn(),
    });

    expect(mockVoice.prepareClonedSegments).toHaveBeenCalledWith(
      expect.objectContaining({ sound: true, volume: 1, aiSpeechText: undefined }),
      sampleSegments,
      bothProfiles,
      signal,
      expect.any(Function),
    );
    const [, compactSegments, source] = mockTimelineAudio.prepareTimelineAudio.mock.calls[0];
    expect(compactSegments.map((s: TimelineSegment) => s.duration)).toEqual([2.5, 3.5]);
    expect(source.segmentFiles).toEqual([clip1.file, clip3.file]);
    expect(result.filename).toBe('连续报站-AI音频-6号线.wav');
    expect(result.seconds).toBe(6);
    expect(result.segmentCount).toBe(2);
    expect(result.skippedCount).toBe(1);
  });

  it('returns the original clip directly when compact timeline has one unscaled clip', async () => {
    const clip = { file: new File(['only'], 'only.wav', { type: 'audio/wav' }), seconds: 1.8 };
    mockVoice.prepareClonedSegments.mockResolvedValue([clip]);

    const result = await exportStandaloneAiAudio({
      state: DEFAULT_STATE,
      segments: [sampleSegments[0]],
      scope: 'timeline',
      languageMode: 'both',
      timingMode: 'compact',
      gapSeconds: 1.2,
      cooldown: 0,
      profiles: bothProfiles,
      serviceConfigured: true,
      signal: new AbortController().signal,
      onProgress: vi.fn(),
      onMixing: vi.fn(),
    });

    expect(mockTimelineAudio.prepareTimelineAudio).not.toHaveBeenCalled();
    expect(result.seconds).toBe(1.8);
    expect(await result.file.text()).toBe('only');
  });

  it('aligns timeline AI export with visual durations and cooldown', async () => {
    const clip1 = { file: new File(['1'], '1.wav', { type: 'audio/wav' }), seconds: 2 };
    const renderedFile = new File(['aligned'], 'PIS-连续报站.wav', { type: 'audio/wav' });
    mockVoice.prepareClonedSegments.mockResolvedValue([clip1]);
    mockTimelineAudio.prepareTimelinePlayback.mockResolvedValue({
      file: renderedFile,
      schedule: { contentSeconds: [10], segments: [{ ...sampleSegments[0], duration: 12 }] },
    });

    const result = await exportStandaloneAiAudio({
      state: DEFAULT_STATE,
      segments: [sampleSegments[0]],
      scope: 'timeline',
      languageMode: 'en-US',
      timingMode: 'aligned',
      naming: { ...DEFAULT_EXPORT_NAMING, audioTimelineTemplate: '{line}-全程-{lang}-{type}' },
      gapSeconds: 0.5,
      cooldown: 2,
      profiles: bothProfiles,
      serviceConfigured: true,
      signal: new AbortController().signal,
      onProgress: vi.fn(),
      onMixing: vi.fn(),
    });

    expect(mockTimelineAudio.prepareTimelinePlayback).toHaveBeenCalledOnce();
    expect(mockTimelineAudio.prepareTimelinePlayback.mock.calls[0][3].cooldown).toBe(2);
    expect(result.filename).toBe('6号线-全程-英文-AI音频.wav');
    expect(result.seconds).toBe(12);
    expect(result.timeline).toEqual([{ ...sampleSegments[0], duration: 12 }]);
  });

  it('checks voice service readiness and reports unavailable runtime', async () => {
    mockVoice.readVoiceStatus.mockResolvedValue({ configured: false, status: 'unavailable', message: '未找到模型' });
    const onStatus = vi.fn();

    await expect(exportStandaloneAiAudio({
      state: DEFAULT_STATE,
      segments: [],
      scope: 'scene',
      languageMode: 'zh-CN',
      timingMode: 'compact',
      gapSeconds: 0.5,
      cooldown: 0,
      profiles: bothProfiles,
      serviceConfigured: false,
      signal: new AbortController().signal,
      onStatus,
      onProgress: vi.fn(),
      onMixing: vi.fn(),
    })).rejects.toThrow('未找到模型');

    expect(onStatus).toHaveBeenCalledWith(false, '未找到模型');
    expect(mockVoice.prepareClonedScene).not.toHaveBeenCalled();
  });
});
