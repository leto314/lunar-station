/**
 * Crew sprites (built once from patterns, with outlines) and the equipment,
 * drawn in 3/4 view from code. Original pixel art, no image assets.
 */

import { box, CREW_LOOK, fillEllipse, OUTLINE, PAL, patternSprite, rect, shade, type Ctx, type Look } from './art.js';
import type { Facing, Thing } from './base.js';

// ---------------------------------------------------------------------------
// Crew
// ---------------------------------------------------------------------------

const HEAD_DOWN = [
  '...HHHH...',
  '.HHHHHHHH.',
  'HHHHHHHHHH',
  'HHSSSSSSHH',
  'HSSSSSSSSH',
  'SSESSSSESS',
  'SSESSSSESS',
  'SSSSSSSSSS',
  '.SSSSSSSS.',
  '...SSSS...',
];
const HEAD_UP = [
  '...HHHH...',
  '.HHHHHHHH.',
  'HHHHHHHHHH',
  'HHHHHHHHHH',
  'HHHHHHHHHH',
  'HHHHHHHHHH',
  'HHHHHHHHHH',
  'SHHHHHHHHS',
  '.SHHHHHHS.',
  '...SSSS...',
];
const HEAD_SIDE = [
  '...HHHH...',
  '..HHHHHHH.',
  '.HHHHHHHHH',
  '.SSSHHHHHH',
  'SSSSSHHHHH',
  'SSESSSHHHH',
  'SSESSSSHHH',
  'SSSSSSSSHH',
  '.SSSSSSSS.',
  '...SSSS...',
];
const BODY_FRONT = ['.CCWCCCCC.', 'CCCCCCCCCC', 'CCCCCCCCCC', 'SCCBBBBCCS'];
const BODY_FRONT_TYPE = ['.CCWCCCCC.', 'CCCCCCCCCC', 'CCCCCCCCCC', 'CCSBBBBSCC'];
const BODY_BACK = ['.CCCCCCCC.', 'CCCCCCCCCC', 'CCCDDDDCCC', 'SCCBBBBCCS'];
const BODY_SIDE = ['..CCCCCC..', '..CCCCCC..', '..CCSCCC..', '..CBBBBC..'];
const BODY_SIDE_TYPE = ['..CCCCCC..', '.SCCCCCC..', '..CCCCCC..', '..CBBBBC..'];

const LEGS: Record<string, string[]> = {
  front: ['.DDD..DDD.', '.KKK..KKK.'],
  frontA: ['.DDD..KKK.', '.KKK......'],
  frontB: ['.KKK..DDD.', '......KKK.'],
  side: ['...DDDD...', '..KKKKK...'],
  sideA: ['..DD..DD..', '.KK....KK.'],
  sideB: ['...DDDD...', '..KKKKK...'],
  lapFront: ['.DDDDDDDD.'],
  lapSide: ['DDDDDDD...'],
};

export type Pose = 'stand' | 'walk' | 'run' | 'sit' | 'type' | 'cycle' | 'lift';

const cache = new Map<string, HTMLCanvasElement>();

function colorsFor(look: Look): Record<string, string> {
  return {
    H: look.hair,
    S: look.skin,
    E: '#17141c',
    C: look.suit,
    D: look.suitDark,
    B: '#3b4250',
    K: '#2a2c33',
    W: PAL.white,
  };
}

