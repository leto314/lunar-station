/**
 * Crew: activities, metabolic consumption and fatigue.
 *
 * Each crew member is a mass-neutral pass-through: it takes O2 from the cabin,
 * potable water and food from the stores, and returns CO2 and water vapor to
 * the cabin, urine to the waste water tank and feces to the solid waste
 * store. The chemical energy of the food eaten becomes metabolic heat in the
 * cabin. Fatigue is a game state, not a medical model.
 */

import type { StationConfig } from './config.js';
import { CREW_PER_DAY, FOOD_ENERGY_J_PER_KG } from './constants.js';
import { uniform } from './rng.js';
import type { Activity, CrewMember, SimState } from './state.js';
import { hourOfDay, TICKS_PER_DAY, TICKS_PER_HOUR } from './time.js';

/**
 * Metabolic scale per activity. Over the default schedule (8 h sleep, 3 h
 * meals, 9 h work, 1 h exercise, 3 h rest) the average is 0.996, so the daily
 * totals stay at the reference values of `CREW_PER_DAY`.
 */
export const METABOLIC_FACTOR: Record<Activity, number> = {
  sleep: 0.75,
  eat: 1.0,
  work: 1.1,
  exercise: 2.0,
  rest: 1.0,
};

/** Fatigue change per hour of each activity (game tuning). */
export const FATIGUE_PER_HOUR: Record<Activity, number> = {
  sleep: -14,
  eat: 1.5,
  work: 4,
  exercise: 8,
  rest: 1.5,
};

export const FATIGUE_MAX = 100;
/** Hours of sleep forced on a crew member who reaches maximum fatigue. */
export const FORCED_SLEEP_HOURS = 8;

/** What the crew did during one tick (totals over all members). */
export interface CrewTickResult {
  o2Kg: number;
  foodKg: number;
  waterKg: number;
  co2Kg: number;
  vaporKg: number;
  urineKg: number;
  fecesKg: number;
  metabolicJ: number;
  working: number;
  /** A stock could not cover the demand this tick. */
  waterShort: boolean;
  foodShort: boolean;
}

export function createCrewTickResult(): CrewTickResult {
  return {
    o2Kg: 0,
    foodKg: 0,
    waterKg: 0,
    co2Kg: 0,
    vaporKg: 0,
    urineKg: 0,
    fecesKg: 0,
    metabolicJ: 0,
    working: 0,
    waterShort: false,
    foodShort: false,
  };
}

/** Activity a crew member performs at `tick` (override first, then schedule). */
export function activityAt(member: CrewMember, tick: number, startClockMinutes: number): Activity {
  if (member.override && tick < member.override.untilTick) return member.override.activity;
  return member.schedule[hourOfDay(tick, startClockMinutes)];
}

const PER_TICK = 1 / TICKS_PER_DAY;

export function stepCrew(state: SimState, config: StationConfig, out: CrewTickResult): void {
  const tick = state.tick;
  out.o2Kg = out.foodKg = out.waterKg = 0;
  out.co2Kg = out.vaporKg = out.urineKg = out.fecesKg = 0;
  out.metabolicJ = 0;
  out.working = 0;
  out.waterShort = out.foodShort = false;

  if (tick > 0 && tick % TICKS_PER_DAY === 0) {
    const spread = config.crew.dailyMetabolicSpread;
    for (const m of state.crew) m.dailyMetabolicFactor = uniform(state.rng.crew, 1 - spread, 1 + spread);
  }

  for (const m of state.crew) {
    if (m.override && tick >= m.override.untilTick) m.override = null;
    if (m.fatigue >= FATIGUE_MAX && !(m.override && m.override.activity === 'sleep')) {
      m.override = { activity: 'sleep', untilTick: tick + FORCED_SLEEP_HOURS * TICKS_PER_HOUR };
    }
    const activity = activityAt(m, tick, config.mission.startClockMinutes);
    m.activity = activity;
    if (activity === 'work') out.working++;

    const f = METABOLIC_FACTOR[activity] * m.dailyMetabolicFactor * PER_TICK;
    const needO2 = CREW_PER_DAY.o2ConsumedKg * f;
    const needFood = CREW_PER_DAY.foodSolidsKg * f;
    const needWater = CREW_PER_DAY.waterIntakeKg * f;

    // Supply ratio: the most limiting stock scales the whole metabolism, so
    // inputs and outputs stay balanced even when a stock runs out.
    let r = 1;
    if (state.air.o2Kg < needO2) r = Math.min(r, state.air.o2Kg / needO2);
    if (state.stores.foodKg < needFood) {
      r = Math.min(r, state.stores.foodKg / needFood);
      out.foodShort = true;
    }
    if (state.water.potableKg < needWater) {
      r = Math.min(r, state.water.potableKg / needWater);
      out.waterShort = true;
    }

    const o2 = needO2 * r;
    const food = needFood * r;
    const water = needWater * r;
    const co2 = CREW_PER_DAY.co2ProducedKg * f * r;
    const urine = CREW_PER_DAY.urineKg * f * r;
    const feces = CREW_PER_DAY.fecesKg * f * r;
    // Vapor closes the balance exactly (see CREW_VAPOR_PER_DAY_KG).
    const vapor = o2 + food + water - co2 - urine - feces;

    state.air.o2Kg -= o2;
    state.stores.foodKg -= food;
    state.water.potableKg -= water;
    state.air.co2Kg += co2;
    state.air.h2oKg += vapor;
    state.water.wasteKg += urine;
    state.stores.solidWasteKg += feces;

    out.o2Kg += o2;
    out.foodKg += food;
    out.waterKg += water;
    out.co2Kg += co2;
    out.vaporKg += vapor;
    out.urineKg += urine;
    out.fecesKg += feces;
    out.metabolicJ += food * FOOD_ENERGY_J_PER_KG;

    m.fatigue += FATIGUE_PER_HOUR[activity] / TICKS_PER_HOUR;
    if (m.fatigue < 0) m.fatigue = 0;
    if (m.fatigue > FATIGUE_MAX) m.fatigue = FATIGUE_MAX;
  }
}
