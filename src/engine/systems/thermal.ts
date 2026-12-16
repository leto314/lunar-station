/**
 * Thermal control: one cabin heat node, heat through the insulated hull,
 * an electric heater, and a coolant loop rejecting heat through radiators,
 * with a heat pump when the radiators alone cannot reject enough (lunar noon
 * at the equator: the hot ground makes the radiator sink warmer than the
 * coolant loop).
 */

import type { StationConfig } from '../config.js';
import { KELVIN_OFFSET, STEFAN_BOLTZMANN } from '../constants.js';
import { post, type TickFlows } from '../ledger.js';
import type { SimState } from '../state.js';
import { LOAD_INDEX, type Telemetry } from '../telemetry.js';
import { TICK_SECONDS } from '../time.js';
import { servedFraction } from './power.js';

function pow4(x: number): number {
  const x2 = x * x;
  return x2 * x2;
}

/** Controller decisions taken before power allocation (transient). */
export interface ThermalPlan {
  hullHeatW: number;
  sinkK: number;
  /** Heat the loop removes without the heat pump. */
  passiveRemovalW: number;
  /** Heat the loop removes with the heat pump fully powered. */
  fullRemovalW: number;
  radiatorTempK: number;
}

export function createThermalPlan(): ThermalPlan {
  return { hullHeatW: 0, sinkK: 0, passiveRemovalW: 0, fullRemovalW: 0, radiatorTempK: 0 };
}

/**
 * Decides heater power, heat to remove and heat pump power; writes the
 * heater and heat pump requests into the telemetry.
 */
export function planThermal(state: SimState, config: StationConfig, tel: Telemetry, plan: ThermalPlan): void {
  const h = config.habitat;
  const th = config.thermal;
  const tCabin = state.thermal.cabinTempK;
  const tSurf4 = pow4(tel.sun.surfaceTempK);

  // Hull: radiative exchange through the MLI with an environment that is
  // part ground (view factor) and part cold sky.
  const envT4 = h.groundViewFactor * tSurf4;
  plan.hullHeatW = h.mliEffectiveEmittance * STEFAN_BOLTZMANN * h.mliAreaM2 * (envT4 - pow4(tCabin));

  // Proportional controller on the cabin temperature. The load heat of the
  // previous tick is the estimate for this one (one-tick lag).
  const setpointK = state.settings.thermostatC + KELVIN_OFFSET;
  const gains = tel.crew.metabolicJ / TICK_SECONDS + state.thermal.lastLoadHeatW + plan.hullHeatW;
  const need = -gains - (h.heatCapacityJPerK * (tCabin - setpointK)) / th.controlTimeConstantS;

  const heaterW = need > 0 ? Math.min(need, config.loads.heaterMaxW) : 0;
  let removeW = need < 0 ? -need : 0;

  // Radiators: vertical, half ground view, edge-on to the Sun near the equator.
  const k = th.radiatorEmissivity * STEFAN_BOLTZMANN * th.radiatorAreaM2;
  const sinkT4 = th.radiatorGroundViewFactor * tSurf4;
  plan.sinkK = Math.sqrt(Math.sqrt(sinkT4));
  const tLoop = th.loopTempK;
  const passive = Math.max(0, k * (pow4(tLoop) - sinkT4));
  plan.passiveRemovalW = Math.min(passive, removeW);
  plan.radiatorTempK = tLoop;

  let heatPumpW = 0;
  if (removeW > passive) {
    // Find the radiator (hot side) temperature T where the radiator rejects
    // the removed heat plus the heat pump work: k (T^4 - Ts^4) = Q (1 + 1/COP),
    // with COP = eta * Tloop / (T - Tloop).
    const eta = th.heatPumpCarnotFraction;
    const invCop = (t: number): number => (t - tLoop) / (eta * tLoop);
    const f = (t: number, q: number): number => k * (pow4(t) - sinkT4) - q * (1 + invCop(t));
    const tMax = th.maxRadiatorTempK;
    if (f(tMax, removeW) < 0) {
      removeW = (k * (pow4(tMax) - sinkT4)) / (1 + invCop(tMax));
      plan.radiatorTempK = tMax;
    } else {
      let lo = Math.max(tLoop, plan.sinkK);
      let hi = tMax;
      for (let i = 0; i < 32; i++) {
        const mid = 0.5 * (lo + hi);
        if (f(mid, removeW) < 0) lo = mid;
        else hi = mid;
      }
      plan.radiatorTempK = hi;
    }
    heatPumpW = removeW * invCop(plan.radiatorTempK);
    if (heatPumpW > config.loads.heatPumpMaxW) {
      // Linear approximation of the capacity at the power limit.
      removeW = plan.passiveRemovalW + ((removeW - plan.passiveRemovalW) * config.loads.heatPumpMaxW) / heatPumpW;
      heatPumpW = config.loads.heatPumpMaxW;
    }
  }
  plan.fullRemovalW = removeW;

  tel.loadRequestedW[LOAD_INDEX.heater] = heaterW;
  tel.loadRequestedW[LOAD_INDEX.heatPump] = heatPumpW;
  tel.hullHeatW = plan.hullHeatW;
  tel.radiatorSinkK = plan.sinkK;
}

/** Integrates the cabin temperature with the powered loads; posts hull and radiator flows. */
export function applyThermal(
  state: SimState,
  config: StationConfig,
  tel: Telemetry,
  plan: ThermalPlan,
  flows: TickFlows,
): void {
  const dt = TICK_SECONDS;
  const alloc = tel.loadAllocatedW;
  const loopFraction = servedFraction(tel, LOAD_INDEX.thermalLoop);
  const pumpFraction = servedFraction(tel, LOAD_INDEX.heatPump);
  const heatPumpW = alloc[LOAD_INDEX.heatPump];
  const heaterW = alloc[LOAD_INDEX.heater];

  // Without the heat pump fully powered, removal falls back towards the
  // passive capacity. Without loop pumps, nothing is removed.
  const removedW =
    loopFraction * (plan.passiveRemovalW + pumpFraction * (plan.fullRemovalW - plan.passiveRemovalW));
  const radiatorW = removedW + heatPumpW * loopFraction;
  const unusedPumpW = heatPumpW * (1 - loopFraction);

  // All other electrical loads dissipate in the cabin.
  const loadHeatW = tel.totalLoadW - heatPumpW - heaterW + tel.batteryLossW + unusedPumpW;
  const metabolicW = tel.crew.metabolicJ / dt;
  const netW = metabolicW + loadHeatW + heaterW + plan.hullHeatW - removedW;
  state.thermal.cabinTempK += (netW * dt) / config.habitat.heatCapacityJPerK;
  state.thermal.lastLoadHeatW = loadHeatW;

  post(state, flows, 'energy', 'hull', plan.hullHeatW * dt);
  post(state, flows, 'energy', 'radiator', -radiatorW * dt);

  tel.metabolicHeatW = metabolicW;
  tel.cabinHeatRemovedW = removedW;
  tel.radiatorHeatW = radiatorW;
  tel.radiatorTempK = removedW > plan.passiveRemovalW + 1e-9 ? plan.radiatorTempK : config.thermal.loopTempK;
  tel.heaterW = heaterW;
}
