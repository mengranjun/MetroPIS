import { getOrderedRouteStations } from './data';
import type { StudioState } from './model';
import type { TimelineSegment } from './timeline';

export function getRouteMismatches(state: StudioState, segments: readonly TimelineSegment[]): number[] {
  const stops = new Set(getOrderedRouteStations(state).map(station => station.zh));
  return segments.flatMap((segment, index) => stops.has(segment.station.trim()) ? [] : [index]);
}


