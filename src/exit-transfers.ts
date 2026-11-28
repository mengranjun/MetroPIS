/** 上海地铁虚拟换乘的线路关系，保留按线路组合判定的站内换乘。 */

// 上海市交通委出站换乘问答：https://jtw.sh.gov.cn/zsk/20210707/e9b74f0f9aff4e70819586a5f0cefe11.html
// 上海地铁发布的五站名单：https://cmp.whlyj.sh.gov.cn/CMP/news_view.ac?id=cfc0e0dc94c54753b93fccb733bccc5a
// 2／15 号线娄山关路已开通站内通道：https://www.shcn.gov.cn/col6991/20250102/1275679.html
const fareAreaGroups: Readonly<Record<string, readonly (readonly string[])[]>> = {
  上海火车站: [['1'], ['3', '4']],
  南京西路: [['2'], ['12'], ['13']],
  长清路: [['7'], ['13']],
  曹杨路: [['3', '4', '11'], ['14']],
};

export const DIRECTIONAL_TRANSFER_STATION = '虹桥2号航站楼';

export function usesExitTransfer(station: string, from: string, to: string): boolean {
  // Available paths at Hongqiao depend on both train directions. A scene specifies only the
  // current train's direction, so announce the exit option as conditional.
  if (station === DIRECTIONAL_TRANSFER_STATION) {
    return (from === '2' && to === '10') || (from === '10' && to === '2');
  }
  if (!Object.hasOwn(fareAreaGroups, station)) return false;
  const groups = fareAreaGroups[station];
  const fromArea = groups.findIndex(group => group.includes(from));
  const toArea = groups.findIndex(group => group.includes(to));
  return fromArea >= 0 && toArea >= 0 && fromArea !== toArea;
}
