import type { ReactNode } from 'react';
import {
  Expand,
  FileUp,
  GalleryHorizontalEnd,
  Info,
  Map,
  Maximize2,
  RectangleEllipsis,
  Tv,
  type LucideIcon,
} from 'lucide-react';
import { getBackToBackStyle, getDisplayPreset, isLegacyLine6 } from './data';
import { sharedGangwayPanel } from './display-profiles';
import { BACK_SCREEN_STYLES, type ScreenScope, type StudioState, type TrainPreset } from './model';
import { Screen } from './Screen';

function ledLabel(display: TrainPreset) {
  if (display.gangwayDisplay === 'none') return '早期未配置';
  if (display.gangwayDisplay === 'unverified') return 'LED 示意 · 硬件待核';
  switch (display.ledProfile) {
    case 'modern-single':
      return '黑玻璃 · 红色单行';
    case 'modern-dual':
      return ['09A03', '09A04'].includes(display.id) ? '黑玻璃 · 橙色双行' : '黑玻璃 · 红色双行';
    case 'large-dual':
      return '24 行点阵 · 琥珀色双行';
    default:
      if (isLegacyLine6(display.id)) return '黄色点阵 · 绿箭头';
      return { inset: '嵌入式 LED', black: '黑框点阵 LED', glass: '黑玻璃 LED' }[sharedGangwayPanel(display) ?? 'black'];
  }
}

function Heading({
  Icon,
  title,
  label,
  zoom,
  onZoom,
  children,
}: {
  Icon: LucideIcon;
  title: string;
  label: string;
  zoom: string;
  onZoom: () => void;
  children?: ReactNode;
}) {
  return (
    <div className="card-heading">
      <Icon size={17} aria-hidden="true" />
      <h3>{title}</h3>
      <span className="hardware-tag">{label}</span>
      {children}
      <button className="icon-button" aria-label={zoom} title={zoom} onClick={onZoom}>
        <Expand size={16} />
      </button>
    </div>
  );
}

type Props = {
  state: StudioState;
  time: number;
  video: HTMLVideoElement | null;
  drawEnabled: boolean;
  focus: (scope: ScreenScope) => void;
  replaceVideo: () => void;
  videoName?: string;
  changeStyle: (value: StudioState['backToBackStyle']) => void;
  enableBack: () => void;
};
export function PreviewStack({
  state,
  time,
  video,
  drawEnabled,
  focus,
  replaceVideo,
  videoName,
  changeStyle,
  enableBack,
}: Props) {
  const display = getDisplayPreset(state);
  const screens = { state, time, drawEnabled };
  const backInstalled = display.backToBackDisplay === 'present';
  return (
    <div className="preview-stack">
      <section className="preview-card">
        <Heading
          Icon={Map}
          title="车门 / 车窗上方"
          label={
            display.mapPlacement ||
            (display.style === 'paper' ? '纸质线路图' : display.style === 'dots' ? '闪灯线路图' : 'LCD 动态线路图')
          }
          zoom="放大车门上方屏幕"
          onZoom={() => focus('overdoor')}
        />
        <div className="screen-stage overdoor-stage">
          <Screen {...screens} scope="overdoor" />
        </div>
      </section>
      <section className="preview-card">
        <Heading
          Icon={RectangleEllipsis}
          title="车厢连接处上方"
          label={ledLabel(display)}
          zoom="放大连接处屏幕"
          onZoom={() => focus('gangway')}
        >
          <span className="screen-speed">{state.speed} px/s</span>
        </Heading>
        <div className="screen-stage gangway-stage">
          <Screen {...screens} scope="gangway" />
        </div>
      </section>
      <section className="preview-card tv-card">
        <Heading
          Icon={Tv}
          title="车门旁电视"
          label={isLegacyLine6(display.id) ? 'LCD · 实拍参考' : 'LCD · 共享模板'}
          zoom="放大电视屏幕"
          onZoom={() => focus('tv')}
        />
        <div className="tv-content">
          <div className="screen-stage tv-stage">
            <Screen {...screens} scope="tv" video={video} />
          </div>
          <div className="tv-description">
            <h4>{videoName || '内置电视节目'}</h4>
            <p>节目静音循环播放，报站音源独立设置。可换用 100 MB 以内的 MP4 或 WebM。</p>
            <button className="text-button replace-video" onClick={replaceVideo}>
              <FileUp size={15} />
              替换电视视频
            </button>
            <button className="text-button" onClick={() => focus('tv')}>
              <Maximize2 size={14} />
              单独查看电视屏幕
            </button>
          </div>
        </div>
      </section>
      <section className="preview-card back-to-back-card">
        <Heading
          Icon={GalleryHorizontalEnd}
          title="立柱背靠背显示屏"
          label={backInstalled ? '双面 LED · 实拍参考' : '双面 LED · 可选模拟'}
          zoom="放大背靠背屏幕"
          onZoom={() => focus('backToBack')}
        >
          <select
            className="back-style-select"
            aria-label="背靠背屏幕样式"
            value={getBackToBackStyle(state)}
            onChange={(e) => changeStyle(e.currentTarget.value as StudioState['backToBackStyle'])}
          >
            {Object.entries(BACK_SCREEN_STYLES).map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </Heading>
        <div className="screen-stage back-to-back-stage">
          {state.backToBackEnabled !== false ? (
            <Screen {...screens} scope="backToBack" />
          ) : (
            <div className="disabled-screen">
              <p>背靠背屏已关闭</p>
              <button className="button secondary" onClick={enableBack}>
                开启背靠背屏
              </button>
            </div>
          )}
        </div>
        <div className="card-caption">
          {backInstalled ? '双面外壳按实拍参考模拟' : '可选模拟，实际安装情况待核验'}
          <span>{state.backToBackSpeed ?? state.speed} px/s</span>
        </div>
      </section>
      <div className="approximation-note">
        <Info size={15} />
        <span>模拟画面仅供创作参考。各车型的设备差异、字库与改造版本详见车型资料。</span>
      </div>
    </div>
  );
}
