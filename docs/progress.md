# PIS prototype progress

- Empty user workspace confirmed; no existing code or Git history.
- User explicitly requested a first prototype and delegated language choice; proceed without design approval round.
- Design and plan written. Independent research, renderer and export tasks share only src/model.ts contracts.
- Decisions: local app, no cloud publishing; source audio import instead of claiming generated voice is authentic; direction and terminal can differ deliberately.
- Implemented: researched data, 56-model catalog, shared Canvas renderer, React editor, audio import, validated JSON round trip, local FFmpeg export and Windows launcher.
- Independent review found audio/timeline loop mismatch, ring direction overwriting terminal, inconsistent empty station fallbacks, hidden mobile import, and two preset hardware mismatches. All corrected; regression checks cover ring and empty names, real browser short-audio loop, mobile import visibility. Preset styles corrected from research.
- Verification: 32 unit/integration tests passed, production build passed; browser workflow passed for multi-screen editing, single-screen focus, actual silent/audio MP4, mobile controls and audio loop. Browser-generated MP4 inspected using ffprobe: H264, yuv420p, 30fps, 1920x1080 silent and 1440x180 + AAC with audio, about 3 seconds each.
- Remaining prototype boundaries: no verified original announcer recordings; universal TV illustration; newer/unverified models have generic templates; non-6/16/17 routes are partial demonstration station sets. Clearly documented in UI and README.
- Final browser run: 6/6 passed, including all 56 catalog models rendered in all four scopes. /api/health confirmed local server running and FFmpeg available. Final sample MP4 probing reconfirmed silent H264 1920x1080 30fps (2.967s) and H264/AAC single-screen 1440x180 (3.000s).

## User photo corrections

- New spec/plan: docs/superpowers/specs/2026-11-14-photo-corrections.md and corresponding plans file. Inspected both local photos; source verification in docs/reference-corrections.md.
- Implemented exact user templates, separate measured language segments,16-row round dot matrix, thin amber glyphs, independently positioned green down arrow; left-video/right-white-card TV with black Heiti and white safety ticker.
- Absolute preview clock now never wraps at export duration. Natural marquee period controls smooth repetition; timer ruler alone uses modulo. Native audio startup drift corrected against animation clock.
- Original8s muted MP4 bundled; optional user video loading, decoded frame readiness, preview focus/scrub and MP4 export integrated. Default only for06C02/03; explicitly imported video available across models.
- Independent review found defaultvideo scope regression, paused clamp media mismatch, and background-during-load export race. All fixed with targeted unit/browser regressions.
- During CSS editing the core compact rule line was accidentally removed; recovered from the previous verified production stylesheet, expanded for readability and verified UI/build again.
- Current unit suite58/58 passes; targeted browser tests confirm cumulative LED motion across a3s export boundary, exact wording/green indicator, local video replacement visible in exported960x540 H264 MP4, paused-media clamp sync.
- Final verification:58/58 unit/integration tests,11/11 Chrome browser workflows, TypeScript/Vite production build all pass. ffprobe confirms real 1920x1080 full composition and960x540 custom-program TV MP4, H264/30fps/~3s. Corrected UI and focusedTV screenshots saved in output/studio-photo-corrected.png and output/tv-photo-corrected.png. Local service and FFmpeg healthy at127.0.0.1:5173.


## 全车型同步与自由编辑（本轮）

- 继续现有 TypeScript/React/Canvas 本地工作台，无 Git 仓库，直接在用户指定工作区迭代。
- 其他线路电视、放大视图、视频导出统一为用户参考的左视频、右白底黑体站名卡、左下白底字幕；内置动态 MP4 对所有车型有效。
- 箭头区和文字区改为同一原点、同一点距的完整灯阵，消除竖直黑缝；默认右侧绿色向下箭头，08C02按2010影像/年代推断默认左侧，仍可手动切换。
- 滚动速度数字输入1–800px/s，默认500；自由编辑方向、终点及中英站名/电视标题，保留前导与结尾空格，旧JSON补全新增字段。
- 18号线已按市政府2025-12-29、2026-01-19资料更新为康文路—航头31运营站；本轮再次在线核实。
- 审查覆盖56目录项，记录见两份pis-audit文档。补齐原先遗漏的纸图/连续闪灯/窗上LCD映射；05C01、06C01、08C01、10A01早期版本不再虚构贯通道文字屏。近照不充分的型号在预览和资料中标明待核。
- 独立审查发现元数据修正仍未体现04A02环形路线、08C04两行折返、16A01三站运行模式及连续闪灯图等已知区别，交给独立实施代理按原始照片补齐最小版式。
- 新硬件浏览器回归先复现12项地图误配和2项虚构端屏，补齐映射后通过；当前数据/导出/播放单元与集成63/63通过，最终全套浏览器与构建仍待完成。

