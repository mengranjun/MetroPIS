import { describe, expect, test } from 'vitest';
import { readWavSeconds, splitSpeechText } from '../src/voice-clone';

describe('AI 播报音轨', () => {
  test('长文案优先按句末拆分并完整保留字符', () => {
    const text = '请注意车门。'.repeat(110) + 'This train terminates here.';
    const chunks = splitSpeechText(text);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.join('')).toBe(text);
    expect(chunks.slice(0, -1).every(chunk => chunk.endsWith('。'))).toBe(true);
    expect(chunks.every(chunk => [...chunk].length <= 320)).toBe(true);
    expect(splitSpeechText('   ')).toEqual([]);
  });

  test('拒绝损坏的 WAV 音频', async () => {
    await expect(readWavSeconds(new Blob(['not an audio file']))).rejects.toThrow('有效的 WAV');
  });

});
