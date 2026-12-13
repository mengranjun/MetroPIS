import { useCallback, useLayoutEffect, useRef } from 'react';

/** Keep event props stable while the playback clock advances. Only call after commit. */
export function useStudioAction<T extends unknown[], R>(action: (...args: T) => R) {
  const handler = useRef(action);
  useLayoutEffect(() => {
    handler.current = action;
  });
  return useCallback((...args: T) => handler.current(...args), []);
}
