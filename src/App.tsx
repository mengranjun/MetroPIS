import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowDownToLine, ArrowLeft, ArrowLeftRight, ArrowRight, AudioLines, BookOpen, Check, ChevronDown, ChevronRight, CircleHelp, Clock3, Download, Expand, FileDown, FileUp, FolderOpen, Gauge, Headphones, Info, Layers3, Maximize2, Pause, Play, Plus, Radio, RotateCcw, Save, Settings2, SlidersHorizontal, TrainFront, Volume2, VolumeX, X } from 'lucide-react';
import { DEFAULT_STATE, LINES, PRESETS, TERMINAL_ARRIVAL_DEFAULTS, TERMINAL_NEXT_DEFAULTS, buildMessage, buildMessageParts, isLegacyLine6, isTerminalAnnouncement, getTransferLines, getLine, getPreset, getTerminalEnglish, getRouteStations, getAdjacentStations, getRingDirection, shouldShowTerminal, parseProject, selectPreset } from './data';
import { TRAIN_NICKNAMES } from './nicknames';
import type { ScreenScope, StudioState } from './model';
import { getScreenSize, renderScreen } from './renderer';
import { exportVideo } from './export';
import { advancePlayback, playbackPosition } from './playback';
import { createVideoSource } from './video';

const STORAGE_KEY = 'sh-pis-studio-v1';
const PREFERENCES_REVISION_KEY = 'sh-pis-controls-revision';
function initialState() { try { const stored=parseProject(localStorage.getItem(STORAGE_KEY) || '');return localStorage.getItem(PREFERENCES_REVISION_KEY)==='3' ? stored : {...stored,speed:500,arrowPosition:'right' as const}; } catch { return DEFAULT_STATE; } }
function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 3000);
}
function formatTime(t: number) { return `${Math.floor(t / 60).toString().padStart(2,'0')}:${Math.floor(t % 60).toString().padStart(2,'0')}`; }
function Screen({ state, time, scope, video }: { state: StudioState; time: number; scope: ScreenScope; video?:HTMLVideoElement|null }) {
  const ref = useRef<HTMLCanvasElement>(null); const size = getScreenSize(scope,state);
  useEffect(() => {
    const draw = () => {if (ref.current) renderScreen(ref.current,state,time,scope,video ? {video} : undefined);};
    draw(); video?.addEventListener('seeked',draw);video?.addEventListener('loadeddata',draw);
    return () => {video?.removeEventListener('seeked',draw);video?.removeEventListener('loadeddata',draw);};
  }, [state, time, scope, video]);
  return <canvas ref={ref} width={size.width} height={size.height} className={`screen-canvas canvas-${scope}`} aria-label={`${scope} PIS 屏幕预览`} />;
}
function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return <label className="field"><span className="field-label">{label}</span>{children}{hint && <small>{hint}</small>}</label>;
}
function Toggle({ checked, onChange, label }: { checked: boolean; onChange: () => void; label: string }) {
  return <button type="button" className={`toggle ${checked ? 'on' : ''}`} role="switch" aria-checked={checked} aria-label={label} onClick={onChange}><span /></button>;
}
function NumericInput({value,min,max,label,onChange}:{value:number;min:number;max:number;label:string;onChange:(value:number)=>void}) {
  const [draft,setDraft]=useState(String(value));
  useEffect(()=>setDraft(String(value)),[value]);
  return <input type="number" inputMode="numeric" aria-label={label} min={min} max={max} step="any" value={draft} onChange={e=>{setDraft(e.target.value);const n=Number(e.target.value);if(e.target.value!==''&&Number.isFinite(n)&&n>=min&&n<=max) onChange(n);}} onBlur={()=>{const n=draft.trim()===''?value:Number(draft);const next=Math.max(min,Math.min(max,Number.isFinite(n)?n:value));setDraft(String(next));onChange(next);}} onKeyDown={e=>{if(e.key==='Enter') e.currentTarget.blur();}}/>;
}

