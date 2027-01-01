# 项目文件索引

从 [README.md](README.md) 启动工作台。源代码文件开头标注了模块职责，下面可按文件名查询。严格 JSON 配置、媒体和验收快照的用途记在这里。

## 项目入口与配置

| 文件 | 用途 |
| --- | --- |
| [`.gitignore`](.gitignore) | 排除依赖、构建缓存、临时目录和自动化测试输出。 |
| [`pages.yml`](.github/workflows/pages.yml) | 将 Index 分支构建为静态站点并发布到 GitHub Pages。 |
| [`index.html`](index.html) | 网页入口，提供中文页面元信息与 React 应用挂载节点。 |
| [`package.json`](package.json) | 声明 npm 脚本、运行依赖和开发依赖。 |
| [`package-lock.json`](package-lock.json) | 锁定 npm 依赖的精确版本，供 npm ci 重现安装。 |
| [`playwright.config.ts`](playwright.config.ts) | 配置 Chrome 端到端测试、预览服务器和超时。 |
| [`README.md`](README.md) | 介绍启动、车型与屏幕功能、音频编辑和视频导出。 |
| [`LICENSE`](LICENSE) | 项目原创代码的 0BSD 许可证正文。 |
| [`ASSET-LICENSES.md`](ASSET-LICENSES.md) | 列出采用 CC0 1.0 的素材，并说明第三方内容的授权范围。 |
| [`FILES.md`](FILES.md) | 索引源码、配置、测试、资料及留存样例。 |
| [`tsconfig.json`](tsconfig.json) | 定义 TypeScript 的严格检查、模块解析和编译范围。 |
| [`vite.config.ts`](vite.config.ts) | 配置 Vite 及 React 插件。 |
| [`启动PIS.cmd`](%E5%90%AF%E5%8A%A8PIS.cmd) | Windows 启动入口，检查 Node.js、安装缺失依赖并打开预览网页。 |

## 前端源码 · `src/`

