export type Project = 'station' | 'radio' | 'studio' | 'podcasts' | 'arcade';

const paint = 'var(--accent)';
const dark = 'var(--night)';
const hull = 'var(--panel)';

function Hub() {
  return (
    <>
      <path d="M10 40H140V60H10Z" />
      {[-1, 1].map((side) => (
        <g key={side} transform={`translate(75 50) scale(${side} 1)`}>
          <path fill={paint} d="M30-28h39v23H30zM30 5h39v23H30z" />
          <path
            stroke={dark}
            strokeWidth="1"
            d="M40-28V-5M50-28V-5M60-28V-5M30-16H69M40 5V28M50 5V28M60 5V28M30 16H69"
          />
          <path d="M15-8h14v16H15zM22-8V8" />
        </g>
      ))}
      <path d="M75 5V94M66 21H84V79H66Z M56 33H94V67H56Z" />
      <circle cx="75" cy="50" r="23" />
      <circle
        cx="75"
        cy="50"
        r="17"
        strokeDasharray="1 4"
        strokeWidth="4"
        className="turn"
      />
      <circle cx="75" cy="50" r="11" fill={paint} />
      <path d="M69 50h12m-6-6v12" stroke={dark} />
      <circle fill={paint} cx="75" cy="6" r="3" />
    </>
  );
}

function Radio() {
  return (
    <>
      <path d="m41 71 8-20h20l12 20M29 70h58v11H29zM48 81v7h20v-7M38 75h14m14 0h15" />
      <g transform="rotate(-32 64 42)">
        <path d="M29 36Q64 103 99 36Z" />
        <path d="M42 37Q64 90 86 37M54 37Q64 90 74 37" fill="none" />
        <ellipse cx="64" cy="36" rx="35" ry="7" fill={paint} />
        <path d="m38 37 26-21 26 21M64 36V16" fill="none" />
        <circle cx="64" cy="16" r="4" fill={paint} />
      </g>
      <g
        stroke="var(--edge)"
        fill="none"
        strokeLinecap="round"
        className="breathe"
      >
        <path
          d="M93 23q9 2 10 11M94 14q16 3 19 20M96 5q23 3 27 28"
          strokeWidth="3"
          strokeDasharray="1 5"
        />
      </g>
      <path d="M86 46h13v23H86zM99 52h18v11H99zM107 52v11" />
    </>
  );
}

function Desk() {
  return (
    <>
      <path d="M13 44H133V60H13ZM24 44V60M127 44V60" />
      <path d="M33 30l9-10h68l9 10v42l-9 10H42l-9-10z" />
      <path d="M42 31h68v39H42z" fill={dark} />
      {[22, 11, 26, 17, 28, 9, 21, 30, 15, 8, 18].map((h, i) => (
        <path
          key={i}
          d={`M${46 + i * 6} 66v-${h}`}
          stroke={paint}
          strokeWidth="4"
          strokeDasharray="3 2"
          className="level"
          style={{ animationDelay: -i * 0.73 + 's' }}
        />
      ))}
      <path d="M54 20V8h42v12M51 76h22m8 0h4m4 0h4m4 0h4" />
    </>
  );
}

function Reels() {
  return (
    <>
      <path d="M22 44h106v15H22zM30 44V59M120 44V59M38 27h74v48H38Z" />
      {[55, 95].map((x) => (
        <g key={x}>
          <circle cx={x} cy="48" r="18" fill={paint} />
          <circle
            cx={x}
            cy="48"
            r="10"
            stroke={dark}
            fill="none"
            strokeWidth="7"
            strokeDasharray="6.28 6.28"
            className="turn"
          />
        </g>
      ))}
      <path d="M52 75l5-8h36l5 8M65 48h20" />
    </>
  );
}

function Arcade() {
  return (
    <>
      <path d="M23 45h104v13H23zM74 24V10M40 33l10-10h49l10 10v38H40zM46 71v8h14v-8M90 71v8h13v-8" />
      <circle cx="74" cy="10" r="4" fill={paint} />
      <rect x="47" y="33" width="55" height="27" rx="9" fill={dark} />
      <path
        d="M56 46h10m-5-5v10M84 46h10m-5-5v10"
        stroke={paint}
        strokeWidth="3"
      />
      <path d="M66 66h17" />
    </>
  );
}
const ships = {
  station: Hub,
  radio: Radio,
  studio: Desk,
  podcasts: Reels,
  arcade: Arcade,
};

export function Ship({ project }: { project: Project }) {
  const Drawing = ships[project];
  return (
    <svg
      viewBox="0 0 150 100"
      stroke="currentColor"
      fill={hull}
      strokeWidth="1.7"
      strokeLinejoin="round"
    >
      <Drawing />
    </svg>
  );
}
