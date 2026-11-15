# PIS Studio Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans. Steps use checkbox syntax for tracking.

**Goal:** 构建本地可运行、可编辑、多屏联动且能导出 MP4 的上海地铁 PIS 雏形。
**Architecture:** TypeScript shared state and deterministic Canvas renderer; React editor; Node/FFmpeg local encoding service. Independent renderer and export work delegated with explicit file boundaries.
**Tech Stack:** React 19, TypeScript, Vite, Express, Canvas, MediaRecorder, FFmpeg, Vitest, Playwright.
**Spec:** docs/superpowers/specs/2026-11-14-pis-design.md

## Global Constraints
- 不声称近似样式或系统语音为实车原版。
- 06C02 门上纸图、贯通道黄 LED，06C03 闪灯，06C04 LCD/红 LED。
- 单屏和整组均能 MP4 导出，导入音源可进入音轨。
- 本地服务仅绑定 127.0.0.1，参数和文件大小受限。

## Review Focus
- 任意站名和方向反转仍能展示合理局部站序。
- JSON 导入不完整、越界数值和恶意对象有明确错误。
- 录制失败、取消和重复导出释放媒体及临时文件。
- 改车型不遗留其他线路的站名或终点。
- 大字号/长中英文、窄窗口可操作。

### Task 1: State and researched data
- [ ] Add failing model tests, run RED; implement types, lines, presets, messages and validated project loading; run GREEN.
### Task 2: Screen renderer
- [ ] src/renderer.ts exports renderScreen(canvas,state,time,scope) and getScreenSize(scope); scopes all/overdoor/gangway/tv. Distinct paper/LED/LCD variants, time based scrolling.
### Task 3: Video export
- [ ] server/index.mjs serves Vite or dist and POST /api/export; src/export.ts records renderScreen frames and optional audio to WebM then requests MP4; tests validate real encoding and errors.
### Task 4: Editor and verification
- [ ] React editor and CSS, project save/load, audio import/preview, fullscreen, export progress and cancellation.
- [ ] Run unit tests, build, browser workflow and ffprobe checks; independent review and fix concrete findings; document run instructions and limitations.
