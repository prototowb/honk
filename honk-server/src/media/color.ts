// Colour helpers for the card composer: parsing, mixing and WCAG contrast.

export type Rgb = [number, number, number];

const HEX = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i;

export function parseHex(value: unknown): Rgb | null {
  const m = HEX.exec(String(value ?? '').trim());
  if (!m) return null;
  const h = m[1].length === 3 ? [...m[1]].map(c => c + c).join('') : m[1];
  return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)) as Rgb;
}

// Normalises a colour variable to #rrggbb. Colours end up in SVG attributes, so
// anything that isn't a plain hex value is refused instead of passed through.
export function toHex(value: unknown, field: string): string {
  const rgb = parseHex(value);
  if (!rgb) throw new Error(`${field} must be a hex colour like #1df7ed, got "${String(value).slice(0, 40)}".`);
  return hex(rgb);
}

function hex(rgb: Rgb): string {
  return '#' + rgb.map(c => Math.round(Math.min(255, Math.max(0, c))).toString(16).padStart(2, '0')).join('');
}

// `amount` of `b` mixed into `a` (0 → a, 1 → b).
export function mix(a: string, b: string, amount: number): string {
  const x = parseHex(a)!, y = parseHex(b)!;
  return hex(x.map((c, i) => c + (y[i] - c) * amount) as Rgb);
}

function relativeLuminance(color: string): number {
  const [r, g, b] = parseHex(color)!.map(c => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

// WCAG 2.x contrast ratio, 1–21.
export function contrast(a: string, b: string): number {
  const x = relativeLuminance(a), y = relativeLuminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

// Contrast against the least favourable of several possible backgrounds.
export function worstContrast(color: string, grounds: string[]): number {
  return Math.min(...grounds.map(g => contrast(color, g)));
}

// Whichever of white/black reads better on every given background.
export function inkFor(grounds: string[]): string {
  return worstContrast('#ffffff', grounds) >= worstContrast('#000000', grounds) ? '#ffffff' : '#000000';
}

// Shifts `color` towards white or black just far enough to reach `min` contrast.
export function ensureContrast(color: string, grounds: string[], min = 4.5): string {
  const target = inkFor(grounds);
  for (let step = 0; step <= 20; step++) {
    const c = mix(color, target, step / 20);
    if (worstContrast(c, grounds) >= min) return c;
  }
  return target;
}
