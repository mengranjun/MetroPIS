import { useEffect, useId, useRef, useState } from 'react';
import { Check, Download, Play, X } from 'lucide-react';
import { getLine, getPreset } from './data';
import { IS_PAGES_BUILD } from './deployment';
import { saveBlob } from './download';
import { formatPronunciationFilename, type ExportNamingConfig } from './export-naming';
import { PronunciationNamingEditor } from './ExportNamingEditor';
import { StationSamplePlayer } from './StationSamplePlayer';
import type { PronunciationReading, StationPronunciation, StudioState } from './model';
import { loadPronunciationClip, savePronunciationClips } from './pronunciation-clips';
import { MAX_PRONUNCIATION_TEXT, pronunciationLanguages, splitRoadParts, updatePronunciation } from './station-pronunciation';
import { generatePronunciationSample } from './voice-clone';
import type { VoiceLanguage, VoiceProfile, VoiceProfiles } from './voice-profiles';
import './station-pronunciation.css';

type Props = {
  state: StudioState; profiles: VoiceProfiles; active?: boolean;
  onChange: (cards: StationPronunciation[] | undefined) => void;
  naming: ExportNamingConfig; onNamingChange: (config: ExportNamingConfig) => void;
};
type Take = { id: string; file: File; text: string; voice: string; splitRoad: boolean };
type Version = 'A' | 'B';
const versions = ['A','B'] as const;
const reason = (e: unknown) => e instanceof Error ? e.message : '操作失败，请重试。';

