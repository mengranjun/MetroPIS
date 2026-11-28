# 阶段音频队列与到站显示 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans or superpowers:subagent-driven-development. Preserve the existing dirty workspace; each implementer owns the named files. Do not create commits or reset existing work.

**Goal:** 修正到站显示，并将现有音频队列升级为按报站阶段和站点生效的持久队列。
**Architecture:** 保留现有 React/Canvas/IndexedDB 和 MP4 通道。队列项增加可选 phase 与条件字段，旧 queue 原样迁移为 next；预备/到站在界面分栏切换。应用队列后 App 按当前场景重新合成，取消过期任务并阻止旧音源误播。系统语音通过本机 Windows Speech 合成 WAV 后与实录拼接，使试听及 MP4 相同。
**Tech Stack:** TypeScript / React / Web Audio / IndexedDB / Node Express / Windows System.Speech / Vitest / Playwright / FFmpeg。
**Spec:** 用户本轮两图与确认：站点不匹配且选择系统语音时默认读当前站名。

## Global Constraints

- 所有车型的默认电视到站标题为 `当前站` / `Current Station`，下一站标题及显式自定义标题保持。
- 自动到站报站不带“本次终点站 / 本次列车终点站”前缀；保留真正终点到站提示和用户自定义完整文案、模板。
- 整个工作台窗口接收文件拖入；嵌套区域一次拖入只导入一次，滚动到下方时也可直接拖入。
- `AudioQueueItem` 新可选字段：`phase?:'next'|'arriving'`, `terminalTag?:boolean`, `station?:string`, `mismatch?:'skip'|'speak'`, `fallbackText?:string`, `fallbackLanguage?:string`。旧项无 phase 等于 next，无 station 全站生效，无 mismatch 默认为 skip。
- `terminalTag` 仅标签，不影响选择；station 与当前中文站名 trim 后匹配；不匹配时 skip 整项含等待，或用系统语音替代该项实录，仍遵守等待/音量。空 fallbackText 默认 `{station}`，允许 `{stationEn}`、`{messageZh}`、`{messageEn}`。
- `AudioQueueContext = {phase:'next'|'arriving';station:string;stationEn:string;messageZh:string;messageEn:string}`。
- `renderAudioQueue(assets,queue,signal?,onProgress?,queueContext?)` 保留前四参数兼容；有 context 时按条件和阶段选择；无 context 保留旧全项行为供既有独立调用。
- 导出 helper `resolveAudioQueue(queue,context):AudioQueueItem[]` 只筛阶段/禁用/跳过，不改输入。合成中对 speak 替代调用 `POST /api/speech` JSON `{text,language}`，返回 WAV；错误不得回退为其他站实录。
- `AudioWorkbench` 新 props `context:AudioQueueContext`, `phaseContexts:Record<'next'|'arriving',AudioQueueContext>`, `onApply(file:File|null,library:AudioLibraryState):void`。应用时回传完整两队列快照；当前队列全跳过时允许 file=null，不能误播旧音源。
- App 保留单文件导入模式；应用快照后按 phase/站名/报站模板变化重新合成，状态显示准备中/失败/静音；编排更改须重新应用。导出等待当前场景音源，过期结果不能替换新场景。系统语音功能错误要可见。
- 所有导入素材、元数据、队列顺序、等待和音量迁移保留，不删除用户数据。媒体继续独立于项目 JSON。

## Review Focus

- 当前站快速切换/阶段连续切换：过期合成不能覆盖最新音源，不能播放上阶段音源。
- 原始本地库加载并立即切换标签：保留旧队列并只出现在 next，保存失败不清空已有数据。
- 工作台下方/子控件拖放：只导入一次，不触发浏览器导航。
- 站点不匹配不解码那段实录；speak 空文本默认当前站名；禁用项与跳过项无等待残留。
- 系统语音中文、英文、引号及控制字符通过 JSON stdin 传输，无 shell 文本插值；中止/超时清理子进程与临时文件。