function rowsFor(facing: Facing, pose: Pose, frame: number): string[] {
  const side = facing === 'left' || facing === 'right';
  const head = facing === 'up' ? HEAD_UP : facing === 'down' ? HEAD_DOWN : HEAD_SIDE;
  let body = facing === 'up' ? BODY_BACK : side ? BODY_SIDE : BODY_FRONT;
  if (pose === 'type' && frame % 2 === 1) body = side ? BODY_SIDE_TYPE : facing === 'down' ? BODY_FRONT_TYPE : body;
  let legs: string[];
  if (pose === 'sit' || pose === 'cycle') {
    legs = facing === 'up' ? [] : side ? LEGS.lapSide : LEGS.lapFront;
    if (pose === 'cycle') legs = side ? (frame % 2 ? LEGS.sideA : LEGS.sideB) : frame % 2 ? LEGS.frontA : LEGS.frontB;
  } else if (pose === 'walk' || pose === 'run') {
    legs = side ? (frame % 2 ? LEGS.sideA : LEGS.sideB) : frame % 2 ? LEGS.frontA : LEGS.frontB;
  } else {
    legs = side ? LEGS.side : LEGS.front;
  }
  return [...head, ...body, ...legs];
}

/** Sprite canvas (12 x 18 for standing poses) of crew member `index`. */
export function crewSprite(index: number, facing: Facing, pose: Pose, frame: number): HTMLCanvasElement {
  const key = `${index}|${facing}|${pose}|${frame % 2}`;
  let c = cache.get(key);
  if (!c) {
    const look = CREW_LOOK[index % CREW_LOOK.length];
    c = patternSprite(rowsFor(facing, pose, frame), colorsFor(look), facing === 'right');
    cache.set(key, c);
  }
  return c;
}

/**
 * Draws a crew member standing on the tile whose top-left is (x, y).
 * `t` is an animation clock in seconds.
 */
export function drawCrew(ctx: Ctx, index: number, x: number, y: number, facing: Facing, pose: Pose, t: number): void {
  const rate = pose === 'run' ? 10 : pose === 'walk' ? 6 : pose === 'cycle' ? 5 : pose === 'type' ? 4 : 1.2;
  const frame = Math.floor(t * rate);
  let bob = 0;
  if (pose === 'walk' || pose === 'run') bob = frame % 2 ? -1 : 0;
  else if (pose === 'lift') bob = Math.floor(t * 1.4) % 2 ? 3 : 0;
  else if (pose === 'stand' || pose === 'type') bob = Math.floor(t * 1.1 + index) % 2 ? 0 : 0;
  const sprite = crewSprite(index, facing, pose === 'lift' ? 'stand' : pose, frame);
  // Shadow
  ctx.fillStyle = 'rgba(10,8,20,0.28)';
  ctx.fillRect(Math.round(x + 3), Math.round(y + 14), 10, 3);
  const sitDrop = pose === 'sit' || pose === 'cycle' ? 3 : 0;
  const sx = Math.round(x + 2);
  const sy = Math.round(y + 16 - sprite.height + bob + sitDrop);
  ctx.drawImage(sprite, sx, sy);
  if (pose === 'lift') {
    rect(ctx, sx - 3, sy + 11, sprite.width + 6, 2, OUTLINE);
    rect(ctx, sx - 2, sy + 11, sprite.width + 4, 1, PAL.metalLight);
    rect(ctx, sx - 4, sy + 9, 3, 6, PAL.dark);
    rect(ctx, sx + sprite.width + 1, sy + 9, 3, 6, PAL.dark);
  }
}

/** A crew member asleep in a vertical bunk whose top-left is (x, y). */
export function drawSleeper(ctx: Ctx, index: number, x: number, y: number, t: number): void {
  const look = CREW_LOOK[index % CREW_LOOK.length];
  // Head on the pillow (seen from above), eyes closed.
  fillEllipse(ctx, x + 3, y - 3, 10, 10, OUTLINE);
  fillEllipse(ctx, x + 4, y - 2, 8, 8, look.skin);
  rect(ctx, x + 4, y - 2, 8, 3, look.hair);
  rect(ctx, x + 5, y + 2, 2, 1, '#17141c');
  rect(ctx, x + 9, y + 2, 2, 1, '#17141c');
  // Blanket, rising and falling slowly.
  const breath = Math.floor(t * 0.8 + index) % 2;
  rect(ctx, x + 2, y + 6, 12, 18 + breath, OUTLINE);
  rect(ctx, x + 3, y + 7, 10, 16 + breath, look.suitDark);
  rect(ctx, x + 3, y + 7, 10, 3, look.suit);
}

