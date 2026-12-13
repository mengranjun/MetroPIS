import { useEffect, useId, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { Mic, Pencil, Plus, Trash2, Upload } from 'lucide-react';
import type { VoiceEngineStatus } from './voice-clone';
import {
  deleteVoiceProfile, getActiveVoiceProfiles, loadVoiceProfiles, prepareVoiceReference, saveVoiceProfile,
  selectVoiceProfile, subscribeToVoiceProfiles, MAX_VOICE_REFERENCE_MB, MAX_VOICE_REFERENCE_SECONDS,
  MAX_VOICE_REFERENCE_TEXT, MIN_VOICE_REFERENCE_SECONDS,
  type VoiceLanguage, type VoiceProfile, type VoiceProfileLibrary, type VoiceProfiles,
} from './voice-profiles';
import './voice-clone.css';

type Draft = Pick<VoiceProfile, 'name' | 'note' | 'transcript'> & { id?: string; file: File | null };

function AudioReference({ file, label }: { file: File; label: string }) {
  const [source, setSource] = useState<{ file: File; url: string }>();
  const player = useRef<HTMLAudioElement>(null);

  useEffect(() => {
    const audio = player.current;
    const url = URL.createObjectURL(file);
    setSource({ file, url });
    return () => {
      audio?.pause();
      URL.revokeObjectURL(url);
    };
  }, [file]);

  return <audio ref={player} controls preload="metadata" aria-label={label} src={source?.file === file ? source.url : undefined}/>;
}

function VoiceLanguageProfiles({ language, library, active }: {
  language: VoiceLanguage;
  library: VoiceProfileLibrary | null;
  active: boolean;
}) {
  const id = useId();
  const label = language === 'zh-CN' ? '中文' : '英语';
  const [draft, setDraft] = useState<Draft | null>(null);
  const [parked, setParked] = useState(false);
  const container = useRef<HTMLFieldSetElement>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [decoding, setDecoding] = useState(false);
  const [pending, setPending] = useState(false);
  const [fileError, setFileError] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const fileChange = useRef(0);
  const nameInput = useRef<HTMLInputElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const selector = useRef<HTMLSelectElement>(null);
  const profiles = library?.profiles.filter(profile => profile.language === language) ?? [];
  const selected = profiles.find(profile => profile.id === library?.selectedIds[language]);
  const showEditor = draft !== null && !parked;
  const transcriptLength = draft ? [...draft.transcript.trim()].length : 0;
  const tooLong = transcriptLength > MAX_VOICE_REFERENCE_TEXT;
  useEffect(() => {
    if (!active) {
      container.current?.querySelectorAll('audio').forEach(audio => audio.pause());
      setParked(true);
    }
  }, [active]);

  useEffect(() => {
    if (showEditor) nameInput.current?.focus();
  }, [showEditor]);

  function edit(profile?: VoiceProfile) {
    setParked(false);
    setNotice('');
    setError('');
    setFileError('');
    setConfirmDelete(false);
    setDraft(profile ?? { name: '', note: '', transcript: '', file: null });
  }

  function closeEditor() {
    fileChange.current++;
    setDecoding(false);
    setFileError('');
    setError('');
    setDraft(null);
    setParked(false);
    requestAnimationFrame(() => {
      if (selector.current && !selector.current.disabled) selector.current.focus();
      else addButton.current?.focus();
    });
  }

  function updateDraft(field: 'name' | 'transcript' | 'note', value: string) {
    setDraft(current => current && { ...current, [field]: value });
  }

  async function chooseFile(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;

    const version = ++fileChange.current;
    setDecoding(true);
    setFileError('');
    setError('');
    try {
      const normalized = await prepareVoiceReference(file);
      if (version === fileChange.current) {
        setDraft(current => current && { ...current, file: normalized });
      }
    } catch (issue) {
      if (version === fileChange.current) setFileError(issue instanceof Error ? issue.message : '无法处理参考录音。');
    } finally {
      if (version === fileChange.current) setDecoding(false);
    }
  }

  async function commit(change: () => Promise<VoiceProfileLibrary>) {
    setPending(true);
    setError('');
    setNotice('');
    try {
      await change();
      return true;
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : '保存音色资料失败，请重试。');
      return false;
    } finally {
      setPending(false);
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft || decoding || pending || fileError) return;
    const name = draft.name.trim();
    const transcript = draft.transcript.trim();
    if (!name) { setError('请输入音色名称。'); return; }
    if (!transcript) { setError('请输入参考录音里实际说出的内容。'); return; }
    if ([...transcript].length > MAX_VOICE_REFERENCE_TEXT) {
      setError(`参考原文最多可填写 ${MAX_VOICE_REFERENCE_TEXT} 个字符。`);
      return;
    }
    if (!draft.file) { setFileError('请选择参考录音。'); return; }

    const profile: VoiceProfile = {
      id: draft.id ?? crypto.randomUUID(), language, name, transcript, note: draft.note.trim(),
      file: draft.file, updatedAt: Date.now(),
    };
    if (await commit(() => saveVoiceProfile(profile, !!draft.id))) {
      closeEditor();
      setNotice(draft.id ? '音色资料已更新。' : '音色已保存，可从列表中选择使用。');
    }
  }

  async function remove(profile: VoiceProfile) {
    if (await commit(() => deleteVoiceProfile(profile))) {
      setConfirmDelete(false);
      setNotice('音色已删除。');
      requestAnimationFrame(() => {
        if (selector.current && !selector.current.disabled) selector.current.focus();
        else addButton.current?.focus();
      });
    }
  }

  return <fieldset ref={container} className="voice-clone-language" disabled={!library}>
    <legend id={`${id}-language`}>{label}音色</legend>
    <select ref={selector} aria-labelledby={`${id}-language`} value={selected?.id ?? ''}
      disabled={!profiles.length || !!draft || pending}
      onChange={event => {
        const selectedId = event.currentTarget.value;
        setConfirmDelete(false);
        void commit(() => selectVoiceProfile(language, selectedId));
      }}>
      <option value="">{profiles.length ? '未选择音色' : '暂无已保存音色'}</option>
      {profiles.map(profile => <option key={profile.id} value={profile.id}>{profile.name}</option>)}
    </select>

    {!draft && selected && <div className="voice-clone-reference">
      <details className="voice-transcript"><summary>查看参考原文</summary><p>{selected.transcript}</p></details>
      {selected.note && <p className="voice-clone-note">{selected.note}</p>}
      <AudioReference file={selected.file} label={`试听${label}参考录音`}/>
      <div className="voice-clone-actions">
        <button className="text-button" type="button" disabled={pending} onClick={() => edit(selected)}><Pencil size={13} aria-hidden="true"/>编辑音色</button>
        <button className="text-button voice-clone-delete" type="button" disabled={pending} aria-expanded={confirmDelete} aria-controls={confirmDelete ? `${id}-confirm` : undefined}
          onClick={() => { setNotice(''); setError(''); setConfirmDelete(!confirmDelete); }}><Trash2 size={13} aria-hidden="true"/>删除音色</button>
      </div>
      {confirmDelete && <div id={`${id}-confirm`} className="voice-clone-confirm" role="group" aria-label="确认删除音色">
        <p>删除「{selected.name}」及其本地录音？</p>
        <div className="voice-clone-actions">
          <button className="button secondary voice-clone-delete" type="button" disabled={pending} onClick={() => void remove(selected)}>确认删除</button>
          <button className="text-button" type="button" disabled={pending} onClick={() => setConfirmDelete(false)}>取消</button>
        </div>
      </div>}
    </div>}

    {!draft && <button ref={addButton} className="text-button voice-clone-add" type="button" disabled={pending}
      onClick={() => edit()}><Plus size={15} aria-hidden="true"/>添加{label}音色</button>}

    {draft && parked && <div className="voice-clone-confirm">
      <p>未保存的{label}音色 · {draft.name || '尚未命名'}</p>
      <p className="voice-clone-hint">录音和文字已暂存在本页，刷新后会清除。</p>
      <div className="voice-clone-actions">
        <button type="button" className="button secondary" onClick={() => setParked(false)}>继续填写</button>
        <button type="button" className="text-button voice-clone-delete" disabled={pending} onClick={closeEditor}>放弃草稿</button>
      </div>
    </div>}
    {draft && !parked && <form className="voice-clone-editor" aria-busy={pending} onSubmit={event => void save(event)}>
      <label className="voice-clone-field"><span>音色名称</span>
        <input ref={nameInput} required maxLength={80} value={draft.name} disabled={pending}
          onChange={event => updateDraft('name', event.currentTarget.value)}/>
      </label>
      <label className="voice-clone-field"><span>参考录音</span>
        <span className="voice-clone-picker">
          <span className="button secondary" aria-hidden="true"><Upload size={14}/>{draft.file ? '更换录音' : '选择录音'}</span>
          <input type="file" accept="audio/*,.wav,.mp3,.m4a,.aac,.ogg,.opus,.flac,.webm"
            aria-describedby={`${id}-file-help${fileError ? ` ${id}-file-error` : ''}`} aria-invalid={!!fileError} disabled={pending}
            onChange={event => void chooseFile(event)}/>
        </span>
      </label>
      <p id={`${id}-file-help`} className="voice-clone-hint">{MIN_VOICE_REFERENCE_SECONDS}–{MAX_VOICE_REFERENCE_SECONDS} 秒单人清晰录音，最大 {MAX_VOICE_REFERENCE_MB} MB。</p>
      {fileError && <p id={`${id}-file-error`} className="voice-clone-error" role="alert">{fileError}</p>}
      {decoding && <p className="voice-clone-hint" role="status">正在处理参考录音…</p>}
      {draft.file && !decoding && <div className="voice-clone-reference">
        <p className="voice-clone-hint">{draft.file.name}</p>
        <AudioReference file={draft.file} label={`试听${label}参考录音`}/>
      </div>}
      <label className="voice-clone-field"><span>参考原文</span>
        <textarea rows={3} required value={draft.transcript} disabled={pending} aria-invalid={tooLong} aria-describedby={`${id}-transcript-help`}
          onChange={event => updateDraft('transcript', event.currentTarget.value)}/>
      </label>
      <p id={`${id}-transcript-help`} className="voice-clone-hint voice-transcript-help">
        <span>逐字填写录音里的{label}内容。</span>
        <span className={tooLong ? 'voice-clone-error' : undefined}>
          {tooLong ? `超出 ${transcriptLength - MAX_VOICE_REFERENCE_TEXT} 字` : `${transcriptLength} / ${MAX_VOICE_REFERENCE_TEXT}`}
        </span>
      </p>
      <label className="voice-clone-field"><span>备注（可选）</span>
        <textarea rows={2} maxLength={1000} value={draft.note} disabled={pending}
          onChange={event => updateDraft('note', event.currentTarget.value)}/>
      </label>
      <div className="voice-clone-actions">
        <button type="submit" className="button primary" disabled={decoding || pending || !!fileError}>{pending ? '正在保存…' : '保存音色'}</button>
        <button type="button" className="text-button" onClick={closeEditor} disabled={pending}>取消</button>
      </div>
    </form>}
    {error && <p className="voice-clone-error" role="alert">{error}</p>}
    {notice && <p className="voice-clone-hint" role="status">{notice}</p>}
  </fieldset>;
}