function ReadingEditor({language, station, lineName, template, displayName, saved, profile, save, listen, active}: {
  station:string; lineName:string; template:string;
  language:VoiceLanguage; displayName:string; saved?:PronunciationReading; profile?:VoiceProfile; active:boolean;
  save:(value?: PronunciationReading)=>void; listen:(file:File,label:string)=>void;
}) {
  const label = language === 'zh-CN' ? '中文' : '英文';
  const inputId = useId();
  const [text, setText] = useState(saved?.text ?? displayName);
  const [separateRoad, setSeparateRoad] = useState(saved?.splitRoad ?? false);
  const spoken = text.trim();
  const parts = splitRoadParts(spoken);
  const splitRoad = separateRoad && parts.length > 1;
  const [takes,setTakes] = useState<Partial<Record<Version,Take>>>({});
  const [busy,setBusy] = useState<Version|'export'|null>(null);
  const [saving,setSaving] = useState(false);
  const [message,setMessage] = useState('');
  const canGenerate = !IS_PAGES_BUILD && !!profile && !!spoken && !busy && !saving;
  const controller = useRef<AbortController|null>(null);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; controller.current?.abort(); };
  },[]);
  useEffect(() => {
    setText(saved?.text ?? displayName);
    setSeparateRoad(saved?.splitRoad ?? false);
  }, [saved?.text, saved?.splitRoad, displayName]);
  useEffect(() => {if (!active) controller.current?.abort();},[active]);
  function matchesDraft(value: PronunciationReading) {
    return value.text === spoken && Boolean(value.splitRoad) === splitRoad;
  }
  function download(file: File, version?: Version | '已采用') {
    const name = formatPronunciationFilename({ station, lineName, language, version, template });
    saveBlob(file, name);
    setMessage(`已开始下载 ${name}`);
  }
  async function generate(v:Version|'export') {
    if (!canGenerate || !profile || controller.current) return;
    const request = new AbortController(); controller.current = request;
    setBusy(v);
    setMessage(`正在用「${profile.name}」${splitRoad ? '分段' : ''}生成${label}${v === 'export' ? '朗读名' : '样本 ' + v}…`);
    try {
      const file = await generatePronunciationSample(spoken, profile, request.signal, splitRoad);
      if (!mounted.current || request.signal.aborted) return;
      if (v === 'export') {
        download(file);
        return;
      }
      const take = { id: crypto.randomUUID(),file,text:spoken,voice:profile.name,splitRoad };
      setTakes(current => ({...current,[v]:take}));
      setMessage(`样本 ${v} 已生成。可试听、导出或采用。`);
    } catch (e) { if (mounted.current) setMessage(request.signal.aborted ? '已取消生成。' : reason(e)); }
    finally { if (controller.current === request) controller.current = null; if (mounted.current) setBusy(null); }
  }
  async function adopt(v:Version) {
    const take = takes[v];
    if (!take || saving || !matchesDraft(take)) return;
    setSaving(true);
    try {
      const id = take.id;
      await savePronunciationClips([{id,blob:take.file}]);
      if (!mounted.current) return;
      save({text:take.text,clipId:id,voiceName:take.voice,...(take.splitRoad && {splitRoad:true})});
      setMessage(`已采用${label}样本 ${v}，适用的站名播报会播放这个版本。`);
    } catch (e) { if(mounted.current) setMessage(reason(e)); }
    finally { if(mounted.current)setSaving(false); }
  }
  async function openAdoptedFile(action: 'listen' | 'download') {
    if (!saved?.clipId) return;
    try {
      const f = await loadPronunciationClip(saved.clipId);
      if (!mounted.current) return;
      if (!f) throw new Error('本机没有这段录音。可导入完整项目包，或重新生成样本。');
      if (action === 'download') download(f, '已采用');
      else listen(f, `${label} · 已采用 · ${saved.text}`);
    } catch(e) { if(mounted.current) setMessage(reason(e)); }
  }
  return <fieldset className="pron-reading">
    <legend>{label}</legend>
    <div className="pron-label-row">
      <label htmlFor={inputId}>{label}朗读名</label>
      {saved && <button type="button" className="text-button" disabled={!!busy || saving} onClick={()=>{
        save(); setText(displayName);setSeparateRoad(false);setMessage('已恢复显示名的默认读法。');
      }}>恢复{label}默认读法</button>}
    </div>
    <input id={inputId} maxLength={MAX_PRONUNCIATION_TEXT} disabled={!!busy || saving}
      value={text} onChange={e=>{setText(e.target.value);setMessage('');}} />
    {(language === 'en-US' || parts.length > 1 || separateRoad) && <>
      <label className="pron-road">
        <input type="checkbox" checked={separateRoad} disabled={!!busy || saving}
          onChange={e=>{setSeparateRoad(e.target.checked);setMessage('');}}/>
        Road 单独朗读
      </label>
      {separateRoad && (splitRoad
        ? <small className="pron-parts"><strong>{parts.join(' + ')}</strong><br/>同一音色分段朗读，合并成一个 WAV。<br/>汉字读中文，Road 读英文。</small>
        : <small>输入「申 Road」可分两段朗读。当前按原文生成。
            {spoken && !/road/i.test(spoken) && spoken.length + 5 <= MAX_PRONUNCIATION_TEXT &&
              <button type="button" className="text-button" disabled={!!busy || saving}
                onClick={()=>{setText(spoken + ' Road');setMessage('');}}>末尾添加 Road</button>}
          </small>)}
    </>}
    <div className="pron-controls">
      <button type="button" className="button secondary" disabled={!spoken || !!busy || saving} onClick={()=>{
        save(saved && matchesDraft(saved) ? saved : {text:spoken,...(splitRoad && {splitRoad:true})});
        setMessage('朗读名已保存。');
      }}>保存{label}朗读名</button>
      <button type="button" className="button secondary pron-export" aria-label={`生成并导出${label}朗读名`}
        title="只生成当前朗读名，不替换样本或已保存的读法" disabled={!canGenerate} onClick={()=>void generate('export')}>
        <Download size={14} aria-hidden="true"/>{busy === 'export' ? '生成中…' : '生成并导出'}
      </button>
    </div>
    {saved?.clipId && <div className="pron-adopted">
      <small>已采用 · {saved.text}{saved.splitRoad && '（分读）'}{saved.voiceName && ' · '+saved.voiceName}</small>
      <div className="pron-actions">
        <button type="button" className="text-button" aria-label={`试听已采用的${label}样本`} onClick={()=>void openAdoptedFile('listen')}>
          <Play size={13} aria-hidden="true"/>试听
        </button>
        <button type="button" className="text-button" aria-label={`导出已采用的${label}样本`} onClick={()=>void openAdoptedFile('download')}>
          <Download size={13} aria-hidden="true"/>导出 WAV
        </button>
      </div>
    </div>}
    {IS_PAGES_BUILD || !profile
      ? <small>{IS_PAGES_BUILD ? '生成新样本请使用本地版。项目包中已采用的样本可试听和导出。' : `选择${label}参考音色后即可生成站名音频。`}</small>
      : <small>「{profile.name}」只读站名。导出 WAV 不会更改已保存的读法。</small>}
    <div className="pron-takes">{versions.map(v => {
      const take = takes[v];
      const adopted = take && saved?.clipId === take.id;
      const stale = take && !matchesDraft(take);
      return <div key={v} className="pron-take" data-adopted={adopted}>
        <strong>样本 {v} {adopted && <Check size={14} aria-label="已采用"/>}</strong>
        {take && <small>{take.text}{take.splitRoad && '（分读）'}<br/>{take.voice}</small>}
        {stale && <small>读法已变，请重新生成。</small>}
        <div className="pron-take-actions">
          <button type="button" className="text-button" aria-label={`生成${label}样本 ${v}`}
            disabled={!canGenerate} onClick={()=>void generate(v)}>
            {busy===v?'生成中…':take?'重做':'生成'}</button>
          {take && <>
            <button type="button" className="text-button" aria-label={`试听${label}样本 ${v}`}
              onClick={()=>listen(take.file,`${label} · 样本 ${v} · ${take.text}`)}>试听</button>
            <button type="button" className="text-button" aria-label={`导出${label}样本 ${v}`}
              title="下载这次生成的 WAV" disabled={busy === v} onClick={()=>download(take.file, v)}>导出</button>
            <button type="button" className="text-button" aria-label={`采用${label}样本 ${v}`}
              disabled={adopted || stale || saving || !!busy} onClick={()=>void adopt(v)}>{adopted?'已采用':'采用'}</button>
          </>}
        </div>
      </div>;
    })}</div>
    {busy && <button type="button" className="text-button" onClick={()=>controller.current?.abort()}>取消生成{label}{busy === 'export' ? '朗读名' : '样本'}</button>}
    {message && <p role="status">{message}</p>}
  </fieldset>;
}