| 文件 | 用途 |
| --- | --- |
| [`App.tsx`](src/App.tsx) | PIS 工作台主界面，管理场景设置、播放、项目存取和导出入口。 |
| [`ScenePicker.tsx`](src/ScenePicker.tsx) | 在单场景和连续报站之间切换，按分镜标识定位片段。 |
| [`MetroBanner.tsx`](src/MetroBanner.tsx) | 展示当前线路、车型、方向和随线路变色的上海地铁插画。 |
| [`TrainIcon.tsx`](src/TrainIcon.tsx) | 提供车型选择图标，按线路色计算文字对比色。 |
| [`SettingsNavigation.tsx`](src/SettingsNavigation.tsx) | 管理设置分组、键盘导航和跨页签快速定位。 |
| [`SceneSettings.tsx`](src/SceneSettings.tsx) | 编辑运营线路、停靠站、开门方向、终点站及报站文案。 |
| [`AnimationSettings.tsx`](src/AnimationSettings.tsx) | 配置显示车型、屏幕尺寸、速度、LED 文字、箭头和电视节目。 |
| [`LocalVoiceHelp.tsx`](src/LocalVoiceHelp.tsx) | 在网页版或本地语音服务不可用时，提供仓库链接、模型安装与启动步骤。 |
| [`AnnouncementTemplateEditor.tsx`](src/AnnouncementTemplateEditor.tsx) | 共用的普通、终点和 AI 报站模板编辑器。 |
| [`ai-speech.ts`](src/ai-speech.ts) | 按阶段和语种选择普通模板、AI 模板或手改全文，生成朗读文案和发音片段。 |
| [`ai-audio-export.ts`](src/ai-audio-export.ts) | 生成单场景或连续报站 WAV，提供与视频一致的分镜时间轴。 |
| [`VideoExportOptions.tsx`](src/VideoExportOptions.tsx) | 选择画面、时长来源、帧率、码率及单独输出 WAV 和视频声音的设置。 |
| [`PairedDownloads.tsx`](src/PairedDownloads.tsx) | 试听并分别重新下载本次生成的同名 MP4 和 WAV。 |
| [`FormFields.tsx`](src/FormFields.tsx) | 提供带说明的字段、数值输入框和开关。 |
| [`PreviewStack.tsx`](src/PreviewStack.tsx) | 编排四块同步屏幕及其放大、视频替换和样式选择入口。 |
| [`Screen.tsx`](src/Screen.tsx) | 按屏幕类型刷新预览画布，门上线路图按闪灯周期更新。 |
| [`PlaybackBar.tsx`](src/PlaybackBar.tsx) | 多屏预览和单屏放大共用的播放控制与时间轴。 |
| [`SceneInfo.tsx`](src/SceneInfo.tsx) | 显示相邻站、换乘和当前文案，支持沿线切站、复制和跳转编辑。 |
| [`ReferenceLibrary.tsx`](src/ReferenceLibrary.tsx) | 展示资料来源、可搜索的车型目录和使用说明。 |
| [`TimelineEditor.tsx`](src/TimelineEditor.tsx) | 按运行区间生成分镜、调整片段参数和顺序，撤销最近一次结构改动。 |
| [`TimelinePreflight.tsx`](src/TimelinePreflight.tsx) | 检查分镜站点和音源，定位需要修正的片段。 |
| [`RouteChangeDialog.tsx`](src/RouteChangeDialog.tsx) | 说明切换线路对分镜的影响，提供保留和重建选项。 |
| [`useStudioAction.ts`](src/useStudioAction.ts) | 保持事件回调引用稳定，避免播放时重复渲染未变的编辑面板。 |
| [`AudioWorkbench.tsx`](src/AudioWorkbench.tsx) | 音频工作台界面，负责素材导入、编排、试听和应用阶段队列。 |
| [`audio-library.ts`](src/audio-library.ts) | 在 IndexedDB 保存音频素材和队列，并解码、选取及混合适用片段。 |
| [`audio-workbench.css`](src/audio-workbench.css) | 音频工作台弹窗、导入区、素材表和队列控件的样式。 |
| [`back-alignment.ts`](src/back-alignment.ts) | 计算双行滚动的共享周期，并处理英文起点偏移。 |
| [`catalog.ts`](src/catalog.ts) | 记录列车型号、所属线路和历史状态，供车型菜单使用。 |
| [`data.ts`](src/data.ts) | 汇总线路和车型，生成报站文案，解析并校验项目参数。 |
| [`data.test.ts`](src/data.test.ts) | 验证报站句式、跨车型屏幕样式和项目 JSON 兼容性。 |
| [`deployment.ts`](src/deployment.ts) | 标识 GitHub Pages 静态构建，供音频和视频功能选择运行方式。 |
| [`display-profiles.ts`](src/display-profiles.ts) | 记录各车型的 LED 行数、实拍特征、开门箭头位置及屏幕形式。 |
| [`exit-transfers.ts`](src/exit-transfers.ts) | 定义五个出站换乘站的线路组合以及方向例外。 |
| [`export.ts`](src/export.ts) | 按选定时长和帧率录制画面并混入音源，提供网页 WebM 和本地 MP4 导出。 |
| [`export-settings.ts`](src/export-settings.ts) | 计算自适应、手动输入和跟随 AI 报站三种时长。 |
| [`frame-export.ts`](src/frame-export.ts) | 使用 WebCodecs 按帧号输出纯画布的 WebM，按样本位置混入音频。 |
| [`gangway-panel.ts`](src/gangway-panel.ts) | 绘制共享的嵌入式、黑框和黑玻璃端屏。 |
| [`led-font.ts`](src/led-font.ts) | 提供 09A02 使用的七行英文字模及点阵绘制方法。 |
| [`led-matrix.ts`](src/led-matrix.ts) | 维护固定的灯点阵列、文字蒙版和未点亮的底板，分别调整文字与箭头的亮度和对比度。 |
| [`lcd-text.ts`](src/lcd-text.ts) | 测量并换行 LCD 长站名及双语停留提示。 |
| [`led-sequence.ts`](src/led-sequence.ts) | 生成老老八模式的停留与分段滚动时序。 |
| [`led-text.ts`](src/led-text.ts) | 测量并绘制各行文字，按整列移动字形。 |
| [`led-thin.ts`](src/led-thin.ts) | 拟合、测量及绘制各车型共用的 09A02 式细字和 10A02 背靠背屏原有字形。 |
| [`led-thin-glyphs.ts`](src/led-thin-glyphs.ts) | 供中文细字模式使用的报站和站名点阵字模。 |
| [`main.tsx`](src/main.tsx) | 导入全局样式并将 React 应用挂载到网页。 |
| [`marquee.ts`](src/marquee.ts) | 根据文字宽度、速度和时间计算各滚动段的位置与周期。 |
| [`model.ts`](src/model.ts) | 定义线路、车型、屏幕和项目状态共享的类型及参数范围。 |
| [`nicknames.ts`](src/nicknames.ts) | 保存车型别称、原始来源和核验状态。 |
| [`pis-evidence.ts`](src/pis-evidence.ts) | 记录逐车型的 PIS 实拍证据和复刻范围。 |
| [`playback.ts`](src/playback.ts) | 计算播放进度、连续循环以及非循环模式的停止位置。 |
| [`playback.test.ts`](src/playback.test.ts) | 验证循环播放不重置动画时钟以及非循环按时停止。 |
| [`renderer.ts`](src/renderer.ts) | 绘制门上线路图、贯通道 LED、背靠背屏、车门旁电视和整组画面。 |
| [`route-diagram.ts`](src/route-diagram.ts) | 按运营站序绘制纸质、单点闪灯、单排或双排 LCD 线路图。 |
| [`screen-drawing.ts`](src/screen-drawing.ts) | 为各类屏幕提供边框、灯点、文字和图标的绘制函数。 |
| [`route-data.ts`](src/route-data.ts) | 维护运营站序、支线走向及站点换乘关系。 |
| [`route-data.test.ts`](src/route-data.test.ts) | 验证全线站表、支线连通性、环线及延伸改名。 |
| [`service16.ts`](src/service16.ts) | 定义 16 号线普通车、大站车与直达车的停站和专属报站。 |
| [`styles.css`](src/styles.css) | 定义共享主题、控件、工作台布局和移动导航。 |
| [`settings.css`](src/settings.css) | 设置侧栏、车型选择、字段分组和触屏控件。 |
| [`preview.css`](src/preview.css) | 线路插画、预览布局、播放栏和场景信息的容器查询。 |
| [`dialogs.css`](src/dialogs.css) | 单屏预览、视频导出、进度与提示消息。 |
| [`reference-library.css`](src/reference-library.css) | 车型资料、目录筛选和使用说明。 |
| [`timeline.css`](src/timeline.css) | 分镜编辑、预检和切换线路对话框。 |
| [`use-queue-audio.ts`](src/use-queue-audio.ts) | 按当前站点和报站阶段生成音频，并取消已过期的准备任务。 |
| [`video.ts`](src/video.ts) | 装载静音循环的电视视频，管理内置或导入素材及其资源释放。 |