// ---------------------------------------------------------------------------
// Equipment
// ---------------------------------------------------------------------------

export interface ObjectContext {
  t: number;
  scrubberOn: boolean;
  processorOn: boolean;
  heaterOn: boolean;
  heatPumpOn: boolean;
  batterySoc: number;
  charging: boolean;
  panelTilt: number;
  daylight: boolean;
  radiatorK: number;
  cabinTempC: number;
  lightsOn: boolean;
  /** Ids of things in use by a crew member (console, treadmill...). */
  inUse: Set<string>;
  /** Bunks with a sleeper in them. */
  sleeping: Set<string>;
  eating: boolean;
}

function led(ctx: Ctx, x: number, y: number, on: boolean, color: string): void {
  rect(ctx, x, y, 2, 2, on ? color : '#2b2f38');
}

function rack(ctx: Ctx, t: Thing, front: string): { x: number; y: number; w: number } {
  // Tall cabinet against the wall: its front face bottom sits on the tile bottom.
  const w = t.w - 2;
  const x = t.x + 1;
  const height = 30;
  const y = t.y + t.h - height - 1;
  box(ctx, x, y, w, 5, height - 5, PAL.metalLight, front);
  return { x, y: y + 5, w };
}

export function drawThing(ctx: Ctx, t: Thing, c: ObjectContext): void {
  const { x, y, w, h } = t;
  switch (t.kind) {
    case 'bunk': {
      box(ctx, x + 1, y - 4, w - 2, h - 2, 6, '#5a6273', '#454c5a');
      rect(ctx, x + 2, y - 3, w - 4, h - 4, '#ece6da');
      rect(ctx, x + 3, y - 2, w - 6, 7, PAL.white);
      if (!c.sleeping.has(t.id)) {
        const look = CREW_LOOK[(t.n ?? 0) % CREW_LOOK.length];
        rect(ctx, x + 2, y + h - 14, w - 4, 8, look.suitDark);
        rect(ctx, x + 2, y + h - 14, w - 4, 2, look.suit);
      }
      break;
    }
    case 'locker': {
      const r = rack(ctx, t, '#8a95a1');
      rect(ctx, r.x + 6, r.y + 4, 1, 18, '#6f7a86');
      rect(ctx, r.x + 3, r.y + 10, 1, 3, OUTLINE);
      rect(ctx, r.x + 9, r.y + 10, 1, 3, OUTLINE);
      break;
    }
    case 'galley': {
      box(ctx, x + 1, y - 6, w - 2, 8, 13, '#c9cfd6', '#9aa4ae');
      const packs = [PAL.amber, PAL.red, PAL.green, PAL.blue, PAL.white];
      for (let i = 0; i < 5; i++) rect(ctx, x + 3 + i * 5, y - 5, 4, 5, packs[i]);
      rect(ctx, x + 15, y + 3, 1, 11, '#7b8591');
      rect(ctx, x + 6, y + 7, 4, 1, OUTLINE);
      rect(ctx, x + 21, y + 7, 4, 1, OUTLINE);
      break;
    }
    case 'table': {
      rect(ctx, x + 8, y + 18, 3, 10, OUTLINE);
      rect(ctx, x + 21, y + 18, 3, 10, OUTLINE);
      fillEllipse(ctx, x + 1, y + 3, w - 2, 21, OUTLINE);
      fillEllipse(ctx, x + 2, y + 6, w - 4, 17, '#a9b1bb');
      fillEllipse(ctx, x + 2, y + 4, w - 4, 16, '#e9ecef');
      if (c.eating) {
        rect(ctx, x + 6, y + 9, 7, 5, '#c97a3a');
        rect(ctx, x + 18, y + 8, 7, 5, PAL.amber);
        rect(ctx, x + 12, y + 14, 7, 4, PAL.green);
      }
      break;
    }
    case 'scrubber': {
      const r = rack(ctx, t, '#b9c3cc');
      for (let i = 0; i < 4; i++) rect(ctx, r.x + 2, r.y + 3 + i * 3, r.w - 4, 1, '#8892a0');
      fillEllipse(ctx, r.x + 2, r.y + 15, 10, 8, '#6f7a86');
      const spin = c.scrubberOn ? Math.floor(c.t * 14) % 2 : 0;
      rect(ctx, r.x + 6, r.y + 15, 2, 8, spin ? '#3b4250' : '#c6cdd4');
      rect(ctx, r.x + 3, r.y + 18, 8, 2, spin ? '#c6cdd4' : '#3b4250');
      led(ctx, r.x + 2, r.y + 1 - 1, c.scrubberOn, PAL.green);
      break;
    }
    case 'waterProcessor': {
      const r = rack(ctx, t, '#a9bfd3');
      rect(ctx, r.x + 2, r.y + 3, r.w - 4, 12, '#14263a');
      const level = c.processorOn ? 4 + (Math.floor(c.t * 3) % 5) : 6;
      rect(ctx, r.x + 2, r.y + 15 - level, r.w - 4, level, PAL.blue);
      rect(ctx, r.x + 2, r.y + 18, r.w - 4, 2, '#7d93a8');
      led(ctx, r.x + 2, r.y + 21, c.processorOn, PAL.blue);
      break;
    }
    case 'o2Tank': {
      const tx = x + 3;
      const top = y + h - 31;
      rect(ctx, tx - 1, top + 3, 12, 28, OUTLINE);
      fillEllipse(ctx, tx - 1, top - 1, 12, 8, OUTLINE);
      rect(ctx, tx, top + 3, 10, 27, '#e7eef1');
      fillEllipse(ctx, tx, top, 10, 7, '#f6fafb');
      rect(ctx, tx, top + 16, 10, 3, PAL.teal);
      rect(ctx, tx + 7, top + 5, 2, 9, '#c9d4d9');
      rect(ctx, tx + 3, top - 3, 4, 3, PAL.metalDark);
      break;
    }
    case 'powerPanel': {
      const r = rack(ctx, t, '#5d6676');
      for (let i = 0; i < 8; i++) rect(ctx, r.x + 2 + (i % 2) * 6, r.y + 3 + Math.floor(i / 2) * 5, 4, 3, '#9aa4ae');
      led(ctx, r.x + 5, r.y + 22, true, c.charging ? PAL.green : PAL.amber);
      break;
    }
    case 'console': {
      // Desk at the east end, screen facing west.
      box(ctx, x + 2, y - 2, w - 3, h - 10, 10, '#5d6676', '#454c5a');
      rect(ctx, x + 4, y + 2, 8, 16, OUTLINE);
      const used = c.inUse.has(t.id);
      rect(ctx, x + 5, y + 3, 6, 14, used ? '#103d3b' : PAL.screen);
      if (used) {
        const n = Math.floor(c.t * 3);
        for (let i = 0; i < 6; i++) rect(ctx, x + 6, y + 4 + i * 2, 1 + ((n + i * 3) % 4), 1, PAL.teal);
      } else rect(ctx, x + 6, y + 4, 2, 1, PAL.tealDark);
      rect(ctx, x + 4, y + 22, 8, 3, '#2b2f38');
      break;
    }
    case 'treadmill': {
      box(ctx, x + 1, y + 3, w - 2, 8, 4, '#3b4250', '#2b2f38');
      rect(ctx, x + 3, y + 4, w - 10, 6, '#1b1d22');
      const off = c.inUse.has(t.id) ? Math.floor(c.t * 24) % 4 : 0;
      for (let xx = x + 3 + off; xx < x + w - 7; xx += 4) rect(ctx, xx, y + 4, 1, 6, '#30343c');
      rect(ctx, x + w - 6, y - 6, 3, 16, OUTLINE);
      rect(ctx, x + w - 5, y - 5, 1, 14, PAL.metal);
      rect(ctx, x + w - 8, y - 8, 7, 4, OUTLINE);
      rect(ctx, x + w - 7, y - 7, 5, 2, c.inUse.has(t.id) ? PAL.green : PAL.dark);
      break;
    }
    case 'cycle': {
      fillEllipse(ctx, x + 3, y + 6, 10, 10, OUTLINE);
      fillEllipse(ctx, x + 4, y + 7, 8, 8, '#6f7a86');
      rect(ctx, x + 7, y - 2, 2, 10, OUTLINE);
      rect(ctx, x + 4, y - 4, 8, 3, OUTLINE);
      rect(ctx, x + 5, y - 3, 6, 1, '#2b2f38');
      break;
    }
    case 'resistive': {
      box(ctx, x + 1, y + 8, w - 2, 4, 3, '#5d6676', '#454c5a');
      rect(ctx, x + 2, y - 10, 2, 20, OUTLINE);
      rect(ctx, x + 12, y - 10, 2, 20, OUTLINE);
      rect(ctx, x + 1, y - 12, w - 2, 3, OUTLINE);
      rect(ctx, x + 2, y - 11, w - 4, 1, PAL.metal);
      break;
    }
    case 'sofa': {
      box(ctx, x + 1, y + 1, w - 2, 7, 4, '#6576a3', '#4f5c82');
      rect(ctx, x, y + 9, w, 7, OUTLINE);
      rect(ctx, x + 1, y + 10, w - 2, 5, '#45507a');
      for (let i = 1; i < 3; i++) rect(ctx, x + i * 16, y + 2, 1, 6, '#4f5c82');
      break;
    }
    case 'porthole': {
      fillEllipse(ctx, x - 1, y - 1, 14, 14, OUTLINE);
      fillEllipse(ctx, x, y, 12, 12, PAL.metal);
      fillEllipse(ctx, x + 2, y + 2, 8, 8, '#060814');
      rect(ctx, x + 4, y + 4, 1, 1, '#ffffff');
      rect(ctx, x + 7, y + 6, 1, 1, '#c8d0ff');
      if (t.id === 'porthole1') {
        rect(ctx, x + 5, y + 3, 2, 2, PAL.blue);
      }
      break;
    }
    case 'climatePanel': {
      rect(ctx, x - 1, y - 1, w + 2, h + 2, OUTLINE);
      rect(ctx, x, y, w, h, '#2b2f38');
      const hot = c.cabinTempC > 26;
      const cold = c.cabinTempC < 19;
      rect(ctx, x + 2, y + 2, w - 4, 4, hot ? PAL.red : cold ? PAL.blue : PAL.green);
      led(ctx, x + 2, y + 7, c.heaterOn, PAL.red);
      led(ctx, x + 6, y + 7, c.heatPumpOn, PAL.amber);
      break;
    }
    case 'lightSwitch': {
      rect(ctx, x - 1, y + 1, w + 2, 9, OUTLINE);
      rect(ctx, x, y + 2, w, 7, PAL.metalLight);
      rect(ctx, x + 2, c.lightsOn ? y + 3 : y + 6, 2, 2, c.lightsOn ? PAL.amber : PAL.dark);
      break;
    }
    case 'suit': {
      rect(ctx, x + 2, y + 5, 12, 15, OUTLINE);
      rect(ctx, x + 3, y + 6, 10, 13, '#eef1f3');
      fillEllipse(ctx, x + 3, y - 2, 10, 10, OUTLINE);
      fillEllipse(ctx, x + 4, y - 1, 8, 8, '#eef1f3');
      rect(ctx, x + 5, y + 1, 6, 3, '#d9a441');
      rect(ctx, x + 3, y + 9, 10, 1, PAL.red);
      break;
    }
    case 'solarArray':
      drawSolarArray(ctx, t, c);
      break;
    case 'battery': {
      box(ctx, x + 2, y + 2, w - 4, 12, h - 18, '#d4d9de', '#8f99a5');
      for (let i = 0; i < 5; i++) rect(ctx, x + 6 + i * 8, y + 4, 4, 9, '#aab3bc');
      // State of charge bar on the front.
      const bw = w - 14;
      rect(ctx, x + 6, y + 19, bw + 2, 6, OUTLINE);
      rect(ctx, x + 7, y + 20, Math.round(bw * c.batterySoc), 4, c.batterySoc < 0.2 ? PAL.red : PAL.green);
      led(ctx, x + w - 8, y + 30, c.charging && Math.floor(c.t * 2) % 2 === 0, PAL.green);
      rect(ctx, x + 6, y + 29, 14, 2, PAL.hullStripe);
      break;
    }
    case 'radiator': {
      rect(ctx, x + 5, y + h - 6, 3, 6, OUTLINE);
      rect(ctx, x + w - 8, y + h - 6, 3, 6, OUTLINE);
      box(ctx, x + 1, y, w - 2, 3, h - 8, '#ffffff', '#e8edf1');
      for (let xx = x + 5; xx < x + w - 3; xx += 4) rect(ctx, xx, y + 5, 1, h - 15, '#c3ccd5');
      const heat = Math.max(0, Math.min(1, (c.radiatorK - 290) / 60));
      if (heat > 0) {
        ctx.fillStyle = `rgba(242,110,40,${0.45 * heat})`;
        ctx.fillRect(x + 1, y + 4, w - 2, h - 13);
      }
      break;
    }
    case 'antenna': {
      rect(ctx, x + 16, y + 14, 4, h - 14, OUTLINE);
      rect(ctx, x + 17, y + 14, 2, h - 15, PAL.metal);
      fillEllipse(ctx, x + 3, y, 30, 20, OUTLINE);
      fillEllipse(ctx, x + 4, y + 1, 28, 18, '#e4e7ea');
      fillEllipse(ctx, x + 9, y + 4, 18, 11, '#c9ced4');
      rect(ctx, x + 17, y + 8, 2, 3, PAL.dark);
      box(ctx, x + 10, y + h - 6, 16, 3, 3, '#9aa4ae', '#6f7a86');
      break;
    }
  }
}