- 全套浏览器21/21通过（包含新增4种地图结构）；随后补01A06局部五站原图版式，独立复核发现的到站阶段、带空格自定义站高亮、环线终点显示、终点前站色彩问题均已有RED→GREEN回归。genericLCD同类空格高亮一并修正。最终全套将包含26项浏览器工作流。
- 重新抽取其他线路TV的MP4首帧确认左视频/右白底卡和白底黑字字幕；ffprobe为H264、960×540、30fps、3.000s。

- Final root verification on2026-11-14:63/63unit/integration checks,26/26Chrome workflows, TypeScript/Vite buildpassed. Realother-lineTVexport isH264960×54030fps3s; fullcomposition andimportedaudio exports covered bybrowser andFFmpeg tests. Health endpoint confirmsserverandFFmpeg available. LEDno-seam artifact output/06c02-continuous-grid.png andother-lineTV artifact output/studio-all-model-corrected.png viewed.
- Research limitation retained:56items reviewed doesnotmean56pixel-accurate real-car screen replicas. Missingclearphotos/fonts/currentretrofit versions remain marked;16A01ordinaryserviceonly;partialstationdatasets outside6/16/17/18 unchanged.


## 扩展PIS、完整线路与第四模块

- Spec/plan: docs/superpowers/specs/2026-11-14-expanded-pis.md及对应plan，全部完成。
- 1–18号线改用完整站序，5/10/11各两条完整支线路径；4号线26唯一站以官方外圈顺序保存，内圈反转、前后站回绕。现行更名与未开通站边界见route-verification-2026-11-14.md。
- 所有线路/车型前后相邻站中英文可手动编辑，原始空格保留；未知站不再把终点当后一站；已知站转自定义会清除继承的旧英文。纸图/闪灯/环形/LCD均显示手动或未知站的三站。
- 4号线新增内外圈按钮及独立终点开关，默认不显示终点；自动文案、电视和全部画面遵守开关，旧JSON正确继承内圈方向。
- 56车型别称53项附可追溯来源，01A08/12A04/16A03保留待核；13A03弱索引证据单独注明。按钮与资料页已接入。
- 09A02大尺寸双行琥珀LED、用户指定新版红色单行及06C04双行/logo/绿色水平箭头；到站箭头亮1.5秒灭1.5秒。三种文字模式全局可选；静止英文保留字高，横向适配。
- 新增立柱背靠背模块，独立中英文覆盖/启用/放大/MP4/整组四屏构图。未知安装型号在UI标可选模拟。getScreenSize接收state，贯通道按版式180/240/260高、第四屏1280×360。
- 新增字段的保存/导入/重载、原始空格、分支和第四屏设置已由独立浏览器审查确认。原车字库尚未取得；缺图型号仍为近似，不以家族示意宣称全批一致。
- 最终2026-11-14根代理核验：84/84单元与集成、41/41Chrome工作流、TypeScript/Vite构建全部通过。真实背靠背H2641280×36030fps、整组H2641920×108030fps、约3秒已ffprobe确认；更新后的UI与各profile截图已视检，旧4号线截图已重生为完整26站。


## 09A02箭头后续修正

- 用户新图确认09A02绿色水平实心大箭头。旧版误用了38px宽的下箭头，已改22×26点几何，约99×117画布像素、两行居中；默认位置左侧。
- 固定左右两端留位，与箭头位置/隐藏/1.5秒闪烁分开；09A02每侧40列、留足文字间距。全部水平箭头方向由doorSide决定，即使在右侧显示也可朝左；两端显示时同向。06C02/03保留已核验下箭头，无箭头背靠背屏保持全宽。
- 新增6项浏览器回归，初始3项RED复现原因，修复后通过；独立代理复核无重要问题。旧按屏幕边缘定向的断言和文档已按新要求更新。
- 最终84/84单元与集成、46/46Chrome工作流、生产构建通过。真实MP4 H2641440×26030fps约3秒，抽取亮/灭两帧确认。截图output/09a02-arrow-corrected.png、视频output/pis-09a02-arrow.mp4，亮/灭帧output/09a02-arrow-on.png及off.png。


## 2026-11-15 四图校正

