/**
 * State hash: 64-bit FNV-1a over a canonical JSON serialization (object keys
 * sorted). JSON number formatting is the shortest round-trip form, so two
 * states hash equal exactly when every number is bit-identical (except the
 * sign of zero).
 */

export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    if (typeof value === 'number' && !Number.isFinite(value)) throw new Error(`Cannot hash non-finite number ${value}`);
    return JSON.stringify(value);
  }
  if (ArrayBuffer.isView(value)) return canonicalJson(Array.from(value as unknown as ArrayLike<number>));
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`).join(',')}}`;
}

const TWO_32 = 4294967296;

/** 64-bit FNV-1a over UTF-16 code units, as 16 hex digits. */
export function fnv1a64(text: string): string {
  // 64-bit state as two 32-bit halves; prime = 2^40 + 0x1b3.
  let hi = 0xcbf29ce4;
  let lo = 0x84222325;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    lo = (lo ^ (c & 0xff)) >>> 0;
    [hi, lo] = mulPrime(hi, lo);
    lo = (lo ^ (c >>> 8)) >>> 0;
    [hi, lo] = mulPrime(hi, lo);
  }
  return hi.toString(16).padStart(8, '0') + lo.toString(16).padStart(8, '0');
}

function mulPrime(hi: number, lo: number): [number, number] {
  // (hi * 2^32 + lo) * (2^40 + 0x1b3) mod 2^64. All products stay below 2^53.
  const loProduct = lo * 0x1b3;
  const newLo = loProduct % TWO_32;
  const carry = Math.floor(loProduct / TWO_32);
  const newHi = (hi * 0x1b3 + (lo % 0x1000000) * 0x100 + carry) % TWO_32;
  return [newHi >>> 0, newLo >>> 0];
}

export function hashValue(value: unknown): string {
  return fnv1a64(canonicalJson(value));
}
