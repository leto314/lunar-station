/**
 * Browser client: runs the engine live, draws the base on a full-window
 * canvas with a movable camera, and shows the HTML interface on top.
 *
 * Time: one tick is one simulated minute. At normal speed a tick runs every
 * real second; the other speeds only change how many ticks run per second,
 * never what a tick does, so the run stays deterministic.
 * URL parameter: ?seed=123 pre-fills the seed of a new simulation.
 */

import { missionDay, Simulation, TICKS_PER_DAY, type Action } from '../engine/index.js';
import { HAB_INNER, layoutBase, THINGS, type Thing } from './base.js';
import { CrewView } from './crewView.js';
import { Menu } from './menu.js';
import { AUTOSAVE_ID, loadGame, newSaveId, newSimulation, saveGame, type MissionSetup, type SaveData } from './saves.js';
import './style.css';
import { SPEEDS, Ui, type GameApi, type Speed } from './ui.js';
import { hitBox, WORLD_H, WORLD_W, WorldView, type Camera } from './world.js';

const canvas = document.getElementById('screen') as HTMLCanvasElement;
const ctx = canvas.getContext('2d')!;

const params = new URLSearchParams(window.location.search);
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seedPrefill = Number.isInteger(seedParam) && seedParam >= 0 ? seedParam : null;

/** Most ticks run in one frame (keeps a slow frame from freezing the page). */
const MAX_TICKS_PER_FRAME = 240;

const world = new WorldView();
const crewView = new CrewView();
const cam: Camera = { x: 0, y: 0, zoom: 3 };

function resize(): void {
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
  clampCamera();
}

function clampCamera(): void {
  const vw = canvas.width / cam.zoom;
  const vh = canvas.height / cam.zoom;
  const margin = 40;
  cam.x = vw >= WORLD_W ? (WORLD_W - vw) / 2 : Math.max(-margin, Math.min(WORLD_W - vw + margin, cam.x));
  cam.y = vh >= WORLD_H ? (WORLD_H - vh) / 2 : Math.max(-margin - 30, Math.min(WORLD_H - vh + margin, cam.y));
}

function centerOn(wx: number, wy: number): void {
  cam.x = wx - canvas.width / cam.zoom / 2;
  cam.y = wy - canvas.height / cam.zoom / 2;
  clampCamera();
}

function setZoom(z: number, sx = canvas.width / 2, sy = canvas.height / 2): void {
  const nz = Math.max(1, Math.min(6, z));
  if (nz === cam.zoom) return;
  const wx = cam.x + sx / cam.zoom;
  const wy = cam.y + sy / cam.zoom;
  cam.zoom = nz;
  cam.x = wx - sx / nz;
  cam.y = wy - sy / nz;
  clampCamera();
}

class Game implements GameApi {
  setup: MissionSetup = { seed: seedPrefill ?? 1, crewCount: 3 };
  sim: Simulation = newSimulation(this.setup);
  speed: Speed = 60;
  /** Speed to resume with after a pause. */
  lastSpeed: Speed = 60;
  /** False until the player starts or loads a mission from the menu. */
  active = false;
  selectedCrew: number | null = null;
  hash = '';
  private accumulator = 0;
  private hashAge = Infinity;
  private lastSavedDay = 0;

  get subTickSeconds(): number {
    return this.accumulator;
  }

  setSpeed(speed: Speed): void {
    if (speed !== 0) this.lastSpeed = speed;
    this.speed = speed;
  }

  togglePause(): void {
    this.setSpeed(this.speed === 0 ? this.lastSpeed : 0);
  }

  nextDay(): void {
    const target = this.sim.tick + TICKS_PER_DAY;
    while (this.sim.tick < target && this.sim.step());
    this.accumulator = 0;
    this.hashAge = Infinity;
  }

