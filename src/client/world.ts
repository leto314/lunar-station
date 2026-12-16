/**
 * World renderer. The world is drawn at 1 world pixel per buffer pixel into a
 * buffer the size of the view, then scaled up by the camera zoom with
 * nearest-neighbour sampling, so everything stays pixel art.
 */

import { KELVIN_OFFSET, trackerTiltRad, type Simulation, type SunSample } from '../engine/index.js';
import {
  capsuleSpan,
  fillCapsule,
  hash2,
  makeCanvas,
  OUTLINE,
  PAL,
  rect,
  shade,
  type Ctx,
} from './art.js';
import {
  AIRLOCK_INNER,
  AIRLOCK_OUTER,
  HAB_INNER,
  HAB_OUTER,
  HULL_FACE,
  inCapsule,
  THINGS,
  TILE,
  WALL_FACE,
  WORLD_H,
  WORLD_W,
  type Capsule,
  type Thing,
} from './base.js';
import type { CrewView } from './crewView.js';
import { drawCrew, drawSleeper, drawThing, type ObjectContext, type Pose } from './sprites.js';

export interface Camera {
  /** World position of the top-left corner of the view. */
  x: number;
  y: number;
  /** Screen pixels per world pixel (integer). */
  zoom: number;
}

const CRATERS: [number, number, number][] = [
  [70, 70, 18],
  [640, 120, 26],
  [760, 300, 12],
  [120, 470, 30],
  [430, 520, 14],
  [300, 470, 7],
  [700, 500, 9],
  [40, 300, 8],
  [520, 40, 6],
  [790, 60, 10],
  [250, 30, 5],
  [560, 470, 5],
];

/** Smooth value noise with cells of `size` pixels (no visible blocks). */
function valueNoise(x: number, y: number, size: number): number {
  const gx = Math.floor(x / size);
  const gy = Math.floor(y / size);
  const fx = x / size - gx;
  const fy = y / size - gy;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const a = hash2(gx + size * 1000, gy);
  const b = hash2(gx + 1 + size * 1000, gy);
  const c = hash2(gx + size * 1000, gy + 1);
  const d = hash2(gx + 1 + size * 1000, gy + 1);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

function renderTerrain(): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(WORLD_W, WORLD_H);
  const img = ctx.createImageData(WORLD_W, WORLD_H);
  const pal = PAL.regolith.map((h) => [1, 3, 5].map((i) => Number.parseInt(h.slice(i, i + 2), 16)));
  for (let y = 0; y < WORLD_H; y++)
    for (let x = 0; x < WORLD_W; x++) {
      const v = valueNoise(x, y, 23) * 0.4 + valueNoise(x, y, 7) * 0.3 + hash2(x, y) * 0.3;
      const i = v < 0.28 ? 0 : v < 0.45 ? 1 : v < 0.62 ? 2 : v < 0.8 ? 3 : 4;
      const o = (y * WORLD_W + x) * 4;
      img.data[o] = pal[i][0];
      img.data[o + 1] = pal[i][1];
      img.data[o + 2] = pal[i][2];
      img.data[o + 3] = 255;
    }
  ctx.putImageData(img, 0, 0);
  for (const [cx, cy, r] of CRATERS) {
    for (let y = -r - 2; y <= r + 2; y++)
      for (let x = -r - 2; x <= r + 2; x++) {
        const d = Math.sqrt(x * x + (y * 1.25) ** 2);
        if (d > r + 2) continue;
        let color: string | null = null;
        if (d <= r - 2) color = x + y < -r * 0.3 ? PAL.craterDark : d > r * 0.6 && x + y > r * 0.3 ? PAL.regolith[3] : PAL.regolith[1];
        else if (d <= r + 2) color = x + y < 0 ? PAL.regolith[0] : PAL.craterLight;
        if (color) rect(ctx, cx + x, cy + y, 1, 1, color);
      }
  }
  for (let i = 0; i < 90; i++) {
    const x = Math.floor(hash2(i, 7) * WORLD_W);
    const y = Math.floor(hash2(i, 13) * WORLD_H);
    const s = hash2(i, 21) < 0.75 ? 2 : 3;
    rect(ctx, x - 1, y - 1, s + 2, s + 1, OUTLINE);
    rect(ctx, x, y, s, s - 1, PAL.regolith[1]);
    rect(ctx, x, y, s - 1, 1, PAL.regolith[4]);
  }
  // Boot prints and rover tracks leading east from the airlock.
  for (let x = AIRLOCK_OUTER.x1 + 4; x < WORLD_W; x += 6) {
    const y = 270 + Math.round(Math.sin(x / 40) * 6);
    rect(ctx, x, y, 2, 1, PAL.regolith[0]);
    rect(ctx, x + 3, y + 4, 2, 1, PAL.regolith[0]);
  }
  for (let x = AIRLOCK_OUTER.x1 + 30; x < WORLD_W; x += 2) {
    rect(ctx, x, 300 + Math.round(Math.sin(x / 90) * 10), 1, 2, PAL.regolith[0]);
    rect(ctx, x, 312 + Math.round(Math.sin(x / 90) * 10), 1, 2, PAL.regolith[0]);
  }
  return c;
}

