/**
 * Geometry of the starter base (client only: the engine has no geometry yet).
 * One horizontal cylindrical habitat with an airlock at its east end, seen in
 * 3/4 view with the roof cut away, plus the outside equipment.
 *
 * World units are pixels; the interior uses a 16-pixel tile grid for walking.
 */

import type { Activity } from '../engine/index.js';

export const TILE = 16;
export const WORLD_W = 52 * TILE;
export const WORLD_H = 36 * TILE;

export interface Capsule {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** True if (x, y) lies inside the capsule (a rectangle with round ends). */
export function inCapsule(c: Capsule, x: number, y: number, shrink = 0): boolean {
  const x0 = c.x0 + shrink;
  const x1 = c.x1 - shrink;
  const y0 = c.y0 + shrink;
  const y1 = c.y1 - shrink;
  if (y < y0 || y >= y1) return false;
  const r = (y1 - y0) / 2;
  const cy = y0 + r;
  if (x < x0 + r) return (x - (x0 + r)) ** 2 + (y - cy) ** 2 <= r * r;
  if (x >= x1 - r) return (x - (x1 - r)) ** 2 + (y - cy) ** 2 <= r * r;
  return true;
}

const OX = 6 * TILE;
const OY = 4 * TILE;

/** Habitat: inner volume (floor + inner wall), hull thickness, wall height. */
export const HAB_INNER: Capsule = { x0: OX + 272, y0: OY + 192, x1: OX + 528, y1: OY + 304 };
export const HULL = 8;
/** Height of the hull seen from outside (south face) and of the inner north wall. */
export const HULL_FACE = 12;
export const WALL_FACE = 18;
export const HAB_OUTER: Capsule = {
  x0: HAB_INNER.x0 - HULL,
  y0: HAB_INNER.y0 - HULL,
  x1: HAB_INNER.x1 + HULL,
  y1: HAB_INNER.y1 + HULL,
};
/** Airlock: a small cylinder attached to the east end. */
export const AIRLOCK_INNER: Capsule = { x0: OX + 530, y0: OY + 222, x1: OX + 594, y1: OY + 286 };
export const AIRLOCK_OUTER: Capsule = {
  x0: AIRLOCK_INNER.x0 - HULL,
  y0: AIRLOCK_INNER.y0 - HULL,
  x1: AIRLOCK_INNER.x1 + HULL,
  y1: AIRLOCK_INNER.y1 + HULL,
};

/** First pixel row of the floor (below the inner north wall). */
export const FLOOR_Y = HAB_INNER.y0 + WALL_FACE;

export type PanelId = 'power' | 'climate' | 'air' | 'water' | 'lights' | 'station';

export type Kind =
  | 'bunk'
  | 'locker'
  | 'galley'
  | 'table'
  | 'stool'
  | 'scrubber'
  | 'waterProcessor'
  | 'o2Tank'
  | 'powerPanel'
  | 'console'
  | 'treadmill'
  | 'cycle'
  | 'resistive'
  | 'sofa'
  | 'plant'
  | 'porthole'
  | 'climatePanel'
  | 'lightSwitch'
  | 'suit'
  | 'solarArray'
  | 'battery'
  | 'radiator'
  | 'antenna';

export interface Thing {
  id: string;
  kind: Kind;
  label: string;
  /** Footprint in world pixels (for drawing and clicks). */
  x: number;
  y: number;
  w: number;
  h: number;
  interior: boolean;
  /** Blocks walking (interior furniture standing on the floor). */
  blocks: boolean;
  panel?: PanelId;
  n?: number;
}

const T = TILE;
/** Interior item on tile (tx, ty) of size (tw, th) tiles. */
function item(id: string, kind: Kind, label: string, tx: number, ty: number, tw: number, th: number, panel?: PanelId, n?: number): Thing {
  return { id, kind, label, x: OX + tx * T, y: OY + ty * T, w: tw * T, h: th * T, interior: true, blocks: true, panel, n };
}
/** Item mounted on the inner north wall (does not block). */
function wallItem(id: string, kind: Kind, label: string, px: number, w: number, panel?: PanelId): Thing {
  return { id, kind, label, x: OX + px, y: HAB_INNER.y0 + 4, w, h: WALL_FACE - 8, interior: true, blocks: false, panel };
}
function outside(id: string, kind: Kind, label: string, x: number, y: number, w: number, h: number, panel?: PanelId, n?: number): Thing {
  return { id, kind, label, x: OX + x, y: OY + y, w, h, interior: false, blocks: false, panel, n };
}

/**
 * Crew quarters along the north wall (tiles 18 to 23): one bunk per astronaut,
 * lockers in the free places. B = bunk, L = locker, . = empty.
 */
const QUARTERS: Record<number, string> = {
  1: '..B...',
  2: 'B.B...',
  3: 'BLBLB.',
  4: 'BLBBLB',
  5: 'BBBLBB',
  6: 'BBBBBB',
};

function quarters(crewCount: number): Thing[] {
  const out: Thing[] = [];
  let bunk = 0;
  let locker = 0;
  [...QUARTERS[crewCount]].forEach((c, i) => {
    if (c === 'B') out.push(item(`bunk${bunk}`, 'bunk', 'Bunk', 18 + i, 13, 1, 2, undefined, bunk++));
    else if (c === 'L') out.push(item(`locker${locker++}`, 'locker', 'Locker', 18 + i, 13, 1, 1));
  });
  return out;
}

const FIXED_THINGS: Thing[] = [
  // Galley (centre)
  item('galley', 'galley', 'Galley and food store', 24, 13, 2, 1, 'water'),
  item('table', 'table', 'Table', 25, 15, 2, 2),
  // Life support and power (east end)
  item('scrubber', 'scrubber', 'CO2 scrubber', 28, 13, 1, 1, 'air'),
  item('waterProcessor', 'waterProcessor', 'Water processor', 29, 13, 1, 1, 'water'),
  item('o2Tank', 'o2Tank', 'O2 tank', 30, 13, 1, 1, 'air'),
  item('powerPanel', 'powerPanel', 'Power distribution', 31, 13, 1, 1, 'power'),
  item('console', 'console', 'Station console', 32, 15, 1, 2, 'station'),
  // Exercise
  item('treadmill', 'treadmill', 'Treadmill', 28, 17, 2, 1),
  item('cycle', 'cycle', 'Cycle ergometer', 30, 17, 1, 1),
  item('resistive', 'resistive', 'Resistive exercise device', 31, 17, 1, 1),
  // Lounge
  item('sofa', 'sofa', 'Bench', 20, 18, 3, 1),
  // On the inner wall
  wallItem('porthole0', 'porthole', 'Window', 22 * T + 2, 12),
  wallItem('climatePanel', 'climatePanel', 'Climate control', 23 * T + 4, 12, 'climate'),
  wallItem('lightSwitch', 'lightSwitch', 'Lights', 26 * T + 10, 6, 'lights'),
  wallItem('porthole1', 'porthole', 'Window', 27 * T, 12),
  // Airlock
  { id: 'suit0', kind: 'suit', label: 'EVA suit', x: AIRLOCK_INNER.x0 + 10, y: AIRLOCK_INNER.y0 + 14, w: 16, h: 22, interior: true, blocks: false },
  { id: 'suit1', kind: 'suit', label: 'EVA suit', x: AIRLOCK_INNER.x0 + 34, y: AIRLOCK_INNER.y0 + 14, w: 16, h: 22, interior: true, blocks: false },
  // Outside
  outside('solar0', 'solarArray', 'Solar array', 296, 104, 80, 40, 'power', 0),
  outside('solar1', 'solarArray', 'Solar array', 428, 104, 80, 40, 'power', 1),
  outside('battery', 'battery', 'Battery pack', 176, 226, 52, 40, 'power'),
  outside('radiator0', 'radiator', 'Radiator', 556, 338, 36, 46, 'climate'),
  outside('radiator1', 'radiator', 'Radiator', 600, 338, 36, 46, 'climate'),
  outside('antenna', 'antenna', 'Antenna', 180, 140, 36, 44, 'station'),
];

export type Facing = 'up' | 'down' | 'left' | 'right';

export interface Spot {
  tx: number;
  ty: number;
  facing: Facing;
}

const s = (tx: number, ty: number, facing: Facing): Spot => ({ tx, ty, facing });

/**
 * Spots per activity. Sleep and eat spots are per crew member, exercise spots
 * per machine; work and rest spots are shared and visited in turn (see
 * crewView.ts). Sleep spots follow the bunks of the current layout.
 */
const FIXED_SPOTS: Omit<Record<Activity, Spot[]>, 'sleep'> = {
  eat: [s(24, 15, 'right'), s(27, 16, 'left'), s(25, 17, 'up'), s(27, 15, 'left'), s(24, 16, 'right'), s(26, 17, 'up')],
  exercise: [s(28, 17, 'right'), s(30, 17, 'up'), s(31, 17, 'down')],
  work: [s(31, 15, 'right'), s(28, 14, 'up'), s(29, 14, 'up'), s(30, 14, 'up'), s(31, 14, 'up'), s(31, 16, 'right'), s(25, 14, 'up')],
  rest: [s(20, 18, 'up'), s(21, 18, 'up'), s(22, 18, 'up'), s(22, 15, 'up'), s(27, 14, 'up'), s(19, 16, 'down'), s(23, 17, 'left')],
};

export const MAP_TW = WORLD_W / TILE;
export const MAP_TH = WORLD_H / TILE;

function buildWalkable(): boolean[][] {
  const w: boolean[][] = [];
  for (let ty = 0; ty < MAP_TH; ty++) {
    const row: boolean[] = [];
    for (let tx = 0; tx < MAP_TW; tx++) {
      const cx = tx * T + T / 2;
      const cy = ty * T + T / 2;
      row.push(inCapsule(HAB_INNER, cx, cy, 4) && cy >= FLOOR_Y + 2);
    }
    w.push(row);
  }
  for (const t of THINGS) {
    if (!t.blocks) continue;
    for (let y = t.y; y < t.y + t.h; y += T) for (let x = t.x; x < t.x + t.w; x += T) w[Math.floor(y / T)][Math.floor(x / T)] = false;
  }
  return w;
}

/** Current layout: rebuilt by `layoutBase` when a mission starts. */
export let THINGS: Thing[] = [];
export let SPOTS: Record<Activity, Spot[]> = { ...FIXED_SPOTS, sleep: [] };
export let WALKABLE: boolean[][] = [];

/** Lays out the base for a crew of `crewCount` (one bunk each). */
export function layoutBase(crewCount: number): void {
  THINGS = [...quarters(crewCount), ...FIXED_THINGS];
  const sleep = THINGS.filter((t) => t.kind === 'bunk').map((t) => s((t.x - OX) / T, (t.y - OY) / T, 'down'));
  SPOTS = { ...FIXED_SPOTS, sleep };
  WALKABLE = buildWalkable();
}

layoutBase(3);

/** Converts a base-relative tile (as in SPOTS and THINGS) to a world tile. */
export function worldTile(spot: Spot): [number, number] {
  return [spot.tx + OX / T, spot.ty + OY / T];
}

/** Blocking furniture covering world tile (tx, ty), if any. */
function blockingThingAt(tx: number, ty: number): Thing | undefined {
  const x = tx * T + T / 2;
  const y = ty * T + T / 2;
  return THINGS.find((t) => t.blocks && x >= t.x && x < t.x + t.w && y >= t.y && y < t.y + t.h);
}

/**
 * Shortest 4-neighbour path between world tiles. The start and the target
 * may be furniture (a bunk, a machine): the path may cross the tiles of those
 * two pieces, so a crew member can climb into or out of a bunk.
 */
export function findPath(ax: number, ay: number, bx: number, by: number): [number, number][] {
  if (ax === bx && ay === by) return [];
  const ends = [blockingThingAt(ax, ay), blockingThingAt(bx, by)].filter((t): t is Thing => t !== undefined);
  const passable = (x: number, y: number): boolean => WALKABLE[y][x] || ends.some((t) => blockingThingAt(x, y) === t);
  const key = (x: number, y: number): number => y * MAP_TW + x;
  const prev = new Map<number, number>([[key(ax, ay), -1]]);
  const queue: [number, number][] = [[ax, ay]];
  for (let head = 0; head < queue.length; head++) {
    const [x, y] = queue[head];
    if (x === bx && y === by) break;
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= MAP_TW || ny >= MAP_TH) continue;
      const k = key(nx, ny);
      if (prev.has(k)) continue;
      if (!passable(nx, ny) && !(nx === bx && ny === by)) continue;
      prev.set(k, key(x, y));
      queue.push([nx, ny]);
    }
  }
  if (!prev.has(key(bx, by))) return [];
  const path: [number, number][] = [];
  for (let k = key(bx, by); k !== key(ax, ay); k = prev.get(k)!) path.push([k % MAP_TW, Math.floor(k / MAP_TW)]);
  return path.reverse();
}