### Task 1: 到站数据与电视（display_arrival_v10）

Files: src/data.ts; src/renderer.ts; tests/arrival-display-v10.test.ts; tests/arrival-tv-v10.e2e.ts; conflicting prior assertions.
- [x] 先复现全部车型到站前缀与电视标题问题。
- [x] 实现最小修正，保留自定义和终点到站规则。
- [x] 运行 focused unit/browser tests，报告证据。

### Task 2: 音频数据、迁移及条件解析（audio_rules_v10）

Files: src/audio-library.ts; tests/audio-conditions-v10.test.ts; tests/audio-conditions-v10.e2e.ts。
- [x] 先写 phase/站点条件/旧数据迁移/标签不筛选/系统语音替代 RED 测试。
- [x] 扩展可选字段和验证；按上述接口实现选择和合成。
- [x] 验证真实 WAV 等待和音量，不匹配跳过不解码；模拟 speech 响应保持可取消。

### Task 3: 工作台双队列与整窗拖入（audio_ui_v10）

Files: src/AudioWorkbench.tsx; src/audio-workbench.css; tests/audio-phase-ui-v10.e2e.ts。
- [x] 先复现整窗导入及两阶段队列需求。
- [x] 双队列 tab，加入/清空/排序仅当前队列；phase 默认当前场景，添加站点/终点标签及 mismatch 设置。
- [x] 既有字距与备注功能保留，应用传完整快照；状态说明当前场景会自动选择队列。
- [x] 浏览器验证一次拖入、持久化、站点标记/默认文本和两队列隔离。

### Task 4: 本机语音与 App 联动（root）

Files: server/speech.mjs; server/index.mjs; src/App.tsx; src/use-queue-audio.ts; server/speech.ps1; tests/speech-server-v10.test.ts; tests/phase-playback-v10.e2e.ts。
- [x] 探测本机 System.Speech 中文/英文语音；实现可取消、受限文本、无命令插值的本机合成接口，测试错误和清理。
- [x] 应用双队列快照，按场景合成并联动试听/播放/MP4；空队列静音，错误可见。
- [x] 真实切换场景，验证不同音轨与导出 AAC；更新使用说明。

### Task 5: 验收

- [x] 独立审查各实现与集成，修复重要缺陷。
- [x] npm test、生产构建、全量浏览器回归，以及真实系统语音 WAV / MP4 核验。

## 集成审查修正

- 慢语音准备会使新音源从中途开始：真实挂起 WAV 的回归先复现播放从 1.3456 s 开始，再修正为音源就绪时归零，验证从 0 s 开始。
- 到站队列试听使用实际场景的下一站文案变量：提供两阶段独立上下文，按编辑标签选择；应用及导出仍按实际场景。
- 语言选择器默认与元数据推断不一致：共享 `getAudioFallbackLanguage` 计算显示，新项显式默认中文，保留旧值和自定义语言代码。
- 更新了旧四号线到站断言，取消它对终点方向前缀的历史要求；电视终点卡的显示选项继续独立保留。

## 最终验收

- 完整单元测试：505 项通过；生产构建通过。
- 全量 Playwright：108 项通过，失败、跳过、重试后通过均为 0；完整结果见 `output/v10-full-e2e-final.json`。
- 覆盖旧库迁移、整窗一次拖入、两阶段队列隔离、站点匹配/跳过/语音替代、快速场景切换及延迟语音从头播放。
- 本机实际合成“龙阳路”得到 WAV，并通过浏览器导出 `output/station-fallback-v10.mp4`；`ffprobe` 确认该文件和 `output/phase-arrival-v10.mp4` 均有 H.264 视频和 48 kHz 双声道 AAC 音轨。
- 独立源码审查与最终需求复核均无未解决的重要问题。详见 `docs/superpowers/reports/v10-final-review.md` 与 `docs/superpowers/reports/v10-acceptance.md`。