  /** Switches to another run (new, restarted or loaded). */
  private use(sim: Simulation, setup: MissionSetup): void {
    this.setup = setup;
    this.sim = sim;
    this.accumulator = 0;
    this.hashAge = Infinity;
    this.lastSavedDay = missionDay(sim.tick);
    this.active = true;
    layoutBase(setup.crewCount);
    crewView.reset(sim);
    ui.reset();
    menu.close();
    centerOnBase();
  }

  start(setup: MissionSetup): void {
    this.use(newSimulation(setup), setup);
    this.setSpeed(60);
    this.autosave();
  }

  load(save: SaveData): void {
    menu.busy(`Replaying ${save.log.length} decisions up to day ${missionDay(save.tick) + 1}…`);
    // Let the message paint before the replay blocks the page.
    setTimeout(() => {
      const { sim, matches } = loadGame(save);
      this.use(sim, { seed: save.seed, crewCount: save.crewCount });
      this.setSpeed(0);
      ui.toast(matches ? 'Game loaded (paused)' : 'Loaded, but the replay differs from the save: it was made with another version.');
    }, 30);
  }

  restart(): void {
    this.start(this.setup);
  }

  save(): string {
    const day = missionDay(this.sim.tick) + 1;
    const s = saveGame(this.sim, this.setup.crewCount, newSaveId(), `Day ${day}`);
    return s ? `Saved: day ${day}` : 'Could not save (browser storage unavailable)';
  }

  autosave(): void {
    if (this.active) saveGame(this.sim, this.setup.crewCount, AUTOSAVE_ID, 'Autosave');
  }

  openMenu(): void {
    this.autosave();
    this.setSpeed(0);
    ui.close();
    menu.open();
  }

  submit(action: Action): string | null {
    const r = this.sim.submit(action);
    return r.ok ? null : r.error;
  }

  focusCrew(id: number): void {
    const sp = crewView.sprites[id];
    if (sp) centerOn(sp.x * 16 + 8, sp.y * 16);
  }

  update(dt: number): void {
    if (this.active && !menu.isOpen && this.sim.running && this.speed > 0) {
      // Simulated seconds owed; each whole 60 s runs one tick.
      this.accumulator += dt * this.speed;
      let budget = MAX_TICKS_PER_FRAME;
      while (this.accumulator >= 60 && budget-- > 0 && this.sim.step()) this.accumulator -= 60;
      // Too far behind (or the run ended): drop the backlog rather than catch up.
      if (this.accumulator >= 60) this.accumulator = this.accumulator % 60;
      const day = missionDay(this.sim.tick);
      if (day !== this.lastSavedDay) {
        this.lastSavedDay = day;
        this.autosave();
      }
    }
    this.hashAge += dt;
    if (this.hashAge > 0.5) {
      this.hash = this.sim.hash();
      this.hashAge = 0;
    }
  }
}

function centerOnBase(): void {
  centerOn((HAB_INNER.x0 + HAB_INNER.x1) / 2 + 20, (HAB_INNER.y0 + HAB_INNER.y1) / 2 - 36);
}

const game = new Game();
const ui = new Ui(game, document.body);
const menu = new Menu(
  document.body,
  {
    start: (setup) => game.start(setup),
    load: (save) => game.load(save),
    get resume() {
      return game.active && game.sim.running ? () => menu.close() : null;
    },
  },
  seedPrefill,
);
crewView.reset(game.sim);
resize();
centerOnBase();
window.addEventListener('resize', resize);
window.addEventListener('pagehide', () => game.autosave());
menu.open();

// -- picking ----------------------------------------------------------------

function toWorld(sx: number, sy: number): [number, number] {
  return [cam.x + sx / cam.zoom, cam.y + sy / cam.zoom];
}

function pick(sx: number, sy: number): { crew: number } | { thing: Thing } | null {
  const [wx, wy] = toWorld(sx, sy);
  const c = crewView.pick(wx, wy);
  if (c !== null) return { crew: c };
  for (const t of [...THINGS].reverse()) {
    if (!t.panel) continue;
    const hb = hitBox(t);
    if (wx >= hb.x && wx < hb.x + hb.w && wy >= hb.y && wy < hb.y + hb.h) return { thing: t };
  }
  return null;
}