- 09A02绿色水平箭头改为向文字区：左端向右、右端向左，位置/闪烁不改变预留栏。其他新版箭头继续采用此前开门侧联动，旧06C02/03向下形状保留。
- 自动生成的“即将到站”线路图标记全部改为“下一站”。
- 4号线电视始终保留上下卡，字体使用同一个stationCard路径；显示实际终点时仍用用户值，隐藏时下卡为内/外圈运行及Inner/Outer Circle。自定义字段标题保留。该静态卡与自动LED/语音报站分开。
- 4号线到站中文去掉运行方向前缀，英语自动报站任何阶段都不描述运行方向。原文覆盖仍由用户决定。
- 数据2项与画面3项先RED后修复；独立审查无重要问题。最终86/86单元/集成、48/48Chrome流程、生产构建通过。
- 实际UI导出line4-tv-corrected.mp4，H264960×54030fps3秒；抽帧line4-tv-export-frame.png核对双卡和字体。新TV与箭头预览已更新。安全启动后台服务的复合命令被工具策略阻止，已通过直接npm run dev会话成功启动，工作已完成且服务可访问。


## 2026-11-15 09A02最新实拍与终点到站模板

- 本段取代此前09A02水平/朝文字区箭头以及40行假设。按新图复用06C02/03同形9×16绿色向下箭头；两端13列固定留位，位置、隐藏、闪烁均不改变文字窗口。
- 对1000066933.jpg左右暗灯区做透视校正/峰值计数，采用24行：中文16行、暗行1行、英文7行。约192列是重建估算（188–196容差）；单张斜拍不能确认硬件精确列数或欧氏比例，详见09a02-matrix-measurement.md。
- 09A02画布1440×260缩至1440×216；有效点阵1344×168。实际浏览器像素验证中文/英文墨迹及间隔；原车字库仍未取得。保留三种显示模式及到站中文静止、英文滚动的规则。
- 所有车型自动下一站英文统一Next station；通用车型两个播放阶段删除即将到达/We are arriving at。通用LCD及16A01标题同步修改。06C02/03、09A02、4号线专用XX到了/We're now at模板保留。
- 终点到站模式auto/on/off：自动仅在到站阶段匹配当前支线端点或本次自定终点；环线仅在开启显示终点且匹配自定终点时触发。模板中英文独立编辑/恢复默认，占位符station/stationEn/door/doorEn保留原始空格与特殊字符。完整覆盖及背靠背独立覆盖保持既有优先用途。旧JSON兼容，新字段可保存/导入/重载。
- 数据/模板/序列化10项先RED再GREEN。最终根代理独立运行：96/96单元与集成、56/56Chrome工作流、TypeScript/Vite生产构建全部通过。覆盖其他箭头家族、所有车型五种范围、TV视频及音频/静音MP4导出、移动界面、环线卡片等现有能力。
- 实际UI导出output/09a02-terminal-arrival.mp4，经ffprobe确认为H264、1440×216、30fps、3.000秒；抽帧09a02-terminal-export-frame.png已目视核验。普通09A02箭头示例也已刷新output/pis-09a02-arrow.mp4与09a02-arrow-corrected.png。服务health确认ok/ffmpeg均true。

- 最终视觉审查后补充：09A02终点到站完整长句在普通模式按正常字宽滚动，保留普通短句到站静止、两个显式静止模式。新增回归先复现窄字压缩再修正。最终56项Chrome检查中55项首次通过，运行中断导致的1项环线TV超时已单独重跑通过；两次报告及合并结果存output/final-e2e-report.json、final-e2e-retry-report.json、final-validation.json。96项单元/集成与生产构建再次通过。


## 2026-11-15 第六轮：双语、终点预告、换乘与可调箭头