## 本地服务 · `server/`

| 文件 | 用途 |
| --- | --- |
| [`index.mjs`](server/index.mjs) | 启动本地 HTTP 服务，提供开发或生产页面、健康检查和 FFmpeg 视频转码。 |
| [`speech.mjs`](server/speech.mjs) | 校验站名语音合成请求，限制并发及超时，并调用本机语音引擎。 |
| [`speech.ps1`](server/speech.ps1) | 调用 Windows System.Speech，将符合语言的语音合成为 WAV。 |

## 测试 · `tests/`

| 文件 | 用途 |
| --- | --- |
| [`09a02-matrix.e2e.ts`](tests/09a02-matrix.e2e.ts) | 验证 09A02 双行点阵尺寸、字形、箭头和到站滚动。 |
| [`10a02-led.e2e.ts`](tests/10a02-led.e2e.ts) | 验证 10A02 两块实拍走字屏的版式、滚动和样式保存。 |
| [`adaptive-export.e2e.ts`](tests/adaptive-export.e2e.ts) | 检查 MP4 灯位、主线程卡顿、取消、分镜复用、时长、报站音频和黑玻璃屏底边。 |
| [`alignment-v8.e2e.ts`](tests/alignment-v8.e2e.ts) | 检查 09A02 中英起点对齐与 09A03／09A04 的英文偏移。 |
| [`all-model-corrections.e2e.ts`](tests/all-model-corrections.e2e.ts) | 验证全车型的输入保存、箭头留位、共享电视导出及早期硬件配置。 |
| [`announcements-v6.test.ts`](tests/announcements-v6.test.ts) | 校验终点站分阶段报站、换乘文案、英文标点和旧项目字段。 |
| [`announcements-v9.test.ts`](tests/announcements-v9.test.ts) | 校验到站文案、龙阳路磁浮提示和 16 号线运行模式。 |
| [`announcement-controls.e2e.ts`](tests/announcement-controls.e2e.ts) | 验证普通模板按车型保留、AI 朗读单向跟随、箭头选色、段间停顿和中文细字。 |
| [`voice-clone-playback.e2e.ts`](tests/voice-clone-playback.e2e.ts) | 验证 AI 播报、命名、视频时长以及同名 MP4 和 WAV 的分开导出。 |
| [`arrival-display-v10.test.ts`](tests/arrival-display-v10.test.ts) | 验证到站报站省去行车前缀，覆盖常规车型、环线和 16 号线。 |
| [`arrival-tv-v10.e2e.ts`](tests/arrival-tv-v10.e2e.ts) | 检查各车型的电视站名标题随播放阶段变化，并保留自定义标题。 |
| [`arrow-corrections.e2e.ts`](tests/arrow-corrections.e2e.ts) | 检查箭头方向、留位、灯阵连续性及 MP4 中的显示。 |
| [`arrow-v7.e2e.ts`](tests/arrow-v7.e2e.ts) | 检查水平箭头的箭杆形状及朝向屏幕边缘的规则。 |
| [`arrow-v8.e2e.ts`](tests/arrow-v8.e2e.ts) | 核对 09A02 和 09A03／09A04 左右箭头的点阵形状。 |
| [`audio-conditions-v10.e2e.ts`](tests/audio-conditions-v10.e2e.ts) | 实测音频队列按阶段和站点筛选，并验证语音替代和失败反馈。 |
| [`audio-conditions-v10.test.ts`](tests/audio-conditions-v10.test.ts) | 校验队列条件、替代语音语种、请求取消和兼容行为。 |
| [`audio-controls-v7.e2e.ts`](tests/audio-controls-v7.e2e.ts) | 检查声音开关、导入音频播放器与开门方向图标。 |
| [`audio-library.e2e.ts`](tests/audio-library.e2e.ts) | 用浏览器验证 IndexedDB 持久化和 Web Audio 混音、取消及错误。 |
| [`audio-library.test.ts`](tests/audio-library.test.ts) | 校验素材元数据、排序、删除和队列输入规则。 |
| [`audio-phase-ui-v10.e2e.ts`](tests/audio-phase-ui-v10.e2e.ts) | 验证阶段队列的拖放、状态保存、试听、下载和静音应用。 |
| [`audio-workbench.e2e.ts`](tests/audio-workbench.e2e.ts) | 验证工作台素材导入、编排、刷新保留及后台解码。 |
| [`back-alignment.test.ts`](tests/back-alignment.test.ts) | 校验背靠背屏的双语时间轴和共享滚动周期。 |
| [`back-v7.e2e.ts`](tests/back-v7.e2e.ts) | 逐车型验证背靠背屏中英文本的滚动对齐。 |
| [`display-controls-v11.e2e.ts`](tests/display-controls-v11.e2e.ts) | 验证屏幕速度、箭头设置、原生宽度与项目保存和刷新。 |
| [`display-style.e2e.ts`](tests/display-style.e2e.ts) | 验证跨线路套用屏幕样式及保留运营线路、音频和原生导出尺寸。 |
| [`expanded-data.test.ts`](tests/expanded-data.test.ts) | 校验可编辑相邻站、环线方向、支线和车型专用报站。 |
| [`exit-transfers.test.ts`](tests/exit-transfers.test.ts) | 核对出站换乘的线路组合、播报顺序与自定义占位符。 |
| [`expanded-renderer.e2e.ts`](tests/expanded-renderer.e2e.ts) | 覆盖文字滚动模式、各类屏幕的柜体布局、背靠背屏和线路图。 |
| [`expanded-studio.e2e.ts`](tests/expanded-studio.e2e.ts) | 验证支线选择、邻站编辑、环线设置、单屏预览和导出。 |
| [`export-client.test.ts`](tests/export-client.test.ts) | 校验浏览器录制、音源、上传、失败清理和取消的生命周期。 |
| [`export-server.test.ts`](tests/export-server.test.ts) | 校验服务器的上传校验、转码、超时、并发和资源清理。 |
| [`glyph-v7.e2e.ts`](tests/glyph-v7.e2e.ts) | 检查 LED 英文在小数滚动位置仍保持相邻字母间隔。 |
| [`lcd-text.e2e.ts`](tests/lcd-text.e2e.ts) | 验证电视长站名换行和 LCD 停留提示的文字边界。 |
| [`led-geometry-v11.e2e.ts`](tests/led-geometry-v11.e2e.ts) | 测量自定义 LED 柜体、灯距、方向箭头和预留区域。 |
| [`led-light.e2e.ts`](tests/led-light.e2e.ts) | 对比纯红色文字和箭头调节前后的画布及 MP4 画面。 |
| [`led-modes.e2e.ts`](tests/led-modes.e2e.ts) | 验证新背靠背样式、分段播报和滚动停留提示。 |
| [`led-motion.e2e.ts`](tests/led-motion.e2e.ts) | 逐灯比较中英文位移，检查缩放笔画和完整文案。 |
| [`led-sequence.test.ts`](tests/led-sequence.test.ts) | 验证分段播报文案、语言筛选和滚动时序。 |
| [`led-text-color.e2e.ts`](tests/led-text-color.e2e.ts) | 验证两块 LED 的字色设置、复原、保存与真实视频导出。 |
| [`led-thin.e2e.ts`](tests/led-thin.e2e.ts) | 比对全部车型的中文细字点阵，并检查字间距及滚动稳定性。 |
| [`legacy-controls.e2e.ts`](tests/legacy-controls.e2e.ts) | 验证老老八的独立间距、分段时长、项目存档和自适应导出。 |
| [`line22.test.ts`](tests/line22.test.ts) | 检查 22 号线站序、临时车型及音频素材命名元数据。 |
| [`marquee-v11.e2e.ts`](tests/marquee-v11.e2e.ts) | 测试各屏滚动速度、空白起点、双行对齐及段间停顿。 |
| [`marquee.test.ts`](tests/marquee.test.ts) | 校验滚动布局的测宽、防重叠、清屏、重复周期及暂停。 |
| [`mobile-led-gesture.e2e.ts`](tests/mobile-led-gesture.e2e.ts) | 验证触屏调节字号、滑动防误触及存储失败的恢复行为。 |
| [`mobile-led-sizing.e2e.ts`](tests/mobile-led-sizing.e2e.ts) | 验证手机恢复大字号的场景时，双行点阵留出上下间距。 |
| [`mobile-workbench.e2e.ts`](tests/mobile-workbench.e2e.ts) | 验证手机预览与设置切换、播放控制、横屏和弹层交互。 |
| [`ordinary-announcements.test.ts`](tests/ordinary-announcements.test.ts) | 验证普通报站模板按运营车型保存、占位符展开、终点站优先级和旧档兼容。 |
| [`pages-static.e2e.ts`](tests/pages-static.e2e.ts) | 在纯静态子路径验证网页预览、项目设置保存和实际 WebM 下载。 |
| [`phase-playback-v10.e2e.ts`](tests/phase-playback-v10.e2e.ts) | 切换实际报站队列，验证站名替代语音和 MP4 音轨。 |
| [`photo-corrections.e2e.ts`](tests/photo-corrections.e2e.ts) | 对照 06C02／06C03 的 LED 和电视显示，检查播放和导出。 |
| [`render-v6.e2e.ts`](tests/render-v6.e2e.ts) | 验证各车型的双语动画、箭头模式、琥珀色玻璃和字形清晰度。 |
| [`renderer-profiles.e2e.ts`](tests/renderer-profiles.e2e.ts) | 验证环线、折叠线路图、邻站卡和连续灯带等车型版式。 |
| [`shared-screens.e2e.ts`](tests/shared-screens.e2e.ts) | 验证共享端屏、交错站名、单点灯、双排折返和支线选择。 |
| [`ring-tv-corrections.e2e.ts`](tests/ring-tv-corrections.e2e.ts) | 验证各车型的下一站标题和 4 号线电视双卡片。 |
| [`speech-server-v10.test.ts`](tests/speech-server-v10.test.ts) | 验证本机语音接口及 Windows 语音合成行为。 |
| [`scene-modes.e2e.ts`](tests/scene-modes.e2e.ts) | 检查终点联动、模板编辑器和新增模式的配置。 |
| [`studio-v6.e2e.ts`](tests/studio-v6.e2e.ts) | 覆盖显示控制及换乘设置保存、终点站模板和 09A03 导出。 |
| [`studio-v9.e2e.ts`](tests/studio-v9.e2e.ts) | 检查侧栏尺寸、16 号线运行模式、英文字形和音频导出。 |
| [`studio.e2e.ts`](tests/studio.e2e.ts) | 覆盖工作台编辑、预览、全目录渲染、移动端布局和 MP4 导出。 |
| [`studio-navigation.e2e.ts`](tests/studio-navigation.e2e.ts) | 验证沿线切站、焦点、快捷键、车型检索、跨尺寸布局与闪灯重绘。 |
| [`timeline-editing.e2e.ts`](tests/timeline-editing.e2e.ts) | 验证全程生成、键盘跳转、撤销和输入错误提示。 |
| [`terminal-arrival.e2e.ts`](tests/terminal-arrival.e2e.ts) | 验证终点站双语模板编辑、09A02 预览和真实 MP4。 |
| [`terminal-arrival.test.ts`](tests/terminal-arrival.test.ts) | 校验终点判断、下一站和到站措辞、占位符及项目兼容。 |
| [`video.test.ts`](tests/video.test.ts) | 校验电视视频的加载、静音回放、取消和释放过程。 |

