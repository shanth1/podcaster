import { useEffect, useRef } from 'react';

// Only receives visual state. No microphone, network or session dependencies.
export function SignalField({
  shape,
  motion,
  level = 0,
  theme,
}: {
  shape: 'ring' | 'planet' | 'wave';
  motion: boolean;
  level?: number;
  theme: 'dark' | 'light';
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const energy = useRef(level);
  const refresh = useRef<() => void>(() => {});
  const elapsed = useRef(0);
  useEffect(() => {
    energy.current = level;
    refresh.current();
  }, [level]);

  useEffect(() => {
    const canvas = ref.current!;
    const ctx = canvas.getContext('2d')!;
    const style = getComputedStyle(canvas);
    const color = (key: string) => style.getPropertyValue('--' + key).trim();
    const ink = color('ink');
    const accent = color('accent');
    const second = color('blue');
    const tau = 2 * Math.PI;
    let width = 0,
      height = 0,
      previous = 0,
      frame = 0;
    let pointer = 0,
      tilt = 0,
      visible = true;
    const reduce = matchMedia('(prefers-reduced-motion: reduce)');

    function draw() {
      const t = elapsed.current / 1000;
      const r = Math.min(height, width) * 0.35;
      const e = energy.current;
      ctx.clearRect(0, 0, width, height);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = 'bold ' + Math.max(9, Math.min(14, r / 9)) + 'px monospace';
      function mark(x: number, y: number, density: number, index: number) {
        ctx.globalAlpha = Math.min(1, 0.22 + 0.78 * density);
        ctx.fillStyle =
          index % 7 === 0 || (theme === 'light' && index % 2)
            ? ink
            : index % 5 === 0
              ? second
              : accent;
        ctx.fillText(
          density > 0.85
            ? index % 3
              ? '+'
              : 'o'
            : density > 0.55
              ? index % 2
                ? ':'
                : '×'
              : '.',
          width / 2 + x,
          height / 2 + y
        );
      }
      if (shape === 'planet') {
        for (let row = -16; row <= 16; row++) {
          const lat = ((row / 17) * Math.PI) / 2;
          const radius = r * Math.cos(lat);
          const count = Math.ceil(76 * Math.cos(lat));
          for (let col = 0; col < count; col++) {
            const lon = (col / count) * tau + t * 0.055 + tilt;
            if (Math.cos(lon) < 0) continue;
            const x = radius * Math.sin(lon),
              y = r * Math.sin(lat);
            const d =
              0.52 +
              0.24 * Math.cos(lat * 15 + lon * 3) +
              0.22 * Math.sin(lon * 4 - lat * 9);
            mark(x * 0.96 + y * 0.28, y * 0.96 - x * 0.28, d, row * 101 + col);
          }
        }
        ctx.globalAlpha = 0.8;
        ctx.strokeStyle = ink;
        ctx.beginPath();
        ctx.ellipse(
          width / 2,
          height / 2,
          r * 1.65,
          r * 0.28,
          -0.31,
          0,
          Math.PI
        );
        ctx.stroke();
        const a = t / 8;
        mark(
          r * 1.56 * Math.cos(a) + r * 0.09 * Math.sin(a),
          r * 0.27 * Math.sin(a) - r * 0.5 * Math.cos(a),
          1,
          0
        );
      } else if (shape === 'ring') {
        for (let i = 0; i < 92; i++) {
          const angle = (tau * i) / 92 + t * 0.08 + tilt;
          const ripple =
            Math.sin(angle * 5 - t * 0.9) +
            0.45 * Math.cos(angle * 11 + t * 0.65);
          for (let j = -5; j <= 5; j++) {
            const a = angle + j * 0.018 * Math.cos(angle * 3 + t * 0.5);
            const radius =
              r *
              (0.89 +
                0.05 * Math.sin(t * 0.9) +
                j * 0.055 +
                ripple * (0.09 - e * 0.075));
            mark(
              radius * Math.cos(a),
              radius * Math.sin(a),
              1 - Math.abs(j) * 0.16,
              i * 13 + j
            );
          }
        }
      } else {
        for (let x = -width / 2 + 6; x < width / 2; x += 10) {
          const y =
            Math.sin(x / 34 + t + tilt) * Math.cos(x / 78 - t * 0.4) * r * e;
          for (let j = -2; j <= 2; j++)
            mark(x, y + j * 10, 1 - 0.36 * Math.abs(j), Math.round(x / 10) + j);
        }
      }
    }
    function tick(now: number) {
      if (now - previous >= 1000 / 24) {
        elapsed.current += Math.min(70, now - previous);
        previous = now;
        tilt += (pointer - tilt) * 0.08;
        draw();
      }
      frame = requestAnimationFrame(tick);
    }
    function sync() {
      cancelAnimationFrame(frame);
      if (!visible || document.hidden) return;
      draw();
      if (motion && !reduce.matches) frame = requestAnimationFrame(tick);
    }
    function move(event: PointerEvent) {
      pointer = (event.offsetX / width - 0.5) * 0.65;
    }
    function leave() {
      pointer = 0;
    }
    const size = new ResizeObserver(() => {
      const ratio = Math.min(2, window.devicePixelRatio);
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      canvas.width = width * ratio;
      canvas.height = height * ratio;
      ctx.scale(ratio, ratio);
      sync();
    });
    const view = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      sync();
    });
    refresh.current = draw;
    size.observe(canvas);
    view.observe(canvas);
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerleave', leave);
    document.addEventListener('visibilitychange', sync);
    reduce.addEventListener('change', sync);
    return () => {
      cancelAnimationFrame(frame);
      refresh.current = () => {};
      size.disconnect();
      view.disconnect();
      canvas.removeEventListener('pointermove', move);
      canvas.removeEventListener('pointerleave', leave);
      document.removeEventListener('visibilitychange', sync);
      reduce.removeEventListener('change', sync);
    };
  }, [shape, motion, theme]);
  return (
    <canvas
      aria-hidden="true"
      ref={ref}
      style={{ width: '100%', height: '100%', display: 'block' }}
    />
  );
}
