import { memo, useEffect, useRef } from 'react';
import { getScreenSize, renderScreen } from './renderer';
import type { ScreenScope, StudioState } from './model';
import { useLedPreviewState } from './LedColorInput';
import { useStudioAction } from './useStudioAction';

const scopeNames: Record<ScreenScope, string> = {
  all: '整组屏幕',
  overdoor: '车门上方显示屏',
  gangway: '贯通道显示屏',
  backToBack: '背靠背显示屏',
  tv: '车门旁电视',
};

type Props = {
  state: StudioState;
  time: number;
  scope: ScreenScope;
  video?: HTMLVideoElement | null;
  drawEnabled?: boolean;
};

export const Screen = memo(function Screen({ state, time, scope, video, drawEnabled = true }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const size = getScreenSize(scope, state);
  const frameState = useLedPreviewState(state, scope);
  // The only time-dependent elements on the overdoor maps are 500 ms station lights.
  // Scroll displays, TV and composite previews retain the full playback clock.
  const frameTime = scope === 'overdoor' ? Math.floor(time * 2) / 2 : time;
  const source = scope === 'all' || scope === 'tv' ? video : null;
  const draw = useStudioAction(() => {
    if (!drawEnabled || !ref.current) return;
    renderScreen(ref.current, frameState, frameTime, scope, source ? { video: source } : undefined);
  });
  useEffect(draw, [draw, drawEnabled, frameState, frameTime, scope, source]);
  useEffect(() => {
    if (!source || !drawEnabled) return;
    source.addEventListener('seeked', draw);
    source.addEventListener('loadeddata', draw);
    return () => {
      source.removeEventListener('seeked', draw);
      source.removeEventListener('loadeddata', draw);
    };
  }, [draw, source, drawEnabled]);
  const station = state.serviceHold
    ? '因故停留'
    : (state.phase === 'arriving' ? '当前站' : '下一站') + (state.nextStation || '未设置');
  return (
    <canvas
      ref={ref}
      width={size.width}
      height={size.height}
      role="img"
      className={`screen-canvas canvas-${scope}`}
      aria-label={`${scopeNames[scope]}：开往${state.direction || '未设置'}，${station}`}
    />
  );
});
