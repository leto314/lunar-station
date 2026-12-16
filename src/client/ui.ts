/**
 * HTML interface over the canvas: a top bar that is always visible, and
 * windows that open only when the player clicks something (equipment, an
 * astronaut, a status chip or the Station button).
 */

import {
  ACTIVITIES,
  HABITABILITY,
  J_PER_KWH,
  KELVIN_OFFSET,
  LOADS,
  THERMOSTAT_RANGE_C,
  TICKS_PER_DAY,
  clockMinutes,
  formatClock,
  hourOfDay,
  missionDay,
  pad2,
  type Action,
  type Activity,
  type LoadName,
  type Simulation,
} from '../engine/index.js';
import { CREW_LOOK } from './art.js';
import type { PanelId } from './base.js';
import { crewSprite } from './sprites.js';

/** Game speed: simulated seconds per real second (one tick is 60 s). */
export type Speed = 0 | 15 | 60 | 300 | 1800;

/** Speed buttons: value, label, tooltip. Keys 1 to 4 pick them in order. */
export const SPEEDS: [Speed, string, string][] = [
  [15, 'Slow', 'Slow: one minute every 4 seconds (1)'],
  [60, '▶', 'Normal: one minute per second (2)'],
  [300, '▶▶', 'Fast: one day in about 5 minutes (3)'],
  [1800, '▶▶▶', 'Very fast: one day in 48 seconds (4)'],
];

export interface GameApi {
  readonly sim: Simulation;
  readonly speed: Speed;
  readonly hash: string;
  /** Simulated seconds elapsed inside the current tick. */
  readonly subTickSeconds: number;
  setSpeed(speed: Speed): void;
  nextDay(): void;
  restart(): void;
  /** Saves the run; returns the message to show. */
  save(): string;
  openMenu(): void;
  submit(action: Action): string | null;
  focusCrew(id: number): void;
  selectedCrew: number | null;
}

type WindowId = PanelId | `crew:${number}`;

const ACTIVITY_LABEL: Record<Activity, string> = {
  sleep: 'Sleep',
  eat: 'Meal',
  work: 'Work',
  exercise: 'Exercise',
  rest: 'Free time',
};
export const ACTIVITY_COLOR: Record<Activity, string> = {
  sleep: '#4d63a8',
  eat: '#e0a43c',
  work: '#36b5ad',
  exercise: '#e2533f',
  rest: '#8d93a8',
};
const LOAD_LABEL: Record<LoadName, string> = {
  avionics: 'Avionics and comms',
  airFans: 'Air fans and dehumidifier',
  thermalLoop: 'Coolant pumps',
  scrubber: 'CO2 scrubber',
  heatPump: 'Heat pump',
  heater: 'Heater',
  waterProcessor: 'Water processor',
  lighting: 'Lights',
  workStations: 'Work stations',
};

// ---------------------------------------------------------------------------
// Small DOM helpers
// ---------------------------------------------------------------------------

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function fmt(v: number, d = 1): string {
  return v.toFixed(d);
}

function power(w: number): string {
  return Math.abs(w) >= 1000 ? `${fmt(w / 1000, 2)} kW` : `${Math.round(w)} W`;
}

function duration(hours: number): string {
  if (!Number.isFinite(hours)) return '—';
  if (hours >= 48) return `${fmt(hours / 24)} days`;
  if (hours >= 1) return `${fmt(hours)} h`;
  return `${Math.round(hours * 60)} min`;
}

type Level = 'ok' | 'warn' | 'crit' | '';

/** A window body: elements plus an update function called a few times a second. */
interface Body {
  root: HTMLElement;
  updates: (() => void)[];
}

function body(): Body {
  return { root: el('div', 'win-body'), updates: [] };
}

function section(b: Body, title: string): void {
  b.root.append(el('h3', '', title));
}

function stat(b: Body, label: string, value: () => string, level?: () => Level, hint?: string): void {
  const row = el('div', 'row');
  const l = el('span', 'label', label);
  if (hint) l.title = hint;
  const v = el('span', 'value');
  row.append(l, v);
  b.root.append(row);
  b.updates.push(() => {
    v.textContent = value();
    v.dataset.level = level ? level() : '';
  });
}

