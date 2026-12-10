import { afterEach, describe, expect, test, vi } from 'vitest';
import { prepareClonedPhrases, readWavSeconds, splitSpeechText } from '../src/voice-clone';
import type { VoiceProfile } from '../src/voice-profiles';

afterEach(() => vi.unstubAllGlobals());

function phraseFixture(id: string) {
  const profile: VoiceProfile = { id, name: id, language: 'zh-CN', transcript: '参考原文',
    file: new File(['reference'], 'reference.wav'), updatedAt: 1, note: '' };
  vi.stubGlobal('FileReader', class {
    result = 'data:audio/wav;base64,YQ==';
    onload = () => {};
    readAsDataURL() { this.onload(); }
  });
  return { profile, label: '中文站名', text: '世纪大道' };
}

function speechResponse() {
  const data = new Uint8Array(46);
  for (const [offset, tag] of [[0, 'RIFF'], [8, 'WAVEfmt '], [36, 'data']] as const) {
    data.set(new TextEncoder().encode(tag), offset);
  }
  const view = new DataView(data.buffer);
  view.setUint32(16, 16, true);
  view.setUint32(28, 48000, true);
  view.setUint32(40, 2, true);
  return new Response(data);
}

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

  test('短句在批次中去重并复用缓存，失败仍返回其它短句', async () => {
    const first = phraseFixture('batch-cache');
    const other = { ...first, text: '陆家嘴' };
    const posts: string[] = [];
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      if (url.endsWith('/status')) return Response.json({ configured: true, status: 'ready' });
      const { text } = JSON.parse(String(init.body));
      posts.push(text);
      return text === other.text ? Response.json({ error: '测试生成失败' }, { status: 503 }) : speechResponse();
    });
    const progress: [number, number][] = [];
    const [clip, again, failed] = await prepareClonedPhrases([first, first, other], new AbortController().signal,
      ({ completed, total }) => progress.push([completed, total]));
    expect(clip.file).toBeInstanceOf(File);
    expect(again.file).toBe(clip.file);
    expect(failed).toMatchObject({ file: null, error: '测试生成失败' });
    expect(progress).toEqual([[0, 2], [1, 2], [2, 2]]);

    const [cached] = await prepareClonedPhrases([first], new AbortController().signal);
    expect(cached.file).toBe(clip.file);
    expect(posts).toEqual(['世纪大道', '陆家嘴']);
  });

  test('取消排队中的短句时不会向本地 AI 服务提交该请求', async () => {
    const phrase = phraseFixture('serial-cancel');
    const firstStarted = Promise.withResolvers<void>();
    const firstResponse = Promise.withResolvers<Response>();
    const secondWaiting = Promise.withResolvers<void>();
    const posts: string[] = [];
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      if (url.endsWith('/status')) return Response.json({ configured: true, status: 'ready' });
      const { text } = JSON.parse(String(init.body));
      posts.push(text);
      if (text === phrase.text) {
        firstStarted.resolve();
        return firstResponse.promise;
      }
      return speechResponse();
    });

    const first = prepareClonedPhrases([phrase], new AbortController().signal);
    await firstStarted.promise;
    const controller = new AbortController();
    const second = prepareClonedPhrases([{ ...phrase, text: '试图取消的音频' }], controller.signal, () => secondWaiting.resolve());
    await secondWaiting.promise;
    controller.abort();
    await expect(second).rejects.toMatchObject({ name: 'AbortError' });

    firstResponse.resolve(speechResponse());
    const third = prepareClonedPhrases([{ ...phrase, text: '取消后的新音频' }], new AbortController().signal);
    await Promise.all([first, third]);
    expect(posts).toEqual(['世纪大道', '取消后的新音频']);
  });
});
