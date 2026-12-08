# 本地 AI 报站与音色资料

本地版可使用 Qwen3-TTS-12Hz-0.6B-Base。启动工作台后，在「声音 → 自定义音色资料」分别添加中文和英语音色。每个音色可以设置名称、备注、参考录音和参考原文。从对应语言下拉框选择音色，再把「自动播报引擎」切到 AI 克隆语音并开启声音。

参考录音建议选 3–20 秒的清晰独白，参考原文应与录音逐字对应。可以用自己的录音、获授权的录音或合成音色。音色资料保存在此浏览器。合成时参考录音只发送到工作台的本机服务，模型离线运行。

- 单场景播放会先生成音轨，再与画面同步播放。连续报站按各分镜的站名、阶段及音量生成音轨。
- 导入录音和已应用的音频队列优先。可分别为中文和英语选定音色，遇到未选择的语言时跳过该语言。
- 连续报站沿用分镜的编辑时长。长播报可在「声音」页用「按 AI 音轨延长分镜」适配。
- 可下载 AI 播报 WAV，或让本地版在导出 MP4 时把它混入。网页版可导入生成的 WAV。
- 音色参考录音随浏览器音色库保存。需要带着合成结果换电脑时，把生成的 WAV 导入音频工作台或作为场景音源，再保存项目包。

### AI 朗读文案

在「声音 → AI 朗读文本」填写单场景当前阶段的中文或英文。填写的全文直接朗读，可分语言恢复自动文案或设为静音。走字屏文案有独立的编辑入口。

「编辑 AI 普通报站模板」提供下一站和到站各自的中英文栏，按运营车型自动保存，也随 JSON 和完整项目包保存。支持站名、终点、开门方向和换乘等占位符。连续报站按每个分镜的实际场景套用模板。终点和因故停留默认采用内置报站词。

生成期间，工作台会显示当前步骤、已用时、已完成的合成任务数和取消入口。累计到可比较的生成记录后，才会显示预计剩余时间。

## 在 Windows 上准备运行环境

使用 Python 3.12。以下命令从项目根目录执行，Python 环境和模型放在本地的 `.voice-runtime` 目录。

```powershell
py -3.12 -m venv .voice-runtime\.venv
$pisPython = '.\.voice-runtime\.venv\Scripts\python.exe'
& $pisPython -m pip install torch==2.10.0 torchaudio==2.10.0 --index-url https://download.pytorch.org/whl/cu128
& $pisPython -m pip install qwen-tts==0.1.1
& $pisPython -c "from huggingface_hub import snapshot_download; snapshot_download('Qwen/Qwen3-TTS-12Hz-0.6B-Base', local_dir='.voice-runtime/model')"
npm.cmd run dev
```

上面的 PyTorch 安装命令适用于支持 CUDA 12.8 的 NVIDIA 环境。纯 CPU 环境可把 PyTorch 索引改为 `https://download.pytorch.org/whl/cpu`，再安装 Qwen 依赖。首次加载模型需要一些时间。

已有独立环境的用户可在启动前设置 `PIS_QWEN_PYTHON` 指向虚拟环境的 Python，`PIS_QWEN_MODEL` 指向完整权重目录。默认自动选择 CUDA 或 CPU，也可用 `PIS_QWEN_DEVICE=cpu` 或 `cuda` 指定设备。在「声音」页刷新 AI 服务状态可查看运行环境是否已被发现。

模型与实现资料见 [Qwen3-TTS 官方仓库](https://github.com/QwenLM/Qwen3-TTS) 和 [0.6B Base 模型卡](https://huggingface.co/Qwen/Qwen3-TTS-12Hz-0.6B-Base)。
