/** 实测音频队列按阶段和站点筛选，并验证语音替代和失败反馈。 */
import { expect, test } from '@playwright/test';

function toneWav(amplitude = 0.4): Buffer {
  const frames = 4800, bytes = Buffer.alloc(44 + frames * 2);
  bytes.write('RIFF', 0); bytes.writeUInt32LE(36 + frames * 2, 4); bytes.write('WAVEfmt ', 8);
  bytes.writeUInt32LE(16, 16); bytes.writeUInt16LE(1, 20); bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(24000, 24); bytes.writeUInt32LE(48000, 28); bytes.writeUInt16LE(2, 32); bytes.writeUInt16LE(16, 34);
  bytes.write('data', 36); bytes.writeUInt32LE(frames * 2, 40);
  for (let frame = 0; frame < frames; frame++) bytes.writeInt16LE(Math.round(Math.sin(2 * Math.PI * 1000 * frame / 24000) * amplitude * 32767), 44 + frame * 2);
  return bytes;
}

test.beforeEach(async ({ page }) => {
  // Keep the actual browser codec/IndexedDB while excluding React's competing autosave.
  await page.route('**/', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><html><head><meta charset="utf-8"></head><body></body></html>' }));
  await page.goto('/');
});

test('legacy library bytes and both phase queues survive reload and rejected edits', async ({ page }) => {
  await page.evaluate(async () => {
    const engine = await import('/src/audio-library.ts');
    const assets = await engine.importAudioFiles([new File(['original bytes'], 'old.wav', { type: 'audio/wav', lastModified: 42 })]);
    const queue = [engine.createAudioQueueItem(assets[0].id), {
      ...engine.createAudioQueueItem(assets[0].id), phase: 'arriving' as const, terminalTag: true, station: '世纪大道',
      mismatch: 'speak' as const, fallbackText: '{stationEn}: {messageEn}', fallbackLanguage: 'en-US', delayBefore: 1.25, volume: 0.6,
    }];
    assets[0].metadata.note = '保留备注';
    await engine.saveAudioLibrary({ assets, queue });
  });
  await page.reload();
  const result = await page.evaluate(async () => {
    const engine = await import('/src/audio-library.ts');
    const state = await engine.loadAudioLibrary();
    const context = { phase: 'next' as const, station: '世纪大道', stationEn: 'Century Avenue', messageZh: '', messageEn: '' };
    let error = '';
    try { await engine.saveAudioLibrary({ ...state, queue: [{ ...state.queue[0], phase: 'bad' as 'next' }] }); }
    catch (cause) { error = (cause as Error).message; }
    const after = await engine.loadAudioLibrary();
    return { text: await state.assets[0].blob.text(), note: state.assets[0].metadata.note, modified: state.assets[0].lastModified,
      queue: state.queue, next: engine.resolveAudioQueue(state.queue, context).map(item => item.id),
      arrival: engine.resolveAudioQueue(state.queue, { ...context, phase: 'arriving' }).map(item => item.id),
      after: after.queue, error };
  });
  expect(result.text).toBe('original bytes'); expect(result.note).toBe('保留备注'); expect(result.modified).toBe(42);
  expect(result.queue[0]).not.toHaveProperty('phase');
  expect(result.queue[1]).toMatchObject({ phase: 'arriving', terminalTag: true, station: '世纪大道', mismatch: 'speak',
    fallbackText: '{stationEn}: {messageEn}', fallbackLanguage: 'en-US', delayBefore: 1.25, volume: 0.6 });
  expect(result.next).toEqual([result.queue[0].id]); expect(result.arrival).toEqual([result.queue[1].id]);
  expect(result.error).toMatch(/队列数据无效/); expect(result.after).toEqual(result.queue);
});

test('context skips other stations and phases before decode or waits while old callers still render all enabled items', async ({ page }) => {
  const result = await page.evaluate(async wav => {
    const engine = await import('/src/audio-library.ts');
    const [tone, corrupt] = await engine.importAudioFiles([
      new File([Uint8Array.from(wav)], 'tone.wav', { type: 'audio/wav' }), new File(['broken'], 'wrong-station.wav', { type: 'audio/wav' }),
    ]);
    const base = { ...engine.createAudioQueueItem(tone.id), delayBefore: 0.1, volume: 0.5 };
    const context = { phase: 'next' as const, station: '世纪大道', stationEn: 'Century Avenue', messageZh: '', messageEn: '' };
    const queue = [base,
      { ...engine.createAudioQueueItem(corrupt.id), station: '陆家嘴', delayBefore: 600 },
      { ...engine.createAudioQueueItem(corrupt.id), phase: 'arriving' as const, delayBefore: 600 },
      { ...engine.createAudioQueueItem('missing'), enabled: false, delayBefore: 600 },
    ];
    const output = await engine.renderAudioQueue([tone, corrupt], queue, undefined, undefined, context);
    const legacy = await engine.renderAudioQueue([tone], [base, {
      ...engine.createAudioQueueItem(tone.id), phase: 'arriving', station: '陆家嘴', mismatch: 'speak',
    }]);
    const data = new DataView(await output.arrayBuffer());
    const rms = (start: number, end: number) => {
      let sum = 0; for (let i = start; i < end; i++) sum += (data.getInt16(44 + i * 2, true) / 32768) ** 2;
      return Math.sqrt(sum / (end - start));
    };
    let empty = '';
    try { await engine.renderAudioQueue([tone, corrupt], queue.slice(1), undefined, undefined, context); }
    catch (error) { empty = (error as Error).message; }
    return { size: output.size, legacySize: legacy.size, wait: rms(0, 2400), signal: rms(3000, 6000), empty };
  }, [...toneWav()]);
  expect(result.size).toBe(14444); expect(result.legacySize).toBe(24044);
  expect(result.wait).toBe(0); expect(result.signal).toBeCloseTo(0.1414, 3); expect(result.empty).toMatch(/启用/);
});

test('speech substitutes only mismatched recordings with current station defaults, templates, language, waits and gain', async ({ page }) => {
  const requests: Array<{ text: string; language: string }> = [];
  await page.route('**/api/speech', route => {
    requests.push(route.request().postDataJSON());
    return route.fulfill({ contentType: 'audio/wav', body: toneWav(0.6) });
  });
  const result = await page.evaluate(async wav => {
    const engine = await import('/src/audio-library.ts');
    const [recording, english] = await engine.importAudioFiles([
      new File([Uint8Array.from(wav)], '中文.wav', { type: 'audio/wav' }),
      new File([Uint8Array.from(wav)], '英语.wav', { type: 'audio/wav' }),
    ]);
    const context = { phase: 'next' as const, station: '世纪大道', stationEn: 'Century Avenue', messageZh: '下一站，“世纪大道”。', messageEn: 'Next station, "Century Avenue".\nChange here.' };
    const speak = { ...engine.createAudioQueueItem(recording.id), station: '陆家嘴', mismatch: 'speak' as const };
    const queue = [
      { ...speak, delayBefore: 0.1, volume: 0.5, fallbackText: '   ' },
      { ...engine.createAudioQueueItem(recording.id), station: ' 世纪大道 ', mismatch: 'speak' as const },
      { ...speak, id: 'template', fallbackText: '{stationEn} | {messageZh} | {messageEn}', fallbackLanguage: 'en-GB' },
      { ...speak, id: 'explicit-chinese', assetId: english.id, fallbackLanguage: 'zh-CN' },
      { ...speak, id: 'english-default', assetId: english.id },
      { ...speak, id: 'english-label', fallbackLanguage: 'English' },
    ];
    const output = await engine.renderAudioQueue([recording, english], queue, undefined, undefined, context);
    const data = new DataView(await output.arrayBuffer());
    const rms = (start: number, end: number) => {
      let sum = 0; for (let i = start; i < end; i++) sum += (data.getInt16(44 + i * 2, true) / 32768) ** 2;
      return Math.sqrt(sum / (end - start));
    };
    return { size: output.size, wait: rms(0, 2400), speech: rms(3000, 6000), recording: rms(8000, 11000) };
  }, [...toneWav(0.1)]);
  expect(requests).toEqual([
    { text: '世纪大道', language: 'zh-CN' },
    { text: 'Century Avenue | 下一站，“世纪大道”。 | Next station, "Century Avenue".\nChange here.', language: 'en-GB' },
    { text: '世纪大道', language: 'zh-CN' }, { text: '世纪大道', language: 'en-US' },
    { text: '世纪大道', language: 'en-US' },
  ]);
  expect(result.size).toBe(62444); expect(result.wait).toBe(0);
  expect(result.speech).toBeCloseTo(0.2121, 3); expect(result.recording).toBeCloseTo(0.0707, 3);
});

test('a failed speech response remains a visible error even when the original recording is playable', async ({ page }) => {
  await page.route('**/api/speech', route => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: '未安装中文语音。' }) }));
  const error = await page.evaluate(async wav => {
    const engine = await import('/src/audio-library.ts');
    const assets = await engine.importAudioFiles([new File([Uint8Array.from(wav)], 'original.wav', { type: 'audio/wav' })]);
    try {
      await engine.renderAudioQueue(assets, [{ ...engine.createAudioQueueItem(assets[0].id), station: '陆家嘴', mismatch: 'speak' }], undefined, undefined,
        { phase: 'next', station: '世纪大道', stationEn: '', messageZh: '', messageEn: '' });
      return '';
    } catch (cause) { return (cause as Error).message; }
  }, [...toneWav()]);
  expect(error).toMatch(/系统语音/); expect(error).toMatch(/未安装中文语音/);
});
