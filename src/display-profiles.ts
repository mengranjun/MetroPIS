/** 记录各车型的 LED 行数、实拍特征、开门箭头位置及屏幕形式。 */
import type { LedProfile, StudioState, TrainPreset } from './model';

export interface DisplayProfile {
  ledProfile: LedProfile;
  ledColor?: string;
  backToBackDisplay?: 'present' | 'unverified' | 'none';
  defaultArrowPosition?: TrainPreset['defaultArrowPosition'];
  defaultBackToBackStyle?: StudioState['backToBackStyle'];
  description?: string;
}

/** User supplied photographs identify these versions; other vehicles keep their existing evidence status. */
export const DISPLAY_PROFILES: Record<string, DisplayProfile> = {
  '06C02': { ledProfile: 'classic', defaultArrowPosition: 'right', description: '贯通道采用黄色细笔画单行点阵，绿色开门箭头向下，到站时闪烁。' },
  '06C03': { ledProfile: 'classic', defaultArrowPosition: 'right', description: '贯通道采用黄色细笔画单行点阵，绿色开门箭头向下，到站时闪烁。' },
  '09A02': { ledProfile: 'large-dual', defaultArrowPosition: 'left', description: '琥珀色双行点阵参考实拍，共约 24 行，中文占 16 行，英文占 7 行，间隔 1 行。绿色箭头朝外，箭尖距边缘两列，滚动文字紧邻箭尾。到站时中文停留，英文滚动。列数和字库为近似模拟。' },
  '01A06': { ledProfile: 'modern-single', backToBackDisplay: 'unverified', description: '模拟样式为黑玻璃后的红色单行衬线点阵，水平开门箭头同为红色。' },
  '01A07': { ledProfile: 'modern-single', backToBackDisplay: 'unverified', description: '模拟样式为黑玻璃后的红色单行衬线点阵。' },
  '02A05': { ledProfile: 'modern-single', backToBackDisplay: 'unverified', description: '模拟样式为黑玻璃后的红色单行衬线点阵。' },
  '09A03': { ledProfile: 'modern-dual', ledColor:'#ffb85b', defaultArrowPosition:'right', backToBackDisplay: 'unverified', description: '模拟样式参考实拍，黑玻璃后的橙色双行点阵同时显示中英文。绿色水平箭头默认常亮，左端向左，右端向右。' },
  '09A04': { ledProfile: 'modern-dual', ledColor:'#ffb85b', defaultArrowPosition:'right', backToBackDisplay: 'unverified', description: '模拟样式参考实拍，黑玻璃后的橙色双行点阵同时显示中英文。绿色水平箭头默认常亮，左端向左，右端向右。' },
  '10A02': {
    ledProfile: 'modern-single', ledColor: '#df3b32', defaultArrowPosition: 'none',
    backToBackDisplay: 'present', defaultBackToBackStyle: '10A02',
    description: '连接处为黑玻璃红色单行衬线走字屏。背靠背屏采用银灰柜体，橙红色单行点阵左侧留黑。灯点规格按照片近似模拟。',
  },
  '18A01': { ledProfile: 'modern-single', backToBackDisplay: 'unverified', description: '端屏参考 180085 号车实拍，黑玻璃后有红色单行衬线点阵和同色水平开门箭头。' },
  '18A02': { ledProfile: 'modern-single', backToBackDisplay: 'unverified', description: '模拟样式为黑玻璃后的红色单行衬线点阵。' },
  '06C04': { ledProfile: 'modern-dual', backToBackDisplay: 'present', defaultArrowPosition: 'left', description: '实拍照片中，黑玻璃后为红色双行点阵，左侧有地铁标志和绿色水平箭头。车内另有背靠背双行屏。' },
};

// Shared reconstructions only. A cabinet is selected by the display donor, never by
// a user's color override or the line currently being announced.
export type GangwayPanel = 'inset' | 'black' | 'glass';
const insetPanels = new Set(['01A01', '01A03', '01A04', '01A05', '02A01', '02A02', '02A03', '02A04', '03A01', '11A02']);
const blackPanels = new Set(['01A02', '04A01', '07A01', '07A02', '08C02', '08C03', '08C04', '09A01', '11A01', '11A03', '12A01', '13A02']);

export function sharedGangwayPanel(preset: TrainPreset): GangwayPanel | undefined {
  if (preset.gangwayDisplay === 'none' || preset.ledProfile) return undefined;
  if (insetPanels.has(preset.id)) return 'inset';
  return blackPanels.has(preset.id) ? 'black' : 'glass';
}

export function hasNativeDualLed(preset: TrainPreset) {
  return preset.ledProfile === 'large-dual' || preset.ledProfile === 'modern-dual';
}

export function hasHorizontalArrow(preset: TrainPreset) {
  return preset.ledProfile ? preset.ledProfile !== 'classic'
    : preset.id === '11A01' || sharedGangwayPanel(preset) === 'glass';
}

export function overdoorProfile(preset: TrainPreset) {
  if (['02A03', '02A04', '10A01', '13A01'].includes(preset.id)) return 'continuous';
  if (['04A01', '04A02', '08C04'].includes(preset.id)) return 'folded';
  if (preset.id === '01A06') return 'five';
  if (preset.line === '16') return 'three';
  if (preset.id === '03A02') return 'two-row';
  if (preset.id === '10A02') return 'angled';
  return preset.style;
}
