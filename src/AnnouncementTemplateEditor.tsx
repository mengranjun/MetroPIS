import { RotateCcw } from 'lucide-react';
import type { OrdinaryAnnouncementTemplates } from './model';
import { Field } from './FormFields';

const ANNOUNCEMENT_TEMPLATE_FIELDS = [
  ['nextZh', '下一站中文模板'],
  ['nextEn', '下一站英文模板'],
  ['arrivalZh', '到站中文模板'],
  ['arrivalEn', '到站英文模板'],
] as const satisfies readonly [keyof OrdinaryAnnouncementTemplates, string][];
export function AnnouncementTemplateEditor({
  title,
  prefix,
  note,
  getValue,
  onEdit,
  onReset,
}: {
  title: string;
  prefix: '普通' | '终点' | 'AI';
  note: string;
  getValue: (key: keyof OrdinaryAnnouncementTemplates) => string;
  onEdit: (key: keyof OrdinaryAnnouncementTemplates, value: string) => void;
  onReset: () => void;
}) {
  return (
    <details className="advanced-panel display-options">
      <summary>{title}</summary>
      <p className="inline-note">{note}</p>
      <p className="inline-note">
        {
          '{terminal} 本次终点 · {terminalEn} 终点英文 · {station} 中文站名 · {stationEn} 英文站名 · {door} 左/右 · {doorEn} left/right · {transfer} 中文换乘 · {transferEn} 英文换乘 · {ring} 内/外圈 · {servicePrefix} 16 号线运行模式提示'
        }
      </p>
      <p className="inline-note">可用换乘占位符指定提示位置，省略时按线路规则自动添加。</p>
      {ANNOUNCEMENT_TEMPLATE_FIELDS.map(([key, name]) => {
        const label = prefix === 'AI' ? `AI ${name}` : prefix + name;
        return (
          <Field key={key} label={label}>
            <textarea
              aria-label={label}
              rows={3}
              maxLength={2000}
              value={getValue(key)}
              onChange={(e) => onEdit(key, e.target.value)}
            />
          </Field>
        );
      })}
      <button
        className="text-button"
        aria-label={
          prefix === 'AI'
            ? '恢复本车型 AI 默认模板'
            : prefix === '普通'
              ? '恢复本车型默认普通文案'
              : '恢复终点到站默认文案'
        }
        onClick={onReset}
      >
        <RotateCcw size={13} />
        恢复默认文案
      </button>
    </details>
  );
}