let hoverThing: Thing | null = null;
let hoverCrew: number | null = null;
let drag: { sx: number; sy: number; cx: number; cy: number; moved: boolean } | null = null;

canvas.addEventListener('mousedown', (e) => {
  if (e.button !== 0) return;
  drag = { sx: e.clientX, sy: e.clientY, cx: cam.x, cy: cam.y, moved: false };
});
window.addEventListener('mousemove', (e) => {
  if (drag) {
    const dx = e.clientX - drag.sx;
    const dy = e.clientY - drag.sy;
    if (Math.abs(dx) + Math.abs(dy) > 4) drag.moved = true;
    if (drag.moved) {
      cam.x = drag.cx - dx / cam.zoom;
      cam.y = drag.cy - dy / cam.zoom;
      clampCamera();
      canvas.classList.add('dragging');
      ui.showTooltip(null, 0, 0);
      return;
    }
  }
  if (e.target !== canvas) {
    hoverThing = null;
    hoverCrew = null;
    ui.showTooltip(null, 0, 0);
    return;
  }
  const p = pick(e.clientX, e.clientY);
  hoverThing = p && 'thing' in p ? p.thing : null;
  hoverCrew = p && 'crew' in p ? p.crew : null;
  canvas.classList.toggle('pointer', p !== null);
  const label = hoverThing ? hoverThing.label : hoverCrew !== null ? game.sim.state.crew[hoverCrew].name : null;
  ui.showTooltip(label, e.clientX, e.clientY);
});
window.addEventListener('mouseup', (e) => {
  const d = drag;
  drag = null;
  canvas.classList.remove('dragging');
  if (!d || d.moved || e.target !== canvas) return;
  const p = pick(e.clientX, e.clientY);
  if (!p) return;
  if ('crew' in p) ui.open(`crew:${p.crew}`);
  else if (p.thing.panel) ui.toggle(p.thing.panel);
});
canvas.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    setZoom(cam.zoom + (e.deltaY < 0 ? 1 : -1), e.clientX, e.clientY);
  },
  { passive: false },
);

const keys = new Set<string>();
window.addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLSelectElement || e.target instanceof HTMLInputElement) return;
  if (menu.isOpen || !game.active) return;
  keys.add(e.key.toLowerCase());
  const speedKey = SPEEDS[Number(e.key) - 1];
  if (e.key === ' ') {
    game.togglePause();
    e.preventDefault();
  } else if (speedKey) game.setSpeed(speedKey[0]);
  else if (e.key === 'n' || e.key === 'N') game.nextDay();
  else if (e.key === '+' || e.key === '=') setZoom(cam.zoom + 1);
  else if (e.key === '-') setZoom(cam.zoom - 1);
});
window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
window.addEventListener('blur', () => keys.clear());

// -- loop -------------------------------------------------------------------

let last = performance.now();
let clock = 0;
function frame(now: number): void {
  const dt = Math.min(0.25, (now - last) / 1000);
  last = now;
  clock += dt;

  const pan = (300 / cam.zoom) * dt;
  if (keys.has('arrowleft') || keys.has('a') || keys.has('q')) cam.x -= pan;
  if (keys.has('arrowright') || keys.has('d')) cam.x += pan;
  if (keys.has('arrowup') || keys.has('w') || keys.has('z')) cam.y -= pan;
  if (keys.has('arrowdown') || keys.has('s')) cam.y += pan;
  clampCamera();

  game.update(dt);
  // Walk faster when time runs fast, so moves still finish between changes of place.
  crewView.update(dt, game.sim, Math.max(1, Math.sqrt(game.speed / 60)));
  world.draw(ctx, canvas.width, canvas.height, cam, game.sim, crewView, clock, hoverThing, hoverCrew, game.selectedCrew);
  ui.update(now);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
