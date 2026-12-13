import { memo } from 'react';
import { ArrowRight } from 'lucide-react';
import type { MetroLine, TrainPreset } from './model';

/** In the illustration only the livery changes with the route. */
const Skyline = memo(function Skyline(){
  return <svg className="city" aria-hidden="true" viewBox="0 0 820 210" fill="none">
    <defs>
      <linearGradient id="tower" x2="0" y2="1">
        <stop stopColor="#9294da"/><stop offset="1" stopColor="#c4b3e5"/>
      </linearGradient>
      <linearGradient id="pearl" x2=".8" y2=".6">
        <stop stopColor="#ffe7cf"/><stop offset=".42" stopColor="#f49fba"/><stop offset="1" stopColor="#9983cd"/>
      </linearGradient>
      <linearGradient id="coach" x2="0" y2="1">
        <stop stopColor="#edf1ff"/><stop offset=".25" stopColor="#a5b0d2"/><stop offset=".85" stopColor="#e1dcf5"/><stop offset="1" stopColor="#8183b5"/>
      </linearGradient>
      <linearGradient id="windshield" x2=".85" y2="1">
        <stop stopColor="#161939"/><stop offset=".55" stopColor="#383d6b"/><stop offset="1" stopColor="#161938"/>
      </linearGradient>
      <linearGradient id="cab" x2=".2" y2="1">
        <stop stopColor="#fff"/><stop offset=".68" stopColor="#fffbfe"/><stop offset="1" stopColor="#b7bddb"/>
      </linearGradient>
      <linearGradient id="bridge" x2="0" y2="1">
        <stop stopColor="#9997cc"/><stop offset="1" stopColor="#67659f"/>
      </linearGradient>
      <pattern id="facade" width="7" height="6" patternUnits="userSpaceOnUse"><path d="M0 2h4" stroke="#eadffa" strokeWidth="2"/></pattern>
      <pattern id="sleepers" width="23" height="40" patternUnits="userSpaceOnUse"><path d="M14 0 0 40" stroke="#a59ccf" strokeWidth="5"/></pattern>
      <g id="far-towers">
        <path d="M0 180v-50h11v-15h7v-5h9v25h5V90h17v10h9v31h15v-10h9v-9h13v7h10v-19h20v34h10V80h11v-5h4v5h6v45h6v-12h26v-14h10v86H0Z"/>
        <path d="M35 95h11v65H35zm73 10h15v53h-15zm31-20h12v70h-12z" fill="url(#facade)" opacity=".55"/>
      </g>
      <g id="window-set" stroke="#6d72a3" strokeWidth="1.2">
        <path d="M0 0h38v100H0z" fill="#b7bedc"/><path d="M19 1v98"/>
        <g fill="url(#windshield)">
          <rect x="3" y="8" width="13" height="42" rx="4"/><rect x="22" y="8" width="13" height="42" rx="4"/>
          <rect x="44" y="9" width="54" height="39" rx="4"/>
        </g>
        <path d="M4 34 14 16v16L4 47zm20 0 10-18v16L24 47zm21 0L60 10h13L49 47h-4zm21 13L90 10h6v10L80 47z" fill="#777db1" opacity=".48" stroke="none"/>
        <path d="M45 19h52M4 18h11m8 0h11" stroke="#20244d"/>
        <path d="M0 104h103m-103 3h103" opacity=".7"/>
      </g>
    </defs>
    {/* Afternoon sky and the two banks of the river */}
    <circle cx="325" cy="102" r="62" fill="#ffedd3" opacity=".4"/>
    <circle cx="325" cy="102" r="49" fill="#fff3db"/>
    <g fill="#fff" opacity=".68">
      <path d="M52 87h183q-5-9-24-7-3-15-22-12-17-30-51-3-24-2-31 14-32-1-55 8ZM447 58h145q-24-9-53-7-16-25-45-6-15 0-21 10zM629 32h204V0h-50q-21 0-29 13-40-10-60 12z"/>
      <path d="m53 47 146-8-31 6zm70 58 110-6-37 6zm381-82 180-12-70 10zm63 54 227-20-36 8z"/>
    </g>
    <g stroke="#7874ba" strokeLinecap="round" strokeWidth="1.6"><path d="M180 46q6-1 10 4 3-6 9-6m5-9q4-1 7 3 3-5 8-5m-71 26q4 0 7 3 3-4 8-4"/></g>
    <g fill="#c5bce9"><use href="#far-towers" x="30" y="35"/><use href="#far-towers" x="202" y="16"/><use href="#far-towers" x="343" y="9"/><use href="#far-towers" x="490"/><use href="#far-towers" x="683" y="-11"/></g>
    <g fill="url(#tower)">
      <path d="M229 177 255 124V70h9v54l26 53h-7l-24-46-22 46z"/>
      <path d="M255 175V66h9v109h-3V77h-3v98zm1-114 2-37h3l2 37z"/>
      <path d="M259.5 9v55" stroke="#8277bc" strokeWidth="1.7"/>
      <path d="M316 157V85h5V74h4V61h4V43h2v18h4v13h4v11h5v73zm36-6 5-97 29-7-2 104zm9-91 7 13 11-17z" fillRule="evenodd"/>
      <path d="M384 165q27-90 21-134l23-7q13 33-2 138z"/>
      <path d="M405 32q22 47-9 122M423 27q10 65-11 114" stroke="#e9daff" strokeWidth="4" opacity=".6"/>
      <path d="M316 88h28v50h-28zm39-10h24v56h-24z" fill="url(#facade)" opacity=".7"/>
    </g>
    {[ [41,4],[68,10],[97,5],[110,5],[124,15] ].map(([cy,r])=><circle key={cy} cx="259.5" cy={cy} r={r} fill="url(#pearl)"/>)}
    <path d="M250 67h19m-24 56h29m-27 4h25" stroke="#9867ac" strokeWidth="1.8"/>
    <g fill="#9895d4"><use href="#far-towers" x="72" y="61"/><use href="#far-towers" x="267" y="46"/><use href="#far-towers" x="596" y="7"/></g>
    <path d="M0 171h820v39H0z" fill="#bfbaef"/><path d="M44 178h168m-49 7h124m-182 9h116m45-16h40" stroke="#ffeced" strokeWidth="3"/>
    {/* Elevated track */}
    <path d="M112 210 820 138v72Z" fill="url(#bridge)"/>
    <path d="M243 210 820 144v14l-436 52z" fill="url(#sleepers)"/>
    <path d="M119 210 820 138m-401 72 401-54" stroke="#565681" strokeWidth="5"/>
    <path d="M125 207 820 136m-401 71 401-54" stroke="#e8e2fe" strokeWidth="3"/>
    <path d="m470 210 350-49v11l-260 38zm153 0 197-30v5l-144 25z" fill="#b7b0e3"/>
    <path d="M723 210v-15l36-5v20" fill="#585482"/>
    {/* AC units, pantograph and undercarriage */}
    <path d="m505 65 13-9 46 8 5 7 59 8 7-6 22 3 4 7 47 6 6-4 26 5 2 6" fill="#8585b4"/>
    <path d="m585 75 18-12-26-13m-12-2 27 3m110 40 11-8-12-8m-8-1 16 2" stroke="#4c4d79" strokeWidth="2.8"/>
    <path d="m457 150 363-24v18l-328 41z" fill="#303154"/>
    {[555,599,645,687,722,770,803].map((x,i)=><g key={x} transform={`translate(${x} ${175-i*5.3}) scale(${1-i*.1})`}>
      <rect x="-23" y="-11" width="41" height="13" rx="2" fill="#514f78"/>
      <circle r="9" fill="#242442"/><circle r="4" fill="#5b5c87"/>
    </g>)}
    {/* Perspective body */}
    <path d="M509 58Q772 85 820 104v38l-312 36z" fill="url(#coach)"/>
    <path d="M519 62 820 104v4L520 73z" fill="#faf8ff"/>
    <path d="M527 75 820 109" stroke="var(--livery)" strokeWidth="2.2"/>
    <use href="#window-set" transform="matrix(.70 .076 0 .79 538 78)"/>
    <use href="#window-set" transform="matrix(.56 .061 0 .66 611 86)"/>
    <use href="#window-set" transform="matrix(.42 .046 0 .55 675 94)"/>
    <use href="#window-set" transform="matrix(.35 .038 0 .46 720 99)"/>
    <use href="#window-set" transform="matrix(.28 .031 0 .41 763 104)"/>
    <use href="#window-set" transform="matrix(.23 .025 0 .35 793 107)"/>
    <path d="m520 128 300-2v5l-300 15zm0 22 300-18v1l-300 20Z" fill="var(--livery)"/>
    <path d="m669 78 1 80 6-.6V79zm87 14v56l6-.6V93z" fill="#3d4066"/>
    <path d="M523 162 820 138" stroke="#8887b5" strokeWidth="2"/>
    {/* Driver cab */}
    <path d="M434 153q-1 26 9 31l58 5q18 0 28-19l1-29z" fill="#424369"/>
    <path d="M444 179q-14-2-13-33l5-55q2-28 29-31l42-3q26-1 29 24l1 76q-1 19-18 25z" fill="url(#cab)" stroke="#9296c0" strokeWidth="1.5"/>
    <path d="M431 127q45 13 106 2v17q-57 12-106-2z" fill="var(--livery)"/>
    <path d="M437 133q-5-6 2-44 2-21 24-23l41-3q23-1 24 22l1 41q0 9-9 11-52 6-83-4" fill="#191e40"/>
    <path d="m442 118 3-25q2-12 12-13l51-2q12 0 12 11l2 32q-37 8-80-3" fill="url(#windshield)"/>
    <path d="m444 98 17-18h20l-35 39-4-1zm26 25 39-45q6 0 9 5l-35 41z" fill="#8e97c8" opacity=".38"/>
    <path d="M489 81v43m-39-12 24 9m40-9-16 9" stroke="#161633" strokeWidth="2"/>
    <rect x="464" y="69" width="38" height="7" rx="1" fill="#0e1029"/>
    <path d="M469 73h28" stroke="#ffc185" strokeWidth="2" strokeDasharray="3 2 1 2"/>
    <path d="m437 147 19 5 6 12-16-4zm89 1-20 5-5 11 16-3z" fill="#4c5076"/>
    <path d="m443 152 11 3 2 4-10-2zm77 1-12 3-2 4 11-3z" fill="#fff6be"/>
    <rect x="469" y="165" width="24" height="10" rx="2" fill="#343653"/><rect x="474" y="169" width="14" height="7" rx="1" fill="#1b1d3a"/>
    <path d="M445 182 512 185M532 87v39" stroke="#d7d6ef" strokeWidth="2"/>
  </svg>;
});

export const MetroBanner = memo(function MetroBanner({line, preset, direction}:{
  line: MetroLine; preset: TrainPreset; direction: string;
}) {
  return <div className="journey" style={{'--livery':line.color} as React.CSSProperties}>
    <Skyline/>
    <div className="journey-copy">
      <h1>让下一站，动起来<span>。</span></h1>
      <div className="journey-route">
        <span className="route-badge"><i/>{line.name}</span>
        <strong>{preset.id}</strong>
        <ArrowRight size={16} aria-hidden="true"/>
        <span title={direction}>{direction || '未设方向'}{direction && line.id !== '4' ? '方向' : ''}</span>
      </div>
    </div>
  </div>;
});