export function VoiceClonePanel({ onProfilesChange, status, active = true }: {
  onProfilesChange: (profiles: VoiceProfiles) => void;
  status: VoiceEngineStatus;
  active?: boolean;
}) {
  const heading = useId();
  const [library, setLibrary] = useState<VoiceProfileLibrary | null>(null);
  const [error, setError] = useState('');
  const [loadAttempt, setLoadAttempt] = useState(0);
  const notify = useRef(onProfilesChange);

  useEffect(() => { notify.current = onProfilesChange; }, [onProfilesChange]);
  useEffect(() => {
    setError('');
    let disposed = false;
    let receivedUpdate = false;
    const unsubscribe = subscribeToVoiceProfiles(next => {
      receivedUpdate = true;
      setLibrary(next);
      setError('');
      notify.current(getActiveVoiceProfiles(next));
    });
    loadVoiceProfiles().then(initial => {
      if (disposed || receivedUpdate) return;
      setLibrary(initial);
      notify.current(getActiveVoiceProfiles(initial));
    }).catch(issue => {
      if (!disposed && !receivedUpdate) setError(issue instanceof Error ? issue.message : '无法读取本地音色资料。');
    });
    return () => { disposed = true; unsubscribe(); };
  }, [loadAttempt]);

  return <section className="voice-clone-panel" aria-labelledby={heading}>
    <div className="section-title voice-clone-heading"><Mic size={17} aria-hidden="true"/><h3 id={heading}>自定义音色资料</h3></div>
    <p className="voice-clone-hint">请使用本人或已获授权的录音。资料保存在此浏览器，合成时会将对应的录音和原文交给本地服务。</p>
    {(!status.configured || status.status === 'error') && <p className="voice-clone-service">{status.message || '合成需连接本地音色服务。'}</p>}
    {error ? <div className="voice-clone-error" role="alert">{error}
      <button type="button" className="text-button" onClick={() => setLoadAttempt(value => value + 1)}>重新读取音色</button>
    </div> : <>
      {!library && <p className="voice-clone-hint" role="status">正在读取本地音色资料…</p>}
      <VoiceLanguageProfiles language="zh-CN" library={library} active={active}/>
      <VoiceLanguageProfiles language="en-US" library={library} active={active}/>
    </>}
  </section>;
}
