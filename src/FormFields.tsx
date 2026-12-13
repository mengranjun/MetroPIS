import { useEffect, useState, type ReactNode } from 'react';

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return <label className="field"><span className="field-label">{label}</span>{children}{hint && <small>{hint}</small>}</label>;
}
type NumericInputProps = { min:number; max:number; step?:number; label:string; placeholder?:string } & (
  { value:number; allowEmpty?:false; onChange:(value:number)=>void } |
  { value:number|undefined; allowEmpty:true; onChange:(value:number|undefined)=>void }
);

export function NumericInput(props:NumericInputProps) {
  const {value,min,max,step,label,placeholder} = props;
  const [draft,setDraft] = useState(value?.toString() ?? '');
  useEffect(() => setDraft(value?.toString() ?? ''), [value]);
  function commit() {
    const n = draft.trim() === '' ? undefined : Number(draft);
    if (n === undefined || !Number.isFinite(n)) {
      setDraft(value?.toString() ?? '');
      return;
    }
    const bounded = Math.max(min, Math.min(max, n));
    const next = step ? min + Math.round((bounded - min) / step) * step : bounded;
    setDraft(String(next));
    if (next !== value) props.onChange(next);
  }
  return <input type="number" inputMode={step === 1 ? 'numeric' : 'decimal'} aria-label={label} min={min} max={max}
    step={step ?? 'any'} value={draft} placeholder={placeholder} onChange={e => {
      const input = e.currentTarget;
      setDraft(input.value);
      if (props.allowEmpty && input.value === '' && !input.validity.badInput) props.onChange(undefined);
      if (input.value !== '' && Number.isFinite(input.valueAsNumber) && input.validity.valid)
        props.onChange(input.valueAsNumber);
    }} onBlur={commit} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }}/>;
}


export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: () => void; label: string }) {
  return <button type="button" className={`toggle ${checked ? 'on' : ''}`} role="switch" aria-checked={checked} aria-label={label} onClick={onChange}><span /></button>;
}