function meter(b: Body, label: string, frac: () => number, text: () => string, level: () => Level): void {
  const row = el('div', 'meter-row');
  const top = el('div', 'row');
  const l = el('span', 'label', label);
  const v = el('span', 'value');
  top.append(l, v);
  const bar = el('div', 'meter');
  const fill = el('div', 'fill');
  bar.append(fill);
  row.append(top, bar);
  b.root.append(row);
  b.updates.push(() => {
    v.textContent = text();
    const lv = level();
    v.dataset.level = lv;
    fill.dataset.level = lv;
    fill.style.width = `${Math.max(0, Math.min(1, frac())) * 100}%`;
  });
}

function choice<T extends string>(b: Body, label: string, options: [T, string][], current: () => T, pick: (v: T) => void, hint?: string): void {
  const row = el('div', 'row');
  row.append(el('span', 'label', label));
  const group = el('div', 'seg');
  const buttons = options.map(([v, text]) => {
    const btn = el('button', '', text);
    btn.onclick = () => pick(v);
    group.append(btn);
    return [v, btn] as const;
  });
  row.append(group);
  b.root.append(row);
  if (hint) b.root.append(el('p', 'hint', hint));
  b.updates.push(() => {
    for (const [v, btn] of buttons) btn.classList.toggle('on', current() === v);
  });
}

function note(b: Body, text: () => string): void {
  const p = el('p', 'hint');
  b.root.append(p);
  b.updates.push(() => {
    p.textContent = text();
  });
}

// ---------------------------------------------------------------------------

export class Ui {
  private readonly bar: HTMLElement;
  private readonly win: HTMLElement;
  private readonly winTitle: HTMLElement;
  private winBody: Body | null = null;
  private openId: WindowId | null = null;
  private readonly toastBox: HTMLElement;
  private readonly warnBox: HTMLElement;
  private readonly tooltip: HTMLElement;
  private readonly modal: HTMLElement;
  private readonly barUpdates: (() => void)[] = [];
  private lastUpdate = 0;
  private modalShown = false;