/** Hull of a cylindrical module: outline, south face, rim, floor, inner wall. */
function renderModule(ctx: Ctx, inner: Capsule, outer: Capsule, floor: (x: number, y: number) => string, wallFace: number): void {
  // Outline and the south face of the hull (its height seen from the camera).
  fillCapsule(ctx, outer.x0 - 1, outer.y0 - 1 + HULL_FACE, outer.x1 + 1, outer.y1 + 1 + HULL_FACE, OUTLINE);
  fillCapsule(ctx, outer.x0, outer.y0 + HULL_FACE, outer.x1, outer.y1 + HULL_FACE, PAL.hullFace);
  for (let y = outer.y0 + HULL_FACE; y < outer.y1 + HULL_FACE; y++) {
    const span = capsuleSpan(outer.x0, outer.y0 + HULL_FACE, outer.x1, outer.y1 + HULL_FACE, y);
    if (!span) continue;
    if (y === outer.y1 + HULL_FACE - 5) rect(ctx, span[0], y, span[1] - span[0], 2, PAL.hullStripe);
    if (y > outer.y1 + HULL_FACE - 3) rect(ctx, span[0], y, span[1] - span[0], 1, PAL.hullFaceDark);
  }
  for (let x = outer.x0 + 24; x < outer.x1 - 16; x += 40) rect(ctx, x, outer.y1, 1, HULL_FACE - 1, PAL.hullFaceDark);
  fillCapsule(ctx, outer.x0 - 1, outer.y0 - 1, outer.x1 + 1, outer.y1 + 1, OUTLINE);
  fillCapsule(ctx, outer.x0, outer.y0, outer.x1, outer.y1, PAL.hull);
  // Rim highlight on the north side.
  for (let x = outer.x0; x < outer.x1; x++)
    for (let y = outer.y0; y < outer.y0 + 3; y++) if (inCapsule(outer, x + 0.5, y + 0.5) && !inCapsule(outer, x + 0.5, y - 1.5)) rect(ctx, x, y, 1, 1, PAL.white);
  // Interior cut-away: floor, then the inner north wall following the curve.
  fillCapsule(ctx, inner.x0 - 1, inner.y0 - 1, inner.x1 + 1, inner.y1 + 1, OUTLINE);
  for (let y = inner.y0; y < inner.y1; y++) {
    const span = capsuleSpan(inner.x0, inner.y0, inner.x1, inner.y1, y);
    if (!span) continue;
    for (let x = span[0]; x < span[1]; x++) rect(ctx, x, y, 1, 1, floor(x, y));
  }
  const r = (inner.y1 - inner.y0) / 2;
  const cy = inner.y0 + r;
  for (let x = inner.x0; x < inner.x1; x++) {
    const cxEnd = x < inner.x0 + r ? inner.x0 + r : x >= inner.x1 - r ? inner.x1 - r : x;
    const dx = x + 0.5 - cxEnd;
    const top = Math.ceil(cy - Math.sqrt(Math.max(0, r * r - dx * dx)));
    const bottom = Math.min(top + wallFace, Math.floor(cy + Math.sqrt(Math.max(0, r * r - dx * dx))));
    if (bottom <= top) continue;
    rect(ctx, x, top, 1, bottom - top, PAL.wallInner);
    rect(ctx, x, bottom - 2, 1, 2, PAL.wallInnerDark);
    rect(ctx, x, bottom, 1, 1, shade(PAL.floorLine, 0.85));
    if (top + 6 < bottom - 2) rect(ctx, x, top + 6, 1, 1, PAL.wallInnerDark);
    if ((x - inner.x0) % 32 === 0) rect(ctx, x, top, 1, bottom - top - 2, PAL.wallInnerDark);
  }
}

