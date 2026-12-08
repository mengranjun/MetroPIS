import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { AiGenerationStatus, type AiGenerationProgress } from '../src/AiGenerationStatus';

function renderStatus(progress: AiGenerationProgress) {
  return renderToStaticMarkup(createElement(AiGenerationStatus, { progress, onCancel: () => {} }));
}

describe('AI voice generation status', () => {
  it('shows indeterminate progress and estimated-time status before a request completes', () => {
    const html = renderStatus({ label: '正在生成中文 AI 播报', completed: 0, total: 3 });

    expect(html).toContain('role="progressbar"');
    expect(html).not.toContain('aria-valuenow=');
    expect(html).toContain('正在估算剩余时间');
    expect(html).toContain('取消生成');
  });

  it('announces the current stage and actual completed request count', () => {
    const html = renderStatus({ label: '正在生成英语 AI 播报', completed: 2, total: 3 });

    expect(html).toMatch(/role="status"[^>]*>.*正在生成英语 AI 播报.*已完成 2 \/ 3 段/u);
    expect(html).toContain('aria-valuenow="2"');
    expect(html).toContain('aria-valuemax="3"');
  });

  it('shows a measured estimate while requests remain', () => {
    const html = renderStatus({ label: '正在生成英语 AI 播报', completed: 2, total: 3, estimatedSeconds: 17 });

    expect(html).toContain('预计剩余约 17 秒');
  });

  it('does not display an estimate during audio assembly', () => {
    const html = renderStatus({ label: '正在合并音轨', completed: 3, total: 3, estimatedSeconds: 17 });

    expect(html).toContain('正在合并音轨');
    expect(html).not.toContain('预计剩余');
  });

  it('preserves elapsed time and clears an overdue estimate if the notice remounts', () => {
    const clock = vi.spyOn(performance, 'now').mockReturnValue(20_000);
    const html = renderStatus({ label: '正在生成英语 AI 播报', completed: 2, total: 3,
      estimatedSeconds: 3, startedAt: 10_000, updatedAt: 15_000 });
    clock.mockRestore();

    expect(html).toContain('已用时 10 秒');
    expect(html).toContain('仍在生成');
    expect(html).not.toContain('预计剩余');
  });
});
