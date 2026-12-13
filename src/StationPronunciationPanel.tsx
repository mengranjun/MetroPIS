import { useEffect, useRef, useState } from 'react';
import { Check, Play, X } from 'lucide-react';
import { getLine, getPreset } from './data';
import { IS_PAGES_BUILD } from './deployment';
import type { PronunciationReading, StationPronunciation, StudioState } from './model';
import { loadPronunciationClip, savePronunciationClips } from './pronunciation-clips';
import { MAX_PRONUNCIATION_TEXT, pronunciationLanguages, updatePronunciation } from './station-pronunciation';
import { generatePronunciationSample } from './voice-clone';
import type { VoiceLanguage, VoiceProfile, VoiceProfiles } from './voice-profiles';
import './station-pronunciation.css';

type Props = { state: StudioState; profiles: VoiceProfiles; active?: boolean; onChange: (cards: StationPronunciation[] | undefined) => void };
type Take = { id: string; file: File; text: string; voice: string };
type Version = 'A' | 'B';
const versions = ['A','B'] as const;
const reason = (e: unknown) => e instanceof Error ? e.message : '操作失败，请重试。';

function ReadingEditor({language, displayName, saved, profile, save, listen, active}: {
  language:VoiceLanguage; displayName:string; saved?:PronunciationReading; profile?:VoiceProfile; active:boolean;
  save:(value?: PronunciationReading)=>void; listen:(file:File,label:string)=>void;
}) {
  const label = language === 'zh-CN' ? '中文' : '英文';
  const [text, setText] = useState(saved?.text ?? displayName);
  const [takes,setTakes] = useState<Partial<Record<Version,Take>>>({});
  const [busy,setBusy] = useState<Version|null>(null);
  const [saving,setSaving] = useState(false);
  const [message,setMessage] = useState('');
  const controller = useRef<AbortController|null>(null);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; controller.current?.abort(); };
  },[]);
  useEffect(() => {setText(saved?.text ?? displayName);},[saved?.text,displayName]);
  useEffect(() => {if (!active) controller.current?.abort();},[active]);
  async function generate(v:Version) {
    const spoken = text.trim();
    if (!profile || !spoken || controller.current) return;
    const active = new AbortController(); controller.current = active;
    setBusy(v); setMessage(`正在用「${profile.name}」生成${label}样本 ${v}…`);
    try {
      const file = await generatePronunciationSample(spoken, profile, active.signal);
      if (!mounted.current || active.signal.aborted) return;
      const take = { id: crypto.randomUUID(),file,text:spoken,voice:profile.name };
      setTakes(current => ({...current,[v]:take}));
      setMessage(`样本 ${v} 已生成。可试听，再决定是否采用。`);
    } catch (e) { if (mounted.current) setMessage(active.signal.aborted ? '已取消生成。' : reason(e)); }
    finally { if (controller.current === active) controller.current = null; if (mounted.current) setBusy(null); }
  }
  async function adopt(v:Version) {
    const take = takes[v];
    if (!take || saving || text.trim() !== take.text) return;
    setSaving(true);
    try {
      const id = take.id;
      await savePronunciationClips([{id,blob:take.file}]);
      if (!mounted.current) return;
      save({text:take.text,clipId:id,voiceName:take.voice});
      setMessage(`已采用${label}样本 ${v}，适用的站名播报会播放这个版本。`);
    } catch (e) { if(mounted.current) setMessage(reason(e)); }
    finally { if(mounted.current)setSaving(false); }
  }
  async function listenAdopted() {
    if (!saved?.clipId) return;
    try {
      const f = await loadPronunciationClip(saved.clipId);
      if (!mounted.current) return;
      if (!f) throw new Error('本机没有这段录音。可导入完整项目包，或重新生成样本。');
      listen(f, `${label} · 已采用 · ${saved.text}`);
    } catch(e) { if(mounted.current) setMessage(reason(e)); }
  }
  return <fieldset className="pron-reading">
    <legend>{label}</legend>
    <label>{label}朗读名<input aria-label={label+'朗读名'} maxLength={MAX_PRONUNCIATION_TEXT}
      value={text} onChange={e=>{setText(e.target.value);setMessage('');}} /></label>
    <div className="pron-actions">
      <button type="button" className="button secondary" disabled={!text.trim() || saving} onClick={()=>{
        const spoken = text.trim();
        save(saved?.text === spoken ? saved : {text:spoken});
        setMessage('朗读名已保存。');
      }}>保存{label}朗读名</button>
      {saved && <button type="button" className="text-button" disabled={saving} onClick={()=>{
        save(); setText(displayName);setMessage('已恢复显示名的默认读法。');
      }}>恢复{label}默认读法</button>}
    </div>
    {saved?.clipId && <button type="button" className="text-button" onClick={()=>void listenAdopted()}>
      <Play size={13} aria-hidden="true"/>试听已采用的{label}样本{saved.voiceName && ' · '+saved.voiceName}
    </button>}
    {IS_PAGES_BUILD || !profile
      ? <small>{IS_PAGES_BUILD ? '生成新样本请使用本地版。项目包中已采用的站名样本仍可试听。' : `选择${label}参考音色后即可生成样本。`}</small>
      : <small>新样本使用「{profile.name}」。只生成这一站的{label}站名。</small>}
    <div className="pron-takes">{versions.map(v => {
      const take = takes[v];
      const adopted = take && saved?.clipId === take.id;
      const stale = take && text.trim() !== take.text;
      return <div key={v} className="pron-take" data-adopted={adopted}>
        <strong>样本 {v} {adopted && <Check size={14} aria-label="已采用"/>}</strong>
        {take && <small>{take.text} · {take.voice}</small>}
        {stale && <small>朗读名已变，请重新生成。</small>}
        <div className="pron-actions">
          <button type="button" className="text-button" aria-label={`生成${label}样本 ${v}`}
            disabled={IS_PAGES_BUILD || !profile || !text.trim() || !!busy || saving} onClick={()=>void generate(v)}>
            {busy===v?'生成中…':take?'重新生成':'生成'}</button>
          {take && <>
            <button type="button" className="text-button" aria-label={`试听${label}样本 ${v}`}
              onClick={()=>listen(take.file,`${label} · 样本 ${v} · ${take.text}`)}>试听</button>
            <button type="button" className="text-button" aria-label={`采用${label}样本 ${v}`}
              disabled={adopted || stale || saving || !!busy} onClick={()=>void adopt(v)}>{adopted?'已采用':'采用'}</button>
          </>}
        </div>
      </div>;
    })}</div>
    {busy && <button type="button" className="text-button" onClick={()=>controller.current?.abort()}>取消生成{label}样本</button>}
    {message && <p role="status">{message}</p>}
  </fieldset>;
}

