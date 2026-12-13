/** Choose a readable foreground for each route swatch. */
export function lineText(color: string) {
  const [r, g, b] = (color.match(/[\da-f]{2}/gi) ?? []).map((pair) => {
    const c = parseInt(pair, 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179 ? '#080914' : '#fff';
}

/** Stylised badges for the model picker. These are not equipment references. */
export function TrainIcon({ color, variant }: { color: string; variant: number }) {
  const round = variant % 2 === 1;
  return (
    <svg className="train-icon" viewBox="0 0 42 46" fill="none" aria-hidden="true">
      <ellipse cx="21" cy="42" rx="18" ry="2" fill="#171b42" opacity=".1" />
      <rect x="11" y="2" width="20" height="6" rx="2" fill="#757b93" />
      <rect x="8" y="32" width="26" height="10" rx="3" fill="#3f475e" />
      <rect x="4" y="4" width="34" height="34" rx={round ? 9 : 5} fill="#fafaff" stroke="#a1a8c3" strokeWidth="1.5" />
      <rect x="5" y="6" width="32" height={variant % 3 === 0 ? 17 : 20} rx={round ? 7 : 4} fill="#232944" />
      <path d="M8 14q0-2 2-2h22q2 0 2 2v7H8z" fill="#636e93" />
      <path d="m9 20 6-8h4l-6 8zm15 0 6-8h3l-6 8Z" fill="#939fbf" />
      {variant % 3 !== 1 && <path d="M21 12v10" stroke="#222a46" strokeWidth="2" />}
      <path d="M16 9h10" stroke="#ffbf81" strokeWidth="1.5" />
      <path d={round ? 'M4 23Q21 31 38 23v5q-17 7-34 0z' : 'M4 24h34v5H4z'} fill={color} />
      <g fill="#363c59">
        <rect x="8" y="31" width="6" height="3" rx="1.5" />
        <rect x="28" y="31" width="6" height="3" rx="1.5" />
        <rect x="17" y="36" width="8" height="4" rx="1" />
      </g>
      <path d="M9 32h3m18 0h3" stroke="#ffeb9d" />
    </svg>
  );
}
