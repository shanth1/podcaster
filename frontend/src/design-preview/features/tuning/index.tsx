import { SignalField, type Display } from '../../../signaliki/graphics';
import './tuning.css';
export function Tuner({
  count,
  tuned,
  ...display
}: Display & { count: number; tuned: boolean }) {
  return (
    <div className="field dial">
      <SignalField shape="ring" level={tuned ? 1 : count / 9} {...display} />
      <svg
        aria-hidden="true"
        viewBox="-100 -100 200 200"
        fill="none"
        stroke="var(--edge)"
      >
        <circle r="95" strokeDasharray="0.8 4.174" />
        <circle r="98" strokeWidth="3" strokeDasharray="1 50.31" />
        {Array.from({ length: 6 }, (_, i) => (
          <path
            key={i}
            d="M-19-91h38"
            strokeWidth={i < count ? 4 : 1}
            stroke={i < count ? 'var(--dial)' : 'var(--line)'}
            transform={`rotate(${i * 60})`}
          />
        ))}
      </svg>
      <span className="frequency sl-meta">
        {tuned ? '✓ 6 / 6' : '· ' + count + ' / 6 ·'}
      </span>
    </div>
  );
}
