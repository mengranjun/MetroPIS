import { AudioLines, ChevronDown, Clapperboard, ListTree, TrainFront } from 'lucide-react';

const groups = [
  {
    tab: 'scene',
    name: '线路车型',
    Icon: TrainFront,
    sections: [
      ['route', '选择列车'],
      ['station', '报站内容'],
      ['transfer', '换乘与相邻站'],
      ['terminal', '终点站设置'],
      ['copy', '报站文案'],
    ],
  },
  {
    tab: 'animation',
    name: '动画',
    Icon: Clapperboard,
    sections: [
      ['style', 'PIS 屏幕样式'],
      ['timing', '动画与时间'],
      ['led', 'LED 文字与滚动'],
      ['arrows', '开门箭头'],
      ['pillar', '背靠背显示屏'],
      ['video', '电视节目视频'],
    ],
  },
  {
    tab: 'sound',
    name: '声音',
    Icon: AudioLines,
    sections: [
      ['sound', '播报与音源'],
      ['voice', '音色、发音与音源库'],
    ],
  },
] as const;

export type SettingsTab = (typeof groups)[number]['tab'];
export function SettingsNavigation({ tab, onSelect }: { tab: SettingsTab; onSelect: (value: SettingsTab) => void }) {
  function jumpToSection(id: string) {
    const target = groups.find((group) => group.sections.some((item) => item[0] === id));
    if (!target) return;
    onSelect(target.tab);
    requestAnimationFrame(() => {
      const section = document.getElementById('setting-' + id);
      section?.focus({ preventScroll: true });
      section?.scrollIntoView({ block: 'start' });
    });
  }
  return (
    <div className="settings-navigation">
      <div className="sidebar-heading">
        <h2 id="settings-heading">场景设置</h2>
        <label className="section-jump">
          <ListTree size={15} />
          快速定位
          <ChevronDown size={14} />
          <select value="" aria-label="快速定位设置" onChange={(event) => jumpToSection(event.target.value)}>
            <option value="" disabled>
              跳到指定设置
            </option>
            {groups.map(({ tab, name, sections }) => (
              <optgroup label={name} key={tab}>
                {sections.map(([id, title]) => (
                  <option value={id} key={id}>
                    {title}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>
      </div>
      <div
        className="tabs"
        role="tablist"
        aria-label="设置分类"
        onKeyDown={(event) => {
          const i = groups.findIndex((group) => group.tab === tab),
            n = groups.length;
          const next = { ArrowLeft: (i + n - 1) % n, ArrowRight: (i + 1) % n, Home: 0, End: n - 1 }[event.key];
          if (next === undefined) return;
          event.preventDefault();
          onSelect(groups[next].tab);
          event.currentTarget.querySelectorAll('button')[next].focus({ preventScroll: true });
        }}
      >
        {groups.map(({ tab: id, name, Icon }) => (
          <button
            key={id}
            id={'settings-tab-' + id}
            role="tab"
            aria-selected={tab === id}
            aria-controls="settings-tab-panel"
            tabIndex={tab === id ? 0 : -1}
            onClick={() => onSelect(id)}
          >
            <Icon size={16} aria-hidden="true" />
            {name}
          </button>
        ))}
      </div>
    </div>
  );
}
