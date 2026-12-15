import type { Module } from './projects';

const paint = 'var(--accent)';
const dark = 'var(--night)';
const hull = 'var(--paper)';
const shade = '#99a4b5';

function Capsule() {
  return (
    <>
      <path d="M-94-23h188v46H-94z" fill={shade} />
      <path d="M-93-17H93V5H-93Z" />
      <path d="M-82-28h164v56H-82z" fill={paint} />
      <path d="M-72-32l12-12H60l12 12v64L60 44H-60l-12-12Z" />
      <path d="M-72 12H72v20L60 44H-60l-12-12Z" fill={shade} />
      <path d="M-70 29H70M-58-43v86M58-43v86M-70-29H70" fill="none" />
      <path
        d="M-50 36h27M23 36H50M-50-36h16M34-36h16"
        strokeWidth="5"
        strokeDasharray="2 3"
      />
      <path d="M-65-17v19M65-17v19" strokeWidth="4" stroke={dark} />
    </>
  );
}

function Bars() {
  return [9, 20, 14, 32, 22, 38, 19, 29, 14, 22, 10].map((h, i) => (
    <path
      key={i}
      d={`M${(i - 5) * 6} ${h / 2}v-${h}`}
      stroke={paint}
      strokeWidth="3.5"
      strokeLinecap="round"
      className="level"
      style={{ animationDelay: -i * 0.73 + 's' }}
    />
  ));
}

function Broadcast() {
  return (
    <>
      <path d="M-37-64H37V63H-37Z" fill={shade} />
      <path d="M-32-66H32v132H-32Z" />
      <Capsule />
      <circle r="57" fill={shade} />
      <circle r="53" />
      <circle
        r="49"
        fill="none"
        strokeDasharray="1.5 6.2"
        strokeWidth="4"
        className="turn"
      />
      <circle r="44" fill={paint} />
      <circle r="37" fill={dark} />
      <Bars />
      <path d="M-19 58h38M-19-58h38" strokeDasharray="6 3" strokeWidth="4" />
    </>
  );
}

function Receiver() {
  return (
    <>
      <Capsule />
      <path d="M-29-43l14-20h21l18 20" fill={shade} />
      <g transform="translate(-10 -79) rotate(-35)">
        <path d="M-47 0Q0 77 47 0Z" />
        <path d="M-32 0Q0 77 32 0M-16 0Q0 77 16 0" fill="none" />
        <ellipse rx="47" ry="10" fill={paint} />
        <path d="M-37 0L0-28 37 0M0 0V-28" fill="none" stroke="var(--ink)" />
        <circle cy="-28" r="5" fill={paint} />
        <path
          d="M-13-40q13-12 26 0M-24-50q24-21 48 0"
          stroke="var(--ink)"
          strokeWidth="3"
          strokeDasharray="2 5"
          fill="none"
          className="breathe"
        />
      </g>
      <rect x="-46" y="-19" width="92" height="38" rx="17" fill={dark} />
      <path
        d="M-32-8h64"
        strokeWidth="7"
        strokeDasharray="2 4"
        stroke={paint}
      />
      <path d="M-34 7h68" stroke={hull} />
      <path d="M9-4v18" className="tuner" strokeWidth="4" stroke={paint} />
    </>
  );
}

function Bridge() {
  return (
    <>
      <path d="M-29 30H29V60H-29z" fill={shade} />
      <path d="M-70-24v-34m138 43v-34" stroke="var(--ink)" strokeWidth="4" />
      <path d="M-51-28l16-30h70l16 30" fill={shade} />
      <path d="M-28-58v-7h56v7" />
      <Capsule />
      <path d="M-54-16l18-14h72l18 14v25l-11 12h-86l-11-12z" fill={dark} />
      <path d="M-48-13l13-10h70l13 10V7l-7 7h-82l-7-7z" fill={paint} />
      <path
        d="M-34 11l-4-32M34 11l4-32M-15 17l-2-41M15 17l2-41"
        strokeWidth="5"
      />
      <path d="M-9-5L2-16M-6 3L8-11" stroke={hull} strokeWidth="3" />
      <circle cx="-70" cy="-58" r="4" fill={paint} className="breathe" />
      <path d="M-21 36h42" strokeWidth="5" strokeDasharray="6 5" />
    </>
  );
}

function Lounge() {
  return (
    <>
      <Capsule />
      <path d="M-52-43v-10h27v10" />
      <path
        d="M-35-53v-16l-23-8"
        fill="none"
        stroke="var(--ink)"
        strokeWidth="4"
      />
      <rect x="-47" y="-21" width="94" height="43" rx="16" fill={dark} />
      <path d="M-37 0h22M-26-11v22" stroke={paint} strokeWidth="6" />
      <g fill={paint}>
        <circle cx="18" cy="5" r="5" />
        <circle cx="32" cy="-5" r="5" />
      </g>
      <path
        d="M9-45L-6-28 8-20 -7-3M-4 22l13 6-7 5 10 12"
        fill="none"
        strokeWidth="4"
      />
      <path
        d="M-26 44q6 20 24 11t23 9M-14 44q15 18 42 5l7 6"
        fill="none"
        stroke="var(--ink)"
      />
      <path d="M8-53l-5-8 9-5 5 8M23-79l5 4-5 4-4-4" fill={shade} />
    </>
  );
}

const drawings = {
  station: Broadcast,
  radio: Receiver,
  studio: Bridge,
  arcade: Lounge,
};

export function Ship({ project }: { project: Module }) {
  const Drawing = drawings[project];
  return (
    <svg
      viewBox="-100 -72 200 144"
      stroke={dark}
      fill={hull}
      strokeWidth="2.5"
      strokeLinejoin="round"
    >
      <Drawing />
    </svg>
  );
}
