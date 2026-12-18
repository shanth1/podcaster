export type Shape = 'ring' | 'planet' | 'wave';

type Frame = {
  ctx: CanvasRenderingContext2D;
  shape: Shape;
  width: number;
  height: number;
  t: number;
  tilt: number;
  level: number;
  ink: string;
  mark: (x: number, y: number, density: number, index: number) => void;
};

const tau = 2 * Math.PI;

export function drawSignal({
  ctx,
  shape,
  width,
  height,
  t,
  tilt,
  level,
  ink,
  mark,
}: Frame) {
  // Leave room for the orbit on portrait screens.
  const r = Math.min(height * 0.35, width * (shape === 'planet' ? 0.29 : 0.35));
  ctx.clearRect(0, 0, width, height);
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
    ctx.ellipse(width / 2, height / 2, r * 1.65, r * 0.28, -0.31, 0, Math.PI);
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
        Math.sin(angle * 5 - t * 0.9) + 0.45 * Math.cos(angle * 11 + t * 0.65);
      for (let j = -5; j <= 5; j++) {
        const a = angle + j * 0.018 * Math.cos(angle * 3 + t * 0.5);
        const radius =
          r *
          (0.89 +
            0.05 * Math.sin(t * 0.9) +
            j * 0.055 +
            ripple * (0.09 - level * 0.075));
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
        Math.sin(x / 34 + t + tilt) * Math.cos(x / 78 - t * 0.4) * r * level;
      for (let j = -2; j <= 2; j++)
        mark(x, y + j * 10, 1 - 0.36 * Math.abs(j), Math.round(x / 10) + j);
    }
  }
}