## 资料、设计与验收记录 · `docs/`

| 文件 | 用途 |
| --- | --- |
| [`09a02-matrix-measurement.md`](docs/09a02-matrix-measurement.md) | 根据实拍估算 09A02 的点阵尺寸、字高及测量限制。 |
| [`10a02-led-measurement.md`](docs/10a02-led-measurement.md) | 记录 10A02 两块实拍走字屏的外框比例和点阵估算。 |
| [`shared-screens.md`](docs/shared-screens.md) | 说明共享端屏和线路图的实车参考、适用车型及逐帧检查方法。 |
| [`audio-workbench-v9.md`](docs/audio-workbench-v9.md) | 描述音频素材工作台及按报站阶段应用的队列。 |
| [`nickname-verification-2026-11-14.md`](docs/nickname-verification-2026-11-14.md) | 核对各车型民间称呼及其来源。 |
| [`pis-audit-lines-1-9.md`](docs/pis-audit-lines-1-9.md) | 记录 1—9 号线各车型的屏幕实拍与待核项目。 |
| [`pis-audit-lines-10-18.md`](docs/pis-audit-lines-10-18.md) | 记录 10—18 号线各车型的屏幕实拍与待核项目。 |
| [`progress.md`](docs/progress.md) | 保留 PIS 工作台早期实现进度。 |
| [`reference-corrections.md`](docs/reference-corrections.md) | 记录 06C02／06C03 实拍对照和箭头、电视修正。 |
| [`reference-expanded-pis.md`](docs/reference-expanded-pis.md) | 记录新增参考图及对背靠背屏和线路图的核验。 |
| [`research.md`](docs/research.md) | 整理公开资料、列车目录和模拟范围。 |
| [`route-verification-2026-11-14.md`](docs/route-verification-2026-11-14.md) | 记录 1—18 号线完整站序及换乘来源。 |
| [`service16-research-2026-11-16.md`](docs/service16-research-2026-11-16.md) | 记录 16 号线不同运行模式的停站证据。 |
| [`superpowers/2026-11-15-terminal-arrival.md`](docs/superpowers/2026-11-15-terminal-arrival.md) | 记录 09A02 点阵和终点站报站的调整。 |
| [`superpowers/plans/2026-11-14-all-model-corrections.md`](docs/superpowers/plans/2026-11-14-all-model-corrections.md) | 制定全车型字段、排版和同步修正的实施步骤。 |
| [`superpowers/plans/2026-11-14-arrow-corrections.md`](docs/superpowers/plans/2026-11-14-arrow-corrections.md) | 制定箭头形状、留位和开门联动的实施步骤。 |
| [`superpowers/plans/2026-11-14-expanded-pis.md`](docs/superpowers/plans/2026-11-14-expanded-pis.md) | 制定支线、背靠背屏和扩展显示模式的实施步骤。 |
| [`superpowers/plans/2026-11-14-photo-corrections.md`](docs/superpowers/plans/2026-11-14-photo-corrections.md) | 制定 6 号线 LED 和电视实拍对照的修正步骤。 |
| [`superpowers/plans/2026-11-14-pis-studio.md`](docs/superpowers/plans/2026-11-14-pis-studio.md) | 保留工作台初版的实施计划。 |
| [`superpowers/plans/2026-11-15-pis-v6.md`](docs/superpowers/plans/2026-11-15-pis-v6.md) | 制定双语滚动、换乘文案及箭头修正的实施步骤。 |
| [`superpowers/plans/2026-11-15-ring-tv-corrections.md`](docs/superpowers/plans/2026-11-15-ring-tv-corrections.md) | 制定 4 号线及电视站名提示的修正步骤。 |
| [`superpowers/plans/2026-11-16-phase-audio-v10.md`](docs/superpowers/plans/2026-11-16-phase-audio-v10.md) | 制定阶段音频队列、语音提示及到站显示的实施步骤。 |
| [`superpowers/reports/v10-acceptance.md`](docs/superpowers/reports/v10-acceptance.md) | 记录 V10 验收用例和执行结果。 |
| [`superpowers/reports/v10-audio-rules-report.md`](docs/superpowers/reports/v10-audio-rules-report.md) | 记录 V10 音频阶段、站点和替代语音规则的验证。 |
| [`superpowers/reports/v10-audio-ui-report.md`](docs/superpowers/reports/v10-audio-ui-report.md) | 记录 V10 音频工作台交互测试。 |
| [`superpowers/reports/v10-display-report.md`](docs/superpowers/reports/v10-display-report.md) | 记录 V10 到站显示和文案验证。 |
| [`superpowers/reports/v10-final-review.md`](docs/superpowers/reports/v10-final-review.md) | 保留 V10 规格与代码质量复核结果。 |
| [`superpowers/reports/v10-review.diff`](docs/superpowers/reports/v10-review.diff) | 保留 V10 复核时使用的代码差异快照。 |
| [`superpowers/specs/2026-11-14-all-model-corrections.md`](docs/superpowers/specs/2026-11-14-all-model-corrections.md) | 定义全车型同步及自定义字段的修正规格。 |
| [`superpowers/specs/2026-11-14-expanded-pis.md`](docs/superpowers/specs/2026-11-14-expanded-pis.md) | 定义支线、扩展报站和双面屏的表现。 |
| [`superpowers/specs/2026-11-14-photo-corrections.md`](docs/superpowers/specs/2026-11-14-photo-corrections.md) | 定义 06C02／06C03 的实拍修正目标。 |
| [`superpowers/specs/2026-11-14-pis-design.md`](docs/superpowers/specs/2026-11-14-pis-design.md) | 定义初版工作台界面和录制流程。 |

