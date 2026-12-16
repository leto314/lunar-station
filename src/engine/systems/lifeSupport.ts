/**
 * Life support (simple version): O2 make-up from a tank, CO2 scrubber venting
 * overboard, condensing heat exchanger for humidity, and a water processor
 * that turns waste water into potable water and brine.
 * No electrolysis, Sabatier or element balance yet.
 */

import type { StationConfig } from '../config.js';
import { MOLAR_MASS, SECONDS_PER_DAY } from '../constants.js';
import { cabinPressures, massForPressureKg, saturationPressurePa } from '../gas.js';
import { post, type TickFlows } from '../ledger.js';
import type { SimState } from '../state.js';
import { LOAD_INDEX, type Telemetry } from '../telemetry.js';
import { TICK_SECONDS } from '../time.js';
import { servedFraction } from './power.js';

const PER_DAY = SECONDS_PER_DAY / TICK_SECONDS;
const REFERENCE_TEMP_K = 295.15;

export function updatePressures(state: SimState, config: StationConfig, tel: Telemetry): void {
  cabinPressures(state.air, state.thermal.cabinTempK, config.habitat.freeVolumeM3, tel.pressures);
}

/** Controllers with hysteresis; writes the scrubber and processor requests. */
export function planLifeSupport(state: SimState, config: StationConfig, tel: Telemetry): void {
  const atm = config.atmosphere;
  const ppCO2kPa = tel.pressures.ppCO2Pa / 1000;
  switch (state.settings.scrubber) {
    case 'on':
      state.air.scrubberRunning = true;
      break;
    case 'off':
      state.air.scrubberRunning = false;
      break;
    case 'auto':
      if (ppCO2kPa >= atm.scrubberAutoOnKPa) state.air.scrubberRunning = true;
      else if (ppCO2kPa <= atm.scrubberAutoOffKPa) state.air.scrubberRunning = false;
      break;
  }

  const w = config.water;
  if (state.settings.waterProcessor === 'off') state.water.processorRunning = false;
  else if (state.water.wasteKg >= w.autoStartKg) state.water.processorRunning = true;
  else if (state.water.wasteKg <= w.autoStopKg) state.water.processorRunning = false;

  tel.loadRequestedW[LOAD_INDEX.scrubber] = state.air.scrubberRunning ? config.loads.scrubberW : 0;
  tel.loadRequestedW[LOAD_INDEX.waterProcessor] = state.water.processorRunning ? config.loads.waterProcessorW : 0;
}

export function applyLifeSupport(state: SimState, config: StationConfig, tel: Telemetry, flows: TickFlows): void {
  const atm = config.atmosphere;
  const v = config.habitat.freeVolumeM3;
  const t = state.thermal.cabinTempK;
  const dt = TICK_SECONDS;
  const fans = servedFraction(tel, LOAD_INDEX.airFans);

  // O2 make-up valve (no power), up to the setpoint.
  const o2Target = massForPressureKg(atm.o2SetpointKPa * 1000, MOLAR_MASS.O2, t, v);
  const o2Add = Math.max(0, Math.min(o2Target - state.air.o2Kg, (atm.o2MakeupMaxKgPerHour * dt) / 3600, state.stores.o2TankKg));
  state.stores.o2TankKg -= o2Add;
  state.air.o2Kg += o2Add;

  // CO2 scrubber: removal proportional to the CO2 concentration (constant
  // effective flow), calibrated at the reference partial pressure.
  let co2Removed = 0;
  if (state.air.scrubberRunning) {
    const refDensity = massForPressureKg(atm.scrubberRefPpCO2KPa * 1000, MOLAR_MASS.CO2, REFERENCE_TEMP_K, 1);
    const effectiveFlowM3s = atm.scrubberRemovalKgPerDayAtRef / SECONDS_PER_DAY / refDensity;
    const fraction = Math.min(fans, servedFraction(tel, LOAD_INDEX.scrubber));
    co2Removed = Math.min(state.air.co2Kg, ((state.air.co2Kg * effectiveFlowM3s * dt) / v) * fraction);
    state.air.co2Kg -= co2Removed;
    post(state, flows, 'mass', 'co2Vent', -co2Removed);
  }

  // Condensing heat exchanger: holds relative humidity at the target.
  // Above saturation, the excess condenses on cold surfaces and is collected
  // too (this only happens when the fans are unpowered).
  const pSat = saturationPressurePa(t);
  const vaporTarget = massForPressureKg(atm.rhTarget * pSat, MOLAR_MASS.H2O, t, v);
  const vaporSaturated = massForPressureKg(pSat, MOLAR_MASS.H2O, t, v);
  const condensate =
    Math.max(0, Math.min(state.air.h2oKg - vaporTarget, (atm.condensateMaxKgPerHour * dt) / 3600) * fans) +
    Math.max(0, state.air.h2oKg - vaporSaturated);
  state.air.h2oKg -= condensate;
  state.water.wasteKg += condensate;

  // Water processor.
  let processed = 0;
  if (state.water.processorRunning) {
    const w = config.water;
    processed = Math.min(state.water.wasteKg, ((w.processorKgPerHour * dt) / 3600) * servedFraction(tel, LOAD_INDEX.waterProcessor));
    const recovered = processed * w.recoveryFraction;
    state.water.wasteKg -= processed;
    state.water.potableKg += recovered;
    state.water.brineKg += processed - recovered;
  }

  tel.o2MakeupKgPerDay = o2Add * PER_DAY;
  tel.co2RemovedKgPerDay = co2Removed * PER_DAY;
  tel.condensateKgPerDay = condensate * PER_DAY;
  tel.waterProcessedKgPerDay = processed * PER_DAY;
}
