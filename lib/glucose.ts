/**
 * Illustrative colour ramp for the glucose exhibit. This is NOT a calibration
 * curve and not experimental data: it only shows the idea that a sensor pad
 * changes colour with concentration and that a camera can measure that colour.
 */
const STOPS: [number, [number, number, number]][] = [
  [0, [236, 230, 170]],
  [0.35, [170, 205, 150]],
  [0.65, [80, 160, 160]],
  [1, [36, 88, 140]],
];

export function padColor(level: number): [number, number, number] {
  const l = Math.max(0, Math.min(1, level));
  for (let i = 0; i < STOPS.length - 1; i++) {
    const [a, ca] = STOPS[i];
    const [b, cb] = STOPS[i + 1];
    if (l <= b) {
      const f = (l - a) / (b - a);
      return [0, 1, 2].map((k) => Math.round(ca[k] + (cb[k] - ca[k]) * f)) as [number, number, number];
    }
  }
  return STOPS[STOPS.length - 1][1];
}

export function rgbToHsv([r, g, b]: [number, number, number]): [number, number, number] {
  const R = r / 255, G = g / 255, B = b / 255;
  const max = Math.max(R, G, B), min = Math.min(R, G, B);
  const d = max - min;
  let h = 0;
  if (d) {
    if (max === R) h = ((G - B) / d) % 6;
    else if (max === G) h = (B - R) / d + 2;
    else h = (R - G) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return [Math.round(h), Math.round((max ? d / max : 0) * 100), Math.round(max * 100)];
}

export const toHex = (c: [number, number, number]) => '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('');
