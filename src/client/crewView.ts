/**
 * Visual behaviour of the crew. The engine says what each astronaut is doing;
 * this decides where they do it: at work they move between stations, at rest
 * they sit, look out of a window or stretch their legs. Spot choices depend
 * only on the simulation clock, so they never affect the simulation.
 */

import type { Activity, Simulation } from '../engine/index.js';
import { findPath, SPOTS, worldTile, type Facing, type Spot } from './base.js';

const WALK_TILES_PER_S = 2.6;

export type CrewPose = 'sleep' | 'eat' | 'sit' | 'type' | 'run' | 'cycle' | 'lift' | 'stand';

interface SpotUse {
  pose: CrewPose;
  thing?: string;
}

/** Pose and equipment for each spot of SPOTS (same order). */
const USE: Record<Activity, SpotUse[]> = {
  sleep: [0, 1, 2, 3, 4, 5].map((i) => ({ pose: 'sleep', thing: `bunk${i}` })),
  eat: [0, 1, 2, 3, 4, 5].map(() => ({ pose: 'eat', thing: 'table' })),
  exercise: [
    { pose: 'run', thing: 'treadmill' },
    { pose: 'cycle', thing: 'cycle' },
    { pose: 'lift', thing: 'resistive' },
  ],
  work: [
    { pose: 'type', thing: 'console' },
    { pose: 'type', thing: 'scrubber' },
    { pose: 'type', thing: 'waterProcessor' },
    { pose: 'type', thing: 'o2Tank' },
    { pose: 'type', thing: 'powerPanel' },
    { pose: 'type', thing: 'console' },
    { pose: 'type', thing: 'galley' },
  ],
  rest: [
    { pose: 'sit', thing: 'sofa' },
    { pose: 'sit', thing: 'sofa' },
    { pose: 'sit', thing: 'sofa' },
    { pose: 'stand', thing: 'porthole0' },
    { pose: 'stand', thing: 'porthole1' },
    { pose: 'stand' },
    { pose: 'stand' },
  ],
};

/** Minutes between changes of place, per activity. */
const ROTATION_MIN: Partial<Record<Activity, number>> = { work: 40, rest: 25 };
/** Offsets so that crew members never pick the same shared spot. */
const STRIDE: Partial<Record<Activity, number>> = { work: 2, rest: 3 };

export interface CrewSprite {
  id: number;
  /** Position in world tiles (fractional while walking). */
  x: number;
  y: number;
  facing: Facing;
  path: [number, number][];
  walking: boolean;
  pose: CrewPose;
  useThing?: string;
  /** Key of the current destination. */
  target: string;
  clock: number;
}

function choose(activity: Activity, id: number, minutes: number): { spot: Spot; use: SpotUse; key: string } {
  const spots = SPOTS[activity];
  const rotation = ROTATION_MIN[activity];
  let index = id % spots.length;
  if (rotation) index = (id * (STRIDE[activity] ?? 1) + Math.floor(minutes / rotation)) % spots.length;
  return { spot: spots[index], use: USE[activity][index], key: `${activity}:${index}` };
}

export class CrewView {
  sprites: CrewSprite[] = [];

  reset(sim: Simulation): void {
    const minutes = sim.tick + sim.config.mission.startClockMinutes;
    this.sprites = sim.state.crew.map((m) => {
      const c = choose(m.activity, m.id, minutes);
      const [x, y] = worldTile(c.spot);
      return { id: m.id, x, y, facing: c.spot.facing, path: [], walking: false, pose: c.use.pose, useThing: c.use.thing, target: c.key, clock: m.id * 0.41 };
    });
  }

  /** `walkScale` speeds walking up at the fast game speeds. */
  update(dt: number, sim: Simulation, walkScale = 1): void {
    const minutes = sim.tick + sim.config.mission.startClockMinutes;
    for (const sp of this.sprites) {
      const m = sim.state.crew[sp.id];
      sp.clock += dt;
      const c = choose(m.activity, m.id, minutes);
      if (c.key !== sp.target) {
        sp.target = c.key;
        sp.pose = c.use.pose;
        sp.useThing = c.use.thing;
        const [tx, ty] = worldTile(c.spot);
        sp.path = findPath(Math.round(sp.x), Math.round(sp.y), tx, ty);
        if (sp.path.length === 0) {
          sp.x = tx;
          sp.y = ty;
          sp.facing = c.spot.facing;
        }
      }
      let budget = WALK_TILES_PER_S * walkScale * dt;
      const wasWalking = sp.path.length > 0;
      while (budget > 0 && sp.path.length > 0) {
        const [nx, ny] = sp.path[0];
        const dx = nx - sp.x;
        const dy = ny - sp.y;
        if (Math.abs(dx) > 1e-6) sp.facing = dx > 0 ? 'right' : 'left';
        else if (Math.abs(dy) > 1e-6) sp.facing = dy > 0 ? 'down' : 'up';
        const dist = Math.abs(dx) + Math.abs(dy);
        if (dist <= budget) {
          sp.x = nx;
          sp.y = ny;
          budget -= dist;
          sp.path.shift();
        } else {
          sp.x += Math.sign(dx) * Math.min(Math.abs(dx), budget);
          sp.y += Math.sign(dy) * Math.min(Math.abs(dy), budget);
          budget = 0;
        }
      }
      sp.walking = sp.path.length > 0;
      if (wasWalking && !sp.walking) sp.facing = c.spot.facing;
    }
  }

  /** Crew member under a world pixel position, if any. */
  pick(wx: number, wy: number): number | null {
    for (const sp of [...this.sprites].reverse()) {
      const x = sp.x * 16;
      const y = sp.y * 16;
      const tall = sp.pose === 'sleep' && !sp.walking ? 24 : 16;
      if (wx >= x + 1 && wx < x + 15 && wy >= y - 6 && wy < y + tall) return sp.id;
    }
    return null;
  }
}
