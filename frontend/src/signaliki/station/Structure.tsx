import { memo, useId } from 'react';

function Wing({
  x,
  scale,
  texture,
}: {
  x: number;
  scale: number;
  texture: string;
}) {
  return (
    <g transform={`translate(${x} 0) skewX(-5) scale(${scale})`}>
      {[-1, 1].map((side) => (
        <g
          key={side}
          transform={`scale(1 ${side === 1 && scale < 1 ? 0.52 : side})`}
        >
          <path d="M-5 0v180H5V0M-5 31l10 10-10 10 10 10-10 10 10 10-10 10 10 10-10 10 10 10-10 10 10 10-10 10 10 10-10 10" />
          <path
            d="M-72 38H72M-72 163H72M-74 35H74M-74 160H74"
            stroke="var(--ink)"
          />
          <path d="M-63 66L0 18 63 66M-70 137L0 175 70 137" fill="none" />
          {[-1, 1].map((d) => (
            <g key={d} transform={`translate(${d * 43} 0)`}>
              <path
                d="M-29 26h58v151h-58Z"
                stroke="var(--ink)"
                fill="color-mix(in srgb,var(--blue) 14%,var(--bg))"
              />
              <path d="M-26 29h52v145h-52Z" fill={texture} />
              <path
                d="M-17 29v145M0 29v145M17 29v145M-28 64h56M-28 101h56M-28 138h56"
                stroke="var(--edge)"
                fill="none"
              />
              <path
                d="M-25 34h50M-25 171h50"
                stroke="var(--ink)"
                strokeDasharray="1 3"
              />
            </g>
          ))}
        </g>
      ))}
      <circle r="18" stroke="var(--ink)" />
      <circle r="13" strokeWidth="4" strokeDasharray="1 2" />
      <circle r="6" />
    </g>
  );
}

export const Truss = memo(function Truss({
  width,
  y,
  wide,
}: {
  width: number;
  y: number;
  wide: boolean;
}) {
  const id = useId();
  const offset = wide ? 106 : 57;
  const span = width - offset * 2;
  const cells = wide ? 54 : 19;
  return (
    <g transform={`translate(0 ${y})`}>
      <defs>
        <pattern id={id} width="18" height="18" patternUnits="userSpaceOnUse">
          <text
            fontFamily="var(--mono)"
            y="8"
            fontSize="10"
            fill="var(--ink)"
            stroke="none"
          >
            :·:
          </text>
          <text
            fontFamily="var(--mono)"
            y="17"
            fontSize="10"
            fill="var(--blue)"
            stroke="none"
          >
            +·+
          </text>
        </pattern>
      </defs>
      <rect x={offset} y="-12" width={span} height="24" />
      <path
        d={`M${offset}-8h${span}M${offset} 8h${span}`}
        stroke="var(--ink)"
      />
      <path
        d={
          `M${offset} 8` +
          Array.from(
            { length: cells },
            (_, i) => `l${span / cells} ${i % 2 ? 16 : -16}`
          ).join('')
        }
        fill="none"
      />
      {[offset, width - offset].map((x) => (
        <Wing key={x} x={x} scale={wide ? 1 : 0.46} texture={`url(#${id})`} />
      ))}
    </g>
  );
});
