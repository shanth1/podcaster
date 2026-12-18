import { memo, useId } from 'react';
import type { Selection } from './model';
import './art.css';

const accent = 'var(--signal-ink)',
  ink = 'var(--ink)',
  edge = 'var(--edge)',
  bg = 'var(--bg)';

function Barrel({ texture }: { texture: string }) {
  return (
    <>
      <path d="M-98-19H93v38H-98z" fill={bg} />
      <path d="M-96-14H96M-96-10H96M-96 13H96" opacity=".65" />
      <path d="M-86-27l14-10H63l21 11v52L63 37H-72l-14-10Z" fill={bg} />
      <path d="M-86-27l14-10H63l21 11v52L63 37H-72l-14-10Z" fill={texture} />
      <path d="M-73-29H72M-80-21H77M-80 20H77M-70 31H65" stroke={edge} />
      <path d="M-80-25H78M-80 27H73" strokeDasharray="1 4" strokeWidth="3" />
      {[-80, -72, -58, 54, 60, 74].map((x) => (
        <path
          key={x}
          d={`M${x} -34c10 6 10 62 0 68`}
          stroke={x === -58 || x === 60 ? accent : ink}
          strokeWidth={x === -72 ? 3 : 1.3}
        />
      ))}
      <path d="M-44-37v-6h28v6M13 38v6h31v-6M-32 31v9h-8v-9M30-31v-9h8v9" />
      <path
        d="M-50 24h97"
        stroke={accent}
        strokeDasharray="8 3 2 3"
        strokeWidth="2"
      />
    </>
  );
}

function Hub() {
  return (
    <>
      <path d="M-34-69h68v138h-68Z" fill={bg} />
      <path
        d="M-30-63h60M-30 63h60M-37-58H37M-37 58H37"
        strokeWidth="3"
        strokeDasharray="1.5 3"
      />
      <circle r="61" fill={bg} />
      <circle
        r="57"
        strokeDasharray="9 3 1 4"
        strokeWidth="3"
        stroke={accent}
        className="art-rotor"
      />
      <circle r="51" strokeWidth="6" strokeDasharray=".9 3.1" />
      <circle r="46" />
      <circle
        r="43"
        stroke={accent}
        strokeWidth="2"
        strokeDasharray="47 5 1 5"
      />
      <circle r="38" stroke={edge} strokeDasharray="1 3" />
      <g stroke={accent}>
        {[8, 18, 26, 12, 35, 46, 16, 31, 20, 12, 8].map((h, i) => (
          <path
            key={i}
            d={`M${(i - 5) * 5} ${h / 2}v-${h}`}
            strokeWidth="3"
            strokeDasharray="2 2"
            className="art-wave"
            style={{ animationDelay: -i * 0.71 + 's' }}
          />
        ))}
      </g>
    </>
  );
}

function Receiver() {
  return (
    <>
      <path d="M-32-37l18-27L3-37M-28-43H3M-12-47L-27-67" strokeWidth="2" />
      <g transform="translate(-12 -83) rotate(-33)">
        <path d="M-53 0Q0 91 53 0Z" fill={bg} />
        {[-44, -32, -17, 0, 17, 32, 44].map((x) => (
          <path key={x} d={`M${x} 0Q${x * 0.58} 39 0 45`} stroke={edge} />
        ))}
        {[11, 24, 34].map((y, i) => (
          <path
            key={y}
            d={`M${-47 + i * 10} ${y}q${47 - i * 10} -12 ${94 - i * 20} 0`}
            strokeDasharray="1 2"
          />
        ))}
        <ellipse rx="53" ry="12" stroke={accent} fill={bg} />
        <ellipse
          rx="46"
          ry="8"
          stroke={accent}
          strokeWidth="3"
          strokeDasharray="1 3"
        />
        <path d="M-45 0L0-33 45 0M0 0V-33" />
        <circle cy="-33" r="3" fill={accent} stroke={accent} />
        {[0, 1, 2].map((i) => (
          <path
            key={i}
            d={`M${-10 - i * 7} ${-41 - i * 7}q${10 + i * 7}-12 ${20 + i * 14} 0`}
            stroke={accent}
            strokeWidth="2"
            strokeDasharray="1 3"
            className="art-echo"
            style={{ animationDelay: i * 0.6 + 's' }}
          />
        ))}
      </g>
      <rect x="-45" y="-15" width="93" height="28" fill={bg} />
      <path d="M-40-7h84" strokeDasharray="1 4" strokeWidth="8" />
      <path d="M-40 5h84" stroke={edge} />
      <path
        d="M-3-14V12"
        className="art-tuner"
        stroke={accent}
        strokeWidth="3"
      />
    </>
  );
}