function habFloor(x: number, y: number): string {
  const gx = x % TILE;
  const gy = y % TILE;
  if (gx === 0 || gy === 0) return PAL.floorLine;
  const tile = ((x / TILE) | 0) + ((y / TILE) | 0);
  return tile % 2 ? PAL.floor : PAL.floorAlt;
}

function airlockFloor(x: number, y: number): string {
  return ((x >> 3) + (y >> 3)) % 2 ? '#a9b0b8' : '#959ca5';
}

function renderStructure(): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(WORLD_W, WORLD_H);
  renderModule(ctx, AIRLOCK_INNER, AIRLOCK_OUTER, airlockFloor, 12);
  renderModule(ctx, HAB_INNER, HAB_OUTER, habFloor, WALL_FACE);
  // Hatch between the habitat and the airlock.
  const hy = (HAB_INNER.y0 + HAB_INNER.y1) / 2 - 12;
  rect(ctx, HAB_INNER.x1 - 6, hy - 1, AIRLOCK_INNER.x0 - HAB_INNER.x1 + 14, 26, OUTLINE);
  rect(ctx, HAB_INNER.x1 - 5, hy, AIRLOCK_INNER.x0 - HAB_INNER.x1 + 12, 24, '#a9b0b8');
  rect(ctx, HAB_INNER.x1 - 5, hy, 2, 24, PAL.amber);
  rect(ctx, AIRLOCK_INNER.x0 + 5, hy, 2, 24, PAL.amber);
  // Outer hatch of the airlock (closed).
  const ox = AIRLOCK_OUTER.x1 - 10;
  const oy = (AIRLOCK_INNER.y0 + AIRLOCK_INNER.y1) / 2 - 9;
  rect(ctx, ox - 1, oy - 1, 10, 20, OUTLINE);
  rect(ctx, ox, oy, 8, 18, PAL.metal);
  rect(ctx, ox + 3, oy + 7, 2, 4, PAL.amber);
  // Cables and coolant lines on the ground.
  return c;
}

function renderGroundLines(): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(WORLD_W, WORLD_H);
  const cable = (x0: number, y0: number, x1: number, y1: number): void => {
    const xm = x0;
    rect(ctx, Math.min(x0, xm), Math.min(y0, y1), 2, Math.abs(y1 - y0) + 2, '#2a2c33');
    rect(ctx, Math.min(xm, x1), y1, Math.abs(x1 - xm) + 2, 2, '#2a2c33');
  };
  for (const t of THINGS) {
    if (t.kind === 'solarArray') cable(t.x + t.w / 2, t.y + t.h, t.x + t.w / 2, HAB_OUTER.y0);
    if (t.kind === 'battery') cable(t.x + t.w, t.y + 20, HAB_OUTER.x0 + 30, t.y + 20);
    if (t.kind === 'radiator') {
      rect(ctx, t.x + t.w / 2, HAB_OUTER.y1 + HULL_FACE, 2, t.y + t.h - 4 - HAB_OUTER.y1 - HULL_FACE, '#c3ccd5');
    }
  }
  return c;
}

/** Darkness masks: exterior (ground, hull) and interior (inside the modules). */
function renderMasks(): { exterior: HTMLCanvasElement; interior: HTMLCanvasElement } {
  const [ext, e] = makeCanvas(WORLD_W, WORLD_H);
  const [int, i] = makeCanvas(WORLD_W, WORLD_H);
  e.fillStyle = PAL.night;
  e.fillRect(0, 0, WORLD_W, WORLD_H);
  e.globalCompositeOperation = 'destination-out';
  fillCapsule(e, HAB_INNER.x0, HAB_INNER.y0, HAB_INNER.x1, HAB_INNER.y1, '#000');
  fillCapsule(e, AIRLOCK_INNER.x0, AIRLOCK_INNER.y0, AIRLOCK_INNER.x1, AIRLOCK_INNER.y1, '#000');
  fillCapsule(i, HAB_INNER.x0, HAB_INNER.y0, HAB_INNER.x1, HAB_INNER.y1, '#04050b');
  fillCapsule(i, AIRLOCK_INNER.x0, AIRLOCK_INNER.y0, AIRLOCK_INNER.x1, AIRLOCK_INNER.y1, '#04050b');
  return { exterior: ext, interior: int };
}