- 用户明确答复：双行保持相同px/s，允许先后滚完。因此保留独立自然周期，新增bilingual-scroll强制中英上下各自滚动；实际点阵位移测试证明两行等速，并跨过导出时长边界保持连续。
- 09A02英文由整句轮廓拟合改为5×7点阵字形、1列字距，智能引号有对应字形，非ASCII保留轮廓回退；24行重建及向下箭头不变。静止/滚动模式均有画面回归。
- 09A03/04依据最新图三改为橙色中英双行黑玻璃、绿色水平箭头默认常亮，去掉误用的红字/标志；09A02与新两款的版式分开。
- 水平箭头按位置向外：左侧向左、右侧向右、双侧各自向外。位置和开门侧解耦，开门侧继续在文案中显示。两端固定留位和连续灯点保持。新增arrowMode auto/steady/blink/off及亮/灭独立0.1–30秒；显式常亮/闪烁两个阶段都生效。
- 修复终点force模式忽略phase：现在next使用本次列车终点站/下一站终点站预告及Next stop is the terminal station，到站才提示到了/请全体乘客下车。两个阶段的中英文模板独立可编辑。自动也在下一站识别终点。
- 换乘自动来自当前路线匹配站表，排除本线、数字排序去重，避免同名非换乘站串线；手动填写或关闭可选。仅下一站追加中文和英文，14/15/18放在开门句前，其余线路放后。所有自动完整英文含句末句号；旧默认到站模板缺句号时迁移，字面覆盖保留。
- 额外全项目审查确认并修复：间隔小数在UI可保存却无法重新载入（整数化）；旧环线项目direction有空格时内圈误迁外圈（trim比较、保留原文）；当前站英文编辑未同步线路图（getVisibleStations及direct route maps仅绘制时overlay，不改变路线拓扑/换乘）。均有先RED后GREEN回归。
- 根代理最终核验：114/114单元与集成、68/68Chrome全套（0失败/0重试）、TypeScript/Vite构建通过。ChromeJSON证据output/v6-full-e2e.json。独立审查1680个车型/阶段/终点模式/站名组合，确认数据与displayState及JSON兼容；未发现余下重要问题。
- 真实UI导出output/09a03-v6.mp4，ffprobe为H264、1440×240、30fps、3秒；output/09a03-v6-export-frame.png抽帧已视检。其他生成示例：v6-09A03-amber-dual.png、v6-09A04-amber-dual.png、09a02-measured-matrix.png；字体/比例仍为参考重建，非取得原车字库。


## 2026-11-15 第七轮：09A02箭头、英文可读性及背靠背位置

- 用户新实拍取代上一轮的09A02向下箭头假设：09A02改为绿色水平箭头，左右两端按位置向外；06C02/03保留向下箭头。水平箭头延长矩形杆，采用22×16重建点阵，杆14列、箭头8列，左右各保留26列。照片有透视，具体点数是近似重建。
- 09A02英文字形维持5×7点阵，字符步进从6列改7列，形成2列间隔；半点滚动时实测ri仍有暗列。额外空格间距计算也按新步进调整。
- 用户明确选择两行相同px/s、只调整起始位置。原来两行独立周期使多轮后重新错位；背靠背两行均滚动时采用共同周期、每轮同起点及同速，短行先离屏后等待下一轮。静止或单行场景保留原行为。全56车型长文案实际画布坐标回归覆盖多轮。
- 全项目复查额外发现并修复两项：播放中从静音开启声音时，未导入音频的系统语音不会开始；开左门时场景信息图标仍朝右。补充播放/暂停、导入音频优先和方向图标浏览器回归。
- 根代理核验：118项单元/集成测试、74项Chrome浏览器检查、生产构建全部通过。output/v7-full-e2e.json记录全套0失败0重试；实际MP4导出probe确认09A02 1440×216、背靠背1280×360，均H.264/30fps。output/09a02-v7-export-frame.png为导出抽帧。


## 2026-11-15 第八轮：09号线箭头与双行起点

- 用户补充指定：09A02绿色水平箭头矩形杆长5点，箭头三角16行×8列；09A03/04矩形杆6×6点、三角底16点高8点逐列递减。其他现代车型原有箭头形状保持，两端留位与向外方向不变。
- 09A02双行均滚动时，中文与英文保持原来确认的相同px/s，起点相同并使用共同周期；短行离屏后等待长行播完再开始下一轮。单行/明确静止模式的原行为保留。
- 按用户确认，09A03/04英文开头对应上方中文终点站名中间；两行滚动速度相同，周期包含英文起始偏移以确保长行播完再重复。终点名未出现时回退到无偏移；背靠背屏不受该偏移影响。
- 像素矩阵、英文锚点、长短文案多轮循环先RED后GREEN；旧箭头回归按新指定尺寸更新并保留其他车型覆盖。根代理核验119项单元/集成、77项Chrome浏览器检查、TypeScript/Vite构建均通过，0失败0重试，完整证据output/v8-full-e2e.json。
- 实际导出H264/30fps视频：output/pis-09a02-arrow.mp4（1440×216）及output/09a03-v6.mp4（1440×240），前者抽帧output/09a02-v8-export.png已视检。模拟器服务health确认ok/ffmpeg可用。