type Lamps = { guests?: number; recording?: boolean };
function Bridge({ guests = 0, recording = false }: Lamps) {
  return (
    <>
      <path d="M-22 36h44v26h-44Z" fill={bg} />
      <path d="M-27 42h54M-27 50h54M-27 57h54" strokeDasharray="4 2" />
      <path d="M-63-35l19-16h82l23 16M-39-51v-7h69v7M-73-30v-32M-66-36v-14M65-32v-26M61-40h12" />
      <circle
        cx="-73"
        cy="-62"
        r={recording ? 4 : 2}
        fill={recording ? 'var(--error)' : bg}
        stroke={recording ? 'var(--error)' : accent}
      />
      <path
        d="M-41-46H37"
        strokeDasharray="2 3"
        strokeWidth="4"
        stroke={accent}
      />
      <path d="M-49-16H38l10 8v24h-97Z" fill={bg} />
      {Array.from({ length: 8 }, (_, i) => (
        <g
          key={i}
          transform={`translate(${-35 + (i % 4) * 23} ${i < 4 ? -8 : 5})`}
          stroke={i < guests ? accent : edge}
          opacity={i < guests ? 1 : 0.45}
        >
          <circle r="3" cy="-2" fill={i < guests ? accent : bg} />
          <path d="M-6 5q6-7 12 0" strokeWidth="2" />
        </g>
      ))}
    </>
  );
}

function Fracture() {
  return (
    <>
      <path
        d="M-12-39L-24-19 -3-12 -18 13 -4 23 -16 39H21L32 16 15 0 31-20 18-39"
        fill={bg}
        stroke="none"
      />
      <path d="M-12-37L-24-19 -3-12 -18 13 -4 23 -16 37M21 37L32 16 15 0 31-20 18-37" />
      <path d="M-53-37v-16h25l-11-8m3 8v16M-39 37q12 32 30 14t28 10M-26 37q4 13 14 9t22 6" />
      <path
        d="M-52-7h22m-11-11v22M37-10h8m-8 9h8"
        strokeWidth="3"
        stroke={accent}
      />
      <path
        d="M-6-4l14 14m0-14L-6 10"
        stroke="var(--error)"
        strokeWidth="2.5"
      />
      <text x="0" y="-52" fill={edge} stroke="none" fontSize="13">
        + · ˚
      </text>
    </>
  );
}

function Contact() {
  return (
    <g>
      <rect x="-47" y="-35" width="94" height="70" rx="14" fill={bg} />
      <rect x="-40" y="-28" width="80" height="56" rx="9" stroke={edge} />
      <path
        d="M-32-18H32V18H-32ZM-32-18L0 5 32-18M-32 18L-9-2M32 18L9-2"
        stroke={accent}
        strokeWidth="2"
      />
      <path d="M0-35V-48M-10-35L0-48 10-35" strokeWidth="2" />
      <circle cy="-49" r="3" fill={accent} />
      <path
        d="M-11-54Q0-65 11-54M-18-59Q0-76 18-59"
        stroke={accent}
        strokeWidth="2"
      />
      <path d="M-31 31H31" strokeDasharray="1 3" />
    </g>
  );
}

const details = {
  contact: Contact,
  station: Hub,
  studio: Bridge,
  radio: Receiver,
  arcade: Fracture,
};
export const ModuleArt = memo(function ModuleArt({
  project,
  guests,
  recording,
}: Lamps & {
  project: Selection;
}) {
  const pattern = useId();
  const Detail = details[project];
  return (
    <svg
      className="module-art"
      viewBox="-100 -72 200 144"
      stroke={ink}
      strokeWidth="1.1"
      fill="none"
    >
      <defs>
        <pattern
          id={pattern}
          width="42"
          height="24"
          patternUnits="userSpaceOnUse"
        >
          <g fontSize="10" stroke="none">
            <text y="9" fill={ink}>
              + :: ··
            </text>
            <text y="21" fill={accent}>
              ·× + ::
            </text>
          </g>
        </pattern>
      </defs>
      <Barrel texture={`url(#${pattern})`} />
      <Detail guests={guests} recording={recording} />
    </svg>
  );
});
