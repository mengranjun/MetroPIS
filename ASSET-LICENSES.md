# 素材授权

本项目有权授权的原创代码采用 [MIT](LICENSE)。下表所列素材采用 [CC0 1.0 通用](https://creativecommons.org/publicdomain/zero/1.0/)，可复制、改编、重新分发和商用，无需署名。 [CC0 法律正文](https://creativecommons.org/publicdomain/zero/1.0/legalcode.en)

| 素材 | 内容与来源 |
| --- | --- |
| [`public/media/pis-placeholder.mp4`](public/media/pis-placeholder.mp4) | 项目用程序绘制的无声列车循环动画。 [制作说明](public/media/README.md) |
| [`output/my-tv-program.mp4`](output/my-tv-program.mp4) | 测试用无声纯色片段，由 FFmpeg 生成。 [生成脚本](tests/photo-corrections.e2e.ts) |

以下素材版权不属于上述声明，不应重新分发、商用。

| 素材         | 素材来源（AI素材源）   | 版权         |
| ------------ | ---------------------- | ------------ |
| AI生成的音频 | 线下录制或网络开放素材 | 上海申通地铁 |

## LED 点阵字形

[`src/led-thin-glyphs.ts`](src/led-thin-glyphs.ts) 提取了 Ark Pixel Font 2026.11.10 简体中文 12 像素等宽字形中的常用报站字符。原字形 © 2021 TakWolf，按 SIL Open Font License 1.1 分发。[上游发布](https://github.com/TakWolf/ark-pixel-font/releases/tag/2026.11.10) [许可全文](public/licenses/ark-pixel-ofl.txt)

所用 BDF 来自 [bitmapfont 的固定快照](https://github.com/hajimehoshi/bitmapfont/blob/5f5afedd2e5c3a865a42cfbf10b188b1b64411d7/internal/ark/ark-pixel-12px-monospaced-zh_hans.bdf)，SHA-256 为 `6f4bce823486b3da8e564e373a1815af0d86c65fa46aae59982c4a2d1dab3ff9`。按 BDF 的 `DWIDTH`、`BBX` 和 `BITMAP` 字段将字形放入 12 行表格，保留 10 行升部、2 行降部。表格包含 ASCII 可打印字符、项目内常用中英文报站字符和标点，其余字符由浏览器提供字形。

上海地铁名称和标志、参考实拍、第三方音视频及用户自行导入的素材，均按各自权利或授权条款处理。`output/` 中其余截图、音频和视频的复用范围应结合其中的标识、画面和音轨逐项确认。软件依赖继续适用各自的许可证与声明。 [CC0 权利范围](https://creativecommons.org/publicdomain/zero/1.0/deed.zh-hans)