/** Clickable area of a thing (its drawing rises above its footprint). */
export function hitBox(t: Thing): { x: number; y: number; w: number; h: number } {
  const rise: Partial<Record<Thing['kind'], number>> = {
    scrubber: 16,
    waterProcessor: 16,
    o2Tank: 18,
    powerPanel: 16,
    locker: 16,
    galley: 8,
    bunk: 4,
    console: 4,
    resistive: 12,
    treadmill: 8,
    cycle: 6,
    suit: 4,
    porthole: 0,
  };
  const r = rise[t.kind] ?? 0;
  return { x: t.x, y: t.y - r, w: t.w, h: t.h + r };
}

export class WorldView {
  private readonly terrain = renderTerrain();
  private readonly structure = renderStructure();
  private readonly lines = renderGroundLines();
  private readonly masks = renderMasks();
  private buffer = makeCanvas(1, 1);
  private shadow = makeCanvas(1, 1);

  draw(screen: Ctx, screenW: number, screenH: number, cam: Camera, sim: Simulation, crew: CrewView, t: number, hover: Thing | null, hoverCrew: number | null, selectedCrew: number | null): void {
    const vw = Math.ceil(screenW / cam.zoom);
    const vh = Math.ceil(screenH / cam.zoom);
    if (this.buffer[0].width !== vw || this.buffer[0].height !== vh) {
      this.buffer = makeCanvas(vw, vh);
      this.shadow = makeCanvas(vw, vh);
    }
    const [buf, ctx] = this.buffer;
    const camX = Math.round(cam.x);
    const camY = Math.round(cam.y);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = PAL.space;
    ctx.fillRect(0, 0, vw, vh);
    ctx.setTransform(1, 0, 0, 1, -camX, -camY);

    const s = sim.state;
    const tel = sim.telemetry;
    const sun = tel.sun;
    const lightsPowered = s.tick === 0 || tel.loadAllocatedW[7] >= tel.loadRequestedW[7] - 1e-9;
    const oc: ObjectContext = {
      t,
      scrubberOn: s.air.scrubberRunning && (s.tick === 0 || tel.loadAllocatedW[3] > 0),
      processorOn: s.water.processorRunning && tel.loadAllocatedW[6] > 0,
      heaterOn: tel.heaterW > 1,
      heatPumpOn: tel.loadAllocatedW[4] > 1,
      batterySoc: s.power.batteryJ / (sim.config.battery.capacityKWh * 3.6e6),
      charging: tel.batteryW > 1,
      panelTilt: trackerTiltRad(sun),
      daylight: sun.isDay,
      radiatorK: tel.radiatorTempK,
      cabinTempC: s.thermal.cabinTempK - KELVIN_OFFSET,
      lightsOn: s.settings.lighting !== 'off' && lightsPowered,
      inUse: new Set(),
      sleeping: new Set(),
      eating: false,
    };
    for (const sp of crew.sprites) {
      if (sp.walking) continue;
      if (sp.useThing) oc.inUse.add(sp.useThing);
      if (sp.pose === 'sleep' && sp.useThing) oc.sleeping.add(sp.useThing);
      if (sp.pose === 'eat') oc.eating = true;
    }

    ctx.drawImage(this.terrain, 0, 0);
    ctx.drawImage(this.lines, 0, 0);
    this.drawShadows(ctx, sun, camX, camY, vw, vh);

    const habBottom = HAB_OUTER.y1 + HULL_FACE;
    const outsideThings = THINGS.filter((th) => !th.interior);
    for (const th of outsideThings) if (th.y + th.h <= habBottom) drawThing(ctx, th, oc);
    ctx.drawImage(this.structure, 0, 0);

    // Interior: furniture and crew sorted by depth.
    const drawables: { y: number; draw: () => void }[] = [];
    for (const th of THINGS) if (th.interior) drawables.push({ y: th.y + th.h, draw: () => drawThing(ctx, th, oc) });
    for (const sp of crew.sprites) {
      const px = sp.x * TILE;
      const py = sp.y * TILE;
      if (sp.pose === 'sleep' && !sp.walking) {
        drawables.push({ y: py + 2 * TILE + 0.5, draw: () => drawSleeper(ctx, sp.id, px, py, sp.clock) });
        continue;
      }
      drawables.push({
        y: py + TILE + 0.5,
        draw: () => {
          if (sp.id === selectedCrew || sp.id === hoverCrew) {
            ctx.fillStyle = sp.id === selectedCrew ? 'rgba(54,181,173,0.9)' : 'rgba(255,255,255,0.5)';
            ctx.fillRect(Math.round(px + 2), Math.round(py + 14), 12, 1);
            ctx.fillRect(Math.round(px + 1), Math.round(py + 15), 14, 2);
            ctx.fillRect(Math.round(px + 2), Math.round(py + 17), 12, 1);
          }
          drawCrew(ctx, sp.id, px, py, sp.facing, spritePose(sp.pose, sp.walking, sp.id), sp.clock);
        },
      });
    }
    drawables.sort((a, b) => a.y - b.y);
    for (const d of drawables) d.draw();
    for (const th of outsideThings) if (th.y + th.h > habBottom) drawThing(ctx, th, oc);

    // Lighting: no atmosphere, so the Sun is either up or not; low Sun dims a little.
    const exteriorDark = sun.isDay ? Math.max(0, 0.25 - sun.up * 2) : 0.7;
    if (exteriorDark > 0.01) {
      ctx.globalAlpha = exteriorDark;
      ctx.drawImage(this.masks.exterior, 0, 0);
      ctx.globalAlpha = 1;
    }
    const lights = s.settings.lighting;
    const interiorDark = !lightsPowered || lights === 'off' ? 0.62 : lights === 'dim' ? 0.3 : 0;
    if (interiorDark > 0) {
      ctx.globalAlpha = interiorDark;
      ctx.drawImage(this.masks.interior, 0, 0);
      ctx.globalAlpha = 1;
    }
    // Glowing indicators stay visible in the dark.
    if (interiorDark > 0 || exteriorDark > 0.3) this.drawGlow(ctx, oc);
    for (const sp of crew.sprites) {
      if (sp.pose === 'sleep' && !sp.walking) {
        const k = (sp.clock * 0.6) % 1;
        drawZ(ctx, Math.round(sp.x * TILE + 12 + k * 4), Math.round(sp.y * TILE - 8 - k * 8));
      }
    }

    if (hover) {
      const hb = hitBox(hover);
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      const x0 = hb.x - 2;
      const y0 = hb.y - 2;
      const x1 = hb.x + hb.w + 1;
      const y1 = hb.y + hb.h + 1;
      for (const [cx, cy, dx, dy] of [
        [x0, y0, 1, 1],
        [x1, y0, -1, 1],
        [x0, y1, 1, -1],
        [x1, y1, -1, -1],
      ]) {
        ctx.fillRect(cx, cy, 4 * dx || 1, 1);
        ctx.fillRect(cx, cy, 1, 4 * dy || 1);
        if (dx < 0) ctx.fillRect(cx - 3, cy, 4, 1);
        if (dy < 0) ctx.fillRect(cx, cy - 3, 1, 4);
      }
    }

    screen.imageSmoothingEnabled = false;
    const ox = -(cam.x - camX) * cam.zoom;
    const oy = -(cam.y - camY) * cam.zoom;
    screen.drawImage(buf, 0, 0, vw, vh, Math.round(ox), Math.round(oy), vw * cam.zoom, vh * cam.zoom);
  }