## 静态素材 · `public/`

| 文件 | 用途 |
| --- | --- |
| [`licenses/ark-pixel-ofl.txt`](public/licenses/ark-pixel-ofl.txt) | 随构建分发的细字点阵字模授权全文。 |
| [`licenses/mediabunny-mpl-2.0.txt`](public/licenses/mediabunny-mpl-2.0.txt) | 随构建分发的 Mediabunny 许可全文。 |
| [`media/README.md`](public/media/README.md) | 说明电视默认视频的内容和来源。 |
| [`media/pis-placeholder.mp4`](public/media/pis-placeholder.mp4) | 车门旁电视未导入素材时的内置循环视频。 |
| [`metro.svg`](public/metro.svg) | 工作台标志和浏览器标签图标。 |

## 本地编辑器配置 · `.idea/`

| 文件 | 用途 |
| --- | --- |
| [`.gitignore`](.idea/.gitignore) | 忽略本地 IDE 工作区、数据源和编辑请求。 |
| [`BcVjXM.iml`](.idea/BcVjXM.iml) | 描述 IDE 中的项目模块。 |
| [`git_toolbox_prj.xml`](.idea/git_toolbox_prj.xml) | 记录 GitToolBox 插件的项目级设置。 |
| [`misc.xml`](.idea/misc.xml) | 保存 IDE 的 SDK 与输出目录设置。 |
| [`modules.xml`](.idea/modules.xml) | 将 IDE 模块文件关联到项目。 |
| [`vcs.xml`](.idea/vcs.xml) | 将项目目录映射到 Git。 |
| `workspace.xml` | 本机 IDE 工作区状态，已列入忽略规则。 |

