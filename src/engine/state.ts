/**
 * Simulation state. It is plain data (numbers, strings, arrays, objects):
 * it can be hashed, cloned with structuredClone and serialized as JSON.
 * Everything that changes during a run lives here, and nothing else does:
 * the config is constant and the telemetry is derived.
 */

import type { StationConfig } from './config.js';
import { J_PER_KWH, KELVIN_OFFSET, MOLAR_MASS } from './constants.js';
import { massForPressureKg, saturationPressurePa } from './gas.js';
import { createRng, nextInt, uniform, type RngState } from './rng.js';

export const ACTIVITIES = ['sleep', 'eat', 'work', 'exercise', 'rest'] as const;
export type Activity = (typeof ACTIVITIES)[number];

export type LightingMode = 'full' | 'dim' | 'off';
export type ScrubberMode = 'auto' | 'on' | 'off';
export type ProcessorMode = 'auto' | 'off';

/** Player settings, changed through `setSetting` actions. */
export interface Settings {
  thermostatC: number;
  lighting: LightingMode;
  scrubber: ScrubberMode;
  waterProcessor: ProcessorMode;
}

export interface ActivityOverride {
  activity: Activity;
  /** First tick at which the override no longer applies. */
  untilTick: number;
}

export interface CrewMember {
  id: number;
  name: string;
  /** 0 (rested) to 100 (exhausted: falls asleep). A game state only. */
  fatigue: number;
  /** Activity during the last tick. */
  activity: Activity;
  override: ActivityOverride | null;
  /** Activity for each hour of the mission day, 24 entries. */
  schedule: Activity[];
  /** Today's metabolic scale factor (drawn each mission day). */
  dailyMetabolicFactor: number;
}

export interface LedgerFlows {
  /** Cumulative signed inflow through each named boundary. */
  [flow: string]: number;
}

export interface LedgerAccount {
  /** Inventory at tick 0. */
  initial: number;
  flows: LedgerFlows;
}

export type LimitId = 'ppO2Low' | 'ppO2High' | 'ppCO2High' | 'tempLow' | 'tempHigh';

export interface Outcome {
  status: 'running' | 'survived' | 'lost';
  reason: string | null;
  tick: number | null;
}

export interface SimState {
  tick: number;
  rng: { crew: RngState };
  settings: Settings;
  crew: CrewMember[];
  power: { batteryJ: number };
  thermal: {
    cabinTempK: number;
    /** Cabin heat from electrical loads (heater excluded) last tick, W. */
    lastLoadHeatW: number;
  };
  air: { o2Kg: number; n2Kg: number; co2Kg: number; h2oKg: number; scrubberRunning: boolean };
  water: { potableKg: number; wasteKg: number; brineKg: number; processorRunning: boolean };
  stores: { o2TankKg: number; foodKg: number; solidWasteKg: number };
  ledger: { mass: LedgerAccount; energy: LedgerAccount };
  /** Consecutive minutes each game limit has been exceeded. */
  limitMinutes: Record<LimitId, number>;
  outcome: Outcome;
}

export function defaultSettings(): Settings {
  return { thermostatC: 22, lighting: 'full', scrubber: 'auto', waterProcessor: 'auto' };
}

/**
 * Default daily schedule (mission hours 0-23). Exercise hours are staggered
 * so that the crew does not all exercise at once.
 */
export function defaultSchedule(index: number): Activity[] {
  const s: Activity[] = [];
  for (let h = 0; h < 24; h++) {
    let a: Activity;
    if (h === 23 || h < 7) a = 'sleep';
    else if (h === 7 || h === 12 || h === 18) a = 'eat';
    else if (h >= 19) a = 'rest';
    else a = 'work';
    s.push(a);
  }
  const exerciseHour = [17, 16, 13, 15, 14, 10][index % 6];
  s[exerciseHour] = 'exercise';
  return s;
}

export function createInitialState(config: StationConfig, seed: number): SimState {
  const names = [...config.crew.namePool];
  const nameRng = createRng(seed, 'crew-names');
  for (let i = names.length - 1; i > 0; i--) {
    const j = nextInt(nameRng, i + 1);
    [names[i], names[j]] = [names[j], names[i]];
  }

  const crewRng = createRng(seed, 'crew');
  const spread = config.crew.dailyMetabolicSpread;
  const crew: CrewMember[] = [];
  for (let i = 0; i < config.crew.count; i++) {
    crew.push({
      id: i,
      name: names[i],
      fatigue: 10,
      activity: defaultSchedule(i)[Math.floor(config.mission.startClockMinutes / 60)],
      override: null,
      schedule: defaultSchedule(i),
      dailyMetabolicFactor: uniform(crewRng, 1 - spread, 1 + spread),
    });
  }

  const atm = config.atmosphere;
  const v = config.habitat.freeVolumeM3;
  const tempK = atm.initialTempC + KELVIN_OFFSET;
  const ppH2O = atm.initialRh * saturationPressurePa(tempK);
  const ppO2 = atm.o2SetpointKPa * 1000;
  const ppCO2 = atm.initialPpCO2KPa * 1000;
  const ppN2 = atm.totalPressureKPa * 1000 - ppO2 - ppCO2 - ppH2O;
  if (ppN2 <= 0) throw new Error('Invalid station config: atmosphere partial pressures exceed the total pressure');

  const state: SimState = {
    tick: 0,
    rng: { crew: crewRng },
    settings: defaultSettings(),
    crew,
    power: { batteryJ: config.battery.capacityKWh * J_PER_KWH * config.battery.initialSoc },
    // Initial estimate of the load heat for the thermal controller.
    thermal: {
      cabinTempK: tempK,
      lastLoadHeatW: config.loads.avionicsW + config.loads.airFansW + config.loads.thermalLoopW + config.loads.lightingFullW,
    },
    air: {
      o2Kg: massForPressureKg(ppO2, MOLAR_MASS.O2, tempK, v),
      n2Kg: massForPressureKg(ppN2, MOLAR_MASS.N2, tempK, v),
      co2Kg: massForPressureKg(ppCO2, MOLAR_MASS.CO2, tempK, v),
      h2oKg: massForPressureKg(ppH2O, MOLAR_MASS.H2O, tempK, v),
      scrubberRunning: false,
    },
    water: {
      potableKg: config.water.initialPotableKg,
      wasteKg: config.water.initialWasteKg,
      brineKg: 0,
      processorRunning: false,
    },
    stores: { o2TankKg: config.stores.o2TankKg, foodKg: config.stores.foodKg, solidWasteKg: 0 },
    ledger: {
      mass: { initial: 0, flows: { co2Vent: 0 } },
      energy: { initial: 0, flows: { solar: 0, hull: 0, radiator: 0 } },
    },
    limitMinutes: { ppO2Low: 0, ppO2High: 0, ppCO2High: 0, tempLow: 0, tempHigh: 0 },
    outcome: { status: 'running', reason: null, tick: null },
  };
  return state;
}
