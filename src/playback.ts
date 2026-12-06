/** 计算播放进度、连续循环以及非循环模式的停止位置。 */
/** Export length controls the ruler; it never truncates an actively looping marquee. */
export function advancePlayback(elapsed: number, delta: number, duration: number, loop: boolean): {elapsed:number;finished:boolean} {
  const next = Math.max(0,elapsed) + Math.max(0,delta);
  return loop ? {elapsed:next,finished:false} : {elapsed:Math.min(duration,next),finished:next >= duration};
}

export function playbackPosition(elapsed: number, duration: number, loop: boolean): number {
  if (loop && !(duration > 0)) return 0;
  return loop ? ((elapsed % duration) + duration) % duration : Math.min(duration,Math.max(0,elapsed));
}
