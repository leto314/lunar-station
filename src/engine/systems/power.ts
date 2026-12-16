/**
 * Electrical power: solar array, battery and priority-based load allocation.
 *
 * Every watt drawn by a load ends up as heat. Loads inside the pressurized
 * volume heat the cabin; the heat pump's work is rejected by the radiators
 * (see thermal.ts). Battery charge and discharge losses heat the cabin.
 */

import { panelIncidence } from '../astro.js';
import type { StationConfig } from '../config.js';
import { J_PER_KWH } from '../constants.js';
import { post, type TickFlows } from '../ledger.js';
import type { SimState } from '../state.js';
import { LOADS, LOAD_INDEX, type Telemetry } from '../telemetry.js';
import { TICK_SECONDS } from '../time.js';

/** Power the array can deliver right now, W. */
export function solarAvailableW(config: StationConfig, tel: Telemetry): number {
  const s = config.solar;
  return tel.sun.irradianceWm2 * panelIncidence(s.tracking, tel.sun) * s.areaM2 * s.efficiency * s.derate;
}

/** Requests of the loads that do not depend on a controller. */
export function requestFixedLoads(state: SimState, config: StationConfig, tel: Telemetry): void {
  const l = config.loads;
  const req = tel.loadRequestedW;
  req[LOAD_INDEX.avionics] = l.avionicsW;
  req[LOAD_INDEX.airFans] = l.airFansW;
  req[LOAD_INDEX.thermalLoop] = l.thermalLoopW;
  req[LOAD_INDEX.lighting] =
    state.settings.lighting === 'full' ? l.lightingFullW : state.settings.lighting === 'dim' ? l.lightingDimW : 0;
  req[LOAD_INDEX.workStations] = tel.crew.working * l.workStationW;
}

/**
 * Serves the requested loads in priority order from the array, then from the
 * battery; charges the battery with any surplus. Posts the solar energy
 * actually used to the energy ledger.
 */
export function allocatePower(state: SimState, config: StationConfig, tel: Telemetry, flows: TickFlows): void {
  const b = config.battery;
  const dt = TICK_SECONDS;
  const capacityJ = b.capacityKWh * J_PER_KWH;
  const solar = solarAvailableW(config, tel);
  const batteryAvailableW = state.power.batteryJ > 0 ? Math.min(b.maxDischargeKW * 1000, (state.power.batteryJ * b.dischargeEfficiency) / dt) : 0;

  let remaining = solar + batteryAvailableW;
  let requested = 0;
  let total = 0;
  for (let i = 0; i < LOADS.length; i++) {
    const req = tel.loadRequestedW[i];
    const alloc = req < remaining ? req : remaining;
    tel.loadAllocatedW[i] = alloc;
    remaining -= alloc;
    requested += req;
    total += alloc;
  }

  let solarUsed: number;
  let batteryW: number;
  let lossW: number;
  if (total <= solar) {
    const headroomW = (capacityJ - state.power.batteryJ) / (b.chargeEfficiency * dt);
    const charge = Math.max(0, Math.min(solar - total, b.maxChargeKW * 1000, headroomW));
    state.power.batteryJ += charge * b.chargeEfficiency * dt;
    lossW = charge * (1 - b.chargeEfficiency);
    batteryW = charge;
    solarUsed = total + charge;
  } else {
    const deliveredW = total - solar;
    const chemicalW = deliveredW / b.dischargeEfficiency;
    state.power.batteryJ -= chemicalW * dt;
    lossW = chemicalW - deliveredW;
    batteryW = -deliveredW;
    solarUsed = solar;
  }

  post(state, flows, 'energy', 'solar', solarUsed * dt);

  tel.solarAvailableW = solar;
  tel.solarUsedW = solarUsed;
  tel.totalLoadW = total;
  tel.batteryW = batteryW;
  tel.batteryLossW = lossW;
  tel.powerSatisfaction = requested > 0 ? total / requested : 1;
}

/** Fraction of its request a load received this tick (1 if nothing requested). */
export function servedFraction(tel: Telemetry, index: number): number {
  const req = tel.loadRequestedW[index];
  return req > 0 ? tel.loadAllocatedW[index] / req : 1;
}