  private drawGlow(ctx: Ctx, oc: ObjectContext): void {
    for (const th of THINGS) {
      if (th.kind === 'console' && oc.inUse.has(th.id)) rect(ctx, th.x + 5, th.y + 3, 6, 14, 'rgba(54,181,173,0.55)');
      if (th.kind === 'scrubber' && oc.scrubberOn) rect(ctx, th.x + 3, th.y + th.h - 30 + 4, 2, 2, PAL.green);
      if (th.kind === 'waterProcessor' && oc.processorOn) rect(ctx, th.x + 3, th.y + th.h - 30 + 25, 2, 2, PAL.blue);
      if (th.kind === 'powerPanel') rect(ctx, th.x + 6, th.y + th.h - 30 + 26, 2, 2, oc.charging ? PAL.green : PAL.amber);
      if (th.kind === 'climatePanel') rect(ctx, th.x + 2, th.y + 2, th.w - 4, 4, 'rgba(108,211,106,0.8)');
      if (th.kind === 'battery') rect(ctx, th.x + 7, th.y + 20, Math.round((th.w - 14) * oc.batterySoc), 4, oc.batterySoc < 0.2 ? PAL.red : PAL.green);
    }
  }

  /** Shadows cast away from the Sun, composited once so overlaps do not stack. */
  private drawShadows(ctx: Ctx, sun: SunSample, camX: number, camY: number, vw: number, vh: number): void {
    if (sun.up <= 0.003) return;
    const [sc, s] = this.shadow;
    s.setTransform(1, 0, 0, 1, 0, 0);
    s.clearRect(0, 0, vw, vh);
    s.setTransform(1, 0, 0, 1, -camX, -camY);
    const tanEl = sun.up / Math.sqrt(Math.max(1e-9, 1 - sun.up * sun.up));
    const horiz = Math.sqrt(sun.east * sun.east + sun.north * sun.north) || 1;
    const ux = -sun.east / horiz;
    const uy = sun.north / horiz;
    const sweep = (height: number, shape: (dx: number, dy: number) => void): void => {
      const len = Math.min(220, height / tanEl);
      const steps = Math.max(1, Math.ceil(len / 2));
      for (let k = 0; k <= steps; k++) shape((ux * len * k) / steps, (uy * len * k) / steps);
    };
    const hab = HAB_OUTER;
    sweep(44, (dx, dy) => fillCapsule(s, Math.round(hab.x0 + dx), Math.round(hab.y0 + 8 + dy), Math.round(hab.x1 + dx), Math.round(hab.y1 + HULL_FACE + dy), '#000'));
    const al = AIRLOCK_OUTER;
    sweep(30, (dx, dy) => fillCapsule(s, Math.round(al.x0 + dx), Math.round(al.y0 + 8 + dy), Math.round(al.x1 + dx), Math.round(al.y1 + HULL_FACE + dy), '#000'));
    for (const t of THINGS) {
      if (t.interior) continue;
      if (t.kind === 'solarArray') {
        // Elevated panel: its shadow is offset, not swept; plus the mast.
        const len = Math.min(220, 34 / tanEl);
        const pw = Math.max(6, Math.round((t.w - 4) * Math.abs(Math.cos(trackerTiltRad(sun)))));
        s.fillStyle = '#000';
        s.fillRect(Math.round(t.x + t.w / 2 - pw / 2 + ux * len), Math.round(t.y + 12 + uy * len), pw, 22);
        sweep(34, (dx, dy) => s.fillRect(Math.round(t.x + t.w / 2 - 1 + dx), Math.round(t.y + t.h - 2 + dy), 3, 3));
      } else {
        const height = t.kind === 'radiator' ? 46 : t.kind === 'antenna' ? 40 : 20;
        sweep(height, (dx, dy) => s.fillRect(Math.round(t.x + 2 + dx), Math.round(t.y + t.h - 8 + dy), t.w - 4, 8));
      }
    }
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 0.32;
    ctx.drawImage(sc, 0, 0);
    ctx.restore();
  }
}

function drawZ(ctx: Ctx, x: number, y: number): void {
  const rows = ['#####', '...#.', '..#..', '.#...', '#####'];
  for (let r = 0; r < 5; r++)
    for (let c = 0; c < 5; c++)
      if (rows[r][c] === '#') {
        rect(ctx, x + c + 1, y + r + 1, 1, 1, OUTLINE);
        rect(ctx, x + c, y + r, 1, 1, '#d6e0ff');
      }
}

function spritePose(pose: string, walking: boolean, id: number): Pose {
  if (walking) return 'walk';
  switch (pose) {
    case 'eat':
    case 'sit':
      return 'sit';
    case 'type':
      return 'type';
    case 'run':
      return 'run';
    case 'cycle':
      return 'cycle';
    case 'lift':
      return 'lift';
    default:
      void id;
      return 'stand';
  }
}

export { WORLD_W, WORLD_H };