export default function App() {
  const [state, setState] = useState<StudioState>(initialState);
  const [tab, setTab] = useState<'scene' | 'animation' | 'sound'>('scene');
  const [playing, setPlaying] = useState(false); const [time, setTime] = useState(0); const timeRef = useRef(0);
  const [focus, setFocus] = useState<ScreenScope | null>(null); const [showSources, setShowSources] = useState(false);
  const [exportOpen, setExportOpen] = useState(false); const [scope, setScope] = useState<ScreenScope>('all');
  const [progress, setProgress] = useState<number | null>(null); const [exportStage, setExportStage] = useState('');
  const [audioFile, setAudioFile] = useState<File | null>(null); const [notice, setNotice] = useState('');
  const [videoFile,setVideoFile] = useState<File|null>(null); const [video,setVideo] = useState<HTMLVideoElement|null>(null);
  const [inspector, setInspector] = useState(true); const [advanced, setAdvanced] = useState(false);
  const [backend, setBackend] = useState(false); const abortRef = useRef<AbortController | null>(null);
  const projectInput = useRef<HTMLInputElement>(null); const audioInput = useRef<HTMLInputElement>(null); const audioRef = useRef<HTMLAudioElement | null>(null);
  const videoInput = useRef<HTMLInputElement>(null);
  const preset = getPreset(state.presetId); const line = getLine(preset.line);
  const routeStations=getRouteStations(state);
  const stationOptions=[...new Map((line.branches?.flatMap(b=>b.stations)??line.stations).map(s=>[s.zh,s])).values()];
  const adjacent=getAdjacentStations(state);
  const customNeighbors=state.neighborMode==='custom'||!routeStations.some(s=>s.zh===state.nextStation.trim());
  const position = playbackPosition(time,state.duration,state.loop);
  const update = (patch: Partial<StudioState>) => setState(s => ({ ...s, ...patch }));
  const tell = (message: string) => setNotice(message);

  useEffect(() => { localStorage.setItem(STORAGE_KEY, JSON.stringify(state));localStorage.setItem(PREFERENCES_REVISION_KEY,'3'); }, [state]);
  useEffect(() => { fetch('/api/health').then(r => r.json()).then(r => setBackend(Boolean(r.ffmpeg))).catch(() => setBackend(false)); }, []);
  useEffect(() => { if (!notice) return; const id = setTimeout(() => setNotice(''), 6000); return () => clearTimeout(id); }, [notice]);
  useEffect(() => {
    if (!playing) return;
    let raf = 0; let previous = performance.now(); let lastDraw = 0; let lastMediaSync = 0;
    const tick = (now: number) => {
      const delta = (now - previous) / 1000; previous = now;
      const next = advancePlayback(timeRef.current,delta,state.duration,state.loop);
      timeRef.current = next.elapsed;
      if (next.finished) {setTime(next.elapsed);setPlaying(false);return;}
      if (now - lastMediaSync >= 250) {
        const audio = audioRef.current;
        if (state.sound && audio && !audio.paused && audio.readyState >= 2 && audio.duration > 0) {
          const expected = state.loop ? timeRef.current % audio.duration : Math.min(timeRef.current,audio.duration);
          const difference = Math.abs(expected-audio.currentTime);
          const drift = state.loop ? Math.min(difference,audio.duration-difference) : difference;
          if (drift > .12 && !audio.ended) audio.currentTime = expected;
        }
        lastMediaSync = now;
      }
      if (now - lastDraw > 32) { setTime(timeRef.current); lastDraw = now; }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick); return () => cancelAnimationFrame(raf);
  }, [playing, state.duration, state.loop,state.sound,audioFile]);
  useEffect(() => {
    if (!state.loop && timeRef.current > state.duration) seek(state.duration);
  }, [state.duration,state.loop]);
  useEffect(() => {
    const controller = new AbortController(); let source:{element:HTMLVideoElement;dispose:()=>void}|undefined;
    setVideo(null);
    createVideoSource(videoFile,controller.signal).then(next => {
      if (controller.signal.aborted) {next.dispose();return;}
      source = next; setVideo(next.element);
    }).catch(error => {if (!controller.signal.aborted) tell(error instanceof Error ? error.message : '视频读取失败');});
    return () => {controller.abort();source?.dispose();};
  }, [videoFile]);
  useEffect(() => {
    if (!video) return;
    video.muted = true;video.loop = true;
    if (video.duration > 0) video.currentTime = timeRef.current % video.duration;
    if (playing) void video.play().catch(() => tell('占位视频播放失败，请尝试导入 MP4。')); else video.pause();
  },[video,playing]);
  useEffect(() => {
    if (!audioFile) { audioRef.current = null; return; }
    const url = URL.createObjectURL(audioFile); const audio = new Audio(url); audioRef.current = audio;
    return () => { audio.pause(); audio.src = ''; URL.revokeObjectURL(url); if (audioRef.current === audio) audioRef.current = null; };
  }, [audioFile]);
  useEffect(() => {
    const audio = audioRef.current;
    if (audio) {
      audio.volume = state.volume;
      audio.loop = state.loop;
      if (playing && state.sound) { audio.currentTime = audio.duration > 0 && state.loop ? timeRef.current % audio.duration : timeRef.current; void audio.play().catch(() => tell('音频无法播放，请尝试 MP3 或 WAV 文件。')); } else audio.pause();
    }
  }, [playing, state.sound, state.volume, state.loop, audioFile]);
  useEffect(() => {
    if (playing && state.sound && !audioFile) previewVoice();
    else window.speechSynthesis?.cancel();
  }, [playing, state.sound, audioFile]);
  useEffect(() => { return () => { abortRef.current?.abort(); window.speechSynthesis?.cancel(); }; }, []);
  useEffect(() => {
    const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') { setFocus(null); setShowSources(false); if (!abortRef.current) setExportOpen(false); } };
    document.addEventListener('keydown', handler); return () => document.removeEventListener('keydown', handler);
  }, []);

  function seek(value: number) { timeRef.current = value; setTime(value); const audio = audioRef.current; if (audio) audio.currentTime = audio.duration > 0 && state.loop ? value % audio.duration : value; if (video && video.duration > 0) video.currentTime = value % video.duration; }
  function previewVoice() {
    if (audioFile && audioRef.current) { audioRef.current.currentTime = 0; audioRef.current.volume = state.volume; void audioRef.current.play().catch(() => tell('音源解码失败，请尝试 MP3 或 WAV。')); return; }
    if (!window.speechSynthesis) { tell('当前浏览器不支持系统语音，请导入音源。'); return; }
    window.speechSynthesis.cancel();
    const parts = buildMessageParts(state);
    const chinese = new SpeechSynthesisUtterance(parts.chinese);
    chinese.lang = 'zh-CN'; chinese.rate = .9; chinese.volume = state.volume;
    const english = new SpeechSynthesisUtterance(parts.english); english.lang = 'en-US'; english.volume = state.volume; english.rate = .9;
    window.speechSynthesis.speak(chinese); window.speechSynthesis.speak(english);
    tell('系统合成语音试听 · 非上海地铁原声');
  }
  function togglePlay() {
    if (!state.loop && timeRef.current >= state.duration) seek(0);
    setPlaying(!playing);
  }
  function changePreset(id: string) { setState(s => selectPreset(s, id)); seek(0); }
  function changeDirection(value: string) {
    const matching=line.branches?.filter(b=>[b.stations[0].zh,b.stations.at(-1)!.zh].includes(value.trim()));
    update({direction:value,...(line.id==='4'&&['内圈','外圈'].includes(value.trim())?{ringDirection:value.trim()==='内圈'?'inner' as const:'outer' as const}:{}),...(matching?.length===1?{routeBranch:matching[0].id}:{})});
  }
  function changeBranch(id:string) {
    const branch=line.branches?.find(b=>b.id===id);if(!branch)return;
    const ends=[branch.stations[0].zh,branch.stations.at(-1)!.zh];
    const oldEnds=[routeStations[0].zh,routeStations.at(-1)!.zh];
    const station=branch.stations.find(s=>s.zh===state.nextStation.trim())??branch.stations[Math.floor(branch.stations.length/2)];
    const terminal=oldEnds.includes(state.terminal.trim())&&!ends.includes(state.terminal.trim())?ends[oldEnds.indexOf(state.terminal.trim())]:state.terminal;
    update({routeBranch:id,direction:ends.includes(state.direction.trim())?state.direction:ends[oldEnds.indexOf(state.direction.trim())===0?0:1],terminal,nextStation:station.zh,nextStationEn:station.en,terminalEn:terminal===state.terminal?state.terminalEn:'',neighborMode:'auto',previousStation:'',previousStationEn:'',followingStation:'',followingStationEn:''});seek(0);
  }
  function setNeighborMode(mode:'auto'|'custom') {
    update({neighborMode:mode,...(mode==='custom'?{previousStation:state.previousStation||adjacent.previous?.zh||'',previousStationEn:state.previousStationEn||adjacent.previous?.en||'',followingStation:state.followingStation||adjacent.following?.zh||'',followingStationEn:state.followingStationEn||adjacent.following?.en||''}:{})});
  }
  function stationEnglish(value:string,oldName:string):string|undefined {
    const match=stationOptions.find(s=>s.zh===value.trim());
    if(match)return `${value.match(/^\s*/)?.[0]??''}${match.en}${value.match(/\s*$/)?.[0]??''}`;
    return stationOptions.some(s=>s.zh===oldName.trim())?'':undefined;
  }
  async function loadProject(file?: File) {
    if (!file) return;
    try { if (file.size > 100_000) throw new Error('项目文件过大。'); const next = parseProject(await file.text()); setPlaying(false); setState(next); seek(0); setAudioFile(null);setVideoFile(null); tell('项目已载入；自定义音源和视频请重新选择。'); } catch (err) { tell(err instanceof Error ? err.message : '项目读取失败'); }
  }
  async function doExport() {
    setPlaying(false); window.speechSynthesis?.cancel(); audioRef.current?.pause();
    const controller = new AbortController(); abortRef.current = controller; setProgress(0);
    try {
      const blob = await exportVideo({ state: { ...state }, scope, audioFile, videoFile, signal: controller.signal, onProgress: (value, stage) => { setProgress(value); setExportStage(stage); } });
      saveBlob(blob, `上海地铁-${state.presetId}-${state.nextStation.replace(/[\\/:*?"<>|]/g,'')}-${scope}.mp4`);
      tell('MP4 已生成并开始下载'); setExportOpen(false);
    } catch (err) { tell(controller.signal.aborted ? '已取消导出' : err instanceof Error ? err.message : '导出失败'); }
    finally { setProgress(null); abortRef.current = null; }
  }
  const directions = preset.line === '4' ? ['外圈','内圈'] : [...new Set((line.branches??[{stations:line.stations}]).flatMap(b=>[b.stations[0].zh,b.stations.at(-1)!.zh]))];
  const scopeNames: Record<ScreenScope,string> = { all:'整组屏幕', overdoor:'车门 / 车窗上方', gangway:'车厢连接处', tv:'车门旁电视',backToBack:'立柱背靠背显示屏' };

  return <div className="app-shell">
    <header className="topbar">
      <a className="brand" href="#" onClick={e => e.preventDefault()}><span className="brand-mark"><TrainFront size={23}/></span><span>沪上 <b>PIS</b><small>SHANGHAI METRO STUDIO</small></span><span className="version-tag">BETA 0.2</span></a>
      <div className="project-title"><span className="project-dot"/>我的报站场景 <ChevronDown size={14}/><span className="saved"><Check size={12}/> 自动保存</span></div>
      <nav className="top-actions">
        <button className="text-button" onClick={() => setShowSources(true)}><BookOpen size={16}/><span>车型资料</span></button>
        <button className="icon-button" aria-label="导入项目" title="导入项目" onClick={() => projectInput.current?.click()}><FolderOpen size={18}/></button>
        <button className="button secondary save-project" onClick={() => { saveBlob(new Blob([JSON.stringify(state,null,2)],{ type:'application/json' }),`PIS-${preset.id}.json`); tell('项目已保存；媒体文件不包含在 JSON 中。'); }}><Save size={15}/>保存项目</button>
        <button className="button primary" onClick={() => setExportOpen(true)}><ArrowDownToLine size={16}/>导出视频</button>
      </nav>
    </header>
    <div className="workspace">
      <aside className="sidebar">
        <div className="sidebar-heading"><SlidersHorizontal size={17}/><h2>场景设置</h2><span>SCENE</span></div>
        <div className="tabs" role="tablist" aria-label="设置分类">{([['scene','线路车型'],['animation','动画'],['sound','声音']] as const).map(([id,name]) => <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'active' : ''} onClick={() => setTab(id)}>{name}</button>)}</div>
        <div className="sidebar-body">
          {tab === 'scene' && <>
            <div className="section-title"><span className="step">01</span><h3>选择列车</h3></div>
            <Field label="运营线路"><div className="select-wrap"><span className="line-square" style={{background:line.color}}>{line.id}</span><select aria-label="运营线路" value={line.id} onChange={e => changePreset(PRESETS.find(p => p.line === e.target.value)!.id)}>{[...LINES].sort((a,b) => +a.id - +b.id).map(l => <option value={l.id} key={l.id}>上海地铁 {l.name}</option>)}</select><ChevronDown size={14}/></div></Field>
            <div className="field"><span className="field-label">列车车型 <span className="count">{PRESETS.filter(p => p.line === line.id).length} 款</span></span><div className="train-grid">{PRESETS.filter(p => p.line === line.id).map(p => <button key={p.id} className={`train-option ${preset.id === p.id ? 'selected' : ''}`} title={`${p.id} · ${p.nicknames?.join(' / ')||'暂无已核实别称'} · ${p.alias}`} onClick={() => changePreset(p.id)}><span>{p.name}{preset.id === p.id && <Check size={13}/>}</span><small>{p.nicknames?.[0]||'暂无已核实别称'}</small></button>)}</div></div>
            <div className="preset-note"><Info size={14}/><p>{preset.description}<span className="preset-confidence">{preset.fidelity}</span><button onClick={() => setShowSources(true)}>查看资料与复刻说明 <ChevronRight size={11}/></button></p></div>
            {line.branches && <Field label="运营支线" hint="选择完整支线路径，公共区段保持连通；也可自行填写方向和终点。"><select aria-label="运营支线" value={state.routeBranch||line.branches.find(b=>b.stations[0].zh===routeStations[0].zh&&b.stations.at(-1)!.zh===routeStations.at(-1)!.zh)?.id||line.branches[0].id} onChange={e=>changeBranch(e.target.value)}>{line.branches.map(b=><option value={b.id} key={b.id}>{b.name}</option>)}</select></Field>}
            {line.id==='4'&&<Field label="环线运行方向"><div className="segmented"><button aria-label="内圈运行" className={getRingDirection(state)==='内圈'?'active':''} onClick={()=>{update({ringDirection:'inner',direction:'内圈'});seek(0);}}>内圈运行</button><button aria-label="外圈运行" className={getRingDirection(state)==='外圈'?'active':''} onClick={()=>{update({ringDirection:'outer',direction:'外圈'});seek(0);}}>外圈运行</button></div></Field>}
            <Field label="行车方向" hint="可自行输入方向；终点站文字在下方单独设置。"><input aria-label="行车方向" list="directions" maxLength={100} value={state.direction} onChange={e=>changeDirection(e.target.value)}/><datalist id="directions">{directions.map(d=><option key={d} value={d}/>)}</datalist></Field>
            <div className="section-divider"/>
            <div className="section-title"><span className="step">02</span><h3>报站内容</h3><span className="live-label">实时更新</span></div>
            <div className="segmented"><button className={state.phase === 'next' ? 'active' : ''} onClick={() => {update({phase:'next'});seek(0);}}>下一站</button><button className={state.phase === 'arriving' ? 'active' : ''} onClick={() => {update({phase:'arriving'});seek(0);}}>到站</button></div>
            <Field label="车站名称" hint="可输入任意站名，开头和结尾的空格会原样保留。"><input aria-label="车站名称" list="stations" value={state.nextStation} maxLength={100} onChange={e => { const value=e.target.value;const s = stationOptions.find(s => s.zh === value.trim()); update({nextStation:value, ...(s ? {nextStationEn:`${value.match(/^\s*/)?.[0] ?? ''}${s.en}${value.match(/\s*$/)?.[0] ?? ''}`} : stationOptions.some(s=>s.zh===state.nextStation.trim())?{nextStationEn:''}:{})}); }}/><datalist id="stations">{stationOptions.map(s => <option value={s.zh} key={s.zh}/>)}</datalist></Field>
            <Field label="英文站名"><input aria-label="英文站名" value={state.nextStationEn} maxLength={160} onChange={e => update({nextStationEn:e.target.value})}/></Field>
            <Field label="换乘信息模式" hint="下一站报站自动加入换乘提示；14、15、18号线放在开门提示前，其他线路放在其后。"><select aria-label="换乘信息模式" value={state.transferMode??'auto'} onChange={e=>update({transferMode:e.target.value as StudioState['transferMode']})}><option value="auto">按当前站自动识别</option><option value="custom">手动编辑换乘线路</option><option value="off">关闭换乘提示</option></select></Field>
            {state.transferMode==='custom'&&<Field label="自定义换乘线路" hint="填写线路编号，如2,4,9；自动排除本线路、重复编号。"><input aria-label="自定义换乘线路" maxLength={160} value={state.transferLines??''} onChange={e=>update({transferLines:e.target.value})}/></Field>}
            {state.transferMode!=='off'&&<p className="inline-note">{getTransferLines(state).length?`换乘：${getTransferLines(state).map(n=>`${n}号线`).join('、')}`:'当前站无已识别的换乘线路，可切换手动填写。'}</p>}
            <Field label="相邻站模式" hint="手动模式可同时修改报站车站前后两站，适用于所有线路。"><select aria-label="相邻站模式" value={state.neighborMode??'auto'} onChange={e=>setNeighborMode(e.target.value as 'auto'|'custom')}><option value="auto">按线路自动匹配</option><option value="custom">手动编辑相邻站</option></select></Field>
            {customNeighbors&&<div className="neighbor-panel">
              <Field label="上一站名称"><input aria-label="上一站名称" list="stations" maxLength={100} placeholder={adjacent.previous?.zh||'上一站'} value={state.previousStation??''} onChange={e=>{const english=stationEnglish(e.target.value,state.previousStation??'');update({neighborMode:'custom',previousStation:e.target.value,...(english!==undefined?{previousStationEn:english}:{})});}}/></Field>
              <Field label="上一站英文"><input aria-label="上一站英文" maxLength={160} value={state.previousStationEn??''} onChange={e=>update({neighborMode:'custom',previousStationEn:e.target.value})}/></Field>
              <Field label="后一站名称"><input aria-label="后一站名称" list="stations" maxLength={100} placeholder={adjacent.following?.zh||'下一站'} value={state.followingStation??''} onChange={e=>{const english=stationEnglish(e.target.value,state.followingStation??'');update({neighborMode:'custom',followingStation:e.target.value,...(english!==undefined?{followingStationEn:english}:{})});}}/></Field>
              <Field label="后一站英文"><input aria-label="后一站英文" maxLength={160} value={state.followingStationEn??''} onChange={e=>update({neighborMode:'custom',followingStationEn:e.target.value})}/></Field>
            </div>}
            <div className="setting-row"><span>显示终点站<small>{line.id==='4'?'关闭后电视下卡显示内外圈状态，到站报站不提示运行方向':'控制常规报站和各屏的终点字段；终点到站提示单独设置'}</small></span><Toggle checked={shouldShowTerminal(state)} label="显示终点站" onChange={()=>update({showTerminal:!shouldShowTerminal(state)})}/></div>
            <Field label="本次终点站" hint="可输入任意终点，保留空格，不随行车方向自动覆盖。"><input aria-label="本次终点站" list="stations" value={state.terminal} maxLength={100} onChange={e => update({terminal:e.target.value})}/></Field>
            <Field label="终点站英文" hint="留空时按内置站表补全；也可直接输入自己的英文。"><input aria-label="终点站英文" value={state.terminalEn ?? ''} placeholder={getTerminalEnglish({...state,terminalEn:''})} maxLength={160} onChange={e=>update({terminalEn:e.target.value})}/></Field>
            <Field label="终点站报站模式" hint={line.id==='4'?'自动模式需开启显示终点且站名匹配自定终点；下一站与到站分别使用对应模板。':'自动匹配当前支线端点或本次自定终点；下一站与到站分别使用对应模板。'}><select aria-label="终点到站模式" value={state.terminalArrivalMode??'auto'} onChange={e=>update({terminalArrivalMode:e.target.value as StudioState['terminalArrivalMode']})}><option value="auto">自动识别终点站</option><option value="on">强制使用终点站报站文案</option><option value="off">关闭终点站专用文案</option></select></Field>
            {isTerminalAnnouncement(state)&&!state.customMessage.trim()&&<p className="inline-note" role="status">{state.phase==='next'?'当前使用终点站下一站预告':'当前使用终点到站文案'}</p>}
            <details className="advanced-panel"><summary>编辑终点站文案</summary><p className="inline-note">{'{terminal} 本次终点 · {station} 中文站名 · {stationEn} 英文站名 · {door} 左/右 · {doorEn} left/right。保留站名前后空格；完整滚动文案覆盖优先。'}</p><Field label="终点下一站中文模板"><textarea aria-label="终点下一站中文模板" rows={3} maxLength={2000} value={state.terminalNextZh??TERMINAL_NEXT_DEFAULTS.chinese} onChange={e=>update({terminalNextZh:e.target.value})}/></Field><Field label="终点下一站英文模板"><textarea aria-label="终点下一站英文模板" rows={3} maxLength={2000} value={state.terminalNextEn??TERMINAL_NEXT_DEFAULTS.english} onChange={e=>update({terminalNextEn:e.target.value})}/></Field><Field label="终点到站中文模板"><textarea aria-label="终点到站中文模板" rows={3} maxLength={2000} value={state.terminalArrivalZh??TERMINAL_ARRIVAL_DEFAULTS.chinese} onChange={e=>update({terminalArrivalZh:e.target.value})}/></Field><Field label="终点到站英文模板"><textarea aria-label="终点到站英文模板" rows={3} maxLength={2000} value={state.terminalArrivalEn??TERMINAL_ARRIVAL_DEFAULTS.english} onChange={e=>update({terminalArrivalEn:e.target.value})}/></Field><button className="text-button" aria-label="恢复终点到站默认文案" onClick={()=>update({terminalNextZh:TERMINAL_NEXT_DEFAULTS.chinese,terminalNextEn:TERMINAL_NEXT_DEFAULTS.english,terminalArrivalZh:TERMINAL_ARRIVAL_DEFAULTS.chinese,terminalArrivalEn:TERMINAL_ARRIVAL_DEFAULTS.english})}><RotateCcw size={13}/>恢复默认文案</button></details>
            {state.terminal !== state.direction && line.id !== '4' && <p className="inline-note">当前终点文字与行车方向不同，按自定义内容显示。</p>}
            <Field label="开门方向"><div className="segmented doors"><button className={state.doorSide === 'left' ? 'active' : ''} onClick={() => update({doorSide:'left'})}><ArrowLeft size={15}/>左侧开门</button><button className={state.doorSide === 'right' ? 'active' : ''} onClick={() => update({doorSide:'right'})}>右侧开门<ArrowRight size={15}/></button></div></Field>
            <button className="advanced-toggle" aria-expanded={advanced} onClick={() => setAdvanced(!advanced)}><Settings2 size={14}/>高级文字设置<ChevronDown className={advanced ? 'rotated' : ''} size={14}/></button>
            {advanced && <div className="advanced-panel"><div className="section-title"><h3>电视字段标题（可留空）</h3></div><Field label="车站字段标题"><input aria-label="车站字段标题" maxLength={160} value={state.stationLabel ?? '下一站'} onChange={e=>update({stationLabel:e.target.value})}/></Field><Field label="车站字段英文标题"><input aria-label="车站字段英文标题" maxLength={160} value={state.stationLabelEn ?? 'Next station'} onChange={e=>update({stationLabelEn:e.target.value})}/></Field><Field label="终点字段标题"><input aria-label="终点字段标题" maxLength={160} value={state.terminalLabel ?? '终点站'} onChange={e=>update({terminalLabel:e.target.value})}/></Field><Field label="终点字段英文标题"><input aria-label="终点字段英文标题" maxLength={160} value={state.terminalLabelEn ?? 'Terminal Station'} onChange={e=>update({terminalLabelEn:e.target.value})}/></Field><Field label="中英文间隔（空格）"><input aria-label="中英文间隔" type="number" min={0} max={20} value={state.gap} onChange={e => update({gap:Math.round(Math.max(0,Math.min(20,+e.target.value)))})}/></Field><Field label="完整滚动文案覆盖" hint="各型号自动在中英文间留出整屏间隔。覆盖文案按原文滚动。"><textarea aria-label="完整滚动文案覆盖" value={state.customMessage} maxLength={2000} rows={5} placeholder="输入自己的中英文滚动报站…" onChange={e => update({customMessage:e.target.value})}/></Field></div>}
          </>}
          {tab === 'animation' && <>
            <div className="section-title"><Clock3 size={17}/><h3>动画与时间</h3></div>
            <Field label={`导出时长 · ${state.duration} 秒`}><input aria-label="动画时长" type="range" min={3} max={120} value={state.duration} onChange={e => update({duration:+e.target.value})}/><div className="range-ends"><span>3 秒</span><span>120 秒</span></div></Field>
            <Field label="滚动速度（px/s）" hint="输入 1–800，默认 500 px/s。"><NumericInput label="滚动速度" value={state.speed} min={1} max={800} onChange={speed=>update({speed})}/></Field>
            <Field label="LED显示模式" hint="双行滚动的中英文保持相同px/s，允许先后滚完；适用于全部车型和背靠背屏。"><select aria-label="LED显示模式" value={state.displayMode??'normal'} onChange={e=>{update({displayMode:e.target.value as StudioState['displayMode']});seek(0);}}><option value="normal">普通模式（车型默认）</option><option value="zh-static-en-scroll">中文静止、英文滚动同时显示</option><option value="bilingual-static">中文、英文同时静止显示</option><option value="bilingual-scroll">中文滚动、英文滚动上下显示</option></select></Field>
            <Field label={`LED 文字大小 · ${Math.round(state.fontScale * 100)}%`} hint="超出点阵高度的文字按屏幕边界裁切。"><input aria-label="文字大小" type="range" min={.6} max={1.6} step={.05} value={state.fontScale} onChange={e => update({fontScale:+e.target.value})}/></Field>
            <Field label="开门箭头位置" hint={isLegacyLine6(state)?'两端固定留位；绿色向下箭头，开门侧由报站文案提示。':'两端固定留位；左侧箭头向左、右侧向右，两侧时各自向外。开门侧在文案中设置。'}><select aria-label="开门箭头位置" value={state.arrowPosition} onChange={e => update({arrowPosition:e.target.value as StudioState['arrowPosition']})}><option value="left">屏幕左侧</option><option value="right">屏幕右侧</option><option value="both">屏幕两侧</option><option value="hidden">隐藏箭头</option></select></Field>
            <Field label="箭头显示方式" hint="常亮、闪烁和关闭均独立于报站阶段；隐藏位置优先隐藏箭头。"><select aria-label="箭头显示方式" value={state.arrowMode??'auto'} onChange={e=>update({arrowMode:e.target.value as StudioState['arrowMode']})}><option value="auto">车型默认（09A03/04常亮，其余到站闪烁）</option><option value="steady">常亮</option><option value="blink">闪烁</option><option value="off">关闭</option></select></Field>
            {(state.arrowMode==='blink'||!state.arrowMode||state.arrowMode==='auto')&&<><Field label="箭头亮起时长（秒）" hint="输入0.1–30秒，默认1.5秒。"><NumericInput label="箭头亮起时长" value={state.arrowOnDuration??1.5} min={.1} max={30} onChange={arrowOnDuration=>update({arrowOnDuration})}/></Field><Field label="箭头熄灭时长（秒）"><NumericInput label="箭头熄灭时长" value={state.arrowOffDuration??1.5} min={.1} max={30} onChange={arrowOffDuration=>update({arrowOffDuration})}/></Field></>}
            <div className="setting-row"><span>连续循环<small>预览连续运行，导出仍按设定时长结束</small></span><Toggle checked={state.loop} label="循环播放" onChange={() => update({loop:!state.loop})}/></div>
            <p className="inline-note">车型默认：09A03/04绿色箭头常亮；其他车型到站时按设定亮灭循环。也可主动选择任意显示方式。</p>
            <div className="section-divider"/>
            <div className="section-title"><Layers3 size={17}/><h3>背靠背显示屏</h3></div>
            <div className="setting-row"><span>显示背靠背屏<small>单独放大、导出，整组画面同步包含</small></span><Toggle checked={state.backToBackEnabled!==false} label="显示背靠背屏" onChange={()=>update({backToBackEnabled:state.backToBackEnabled===false})}/></div>
            <Field label="背靠背中文覆盖" hint="留空时同步当前报站文案。"><textarea aria-label="背靠背中文覆盖" rows={2} maxLength={2000} value={state.backToBackMessageZh??''} onChange={e=>update({backToBackMessageZh:e.target.value})}/></Field>
            <Field label="背靠背英文覆盖"><textarea aria-label="背靠背英文覆盖" rows={2} maxLength={2000} value={state.backToBackMessageEn??''} onChange={e=>update({backToBackMessageEn:e.target.value})}/></Field>
            <div className="tip-card"><Gauge size={20}/><h4>找到熟悉的滚动节奏</h4><p>拖动底部时间轴可逐帧预览。更换车型时，所有屏幕会使用同一个播放时间。</p></div>
            <div className="section-divider"/>
            <div className="section-title"><FileUp size={17}/><h3>电视节目视频</h3></div>
            <button className="button secondary full-width" onClick={() => videoInput.current?.click()}><FileUp size={15}/>替换电视视频</button>
            <p className="video-file-note">{videoFile ? videoFile.name : '使用内置动态占位视频'}<br/>视频静音循环，支持本地 MP4 / WebM，最大 100 MB。</p>
            {videoFile && <button className="text-button" onClick={() => setVideoFile(null)}><RotateCcw size={13}/>恢复占位视频</button>}
          </>}
          {tab === 'sound' && <>
            <div className="section-title"><AudioLines size={17}/><h3>播报与音源</h3></div>
            <div className="setting-row"><span>开启声音<small>播放时联动播报</small></span><Toggle checked={state.sound} label="开启声音" onChange={() => update({sound:!state.sound})}/></div>
            <Field label={`音量 · ${Math.round(state.volume * 100)}%`}><input aria-label="音量" type="range" min={0} max={1} step={.05} value={state.volume} onChange={e => update({volume:+e.target.value})}/></Field>
            <button className="audio-drop" onClick={() => audioInput.current?.click()}><FileUp size={24}/><strong>{audioFile ? audioFile.name : '导入实车播报音源'}</strong><span>MP3 / WAV / M4A / OGG · 最大 100 MB</span></button>
            {audioFile && <button className="text-button remove-audio" onClick={() => {setAudioFile(null); tell('已移除音源');}}><X size={14}/>移除音源</button>}
            <button className="button secondary full-width" onClick={previewVoice}><Headphones size={16}/>{audioFile ? '试听导入音源' : '试听系统语音'}</button>
            <div className="preset-note sound-note"><Info size={16}/><p>首版未附上海地铁原车录音。系统合成语音仅供试听；导入实录并开启声音后，音频可随 MP4 一起导出。<br/>项目文件只保存参数，请保留音源和视频原文件。</p></div>
          </>}
        </div>
        <div className="sidebar-footer"><span className="status-dot"/>本地工作区<span>无需登录 · 离线编辑</span></div>
      </aside>

      <main className="main-panel">
        <div className="page-heading"><div><div className="eyebrow">PASSENGER INFORMATION SYSTEM</div><h1>让下一站，动起来<span>。</span></h1><p>还原熟悉的车厢视角，编排属于你的地铁报站。</p></div><div className="heading-graphic"><span/><TrainFront size={36}/><span/></div></div>
        <div className="preview-toolbar"><div className="toolbar-title"><Layers3 size={17}/><strong>车厢多屏预览</strong><span className="preview-badge">同步场景</span></div><div className="preview-tools"><span className={`running-state ${playing ? 'running' : ''}`}><i/>{playing ? '正在播放' : '已暂停'}</span><button className={`icon-button ${inspector ? 'active' : ''}`} aria-label="显示场景信息" title="显示场景信息" onClick={() => setInspector(!inspector)}><SlidersHorizontal size={16}/></button></div></div>
        <div className={`preview-layout ${!inspector ? 'no-inspector' : ''}`}>
          <div className="preview-stack">
            <section className="preview-card"><div className="card-heading"><div><span className="screen-number">01</span><h3>车门 / 车窗上方</h3><span className="hardware-tag">{preset.mapPlacement || (preset.style === 'paper' ? '纸质线路图' : preset.style === 'dots' ? '闪灯线路图' : 'LCD 动态线路图')}</span></div><button className="icon-button" aria-label="放大车门上方屏幕" onClick={() => setFocus('overdoor')}><Expand size={15}/></button></div><div className="screen-stage overdoor-stage"><Screen state={state} time={time} scope="overdoor" video={video}/></div><div className="card-caption"><span className="caption-dot"/>线路信息与到站提示<span>{line.name} · {preset.id}</span></div></section>
            <section className="preview-card"><div className="card-heading"><div><span className="screen-number">02</span><h3>车厢连接处上方</h3><span className="hardware-tag">{preset.gangwayDisplay === 'none' ? '早期未配置' : preset.gangwayDisplay === 'unverified' ? 'LED 示意 · 硬件待核' : preset.ledProfile==='modern-single'?'黑玻璃 · 红色单行':preset.ledProfile==='modern-dual'?(['09A03','09A04'].includes(preset.id)?'黑玻璃 · 橙色双行':'黑玻璃 · 红色双行'):preset.ledProfile==='large-dual'?'24行点阵 · 琥珀色双行':isLegacyLine6(state) ? '黄色点阵 · 绿箭头' : '圆点阵 LED'}</span></div><button className="icon-button" aria-label="放大连接处屏幕" onClick={() => setFocus('gangway')}><Expand size={15}/></button></div><div className="screen-stage gangway-stage"><Screen state={state} time={time} scope="gangway" video={video}/></div><div className="card-caption"><span className="caption-dot amber"/>中英文连续滚动<span>{state.speed} px/s</span></div></section>
            <section className="preview-card tv-card"><div className="card-heading"><div><span className="screen-number">03</span><h3>车门旁电视</h3><span className="hardware-tag">{isLegacyLine6(state) ? 'LCD · 实拍参考' : 'LCD · 共享模板'}</span></div><button className="icon-button" aria-label="放大电视屏幕" onClick={() => setFocus('tv')}><Expand size={15}/></button></div><div className="tv-content"><div className="screen-stage tv-stage"><Screen state={state} time={time} scope="tv" video={video}/></div><div className="tv-description"><span className="tiny-label">ON-BOARD DISPLAY</span><h4>下一站的城市风景</h4><p>左侧视频、右侧可编辑站名，底部白底黑字提示；可替换自己的视频。</p><div><span style={{ background:line.color }}>{line.id}</span><strong>{state.nextStation || '自定义车站'}</strong><ArrowRight size={14}/></div><small>{state.nextStationEn}</small><button className="text-button replace-video" onClick={() => videoInput.current?.click()}><FileUp size={12}/>替换电视视频</button><button className="text-button" onClick={() => setFocus('tv')}>单独查看电视屏幕<Maximize2 size={12}/></button></div></div></section>
            <section className="preview-card back-to-back-card"><div className="card-heading"><div><span className="screen-number">04</span><h3>立柱背靠背显示屏</h3><span className="hardware-tag">{preset.backToBackDisplay==='present'?'双面 LED · 实拍参考':'双面 LED · 可选模拟'}</span></div><button className="icon-button" aria-label="放大背靠背屏幕" onClick={()=>setFocus('backToBack')}><Expand size={15}/></button></div><div className="screen-stage back-to-back-stage">{state.backToBackEnabled!==false?<Screen state={state} time={time} scope="backToBack"/>:<div className="disabled-screen"><p>背靠背屏已关闭</p><button className="button secondary" onClick={()=>update({backToBackEnabled:true})}>开启背靠背屏</button></div>}</div><div className="card-caption"><span className="caption-dot"/>{preset.backToBackDisplay==='present'?'按用户参考模拟双面外壳，屏幕内容同步报站':'独立双面屏模拟；该车型的实际安装情况仍待核验'}<span>可放大 · 可导出</span></div></section>
            <div className="approximation-note"><Info size={13}/><span>屏幕外观按用户实拍及资料分型；未经核验的字库、改造版本和可选模块继续标明示意。</span></div>
          </div>
          {inspector && <aside className="inspector"><div className="inspector-heading"><Radio size={16}/><h3>场景信息</h3></div><div className="train-illustration"><div className="mini-train" style={{'--line-color':line.color} as React.CSSProperties}><div className="train-windows"><i/><i/><i/><i/></div><div className="train-stripe"/><div className="train-wheels"><i/><i/></div></div><div className="track"/></div><div className="inspector-train"><span className="line-pill" style={{background:line.color}}>{line.name}</span><h2>{preset.id}</h2><p>{preset.nicknames?.join(' / ')||'暂无已核实别称'}</p><small className="train-alias">{preset.alias}</small></div><dl className="info-list"><div><dt>行车方向</dt><dd>{state.direction}</dd></div><div><dt>下一站</dt><dd>{state.nextStation || '—'}</dd></div><div><dt>开门方向</dt><dd>{state.doorSide === 'right' ? '右侧' : '左侧'}{state.doorSide === 'right' ? <ArrowRight size={12}/> : <ArrowLeft size={12}/>}</dd></div><div><dt>动画时长</dt><dd>{state.duration} 秒</dd></div><div><dt>音源</dt><dd>{!state.sound ? '已静音' : audioFile ? '导入音源' : '系统语音试听'}</dd></div></dl><div className="inspector-divider"/><span className="tiny-label">当前滚动文案</span><p className="message-preview">{buildMessage(state)}</p><button className="inspector-link" onClick={() => {setTab('scene'); setAdvanced(true);}}>编辑完整文案<ChevronRight size={13}/></button><div className="fidelity-label"><span/>雏形模拟<span>{preset.gangwayDisplay === 'none' ? 'EARLY · NO LED' : preset.gangwayDisplay === 'unverified' ? 'PIS · UNVERIFIED' : preset.style === 'paper' ? 'PAPER + LED' : preset.style === 'dots' ? 'DOT + LED' : 'LCD + LED'}</span></div></aside>}
        </div>
        <footer className="transport"><div className="playback-buttons"><button className="icon-button" aria-label="从头播放" onClick={() => seek(0)}><RotateCcw size={17}/></button><button className="play-button" aria-label={playing ? '暂停' : '播放'} onClick={togglePlay}>{playing ? <Pause size={19} fill="currentColor"/> : <Play size={19} fill="currentColor"/>}</button><button className={`icon-button ${state.loop ? 'active' : ''}`} aria-label="切换循环播放" title="循环播放" onClick={() => update({loop:!state.loop})}><RotateCcw size={16}/></button></div><span className="timecode">{formatTime(position)}<small> / {formatTime(state.duration)}</small></span><div className="timeline"><input aria-label="播放进度" type="range" min={0} max={state.duration} step={.01} value={position} onChange={e => seek(+e.target.value)} style={{'--progress':`${position/state.duration*100}%`} as React.CSSProperties}/><div><span>00:00</span><span>{formatTime(state.duration / 2)}</span><span>{formatTime(state.duration)}</span></div></div><button className="icon-button sound-control" aria-label={state.sound ? '关闭声音' : '开启声音'} onClick={() => update({sound:!state.sound})}>{state.sound ? <Volume2 size={19}/> : <VolumeX size={19}/>}</button><span className="fps-label">30 FPS</span></footer>
        <div className="bottom-line"><span>SHANGHAI METRO PIS STUDIO</span><button onClick={() => setShowSources(true)}><CircleHelp size={12}/>使用说明与资料</button><span>每一站，都有自己的故事。</span></div>
      </main>
    </div>
    <input type="file" accept=".json,application/json" ref={projectInput} hidden onChange={e => {void loadProject(e.target.files?.[0]); e.target.value='';}}/>
    <input type="file" accept="audio/*" ref={audioInput} hidden onChange={e => { const file=e.target.files?.[0]; if (file) { if (file.size > 100*1024*1024) tell('音源文件不能超过 100 MB'); else { setAudioFile(file); update({sound:true}); tell('音源已导入，播放前可先试听。'); } } e.target.value=''; }}/>
    <input type="file" accept="video/*" ref={videoInput} hidden onChange={e => {const file=e.target.files?.[0];if (file) {if (file.size > 100*1024*1024) tell('视频文件不能超过 100 MB'); else {setVideoFile(file);tell('已选择电视视频，加载后可播放；节目声音不会混入报站音轨。');}}e.target.value='';}}/>
    {notice && <div className="toast" role="status"><Info size={17}/>{notice}<button aria-label="关闭提示" onClick={() => setNotice('')}><X size={15}/></button></div>}
    {focus && <div className="modal-backdrop" onClick={() => setFocus(null)}><section role="dialog" aria-modal="true" aria-label="单屏放大" className="focus-modal" onClick={e => e.stopPropagation()}><div className="modal-heading"><div><span className="tiny-label">FOCUSED PREVIEW</span><h2>{scopeNames[focus]}</h2></div><button className="icon-button" aria-label="关闭放大" onClick={() => setFocus(null)}><X size={20}/></button></div><Screen state={state} time={time} scope={focus} video={video}/><div className="focus-footer"><button className="button secondary" onClick={togglePlay}>{playing ? <Pause size={15}/> : <Play size={15}/>} {playing ? '暂停' : '播放'}</button><span>{formatTime(position)} / {formatTime(state.duration)}</span><button className="button primary" onClick={() => {setScope(focus); setFocus(null); setExportOpen(true);}}><Download size={15}/>导出此屏幕</button></div></section></div>}
    {exportOpen && <div className="modal-backdrop"><section role="dialog" aria-modal="true" aria-label="导出视频" className="export-modal"><div className="modal-heading"><div><span className="tiny-label">TAKE YOUR SCENE WITH YOU</span><h2>导出你的报站动画</h2></div><button className="icon-button" aria-label="关闭导出" onClick={() => {if (progress === null) setExportOpen(false);}} disabled={progress !== null}><X size={20}/></button></div><div className="export-mini"><Screen state={state} time={time} scope={scope} video={video}/></div><Field label="导出画面"><select aria-label="导出画面" disabled={progress !== null} value={scope} onChange={e => setScope(e.target.value as ScreenScope)}>{Object.entries(scopeNames).map(([key,name]) => <option value={key} key={key}>{name}</option>)}</select></Field><div className="export-facts"><span>MP4 · H.264</span><span>{getScreenSize(scope,state).width} × {getScreenSize(scope,state).height}</span><span>{state.duration} 秒 · 30 FPS</span></div><p className="export-note">{state.sound && audioFile ? `包含音频：${audioFile.name}` : '导出为无声视频。需要实车播报时，请在声音设置中导入音源并开启声音。'}<br/>按设定时长实时录制，请保持页面在前台。</p>{!backend && <p className="error-note">尚未检测到 FFmpeg，导出前将重新检查本地服务。</p>}{progress !== null && <div className="export-progress"><div><span style={{width:`${progress*100}%`}}/></div><p>{exportStage}<strong>{Math.round(progress*100)}%</strong></p></div>}<div className="modal-actions"><button className="button secondary" onClick={() => {if (progress !== null) abortRef.current?.abort(); else setExportOpen(false);}}>{progress === null ? '再调一调' : '取消导出'}</button><button className="button primary" disabled={progress !== null} onClick={() => void doExport()}><Download size={16}/>{progress !== null ? '正在生成…' : '生成 MP4'}</button></div></section></div>}
    {showSources && <div className="modal-backdrop" onClick={() => setShowSources(false)}><section className="sources-modal" role="dialog" aria-modal="true" aria-label="车型资料与使用说明" onClick={e => e.stopPropagation()}><div className="modal-heading"><div><span className="tiny-label">REFERENCE LIBRARY</span><h2>车型资料与使用说明</h2></div><button className="icon-button" aria-label="关闭资料" onClick={() => setShowSources(false)}><X size={20}/></button></div><div className="sources-body"><p>这是可以继续迭代的雏形。屏幕结构以公开资料为参考，06C02/03 的黄色细点阵、绿色向下箭头和左视频右白底站名版式，已根据你提供的两张实拍校正。本轮已将其他车型的电视同步为用户指定共享模板；车型设备差异和逐帧时序按核验记录区分，不能据共享模板声称全车队实车版式一致。</p><h3>当前车型 · {preset.id}</h3><p>{preset.description}</p><a href={preset.source} target="_blank" rel="noreferrer">打开 {line.name} 车辆资料 ↗</a><p className="source-confidence">{preset.fidelity}</p><h3>车型别称</h3><p>{preset.nicknames?.join(' / ')||'暂无已核实别称'} · {preset.nicknameStatus==='verified'?'制造商或运营方曾采用':preset.nicknameStatus==='community'?'民间常用称呼':'待核实'}</p><p>{TRAIN_NICKNAMES[preset.id]?.note}</p>{preset.nicknameSource&&<a href={preset.nicknameSource} target="_blank" rel="noreferrer">查看本车型别称来源 ↗</a>}<h3>6 号线的四种差异</h3><ul><li>06C01：早期不设车内 LED 或闪灯线路图。</li><li>06C02：纸质线路图，贯通道细笔画黄色点阵和绿色向下箭头。</li><li>06C03：单点闪灯线路图，贯通道黄色 LED。</li><li>06C04：LCD 动态线路图，黑玻璃内红色双行LED、绿色水平箭头，另有立柱背靠背屏。</li></ul><p><a href="https://2427junction.com/chinashanghai06.html" target="_blank" rel="noreferrer">AC14 车内实拍参考 ↗</a> · <a href="https://jtw.sh.gov.cn/xydt/20211022/c097055c569547889c743e9a944f29e9.html" target="_blank" rel="noreferrer">上海交委：移动电视新增报站文字 ↗</a></p><h3>18号线最新站序</h3><p>政府2026年1月19日资料确认北端为康文路，新增通南路、长江西路、爱辉路、呼兰路、康文路五站，当前预设采用31座已运营站。江杨南路不纳入该次已开通站序。</p><p><a href="https://www.shanghai.gov.cn/nw17239/20260119/3d0f7925181544e589f8894a94b787f7.html" target="_blank" rel="noreferrer">政府线路说明 ↗</a> · <a href="https://touch.shio.gov.cn/jsp/zfxw_detail.jsp?id=20251229191716154" target="_blank" rel="noreferrer">市新闻办英文站名 ↗</a></p><h3>使用方式</h3><ol><li>选线路和车型，输入下一站；已收录站名会自动补全英语。</li><li>动画中调节速度、时长与箭头位置，点击每个屏幕右上角放大。</li><li>声音页可导入实录；系统语音仅供试听，不会进入视频。</li><li>导出整组或单屏 MP4。导出期间保持浏览器在前台。</li><li>参数自动保存在此浏览器；“保存项目”可下载 JSON。音源与自定义视频不包含在项目文件中。</li></ol><h3>车型目录</h3><p>06C02/03采用用户实拍参考，其他车型的电视采用同一共享模板；右侧站名按当前参数完整显示，不复现拍摄刷新造成的缺字。普通单行版式按屏幕宽度分隔语言；双行中英文同px/s、各自自然循环，所有车型可在动画页选择四种文字模式。箭头支持车型默认、常亮、闪烁、关闭，亮灭时长可分别设置；09A03/04按新图采用橙色双行和绿色常亮箭头。以下为首版提供按钮的车型，部分采用通用示意。逐车型核验记录见项目 docs/pis-audit-lines-1-9.md、docs/pis-audit-lines-10-18.md；不等同于全量现役清单。1—18号线已补全基础运营站表，5、10、11号线可选择支线路径；4号线单独选择内外圈和是否显示终点。历史版本英文拼写及实时运营时刻不在站表范围。</p><div className="source-preset-list">{PRESETS.map(p => <button key={p.id} className={p.id === preset.id ? 'selected' : ''} onClick={() => {changePreset(p.id); setShowSources(false);}}>{p.id}</button>)}</div></div></section></div>}
  </div>;
}