function StationEditor({ state,profiles,onChange,active=true,naming,onNamingChange }:Props) {
  const line = getPreset(state.presetId).line;
  const route = getLine(line);
  const stations = [...new Map((route.branches?.flatMap(b=>b.stations) ?? route.stations).map(s=>[s.zh,s])).values()];
  const [other,setOther] = useState('');
  const station = (other || state.nextStation).trim();
  const stationEn = station === state.nextStation.trim() ? state.nextStationEn : stations.find(s=>s.zh===station)?.en ?? '';
  const card = state.pronunciations?.find(c=>c.line===line && c.station===station);
  const latestCards = useRef(state.pronunciations);
  latestCards.current = state.pronunciations;
  const [player,setPlayer] = useState<{file:File;label:string;id:string}|null>(null);
  useEffect(()=>{setPlayer(null);},[line,station]);
  useEffect(()=>{if(!active)setPlayer(null);},[active]);
  function save(language:VoiceLanguage, reading?:PronunciationReading) {
    const cards = updatePronunciation(latestCards.current,line,station,language,reading);
    latestCards.current=cards; onChange(cards);
  }
  const savedStations = state.pronunciations?.filter(c=>c.line===line).map(c=>c.station) ?? [];
  return <>
    <p className="inline-note">朗读名只用于 AI 自动报站。显示名和单场景手写全文保持原样。</p>
    <label className="field">选择发音卡车站<select aria-label="选择发音卡车站" value={other} onChange={e=>setOther(e.target.value)}>
      <option value="">当前分镜 · {state.nextStation || '未填写'}</option>
      {[...new Set([...stations.map(s=>s.zh),...savedStations])].map(s=><option value={s} key={s}>{s}</option>)}
    </select></label>
    <p className="inline-note pron-station">屏幕显示 · {station || '未填写'}{stationEn && ' / '+stationEn}</p>
    <PronunciationNamingEditor station={station} lineName={route.name} template={naming.pronunciationTemplate}
      onChange={pronunciationTemplate=>onNamingChange({...naming,pronunciationTemplate})}/>
    {savedStations.length > 0 && <div className="pron-saved" role="group" aria-label="已设置朗读名的车站">
      <span>已设置</span>
      {savedStations.map(name => <button key={name} type="button" aria-pressed={station === name}
        onClick={() => setOther(name)}>{name}</button>)}
    </div>}
    {station && pronunciationLanguages.map(language=><ReadingEditor key={JSON.stringify([line,station,language])} active={active}
      station={station} lineName={route.name} template={naming.pronunciationTemplate} language={language}
      displayName={language === 'zh-CN' ? station : stationEn} saved={card?.readings[language]} profile={profiles[language]}
      save={value=>save(language,value)} listen={(file,label)=>setPlayer({file,label,id:crypto.randomUUID()})}/>)}
    {player && <div className="pron-player"><small>{player.label}</small>
      <button type="button" className="text-button" aria-label="关闭样本播放器" onClick={() => setPlayer(null)}><X size={16}/></button>
      <StationSamplePlayer key={player.id} file={player.file}/></div>}
    <p className="inline-note">JSON 保留读法，完整项目包还包含已采用的录音。离开发音卡前，可单独导出想保留的 A/B 样本。</p>
  </>;
}

export function StationPronunciationPanel(props: Props) {
  const [open,setOpen] = useState(false);
  return <details className="advanced-panel display-options pron-panel" onToggle={e=>setOpen(e.currentTarget.open)}>
    <summary>站名发音卡</summary>
    {open && <StationEditor key={getPreset(props.state.presetId).line} {...props}/>}
  </details>;
}
