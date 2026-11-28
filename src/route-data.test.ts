/** 验证全线站表、支线连通性、环线及延伸改名。 */
import { describe, expect, test } from 'vitest';
import { ROUTE_UPDATES } from './route-data';

const names = (id: string, branch?: string): string[] => {
  const line = ROUTE_UPDATES[id];
  return (branch ? line.branches!.find(item => item.id === branch)!.stations : line.stations).map(station => station.zh);
};
const allStations = (id: string) => ROUTE_UPDATES[id].branches?.flatMap(branch => branch.stations) ?? ROUTE_UPDATES[id].stations;

describe('complete operating station inventory', () => {
  test('covers every line and all branch stations at the verified operating counts', () => {
    const counts = [28, 31, 29, 26, 19, 28, 33, 30, 35, 37, 40, 32, 31, 30, 30, 13, 14, 31];
    expect(Object.keys(ROUTE_UPDATES)).toHaveLength(18);
    for (let index = 0; index < counts.length; index++) {
      expect(new Set(allStations(String(index + 1)).map(station => station.zh)).size, `line ${index + 1}`).toBe(counts[index]);
    }
  });

  test('has no missing labels, duplicate stations within a path, or unsupported transfer IDs', () => {
    for (const [lineId, line] of Object.entries(ROUTE_UPDATES)) {
      for (const path of line.branches?.map(branch => branch.stations) ?? [line.stations]) {
        expect(new Set(path.map(station => station.zh)).size, `duplicates in line ${lineId}`).toBe(path.length);
        for (const station of path) {
          expect(station.zh.trim()).toBeTruthy();
          expect(station.en.trim()).toBeTruthy();
          expect(station.transfers ?? []).not.toContain(lineId);
          for (const transfer of station.transfers ?? []) expect(ROUTE_UPDATES[transfer]).toBeDefined();
        }
      }
    }
  });

  test('keeps transfer links reciprocal without deriving them from station names', () => {
    for (const lineId of Object.keys(ROUTE_UPDATES)) {
      for (const station of allStations(lineId)) {
        for (const transfer of station.transfers ?? []) {
          expect(allStations(transfer).some(other => other.zh === station.zh && other.transfers?.includes(lineId)), `${lineId} ${station.zh} -> ${transfer}`).toBe(true);
        }
      }
    }
    expect(ROUTE_UPDATES['2'].stations.find(station => station.zh === '浦东南路')!.transfers).toBeUndefined();
    expect(ROUTE_UPDATES['14'].stations.find(station => station.zh === '浦东南路')!.transfers).toBeUndefined();
  });
});

describe('branch topology', () => {
  test('5 joins both complete paths at 东川路 without connecting its two spurs', () => {
    const main = names('5', 'main');
    const branch = names('5', 'minhang');
    expect(main).toHaveLength(15);
    expect(branch).toHaveLength(11);
    expect(main.slice(0, 7)).toEqual(branch.slice(0, 7));
    expect(main.slice(6, 10)).toEqual(['东川路', '江川路', '西渡', '萧塘']);
    expect(branch.slice(6)).toEqual(['东川路', '金平路', '华宁路', '文井路', '闵行开发区']);
    expect(main).not.toContain('金平路');
    expect(branch).not.toContain('江川路');
  });

  test('10 joins 航中路 and the airport path at 龙溪路', () => {
    const main = names('10', 'main');
    const branch = names('10', 'hangzhong');
    expect(main.slice(0, 5)).toEqual(['虹桥火车站', '虹桥2号航站楼', '虹桥1号航站楼', '上海动物园', '龙溪路']);
    expect(branch.slice(0, 4)).toEqual(['航中路', '紫藤路', '龙柏新村', '龙溪路']);
    expect(main.slice(4)).toEqual(branch.slice(3));
    expect(main.at(-1)).toBe('基隆路');
    expect(branch.at(-1)).toBe('基隆路');
  });

  test('11 joins 花桥 and 嘉定北 paths at 嘉定新城 and includes both infill stations', () => {
    const main = names('11', 'main');
    const branch = names('11', 'huaqiao');
    expect(main.slice(0, 4)).toEqual(['嘉定北', '嘉定西', '白银路', '嘉定新城']);
    expect(branch.slice(0, 8)).toEqual(['花桥', '光明路', '兆丰路', '安亭', '上海汽车城', '昌吉东路', '上海赛车场', '嘉定新城']);
    expect(main.slice(3)).toEqual(branch.slice(7));
    expect(main.slice(main.indexOf('马陆'), main.indexOf('南翔') + 1)).toEqual(['马陆', '陈翔公路', '南翔']);
    expect(main.slice(main.indexOf('浦三路'), main.indexOf('御桥') + 1)).toEqual(['浦三路', '康恒路', '御桥']);
    expect(branch.at(-1)).toBe('迪士尼');
  });
});

describe('ring, extensions, and renamed stations', () => {
  test('4 stores exactly one full outer ring and wraps between 虹桥路 and 宜山路', () => {
    const ring = names('4');
    expect(ring).toHaveLength(26);
    expect(ring.slice(0, 4)).toEqual(['宜山路', '上海体育馆', '上海体育场', '东安路']);
    expect(ring.at(-1)).toBe('虹桥路');
    expect(ring).toContain('向城路');
    expect(ring).not.toContain('浦电路');
    expect(names('6')).toContain('浦电路');
  });

  test('uses current extension endpoints and excludes unopened construction stations', () => {
    expect(names('2').slice(0, 3)).toEqual(['蟠祥路·国家会计学院', '国家会展中心', '虹桥火车站']);
    expect(names('2').at(-1)).toBe('浦东1号2号航站楼');
    expect(names('17').slice(-2)).toEqual(['东方绿舟', '西岑']);
    expect(names('18').slice(0, 6)).toEqual(['康文路', '呼兰路', '爱辉路', '长江西路', '通南路', '长江南路']);
    expect(names('18')).not.toContain('江杨南路');
    expect(names('14')).not.toContain('龙居路');
    expect(names('13')[0]).toBe('金运路');
    expect(names('13').at(-1)).toBe('张江路');
    expect(names('15').at(-1)).toBe('紫竹高新区');
  });

  test('applies current names on the correct lines', () => {
    expect(names('2')).toContain('浦东南路');
    expect(names('2')).not.toContain('东昌路');
    expect(names('17')[1]).toBe('国家会展中心');
    expect(names('9')[0]).toBe('上海松江站');
    expect(names('15')).toContain('景洪路');
    expect(names('15')).not.toContain('华泾西');
    expect(names('10')).toContain('一大会址·新天地');
    expect(names('13')).toContain('一大会址·新天地');
  });
});
