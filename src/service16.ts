/** 定义 16 号线普通车、大站车与直达车的停站和专属报站。 */
import type {ServiceMode16, Station, StudioState} from './model';

export type {ServiceMode16} from './model';

const EXPRESS_STOPS = new Set(['龙阳路','罗山路','新场','惠南','临港大道','滴水湖']);
const DIRECT_STOPS = new Set(['龙阳路','滴水湖']);

export function getService16Name(stateOrMode: Pick<StudioState,'serviceMode16'> | ServiceMode16 = 'local'): '普通车'|'大站车'|'直达车' {
  const mode = typeof stateOrMode === 'string' ? stateOrMode : stateOrMode.serviceMode16;
  return mode === 'express' ? '大站车' : mode === 'direct' ? '直达车' : '普通车';
}

export function getService16Stations(physicalStations: Station[], mode: ServiceMode16 = 'local'): Station[] {
  const stops = mode === 'express' ? EXPRESS_STOPS : mode === 'direct' ? DIRECT_STOPS : null;
  return stops ? physicalStations.filter(station => stops.has(station.zh)) : [...physicalStations];
}

export function getService16AnnouncementPrefix(state: StudioState, orderedStops: readonly Station[],
  pronounce: (station: string) => string = name => name): string {
  const terminal = pronounce(state.terminal || state.direction);
  if (state.serviceMode16 === 'direct') return `本次列车是直达车。终点站${terminal}。`;
  if (state.serviceMode16 !== 'express') return '';
  const intermediate = orderedStops.slice(1, -1).map(station => station.zh);
  if (!intermediate.length) return `本次列车是大站车。终点站${terminal}。`;
  const connections = intermediate.filter(name => name !== '临港大道');
  const transfer = connections.length ? `到其他车站的乘客，请在${connections.map(pronounce).join('、')}换乘。` : '';
  return `本次列车是大站车。终点站${terminal}。中途停靠${intermediate.map(pronounce).join('、')}。${transfer}`;
}
