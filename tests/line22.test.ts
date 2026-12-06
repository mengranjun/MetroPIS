/** 检查 22 号线站序、临时车型及音频素材命名元数据。 */
import { describe, expect, test } from 'vitest';
import { inferAudioMetadata } from '../src/audio-library';
import {
  DEFAULT_STATE, PRESETS, buildMessageParts, getAdjacentStations, getLine, getPreset, getRouteStations,
  getTerminalEnglish, getTransferLines, isTerminalAnnouncement, parseProject, selectPreset, selectRouteDirection,
} from '../src/data';

const provisionalPresetId = '22-TEMP-18A02';

describe('Shanghai Line 22', () => {
  test('selects the provisional 22 preset without keeping the old line’s route', () => {
    expect(PRESETS.find(preset => preset.line === '22')?.id).toBe(provisionalPresetId);
    expect(selectPreset(DEFAULT_STATE, provisionalPresetId)).toMatchObject({
      presetId: provisionalPresetId,
      nextStation: '长兴岛',
      nextStationEn: 'Changxing Island',
      direction: '裕安',
      terminal: '裕安',
      routeBranch: '',
    });
  });

  test('uses the 18A02 display hardware settings with provisional Line 22 evidence', () => {
    const template = getPreset('18A02');
    const preset = getPreset(provisionalPresetId);
    expect(preset).toMatchObject({
      line: '22', style: 'lcd', ledProfile: 'modern-single', ledColor: template.ledColor,
      gangwayDisplay: template.gangwayDisplay, backToBackDisplay: template.backToBackDisplay,
    });
    expect(preset.name).toContain('临时');
    expect(preset.fidelity).toContain('PIS 待核验');
    expect(preset.source).toBe('https://www.gzw.sh.gov.cn/shgzw_zxzx_gqdt/20260710/0585f389eb024441abbb1f9cd199c578.html');
  });

  test('preserves the published station sequence and resolves reverse-direction neighbors', () => {
    expect(getLine('22').name).toBe('22号线');
    const state = selectPreset(DEFAULT_STATE, provisionalPresetId);
    expect(getRouteStations(state).map(station => station.zh)).toEqual([
      '金吉路', '申江路', '高宝路', '凌空北路', '长兴岛', '陈家镇', '东滩', '裕安',
    ]);
    expect(getAdjacentStations({ ...state, direction: '金吉路' })).toMatchObject({
      previous: { zh: '陈家镇' }, following: { zh: '凌空北路' },
    });
    expect(getTerminalEnglish(state)).toBe("Yu'an");
  });

  test.each([['裕安', '金吉路'], ['金吉路', '裕安']])('treats %s as the destination and %s as the origin', (destination, origin) => {
    const state = selectRouteDirection(selectPreset(DEFAULT_STATE, provisionalPresetId), destination);
    expect(state.terminal).toBe(destination);
    for (const phase of ['next', 'arriving'] as const) {
      const atOrigin = { ...state, phase, nextStation: origin };
      const atDestination = { ...state, phase, nextStation: destination };
      expect(isTerminalAnnouncement(atOrigin)).toBe(false);
      expect(buildMessageParts(atOrigin).english).not.toContain('terminal station');
      expect(isTerminalAnnouncement(atDestination)).toBe(true);
      expect(buildMessageParts(atDestination).english).toContain('terminal station');
    }
  });

  test.each([
    ['金吉路', '09A02', '9'],
    ['申江路', '12A02', '12'],
  ])('includes the planned %s interchange on the Line 22 route', (station, existingPreset, transferLine) => {
    const state = { ...selectPreset(DEFAULT_STATE, provisionalPresetId), nextStation: station };
    expect(getTransferLines(state)).toEqual([transferLine]);
    expect(getTransferLines({ ...state, presetId: existingPreset })).not.toContain('22');
  });

  test('loads a saved project that uses the provisional Line 22 preset', () => {
    const state = selectPreset(DEFAULT_STATE, provisionalPresetId);
    expect(parseProject(JSON.stringify({ ...state, presetId: provisionalPresetId }))).toEqual(state);
  });

  test.each(['22号线_中文.wav', '二十二号线_中文.wav', 'L22_中文.wav'])(
    'recognizes the Line 22 audio filename %s', (filename) => {
      expect(inferAudioMetadata(filename)).toMatchObject({ line: '22', language: '中文', note: '' });
    },
  );

  test('identifies the provisional preset in an audio filename before matching 18A02', () => {
    expect(inferAudioMetadata('22-TEMP-18A02_中文.wav')).toMatchObject({
      line: '22', preset: provisionalPresetId, language: '中文', note: '',
    });
  });
});
