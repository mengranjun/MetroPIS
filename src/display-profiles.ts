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
  '06C02': { ledProfile: 'classic', defaultArrowPosition: 'right', description: '黄色单行点阵，绿色向下开门箭头；到站时闪烁。' },
  '06C03': { ledProfile: 'classic', defaultArrowPosition: 'right', description: '黄色单行点阵，绿色向下开门箭头；到站时闪烁。' },
  '09A02': { ledProfile: 'large-dual', defaultArrowPosition: 'left', description: '用户实拍校正：约24行琥珀色双行点阵，中文16行、英文7行、间隔1行；绿色水平箭头按所在左/右端向外，两端固定留位。到站时中文停留、英文滚动；列数及字库为近似。' },
  '01A06': { ledProfile: 'modern-single', backToBackDisplay: 'unverified', description: '用户指定版本：隐藏黑玻璃内的红色单行衬线点阵，同色水平开门箭头。' },
  '01A07': { ledProfile: 'modern-single', backToBackDisplay: 'unverified', description: '用户指定版本：隐藏黑玻璃内的红色单行衬线点阵。' },
  '02A05': { ledProfile: 'modern-single', backToBackDisplay: 'unverified', description: '用户指定版本：隐藏黑玻璃内的红色单行衬线点阵。' },
  '09A03': { ledProfile: 'modern-dual', ledColor:'#ffb85b', defaultArrowPosition:'right', backToBackDisplay: 'unverified', description: '用户最新实拍参考：黑玻璃内橙色双行点阵，中英上下同时显示，绿色水平箭头默认常亮；左端向左、右端向右。' },
  '09A04': { ledProfile: 'modern-dual', ledColor:'#ffb85b', defaultArrowPosition:'right', backToBackDisplay: 'unverified', description: '用户最新实拍参考：黑玻璃内橙色双行点阵，中英上下同时显示，绿色水平箭头默认常亮；左端向左、右端向右。' },
  '10A02': {
    ledProfile: 'modern-single', ledColor: '#df3b32', defaultArrowPosition: 'none',
    backToBackDisplay: 'present', defaultBackToBackStyle: '10A02',
    description: '用户实拍参考：连接处为黑玻璃红色单行衬线走字屏；背靠背屏为银灰柜体、左侧留黑的橙红单行点阵。灯点规格按照片近似。',
  },
  '18A01': { ledProfile: 'modern-single', backToBackDisplay: 'unverified', description: '用户实拍180085：隐藏黑玻璃内的红色单行衬线点阵，同色水平开门箭头。' },
  '18A02': { ledProfile: 'modern-single', backToBackDisplay: 'unverified', description: '用户指定版本：隐藏黑玻璃内的红色单行衬线点阵。' },
  '06C04': { ledProfile: 'modern-dual', backToBackDisplay: 'present', defaultArrowPosition: 'left', description: '用户实拍：隐藏黑玻璃红色双行点阵，左侧地铁标志与绿色水平箭头；车内另有背靠背双行屏。' },
};
