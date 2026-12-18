import { useEffect, useRef } from 'react';

export function AudioLevel({
  stream,
  label,
}: {
  stream: MediaStream;
  label: string;
}) {
  const meter = useRef<HTMLMeterElement>(null);
  const value = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!window.AudioContext) return;
    const context = new AudioContext();
    const analyser = context.createAnalyser();
    analyser.fftSize = 1024;
    context.createMediaStreamSource(stream).connect(analyser);
    const samples = new Float32Array(analyser.fftSize);
    const timer = window.setInterval(() => {
      analyser.getFloatTimeDomainData(samples);
      const rms = Math.sqrt(
        samples.reduce((sum, sample) => sum + sample * sample, 0) /
          samples.length
      );
      const db = rms > 0 ? 20 * Math.log10(rms) : -Infinity;
      if (meter.current) {
        meter.current.value = Math.min(1, rms * 4);
        meter.current.setAttribute(
          'aria-valuetext',
          Number.isFinite(db) ? `${db.toFixed(0)} dBFS` : '−∞ dBFS'
        );
      }
      if (value.current)
        value.current.textContent = Number.isFinite(db)
          ? `${db.toFixed(0)} dBFS`
          : '−∞ dBFS';
    }, 80);
    return () => {
      clearInterval(timer);
      void context.close();
    };
  }, [stream]);
  return (
    <span className="audio-level">
      <meter
        ref={meter}
        min={0}
        max={1}
        low={0.15}
        high={0.75}
        optimum={0.5}
        aria-label={label}
      />
      <small ref={value} className="sl-meta">
        −∞ dBFS
      </small>
    </span>
  );
}
