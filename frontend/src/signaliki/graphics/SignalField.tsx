import { useEffect, useRef } from 'react';
import { drawSignal, type Shape } from './drawSignal';

// Only receives visual state. No microphone, network or session dependencies.
export type Display = { motion: boolean; theme: 'dark' | 'light' };

export function SignalField({
  shape,
  motion,
  level = 0,
  theme,
}: Display & {
  shape: Shape;
  level?: number;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const energy = useRef(level);
  const refresh = useRef<() => void>(() => {});
  const elapsed = useRef(0);
  const tilt = useRef(0);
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
    // Rasterize each glyph and colour once per size, at the display density.
    const atlas = document.createElement('canvas');
    const cell = 20;

    let width = 0,
      height = 0,
      previous = 0,
      next = 0,
      ratio = 1,
      frame = 0;
    let pointer = 0,
      visible = false;
    const reduce = matchMedia('(prefers-reduced-motion: reduce)');

    function draw() {
      if (!visible || document.hidden || !width || !height) return;
      const t = elapsed.current / 1000;

      function mark(x: number, y: number, density: number, index: number) {
        const row =
          index % 7 === 0 || (theme === 'light' && index % 2)
            ? 0
            : index % 5 === 0
              ? 1
              : 2;
        const col =
          density > 0.85
            ? index % 3
              ? 0
              : 1
            : density > 0.55
              ? index % 2
                ? 2
                : 3
              : 4;
        ctx.globalAlpha = Math.min(1, 0.22 + 0.78 * density);
        const size = cell * ratio;
        ctx.drawImage(
          atlas,
          col * size,
          row * size,
          size,
          size,
          (width - cell) / 2 + x,
          (height - cell) / 2 + y,
          cell,
          cell
        );
      }
      drawSignal({
        ctx,
        shape,
        width,
        height,
        t,
        tilt: tilt.current,
        level: energy.current,
        ink,
        mark,
      });
    }
    function tick(now: number) {
      if (now >= next - 1) {
        const dt = previous ? Math.min(70, now - previous) : 0;
        elapsed.current += dt;
        // Keep fractional time on high-refresh screens.
        const interval = 1000 / 60;
        next = next && now - next < interval ? next + interval : now + interval;
        previous = now;
        tilt.current += (pointer - tilt.current) * (1 - Math.exp(-dt / 380));
        draw();
      }
      frame = requestAnimationFrame(tick);
    }
    function sync() {
      cancelAnimationFrame(frame);
      previous = next = 0;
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
      ratio = Math.min(2, window.devicePixelRatio);
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      canvas.width = width * ratio;
      canvas.height = height * ratio;
      ctx.scale(ratio, ratio);
      atlas.width = cell * 5 * ratio;
      atlas.height = cell * 3 * ratio;
      const pen = atlas.getContext('2d')!;
      pen.scale(ratio, ratio);
      pen.textAlign = 'center';
      pen.textBaseline = 'middle';
      pen.font =
        'bold ' +
        Math.max(9, Math.min(14, (Math.min(width, height) * 0.35) / 9)) +
        'px monospace';
      [ink, second, accent].forEach((colour, row) => {
        pen.fillStyle = colour;
        Array.from('+o:×.').forEach((glyph, col) =>
          pen.fillText(glyph, (col + 0.5) * cell, (row + 0.5) * cell)
        );
      });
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
