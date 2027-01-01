import { Info } from 'lucide-react';
import { IS_PAGES_BUILD } from './deployment';

const repository = 'https://github.com/mengranjun/MetroPIS';
const guide = repository + '/blob/master/docs/qwen-voice.md#在-windows-上准备运行环境';

export function LocalVoiceHelp() {
  return (
    <section className="local-voice-help" aria-label="AI 克隆语音使用说明">
      <strong><Info size={15} aria-hidden="true" />
        {IS_PAGES_BUILD ? 'AI 克隆语音需要本地版' : '本地 AI 语音服务尚未就绪'}
      </strong>
      <p>{IS_PAGES_BUILD
        ? <>网页版无法运行 Qwen3-TTS。可从<a href={repository} target="_blank" rel="noreferrer">项目仓库</a>下载本地版，或直接导入已生成的 WAV 随视频导出。</>
        : <>请确认已启动本地工作台，并按<a href={guide} target="_blank" rel="noreferrer">安装指南</a>配置 Python 和 Qwen3-TTS 模型。</>}
      </p>
      <details>
        <summary>在 Windows 上启用 AI 克隆语音</summary>
        <ol>
          <li>打开<a href={repository} target="_blank" rel="noreferrer">GitHub 仓库</a>，选择 <b>Code → Download ZIP</b>，解压到电脑。已有项目可跳过。</li>
          <li>安装 Node.js 22.12 或更高版本和 Python 3.12。在解压后的项目文件夹打开 PowerShell，按<a href={guide} target="_blank" rel="noreferrer">模型安装指南</a>执行到模型下载完成。</li>
          <li>双击文件夹里的 <b>启动PIS.cmd</b>。它会安装工作台依赖并打开本地页面。使用期间请保留命令行窗口。</li>
          <li>在 <a href="http://127.0.0.1:5173" target="_blank" rel="noreferrer">http://127.0.0.1:5173</a> 打开「声音」，如有提示就点「刷新 AI 语音服务状态」。</li>
          <li>在「自定义音色资料」添加本人或已获授权的录音和原文，选择音色。把「自动播报引擎」切到「AI 克隆语音」，开启声音即可试听。</li>
        </ol>
      </details>
    </section>
  );
}