function StationEditor({ state,profiles,onChange,active=true }:Props) {
  const line = getPreset(state.presetId).line;
  const route = getLine(line);
  const stations = [...new Map((route.branches?.flatMap(b=>b.stations) ?? route.stations).map(s=>[s.zh,s])).values()];
  const [other,setOther] = useState('');
  const station = (other || state.nextStation).trim();
  const stationEn = station === state.nextStation.trim() ? state.nextStationEn : stations.find(s=>s.zh===station)?.en ?? '';
  const card = state.pronunciations?.find(c=>c.line===line && c.station===station);
  const latestCards = useRef(state.pronunciations);
  latestCards.current = state.pronunciations;
  const [player,setPlayer] = useState<{url:string;label:string}|null>(null);
  useEffect(()=>{setPlayer(null);},[line,station]);
  useEffect(()=>{if(!active)setPlayer(null);},[active]);
  useEffect(()=>()=>{if(player) URL.revokeObjectURL(player.url);},[player]);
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
    {savedStations.length > 0 && <div className="pron-saved" role="group" aria-label="已设置朗读名的车站">
      <span>已设置</span>
      {savedStations.map(name => <button key={name} type="button" aria-pressed={station === name}
        onClick={() => setOther(name)}>{name}</button>)}
    </div>}
    {station && pronunciationLanguages.map(language=><ReadingEditor key={JSON.stringify([line,station,language])} active={active}
      language={language} displayName={language === 'zh-CN' ? station : stationEn} saved={card?.readings[language]} profile={profiles[language]}
      save={value=>save(language,value)} listen={(file,label)=>setPlayer({url:URL.createObjectURL(file),label})}/>)}
    {player && <div className="pron-player"><small>{player.label}</small>
      <button type="button" className="text-button" aria-label="关闭样本播放器" onClick={() => setPlayer(null)}><X size={16}/></button>
      <audio key={player.url} src={player.url} controls autoPlay aria-label="发音样本播放器"/></div>}
    <p className="inline-note">仅采用的版本会保存。完整项目包可带走录音，JSON 保留读法。A/B 候选仅供本次比较。</p>
  </>;
}

export function StationPronunciationPanel(props: Props) {
  const [open,setOpen] = useState(false);
  return <details className="advanced-panel display-options pron-panel" onToggle={e=>setOpen(e.currentTarget.open)}>
    <summary>站名发音卡</summary>
    {open && <StationEditor key={getPreset(props.state.presetId).line} {...props}/>}
  </details>;
}
