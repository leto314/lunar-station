/**
 * Seeded pseudo-random number generator (sfc32, seeded with splitmix32).
 *
 * The state is a plain array of four 32-bit unsigned integers so it can be
 * stored in the simulation state, hashed and cloned. Each subsystem draws
 * from its own named stream: adding draws to one subsystem does not shift
 * the draws of another.
 */

export type RngState = [number, number, number, number];

function fnv1a32(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Creates the state of stream `stream` for the run seed `seed`. */
export function createRng(seed: number, stream: string): RngState {
  let x = (Math.trunc(seed) ^ fnv1a32(stream)) >>> 0;
  const next = (): number => {
    x = (x + 0x9e3779b9) >>> 0;
    let z = x;
    z = Math.imul(z ^ (z >>> 16), 0x85ebca6b);
    z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35);
    return (z ^ (z >>> 16)) >>> 0;
  };
  const state: RngState = [next(), next(), next(), next()];
  for (let i = 0; i < 12; i++) nextU32(state);
  return state;
}

/** Advances the stream and returns a uniform 32-bit unsigned integer. */
export function nextU32(s: RngState): number {
  let a = s[0] | 0;
  let b = s[1] | 0;
  let c = s[2] | 0;
  let d = s[3] | 0;
  d = (d + 1) | 0;
  const t = (((a + b) | 0) + d) | 0;
  a = b ^ (b >>> 9);
  b = (c + (c << 3)) | 0;
  c = (c << 21) | (c >>> 11);
  c = (c + t) | 0;
  s[0] = a >>> 0;
  s[1] = b >>> 0;
  s[2] = c >>> 0;
  s[3] = d >>> 0;
  return t >>> 0;
}

/** Uniform float in [0, 1). */
export function nextFloat(s: RngState): number {
  return nextU32(s) / 4294967296;
}

/** Uniform float in [lo, hi). */
export function uniform(s: RngState, lo: number, hi: number): number {
  return lo + (hi - lo) * nextFloat(s);
}

/** Uniform integer in [0, n). */
export function nextInt(s: RngState, n: number): number {
  return Math.floor(nextFloat(s) * n);
}