## 验收样例与诊断产物 · `output/`

这里留存过往截图、视频、诊断脚本和测试报告。正式功能的实现位于 `src/` 与 `server/`。

<details>
<summary>展开样例与诊断文件（74 项）</summary>

| 文件 | 用途 |
| --- | --- |
| [`06c02-continuous-grid.png`](output/06c02-continuous-grid.png) | 06C02 连续 LED 灯阵样例。 |
| [`06c02-led-motion.mp4`](output/06c02-led-motion.mp4) | 同一 06C02 场景修改前后的逐灯对照，包含四字放大和每帧变化计数。 |
| [`shared-screens.png`](output/shared-screens.png) | 三种连接处端屏和五种门窗上方线路图预览。 |
| [`09a02-arrow-corrected.png`](output/09a02-arrow-corrected.png) | 09A02 修正后的箭头样例。 |
| [`09a02-arrow-off.png`](output/09a02-arrow-off.png) | 09A02 箭头熄灭时的灯阵样例。 |
| [`09a02-arrow-on.png`](output/09a02-arrow-on.png) | 09A02 箭头点亮时的灯阵样例。 |
| [`09a02-measured-matrix.png`](output/09a02-measured-matrix.png) | 09A02 实测行数的点阵样例。 |
| [`09a02-terminal-arrival.mp4`](output/09a02-terminal-arrival.mp4) | 09A02 终点站到站的导出视频。 |
| [`09a02-terminal-arrival.png`](output/09a02-terminal-arrival.png) | 09A02 终点站到站预览。 |
| [`09a02-terminal-export-frame.png`](output/09a02-terminal-export-frame.png) | 09A02 终点站到站视频的校验帧。 |
| [`09a02-v7-export-frame.png`](output/09a02-v7-export-frame.png) | 09A02 V7 视频的校验帧。 |
| [`09a02-v8-export.png`](output/09a02-v8-export.png) | 09A02 V8 导出校验图。 |
| [`09a03-v6-export-frame.png`](output/09a03-v6-export-frame.png) | 09A03 V6 视频的校验帧。 |
| [`09a03-v6-preview.png`](output/09a03-v6-preview.png) | 09A03 V6 双行屏预览。 |
| [`09a03-v6.mp4`](output/09a03-v6.mp4) | 09A03 V6 双行屏导出视频。 |
| [`audio-queue-v9.mp4`](output/audio-queue-v9.mp4) | V9 音频队列导出样例。 |
| [`audio-workbench-desktop.png`](output/audio-workbench-desktop.png) | 音频工作台桌面布局样例。 |
| [`audio-workbench-v9.png`](output/audio-workbench-v9.png) | V9 音频工作台场景截图。 |
| [`final-e2e-report.json`](output/final-e2e-report.json) | 早期全量端到端测试记录。 |
| [`final-e2e-retry-report.json`](output/final-e2e-retry-report.json) | 早期端到端重试结果。 |
| [`final-validation.json`](output/final-validation.json) | 早期视频和画面验证结果。 |
| [`line3-shared-tv.mp4`](output/line3-shared-tv.mp4) | 3 号线共享电视版式导出视频。 |
| [`line3-tv-check.png`](output/line3-tv-check.png) | 3 号线电视预览对照图。 |
| [`line3-tv-export-check.png`](output/line3-tv-export-check.png) | 3 号线电视导出校验图。 |
| [`line4-tv-corrected.mp4`](output/line4-tv-corrected.mp4) | 4 号线修正后电视版式导出视频。 |
| [`line4-tv-corrected.png`](output/line4-tv-corrected.png) | 4 号线修正后的电视预览。 |
| [`line4-tv-export-frame.png`](output/line4-tv-export-frame.png) | 4 号线电视视频的校验帧。 |
| [`my-tv-program.mp4`](output/my-tv-program.mp4) | 替换电视节目场景所用的测试视频。 |
| [`phase-arrival-v10.mp4`](output/phase-arrival-v10.mp4) | V10 到站阶段音频视频样例。 |
| [`photo-renderer-check.mjs`](output/photo-renderer-check.mjs) | 生成实拍修正阶段的连接处屏和电视对照截图。 |
| [`photo-renderer-check.png`](output/photo-renderer-check.png) | 实拍修正阶段的多屏幕对照截图。 |
| [`photo-renderer-diagnose.mjs`](output/photo-renderer-diagnose.mjs) | 检查切换左右开门时 LED 尾部取样区域的像素变化。 |
| [`photo-renderer-verify.mjs`](output/photo-renderer-verify.mjs) | 根据像素抽样和断言复核连接处屏与电视的实拍修正。 |
| [`pis-09a02-arrow.mp4`](output/pis-09a02-arrow.mp4) | 09A02 箭头单屏视频样例。 |
| [`pis-back-to-back.mp4`](output/pis-back-to-back.mp4) | 背靠背屏单屏导出样例。 |
| [`pis-demo-audio.mp4`](output/pis-demo-audio.mp4) | 带音轨的导出样例。 |
| [`pis-demo-silent.mp4`](output/pis-demo-silent.mp4) | 不含音轨的整组屏幕导出样例。 |
| [`pis-tv-custom-video.mp4`](output/pis-tv-custom-video.mp4) | 换用自定义电视节目后的导出样例。 |
| [`profile-01A06-local.png`](output/profile-01A06-local.png) | 01A06 局部门上线路图样例。 |
| [`profile-02A04-continuous.png`](output/profile-02A04-continuous.png) | 02A04 连续灯带门上图样例。 |
| [`profile-04A01-continuous.png`](output/profile-04A01-continuous.png) | 04A01 连续灯带门上图样例。 |
| [`profile-04A02-ring.png`](output/profile-04A02-ring.png) | 04A02 闭合环线路线图样例。 |
| [`profile-08C04-folded.png`](output/profile-08C04-folded.png) | 08C04 折叠线路图样例。 |
| [`profile-16A01-local.png`](output/profile-16A01-local.png) | 16A01 三站式门上线路图样例。 |
| [`profile-back-to-back.png`](output/profile-back-to-back.png) | 背靠背屏渲染样例。 |
| [`profile-four-screen-composite.png`](output/profile-four-screen-composite.png) | 四块屏幕合成输出样例。 |
| [`profile-led-06C02.png`](output/profile-led-06C02.png) | 06C02 单行 LED 版式样例。 |
| [`profile-led-06C04.png`](output/profile-led-06C04.png) | 06C04 双行 LED 版式样例。 |
| [`profile-led-09A02.png`](output/profile-led-09A02.png) | 09A02 琥珀色双行 LED 版式样例。 |
| [`profile-led-18A01.png`](output/profile-led-18A01.png) | 18A01 红色单行 LED 版式样例。 |
| [`profile-paper-neighbors.png`](output/profile-paper-neighbors.png) | 纸质图相邻站版式样例。 |
| [`profile-static-height.png`](output/profile-static-height.png) | 静态双语点阵字高校验图。 |
| [`renderer-gangway.png`](output/renderer-gangway.png) | 贯通道屏基础渲染样例。 |
| [`renderer-legacy.png`](output/renderer-legacy.png) | 早期车型版式渲染样例。 |
| [`renderer-preview.png`](output/renderer-preview.png) | 渲染器预览对照图。 |
| [`renderer-tv.png`](output/renderer-tv.png) | 车门旁电视基础渲染样例。 |
| [`station-fallback-v10.mp4`](output/station-fallback-v10.mp4) | V10 站名替代语音随画面导出的视频。 |
| [`station-fallback-v10.wav`](output/station-fallback-v10.wav) | V10 站名替代语音的 WAV 样例。 |
| [`studio-all-model-corrected.png`](output/studio-all-model-corrected.png) | 全车型修正后的工作台截图。 |
| [`studio-desktop.png`](output/studio-desktop.png) | 工作台桌面布局截图。 |
| [`studio-expanded-pis.png`](output/studio-expanded-pis.png) | 扩展 PIS 功能后的工作台截图。 |
| [`studio-mobile.png`](output/studio-mobile.png) | 工作台窄屏布局截图。 |
| [`studio-photo-corrected.png`](output/studio-photo-corrected.png) | 实拍对照修正后的工作台截图。 |
| [`tv-export-check.png`](output/tv-export-check.png) | 电视导出视频的校验图。 |
| [`tv-photo-corrected.png`](output/tv-photo-corrected.png) | 实拍参照修正后的电视样例。 |
| [`v10-full-e2e-final.json`](output/v10-full-e2e-final.json) | V10 的最终全量浏览器测试记录。 |
| [`v6-09A02-crisp-english.png`](output/v6-09A02-crisp-english.png) | V6 09A02 英文点阵字形样例。 |
| [`v6-09A03-amber-dual.png`](output/v6-09A03-amber-dual.png) | V6 09A03 琥珀色双行灯阵样例。 |
| [`v6-09A04-amber-dual.png`](output/v6-09A04-amber-dual.png) | V6 09A04 琥珀色双行灯阵样例。 |
| [`v6-full-e2e.json`](output/v6-full-e2e.json) | V6 全量浏览器测试记录。 |
| [`v7-full-e2e.json`](output/v7-full-e2e.json) | V7 全量浏览器测试记录。 |
| [`v8-full-e2e.json`](output/v8-full-e2e.json) | V8 全量浏览器测试记录。 |
| [`v9-full-e2e-final.json`](output/v9-full-e2e-final.json) | V9 的最终全量浏览器测试记录。 |
| [`v9-full-e2e.json`](output/v9-full-e2e.json) | V9 全量浏览器测试记录。 |

</details>

## 生成目录和本地缓存

| 路径 | 用途 |
| --- | --- |
| `node_modules/` | npm 已安装的依赖。 |
| `dist/` | Vite 生成的生产网页。 |
| `test-results/`、`playwright-report/` | Playwright 生成的测试附件和报告。 |
| `.tmp/` | 本地运行或验证时使用的临时目录。 |
| `*.tsbuildinfo` | TypeScript 用于增量类型检查的缓存。 |