  constructor(
    private readonly game: GameApi,
    root: HTMLElement,
  ) {
    this.bar = el('div', 'topbar');
    this.win = el('div', 'window hidden');
    const head = el('div', 'win-head');
    this.winTitle = el('span', 'win-title');
    const close = el('button', 'close', '×');
    close.onclick = () => this.close();
    head.append(this.winTitle, close);
    this.win.append(head);
    this.toastBox = el('div', 'toasts');
    this.warnBox = el('div', 'warnings');
    this.tooltip = el('div', 'tooltip hidden');
    this.modal = el('div', 'modal hidden');
    root.append(this.bar, this.win, this.toastBox, this.warnBox, this.tooltip, this.modal);
    this.reset();
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') this.close();
    });
  }

  /** Rebuilds the interface for a new run (the crew may have changed). */
  reset(): void {
    this.close();
    this.bar.innerHTML = '';
    this.barUpdates.length = 0;
    this.modalShown = false;
    this.modal.classList.add('hidden');
    this.buildBar();
    this.bar.dataset.crew = String(this.game.sim.config.crew.count);
  }

  // -- top bar --------------------------------------------------------------

  private buildBar(): void {
    const g = this.game;
    const time = el('div', 'bar-group time');
    const day = el('div', 'big');
    const clock = el('div', 'small');
    time.append(day, clock);
    const lunar = el('div', 'bar-group lunar');
    const lunarTop = el('div', 'big');
    const lunarSub = el('div', 'small');
    lunar.append(lunarTop, lunarSub);
    this.barUpdates.push(() => {
      const sim = g.sim;
      const d = Math.min(missionDay(sim.tick) + 1, sim.config.mission.durationDays);
      day.textContent = `Day ${d} / ${sim.config.mission.durationDays}`;
      const secs = sim.running ? Math.floor(g.subTickSeconds) : 0;
      clock.textContent = `Station time ${formatClock(sim.tick, sim.config.mission.startClockMinutes)}:${pad2(secs)}`;
      const sun = sim.telemetry.sun;
      const el_ = (sun.elevationRad * 180) / Math.PI;
      lunarTop.textContent = sun.isDay ? `☀ Lunar day` : `☾ Lunar night`;
      lunarTop.dataset.night = sun.isDay ? '' : '1';
      lunarSub.textContent = `${sun.isDay ? 'Sunset' : 'Sunrise'} in ${duration(sun.hoursToTransition)} · Sun ${fmt(el_)}°`;
    });

    const speed = el('div', 'bar-group speed');
    const speeds: [Speed, string, string][] = [[0, '❚❚', 'Pause (space)'], ...SPEEDS];
    const speedButtons = speeds.map(([sp, text, title]) => {
      const b = el('button', '', text);
      b.title = title;
      b.onclick = () => g.setSpeed(sp);
      speed.append(b);
      return [sp, b] as const;
    });
    const next = el('button', '', '+1 day');
    next.title = 'Skip 24 hours (N)';
    next.onclick = () => g.nextDay();
    speed.append(next);
    this.barUpdates.push(() => {
      for (const [sp, b] of speedButtons) b.classList.toggle('on', g.speed === sp);
    });

    const chips = el('div', 'bar-group chips');
    const chip = (label: string, panel: PanelId, value: () => string, level: () => Level): void => {
      const c = el('button', 'chip');
      const l = el('span', 'chip-label', label);
      const v = el('span', 'chip-value');
      c.append(l, v);
      c.onclick = () => this.open(panel);
      chips.append(c);
      this.barUpdates.push(() => {
        v.textContent = value();
        c.dataset.level = level();
      });
    };
    const sim = (): Simulation => g.sim;
    chip('Battery', 'power', () => `${Math.round(this.soc() * 100)}%`, () => (this.soc() < 0.15 ? 'crit' : this.soc() < 0.3 ? 'warn' : 'ok'));
    chip('Cabin', 'climate', () => `${fmt(sim().state.thermal.cabinTempK - KELVIN_OFFSET)}°C`, () => this.tempLevel());
    chip('CO₂', 'air', () => `${fmt(sim().telemetry.pressures.ppCO2Pa / 1000, 2)} kPa`, () => this.co2Level());
    chip('O₂', 'air', () => `${fmt(sim().telemetry.pressures.ppO2Pa / 1000)} kPa`, () => this.o2Level());
    chip('Water', 'water', () => `${Math.round(sim().state.water.potableKg)} kg`, () => (sim().state.water.potableKg < 30 ? 'crit' : sim().state.water.potableKg < 80 ? 'warn' : 'ok'));

    const crew = el('div', 'bar-group crew');
    g.sim.state.crew.forEach((m) => {
      const b = el('button', 'portrait');
      const c = document.createElement('canvas');
      const sprite = crewSprite(m.id, 'down', 'stand', 0);
      c.width = 24;
      c.height = 24;
      const cx = c.getContext('2d')!;
      cx.imageSmoothingEnabled = false;
      cx.drawImage(sprite, 0, 0, 12, 12, 0, 0, 24, 24);
      const name = el('span', 'portrait-name', m.name);
      const act = el('span', 'portrait-act');
      b.append(c, name, act);
      b.style.setProperty('--suit', CREW_LOOK[m.id % CREW_LOOK.length].suit);
      b.onclick = () => {
        g.focusCrew(m.id);
        this.open(`crew:${m.id}`);
      };
      crew.append(b);
      this.barUpdates.push(() => {
        const cm = g.sim.state.crew[m.id];
        act.textContent = ACTIVITY_LABEL[cm.activity];
        b.classList.toggle('on', this.openId === `crew:${m.id}`);
      });
    });

    const station = el('button', 'station-btn', '⚙ Station');
    station.title = 'Quick settings, mission and conservation ledgers';
    station.onclick = () => this.open('station');

    this.bar.append(time, lunar, speed, chips, crew, station);
  }

  private soc(): number {
    const s = this.game.sim;
    return s.state.power.batteryJ / (s.config.battery.capacityKWh * J_PER_KWH);
  }
  private tempLevel(): Level {
    const t = this.game.sim.state.thermal.cabinTempK - KELVIN_OFFSET;
    const lim = this.game.sim.config.limits;
    if (t < lim.tempMinC + 3 || t > lim.tempMaxC - 2) return 'crit';
    return t < HABITABILITY.tempMinC || t > HABITABILITY.tempMaxC ? 'warn' : 'ok';
  }
  private co2Level(): Level {
    const p = this.game.sim.telemetry.pressures.ppCO2Pa / 1000;
    if (p > this.game.sim.config.limits.ppCO2MaxKPa * 0.75) return 'crit';
    return p > HABITABILITY.ppCO2MaxKPa ? 'warn' : 'ok';
  }
  private o2Level(): Level {
    const p = this.game.sim.telemetry.pressures.ppO2Pa / 1000;
    if (p < this.game.sim.config.limits.ppO2MinKPa + 1.5) return 'crit';
    return p < HABITABILITY.ppO2MinKPa || p > HABITABILITY.ppO2MaxKPa ? 'warn' : 'ok';
  }

  // -- windows -------------------------------------------------------------

  toggle(id: WindowId): void {
    if (this.openId === id) this.close();
    else this.open(id);
  }

  open(id: WindowId): void {
    const b = this.buildWindow(id);
    if (!b) return;
    this.winBody?.root.remove();
    this.winBody = b.body;
    this.winTitle.textContent = b.title;
    this.win.append(b.body.root);
    this.win.classList.remove('hidden');
    this.openId = id;
    if (id.startsWith('crew:')) this.game.selectedCrew = Number(id.slice(5));
    for (const u of b.body.updates) u();
  }

  close(): void {
    this.win.classList.add('hidden');
    this.winBody?.root.remove();
    this.winBody = null;
    this.openId = null;
    this.game.selectedCrew = null;
  }

  private act(action: Action, message: string): void {
    const err = this.game.submit(action);
    this.toast(err ? `Not possible: ${err}` : message);
  }

  private buildWindow(id: WindowId): { title: string; body: Body } | null {
    const g = this.game;
    const sim = (): Simulation => g.sim;
    const tel = () => g.sim.telemetry;
    const st = () => g.sim.state;
    const b = body();

    if (id.startsWith('crew:')) return this.crewWindow(Number(id.slice(5)));

    switch (id) {
      case 'power': {
        meter(b, 'Battery', () => this.soc(), () => `${Math.round(this.soc() * 100)}% · ${Math.round(st().power.batteryJ / J_PER_KWH)} / ${sim().config.battery.capacityKWh} kWh`, () => (this.soc() < 0.15 ? 'crit' : this.soc() < 0.3 ? 'warn' : 'ok'));
        stat(b, 'Battery', () => (tel().batteryW >= 0 ? `charging ${power(tel().batteryW)}` : `discharging ${power(-tel().batteryW)}`), () => (tel().batteryW >= 0 ? 'ok' : 'warn'));
        stat(b, 'Lasts at this rate', () => (tel().batteryW >= 0 ? '—' : duration(st().power.batteryJ / (-tel().batteryW / sim().config.battery.dischargeEfficiency) / 3600)));
        stat(b, 'Solar arrays', () => (tel().solarAvailableW > 0 ? `${power(tel().solarAvailableW)} available` : 'no sunlight'));
        stat(b, 'Sun', () => `${tel().sun.isDay ? 'sets' : 'rises'} in ${duration(tel().sun.hoursToTransition)}`);
        section(b, 'Consumers');
        for (const [i, name] of LOADS.entries()) {
          stat(b, LOAD_LABEL[name], () => {
            const a = tel().loadAllocatedW[i];
            const r = tel().loadRequestedW[i];
            return a + 1e-6 < r ? `${power(a)} of ${power(r)}` : power(a);
          }, () => (tel().loadAllocatedW[i] + 1e-6 < tel().loadRequestedW[i] ? 'crit' : ''));
        }
        stat(b, 'Total', () => power(tel().totalLoadW));
        note(b, () => (tel().powerSatisfaction < 0.999 ? 'Not enough power: the least essential loads are shed first.' : 'The lunar night lasts about 14.8 days: the battery must carry the station alone.'));
        return { title: 'Power', body: b };
      }
      case 'climate': {
        stat(b, 'Cabin temperature', () => `${fmt(st().thermal.cabinTempK - KELVIN_OFFSET)} °C`, () => this.tempLevel());
        const row = el('div', 'row');
        row.append(el('span', 'label', 'Thermostat'));
        const stepper = el('div', 'stepper');
        const minus = el('button', '', '−');
        const val = el('span', 'value');
        const plus = el('button', '', '+');
        stepper.append(minus, val, plus);
        row.append(stepper);
        b.root.append(row);
        const setTo = (v: number): void => {
          if (v < THERMOSTAT_RANGE_C.min || v > THERMOSTAT_RANGE_C.max) return;
          this.act({ type: 'setSetting', setting: 'thermostatC', value: v }, `Thermostat set to ${v} °C`);
        };
        minus.onclick = () => setTo(st().settings.thermostatC - 1);
        plus.onclick = () => setTo(st().settings.thermostatC + 1);
        b.updates.push(() => {
          val.textContent = `${st().settings.thermostatC} °C`;
        });
        stat(b, 'Heater', () => power(tel().heaterW));
        stat(b, 'Heat pump', () => power(tel().loadAllocatedW[4]), undefined, 'Lifts the radiator temperature when the hot ground stops passive cooling');
        stat(b, 'Heat through the hull', () => `${tel().hullHeatW >= 0 ? 'gain' : 'loss'} ${power(Math.abs(tel().hullHeatW))}`);
        section(b, 'Radiators');
        stat(b, 'Rejecting', () => power(tel().radiatorHeatW));
        stat(b, 'Radiator temperature', () => `${Math.round(tel().radiatorTempK)} K`);
        stat(b, 'Sink temperature', () => `${Math.round(tel().radiatorSinkK)} K`, undefined, 'What the radiators see: half ground, half cold sky');
        stat(b, 'Ground temperature', () => `${Math.round(tel().sun.surfaceTempK)} K`);
        note(b, () => 'At lunar noon the ground reaches ~390 K, warmer than the coolant: the heat pump has to work. At night, every watt used ends up as heat.');
        return { title: 'Climate control', body: b };
      }
      case 'air': {
        const lim = sim().config.limits;
        meter(b, 'O₂ partial pressure', () => tel().pressures.ppO2Pa / 1000 / 30, () => `${fmt(tel().pressures.ppO2Pa / 1000)} kPa`, () => this.o2Level());
        meter(b, 'CO₂ partial pressure', () => tel().pressures.ppCO2Pa / 1000 / lim.ppCO2MaxKPa, () => `${fmt(tel().pressures.ppCO2Pa / 1000, 2)} kPa (limit ${lim.ppCO2MaxKPa})`, () => this.co2Level());
        stat(b, 'Humidity', () => `${Math.round(tel().pressures.rh * 100)} %`);
        stat(b, 'Total pressure', () => `${fmt(tel().pressures.totalPa / 1000)} kPa`);
        stat(b, 'O₂ tank', () => `${Math.round(st().stores.o2TankKg)} kg · ${Math.round(st().stores.o2TankKg / (sim().config.crew.count * 0.82))} days`);
        section(b, 'CO₂ scrubber');
        choice(b, 'Mode', [['auto', 'Auto'], ['on', 'On'], ['off', 'Off']], () => st().settings.scrubber, (v) => this.act({ type: 'setSetting', setting: 'scrubber', value: v }, `CO₂ scrubber: ${v}`), `Auto runs it only above ${sim().config.atmosphere.scrubberAutoOnKPa} kPa. Off saves ${power(sim().config.loads.scrubberW)}, but CO₂ builds up within hours.`);
        stat(b, 'Removing', () => `${fmt(tel().co2RemovedKgPerDay, 2)} kg/day`);
        return { title: 'Air', body: b };
      }
      case 'water': {
        stat(b, 'Potable water', () => `${Math.round(st().water.potableKg)} kg`, () => (st().water.potableKg < 30 ? 'crit' : st().water.potableKg < 80 ? 'warn' : 'ok'));
        stat(b, 'Waste water', () => `${Math.round(st().water.wasteKg)} / ${sim().config.water.wasteCapacityKg} kg`, () => (st().water.wasteKg > sim().config.water.wasteCapacityKg ? 'warn' : ''));
        stat(b, 'Brine', () => `${fmt(st().water.brineKg)} kg`);
        section(b, 'Water processor');
        choice(b, 'Mode', [['auto', 'Auto'], ['off', 'Off']], () => st().settings.waterProcessor, (v) => this.act({ type: 'setSetting', setting: 'waterProcessor', value: v }, `Water processor: ${v}`), `Recovers ${Math.round(sim().config.water.recoveryFraction * 100)} % of the waste water for ${power(sim().config.loads.waterProcessorW)}. Off saves power, but drinking water runs down.`);
        stat(b, 'Processing', () => `${fmt(tel().waterProcessedKgPerDay)} kg/day`);
        section(b, 'Food');
        stat(b, 'Food store', () => `${Math.round(st().stores.foodKg)} kg · ${Math.round(st().stores.foodKg / (sim().config.crew.count * 0.62))} days`);
        return { title: 'Water and food', body: b };
      }
      case 'lights': {
        choice(b, 'Lights', [['full', 'Full'], ['dim', 'Dim'], ['off', 'Off']], () => st().settings.lighting, (v) => this.act({ type: 'setSetting', setting: 'lighting', value: v }, `Lights: ${v}`), 'Full 300 W, dim 90 W.');
        stat(b, 'Using', () => power(tel().loadAllocatedW[7]));
        return { title: 'Lights', body: b };
      }
      case 'station': {
        section(b, 'Quick settings');
        choice(b, 'Lights', [['full', 'Full'], ['dim', 'Dim'], ['off', 'Off']], () => st().settings.lighting, (v) => this.act({ type: 'setSetting', setting: 'lighting', value: v }, `Lights: ${v}`));
        choice(b, 'CO₂ scrubber', [['auto', 'Auto'], ['on', 'On'], ['off', 'Off']], () => st().settings.scrubber, (v) => this.act({ type: 'setSetting', setting: 'scrubber', value: v }, `CO₂ scrubber: ${v}`));
        choice(b, 'Water processor', [['auto', 'Auto'], ['off', 'Off']], () => st().settings.waterProcessor, (v) => this.act({ type: 'setSetting', setting: 'waterProcessor', value: v }, `Water processor: ${v}`));
        stat(b, 'Thermostat', () => `${st().settings.thermostatC} °C (climate panel)`);
        section(b, 'Mission');
        stat(b, 'Site', () => `${sim().config.site.name}`);
        stat(b, 'Coordinates', () => `${fmt(sim().config.site.latitudeDeg, 2)}° N, ${fmt(sim().config.site.longitudeDeg, 2)}° E`);
        stat(b, 'Crew', () => `${sim().config.crew.count} astronauts`);
        stat(b, 'Seed', () => `${sim().seed}`);
        stat(b, 'Food / O₂ / water', () => `${Math.round(st().stores.foodKg)} / ${Math.round(st().stores.o2TankKg)} / ${Math.round(st().water.potableKg)} kg`);
        section(b, 'Conservation ledgers');
        stat(b, 'Mass', () => (sim().violations.length ? 'VIOLATION' : `ok · max step error ${sim().conservation.maxTickResidual.mass.toExponential(1)} kg`), () => (sim().violations.length ? 'crit' : 'ok'));
        stat(b, 'Energy', () => (sim().violations.length ? 'VIOLATION' : `ok · max step error ${sim().conservation.maxTickResidual.energy.toExponential(1)} J`), () => (sim().violations.length ? 'crit' : 'ok'));
        stat(b, 'State hash', () => g.hash);
        section(b, 'Controls');
        b.root.append(el('p', 'hint', 'Drag or WASD / arrows to move · wheel or +/− to zoom · click equipment or an astronaut · space pause · 1 to 4 speed · N skip a day · Esc close'));
        section(b, 'Game');
        const buttons = el('div', 'button-row');
        const save = el('button', '', 'Save');
        save.onclick = () => this.toast(g.save());
        const restart = el('button', '', 'Restart');
        restart.title = 'Start this mission again from day 1 (same seed and crew)';
        restart.onclick = () => g.restart();
        const menu = el('button', '', 'Main menu');
        menu.onclick = () => g.openMenu();
        buttons.append(save, restart, menu);
        b.root.append(buttons);
        return { title: 'Station', body: b };
      }
    }
    return null;
  }

  private crewWindow(id: number): { title: string; body: Body } {
    const g = this.game;
    const b = body();
    const m = () => g.sim.state.crew[id];
    const start = () => g.sim.config.mission.startClockMinutes;

    const now = el('div', 'now');
    b.root.append(now);
    b.updates.push(() => {
      const cm = m();
      const tick = g.sim.tick;
      let why: string;
      if (cm.override && tick < cm.override.untilTick) why = `ordered · ${duration((cm.override.untilTick - tick) / 60)} left`;
      else {
        const h = hourOfDay(tick, start());
        let end = h + 1;
        while (end < h + 24 && cm.schedule[end % 24] === cm.activity) end++;
        why = `scheduled until ${pad2(end % 24)}:00`;
      }
      now.innerHTML = '';
      const dot = el('span', 'dot');
      dot.style.background = ACTIVITY_COLOR[cm.activity];
      now.append(dot, el('strong', '', ACTIVITY_LABEL[cm.activity]), el('span', 'why', ` — ${why}`));
    });
    meter(b, 'Fatigue', () => m().fatigue / 100, () => (m().fatigue > 85 ? 'exhausted' : m().fatigue > 60 ? 'tired' : m().fatigue > 30 ? 'fine' : 'rested'), () => (m().fatigue > 85 ? 'crit' : m().fatigue > 60 ? 'warn' : 'ok'));

    section(b, 'Do now (2 hours)');
    const now2 = el('div', 'actions');
    for (const a of ACTIVITIES) {
      const btn = el('button', '', ACTIVITY_LABEL[a]);
      btn.style.setProperty('--c', ACTIVITY_COLOR[a]);
      btn.onclick = () => this.act({ type: 'startActivity', crewId: id, activity: a, durationMinutes: 120 }, `${m().name}: ${ACTIVITY_LABEL[a].toLowerCase()} now`);
      now2.append(btn);
    }
    const back = el('button', 'back', 'Back to schedule');
    back.onclick = () => this.act({ type: 'cancelActivity', crewId: id }, `${m().name} is back on schedule`);
    now2.append(back);
    b.root.append(now2);
    b.updates.push(() => {
      back.style.display = m().override && g.sim.tick < m().override!.untilTick ? '' : 'none';
    });

    section(b, 'Daily schedule');
    const timeline = el('div', 'timeline');
    const cells: HTMLElement[] = [];
    for (let h = 0; h < 24; h++) {
      const c = el('div', 'cell');
      c.title = `${pad2(h)}:00`;
      timeline.append(c);
      cells.push(c);
    }
    const marker = el('div', 'marker');
    timeline.append(marker);
    const ticks = el('div', 'ticks');
    for (const h of [0, 6, 12, 18, 24]) ticks.append(el('span', '', `${pad2(h)}:00`));
    b.root.append(timeline, ticks);
    const legend = el('div', 'legend');
    for (const a of ACTIVITIES) {
      const item = el('span');
      const dot = el('span', 'dot');
      dot.style.background = ACTIVITY_COLOR[a];
      item.append(dot, document.createTextNode(ACTIVITY_LABEL[a]));
      legend.append(item);
    }
    b.root.append(legend);

    const list = el('div', 'segments');
    b.root.append(list);
    let lastKey = '';
    b.updates.push(() => {
      const cm = m();
      cm.schedule.forEach((a, h) => {
        cells[h].style.background = ACTIVITY_COLOR[a];
      });
      const minutes = clockMinutes(g.sim.tick, start());
      marker.style.left = `${(minutes / 1440) * 100}%`;
      const key = cm.schedule.join(',');
      if (key === lastKey) return;
      lastKey = key;
      list.innerHTML = '';
      // Group consecutive hours, starting from the wake-up hour for readability.
      let h0 = 0;
      while (h0 < 24 && cm.schedule[h0] === cm.schedule[23]) h0++;
      if (h0 === 24) h0 = 0;
      for (let i = 0; i < 24; ) {
        const h = (h0 + i) % 24;
        const a = cm.schedule[h];
        let n = 1;
        while (i + n < 24 && cm.schedule[(h0 + i + n) % 24] === a) n++;
        const rowEl = el('div', 'segment');
        const dot = el('span', 'dot');
        dot.style.background = ACTIVITY_COLOR[a];
        rowEl.append(dot, el('span', 'seg-time', `${pad2(h)}:00 – ${pad2((h + n) % 24)}:00`), el('span', '', ACTIVITY_LABEL[a]));
        list.append(rowEl);
        i += n;
      }
    });

    const edit = el('details', 'edit');
    edit.append(el('summary', '', 'Edit hours'));
    const grid = el('div', 'hour-grid');
    const selects: HTMLSelectElement[] = [];
    for (let h = 0; h < 24; h++) {
      const cellEl = el('label', 'hour');
      cellEl.append(el('span', '', `${pad2(h)}:00`));
      const sel = el('select');
      for (const a of ACTIVITIES) {
        const o = el('option', '', ACTIVITY_LABEL[a]);
        o.value = a;
        sel.append(o);
      }
      sel.onchange = () => this.act({ type: 'setSchedule', crewId: id, hour: h, activity: sel.value as Activity }, `${m().name}: ${pad2(h)}:00 is now ${ACTIVITY_LABEL[sel.value as Activity].toLowerCase()}`);
      cellEl.append(sel);
      grid.append(cellEl);
      selects.push(sel);
    }
    edit.append(grid);
    b.root.append(edit);
    b.updates.push(() => {
      selects.forEach((sel, h) => {
        if (document.activeElement !== sel) sel.value = m().schedule[h];
      });
    });
    b.root.append(el('p', 'hint', 'Changes apply from the next simulated minute. Fatigue at 100 forces 8 hours of sleep.'));
    return { title: m().name, body: b };
  }

  // -- feedback ------------------------------------------------------------

  toast(text: string): void {
    const t = el('div', 'toast', text);
    this.toastBox.append(t);
    setTimeout(() => t.classList.add('fade'), 2200);
    setTimeout(() => t.remove(), 2800);
  }

  showTooltip(text: string | null, x: number, y: number): void {
    if (!text) {
      this.tooltip.classList.add('hidden');
      return;
    }
    this.tooltip.textContent = text;
    this.tooltip.style.left = `${x + 14}px`;
    this.tooltip.style.top = `${y + 14}px`;
    this.tooltip.classList.remove('hidden');
  }

  private warnings(): string[] {
    const sim = this.game.sim;
    const s = sim.state;
    const tel = sim.telemetry;
    const out: string[] = [];
    if (this.soc() < 0.2) out.push('Battery low');
    if (tel.powerSatisfaction < 0.999) out.push('Loads shed');
    if (this.co2Level() !== 'ok') out.push('CO₂ high');
    if (this.o2Level() !== 'ok') out.push('O₂ out of range');
    if (this.tempLevel() !== 'ok') out.push(s.thermal.cabinTempK - KELVIN_OFFSET < 20 ? 'Cabin cold' : 'Cabin hot');
    if (s.water.potableKg < 80) out.push('Drinking water low');
    if (s.water.wasteKg > sim.config.water.wasteCapacityKg) out.push('Waste tank full');
    return out;
  }

  /** Called every frame; refreshes the visible values a few times a second. */
  update(now: number): void {
    if (now - this.lastUpdate < 200) return;
    this.lastUpdate = now;
    for (const u of this.barUpdates) u();
    if (this.winBody) for (const u of this.winBody.updates) u();
    const w = this.warnings();
    this.warnBox.innerHTML = '';
    for (const text of w) this.warnBox.append(el('span', 'warn', `⚠ ${text}`));

    const o = this.game.sim.state.outcome;
    if (o.status !== 'running' && !this.modalShown) {
      this.modalShown = true;
      this.modal.innerHTML = '';
      const card = el('div', 'card');
      card.dataset.status = o.status;
      card.append(el('h2', '', o.status === 'lost' ? 'Station lost' : 'Mission complete'));
      const tick = o.tick ?? this.game.sim.tick;
      card.append(
        el(
          'p',
          '',
          o.status === 'lost'
            ? `${(o.reason ?? '').replace(/^./, (c) => c.toUpperCase())}, on day ${Math.floor(tick / TICKS_PER_DAY) + 1} at ${formatClock(tick, this.game.sim.config.mission.startClockMinutes)}.`
            : `The crew held on for ${this.game.sim.config.mission.durationDays} days.`,
        ),
      );
      const buttons = el('div', 'button-row');
      const again = el('button', '', 'Restart mission');
      again.onclick = () => this.game.restart();
      const menu = el('button', '', 'Main menu');
      menu.onclick = () => this.game.openMenu();
      buttons.append(again, menu);
      card.append(buttons);
      this.modal.append(card);
      this.modal.classList.remove('hidden');
    } else if (o.status === 'running' && this.modalShown) {
      this.modalShown = false;
      this.modal.classList.add('hidden');
    }
  }
}
