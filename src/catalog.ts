/** 记录列车型号、所属线路和历史状态，供车型菜单使用。 */
/**
 * Model directory researched in docs/research.md.
 * A reference entry identifies a model, not a verified PIS layout or live fleet status.
 * Shared and loaned trains appear only under their original line to keep IDs unique.
 */
export const CATALOG: Array<{
  id: string;
  line: string;
  alias: string;
  status: '参考车型' | '历史车型' | '状态待核';
}> = [
  { id: '01A01', line: '1', alias: '原 DC01A / DC01B', status: '历史车型' },
  { id: '01A02', line: '1', alias: '原 DC01C', status: '参考车型' },
  { id: '01A03', line: '1', alias: '原 AC01A / AC01C', status: '参考车型' },
  { id: '01A04', line: '1', alias: '原 AC01B', status: '参考车型' },
  { id: '01A05', line: '1', alias: '原 AC06', status: '参考车型' },
  { id: '01A06', line: '1', alias: '钢铁侠', status: '参考车型' },
  { id: '01A07', line: '1', alias: '钢铁侠二世', status: '参考车型' },
  { id: '01A08', line: '1', alias: '型号及上线状态待核', status: '状态待核' },

  { id: '02A01', line: '2', alias: '原 AC02', status: '参考车型' },
  { id: '02A02', line: '2', alias: '原 AC08', status: '参考车型' },
  { id: '02A03', line: '2', alias: '原 AC17A', status: '参考车型' },
  { id: '02A04', line: '2', alias: '原 AC17B', status: '参考车型' },
  { id: '02A05', line: '2', alias: '绿灯侠', status: '参考车型' },

  { id: '03A01', line: '3', alias: '原 AC03', status: '参考车型' },
  { id: '03A02', line: '3', alias: '3、4 号线共享车型', status: '参考车型' },
  { id: '04A01', line: '4', alias: '原 AC05', status: '参考车型' },
  { id: '04A02', line: '4', alias: '3、4 号线共享车型', status: '参考车型' },

  { id: '05C01', line: '5', alias: '原 AC11', status: '参考车型' },
  { id: '05C02', line: '5', alias: '六节编组增购车型', status: '参考车型' },

  { id: '06C01', line: '6', alias: '原 AC12', status: '参考车型' },
  { id: '06C02', line: '6', alias: '纸花木兰', status: '参考车型' },
  { id: '06C03', line: '6', alias: '电花木兰', status: '参考车型' },
  { id: '06C04', line: '6', alias: '花木兰三世', status: '参考车型' },

  { id: '07A01', line: '7', alias: '原 AC10', status: '参考车型' },
  { id: '07A02', line: '7', alias: '增购车型', status: '参考车型' },
  { id: '07A03', line: '7', alias: '2020增购车型 · PIS待核', status: '参考车型' },

  { id: '08C01', line: '8', alias: '原 AC07', status: '参考车型' },
  { id: '08C02', line: '8', alias: '原 AC15A · 含借调记录', status: '参考车型' },
  { id: '08C03', line: '8', alias: '原 AC15B', status: '参考车型' },
  { id: '08C04', line: '8', alias: '增购车型', status: '参考车型' },

  { id: '09A01', line: '9', alias: '原 AC04', status: '参考车型' },
  { id: '09A02', line: '9', alias: '原 AC09A', status: '参考车型' },
  { id: '09A03', line: '9', alias: '创可贴', status: '参考车型' },
  { id: '09A04', line: '9', alias: '创可贴二世', status: '参考车型' },
  { id: '09ASY', line: '9', alias: 'SH09 / 09ASH · 实验车型', status: '历史车型' },

  { id: '10A01', line: '10', alias: '原 AC13', status: '参考车型' },
  { id: '10A02', line: '10', alias: '增购车型', status: '参考车型' },
  { id: '11A01', line: '11', alias: '原 AC16', status: '参考车型' },
  { id: '11A02', line: '11', alias: '增购车型', status: '参考车型' },
  { id: '11A03', line: '11', alias: '增购车型', status: '参考车型' },

  { id: '12A01', line: '12', alias: '原 AC09B', status: '参考车型' },
  { id: '12A02', line: '12', alias: '增购车型', status: '参考车型' },
  { id: '12A03', line: '12', alias: '增购车型 · PIS待核', status: '参考车型' },
  { id: '12A04', line: '12', alias: '型号及上线状态待核', status: '状态待核' },

  { id: '13A01', line: '13', alias: '原 AC18', status: '参考车型' },
  { id: '13A02', line: '13', alias: '增购车型', status: '参考车型' },
  { id: '13A03', line: '13', alias: '2026增购车型', status: '参考车型' },
  { id: '14A01', line: '14', alias: '八节 A 型列车', status: '参考车型' },
  { id: '15A01', line: '15', alias: '六节 A 型列车', status: '参考车型' },

  { id: '16A01', line: '16', alias: '原 AC19', status: '参考车型' },
  { id: '16A02', line: '16', alias: '增购车型', status: '参考车型' },
  { id: '16A03', line: '16', alias: '型号及上线状态待核', status: '状态待核' },
  { id: '17A01', line: '17', alias: '首批车型', status: '参考车型' },
  { id: '17A02', line: '17', alias: '2024增购车型 · PIS待核', status: '参考车型' },
  { id: '18A01', line: '18', alias: '首批全自动驾驶车型', status: '参考车型' },
  { id: '18A02', line: '18', alias: '2025增购车型 · PIS待核', status: '参考车型' },
];
