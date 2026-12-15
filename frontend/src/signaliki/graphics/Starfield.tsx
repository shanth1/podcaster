import { memo, useId } from 'react';
import './starfield.css';

function Dust({ far = false }: { far?: boolean }) {
  const id = useId();
  return (
    <svg className={far ? 'sl-far' : 'sl-near'} width="100%" height="100%">
      <defs>
        <pattern
          id={id}
          patternUnits="userSpaceOnUse"
          width={far ? 319 : 437}
          height={far ? 257 : 307}
          patternTransform={far ? 'rotate(17)' : 'rotate(-9)'}
        >
          {Array.from({ length: far ? 54 : 25 }, (_, i) => (
            <text
              key={i}
              x={4 + (Math.abs(Math.sin(i * 12.01) * 8675) % (far ? 298 : 420))}
              y={16 + ((i * 37.412838) % (far ? 232 : 280))}
              fontSize={far ? 10 : 13}
            >
              {far ? '·' : i % 9 === 0 ? '+' : i % 7 === 0 ? '°' : '.'}
            </text>
          ))}
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill={`url(#${id})`} />
    </svg>
  );
}

export const Starfield = memo(function Starfield({
  dense = false,
}: {
  dense?: boolean;
}) {
  const arcs = useId();
  return (
    <div className="sl-sky" aria-hidden="true" data-dense={dense}>
      <Dust far />
      <Dust />
      <div className="sl-orbit">
        <i />
        <i />
      </div>
      <svg className="sl-horizon" viewBox="0 0 640 300">
        <defs>
          {Array.from({ length: 18 }, (_, i) => (
            <path
              key={i}
              id={arcs + i}
              d={`M0 ${270 + i * 12}Q220 ${32 + i * 12} 645 ${27 + i * 12}`}
            />
          ))}
        </defs>
        <path
          d="M0 258Q220 20 645 15M0 264Q220 26 645 21"
          fill="none"
          stroke="var(--edge)"
        />
        {Array.from({ length: 18 }, (_, i) => (
          <text key={i}>
            <textPath href={'#' + arcs + i} startOffset={i % 2 ? '1%' : '0%'}>
              {['· : + · . : ', '° · . × : · ', '+ : · · : : '][i % 3].repeat(
                10
              )}
            </textPath>
          </text>
        ))}
      </svg>
    </div>
  );
});