function drawSolarArray(ctx: Ctx, t: Thing, c: ObjectContext): void {
  // North-south single-axis tracker on a mast. Seen from above, the panel's
  // east-west width shrinks with its tilt.
  const cx = t.x + t.w / 2;
  const ground = t.y + t.h;
  rect(ctx, cx - 2, t.y + 12, 4, t.h - 12, OUTLINE);
  rect(ctx, cx - 1, t.y + 12, 2, t.h - 13, PAL.metal);
  box(ctx, cx - 7, ground - 5, 14, 2, 3, PAL.metal, PAL.metalDark);
  const pw = Math.max(6, Math.round((t.w - 4) * Math.abs(Math.cos(c.panelTilt))));
  const px = Math.round(cx - pw / 2);
  const py = t.y;
  const ph = 24;
  rect(ctx, px - 2, py - 2, pw + 4, ph + 4, OUTLINE);
  rect(ctx, px - 1, py - 1, pw + 2, ph + 2, '#b8bec8');
  rect(ctx, px, py, pw, ph, c.daylight ? PAL.solarCellLit : PAL.solarCell);
  for (let yy = py + 4; yy < py + ph; yy += 5) rect(ctx, px, yy, pw, 1, PAL.solarLine);
  for (let xx = px + 5; xx < px + pw; xx += 6) rect(ctx, xx, py, 1, ph, PAL.solarLine);
  if (c.daylight) {
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    ctx.fillRect(px, py, Math.max(1, Math.round(pw / 3)), ph);
  }
  // Tilt edge: the lower edge shows as a thin dark face when tilted.
  if (Math.abs(Math.sin(c.panelTilt)) > 0.2) rect(ctx, px, py + ph, pw, 2, shade(PAL.solarCell, 0.7));
}
