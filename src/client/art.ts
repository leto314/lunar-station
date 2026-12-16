/**
 * Pixel-art helpers and the palette. Everything is drawn from code: rounded
 * shapes are rasterized pixel by pixel, sprites are built from character
 * patterns and get a dark outline automatically.
 */

export type Ctx = CanvasRenderingContext2D;

export const OUTLINE = '#1c1a24';

export const PAL = {
  space: '#07080f',
  night: '#070b1e',
  regolith: ['#6d6862', '#7c7770', '#8a857d', '#98938a', '#a8a399'],
  craterDark: '#57524c',
  craterLight: '#b9b4aa',

  hull: '#e4e7ea',
  hullShade: '#c9ced4',
  hullFace: '#9da6b0',
  hullFaceDark: '#7b8591',
  hullStripe: '#e08a2e',
  wallInner: '#b9c3cc',
  wallInnerDark: '#9ea9b4',
  floor: '#d9d2c3',
  floorAlt: '#cfc7b6',
  floorLine: '#b3a993',

  teal: '#36b5ad',
  tealDark: '#22807a',
  amber: '#f2a33a',
  red: '#e2533f',
  green: '#6cd36a',
  blue: '#4aa6ec',
  white: '#f4f6f8',
  metal: '#9aa4ae',
  metalDark: '#6f7a86',
  metalLight: '#c6cdd4',
  dark: '#3b4250',
  screen: '#0f2027',

  solarCell: '#233766',
  solarCellLit: '#2f4f93',
  solarLine: '#4b6fba',
} as const;

/** Crew looks, by crew index. Original designs. */
export const CREW_LOOK = [
  { suit: '#36b5ad', suitDark: '#22807a', skin: '#f2c9a7', hair: '#4a2f1d', name: 'teal' },
  { suit: '#f2a33a', suitDark: '#b36f1d', skin: '#c88d60', hair: '#17161a', name: 'amber' },
  { suit: '#9a78da', suitDark: '#6a50a3', skin: '#8f5a3a', hair: '#c66a2c', name: 'violet' },
  { suit: '#e2533f', suitDark: '#9d3425', skin: '#eab48e', hair: '#d8c07a', name: 'red' },
  { suit: '#4aa6ec', suitDark: '#2d6fa5', skin: '#a8714b', hair: '#2b2b2b', name: 'blue' },
  { suit: '#6cd36a', suitDark: '#44923f', skin: '#f4d4ba', hair: '#6b4426', name: 'green' },
] as const;
export type Look = (typeof CREW_LOOK)[number];

export function rect(ctx: Ctx, x: number, y: number, w: number, h: number, color: string): void {
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
}

export function makeCanvas(w: number, h: number): [HTMLCanvasElement, Ctx] {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil(w));
  c.height = Math.max(1, Math.ceil(h));
  return [c, c.getContext('2d')!];
}

/** Fills a pixel-exact ellipse inscribed in (x, y, w, h). */
export function fillEllipse(ctx: Ctx, x: number, y: number, w: number, h: number, color: string): void {
  ctx.fillStyle = color;
  const rx = w / 2;
  const ry = h / 2;
  for (let j = 0; j < h; j++) {
    const dy = (j + 0.5 - ry) / ry;
    const half = rx * Math.sqrt(Math.max(0, 1 - dy * dy));
    const x0 = Math.round(x + rx - half);
    const x1 = Math.round(x + rx + half);
    if (x1 > x0) ctx.fillRect(x0, y + j, x1 - x0, 1);
  }
}

/** Fills a pixel-exact capsule (rectangle with round left and right ends). */
export function fillCapsule(ctx: Ctx, x0: number, y0: number, x1: number, y1: number, color: string): void {
  ctx.fillStyle = color;
  const h = y1 - y0;
  const r = h / 2;
  for (let j = 0; j < h; j++) {
    const dy = j + 0.5 - r;
    const half = Math.sqrt(Math.max(0, r * r - dy * dy));
    const a = Math.round(x0 + r - half);
    const b = Math.round(x1 - r + half);
    if (b > a) ctx.fillRect(a, y0 + j, b - a, 1);
  }
}

/** Left and right x of a capsule at pixel row y (or null outside). */
export function capsuleSpan(x0: number, y0: number, x1: number, y1: number, y: number): [number, number] | null {
  const h = y1 - y0;
  const r = h / 2;
  const dy = y + 0.5 - (y0 + r);
  if (Math.abs(dy) > r) return null;
  const half = Math.sqrt(Math.max(0, r * r - dy * dy));
  return [Math.round(x0 + r - half), Math.round(x1 - r + half)];
}

/** Draws a dark outline around every opaque pixel of a canvas (in place, grows nothing). */
export function outlineCanvas(c: HTMLCanvasElement, color = OUTLINE): void {
  const ctx = c.getContext('2d')!;
  const { width: w, height: h } = c;
  const img = ctx.getImageData(0, 0, w, h);
  const a = (x: number, y: number): number => (x < 0 || y < 0 || x >= w || y >= h ? 0 : img.data[(y * w + x) * 4 + 3]);
  ctx.fillStyle = color;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (a(x, y) > 0) continue;
      if (a(x - 1, y) || a(x + 1, y) || a(x, y - 1) || a(x, y + 1)) ctx.fillRect(x, y, 1, 1);
    }
}

/**
 * Builds a sprite from character rows. `colors` maps characters to colors;
 * '.' is transparent. The sprite gets a 1-pixel margin and an outline.
 */
export function patternSprite(rows: readonly string[], colors: Record<string, string>, mirror = false): HTMLCanvasElement {
  const w = Math.max(...rows.map((r) => r.length));
  const [c, ctx] = makeCanvas(w + 2, rows.length + 2);
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const ch = row[mirror ? row.length - 1 - x : x];
      const color = colors[ch];
      if (color) rect(ctx, x + 1 + (mirror ? w - row.length : 0), y + 1, 1, 1, color);
    }
  });
  outlineCanvas(c);
  return c;
}

/**
 * A box in 3/4 view: a top face of height `top`, a front face of height
 * `front`, and an outline. (x, y) is the top-left of the top face.
 */
export function box(ctx: Ctx, x: number, y: number, w: number, top: number, front: number, topColor: string, frontColor: string): void {
  rect(ctx, x - 1, y - 1, w + 2, top + front + 2, OUTLINE);
  rect(ctx, x, y, w, top, topColor);
  rect(ctx, x, y + top, w, front, frontColor);
  rect(ctx, x, y + top, w, 1, shade(frontColor, 1.12));
}

/** Lightens (f > 1) or darkens (f < 1) a #rrggbb color. */
export function shade(hex: string, f: number): string {
  const n = Number.parseInt(hex.slice(1), 16);
  const ch = (v: number): string =>
    Math.max(0, Math.min(255, Math.round(v * f)))
      .toString(16)
      .padStart(2, '0');
  return `#${ch((n >> 16) & 255)}${ch((n >> 8) & 255)}${ch(n & 255)}`;
}

/** Deterministic hash for decoration (not the simulation PRNG). */
export function hash2(x: number, y: number): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
