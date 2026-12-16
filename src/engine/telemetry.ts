/**
 * Telemetry: values derived during the last tick, for the UI and for tests.
 * Not part of the state (it is never hashed); recomputed every tick.
 */

import { createSunSample, type SunSample } from './astro.js';
import { createCrewTickResult, type CrewTickResult } from './crew.js';
import { createCabinPressures, type CabinPressures } from './gas.js';

/** Electrical loads, in power allocation priority order (first = most essential). */
export const LOADS = [
  'avionics',
  'airFans',
  'thermalLoop',
  'scrubber',
  'heatPump',
  'heater',
  'waterProcessor',
  'lighting',
  'workStations',
] as const;
export type LoadName = (typeof LOADS)[number];

export const LOAD_INDEX: Record<LoadName, number> = Object.fromEntries(LOADS.map((n, i) => [n, i])) as Record<
  LoadName,
  number
>;

export interface Telemetry {
  sun: SunSample;
  pressures: CabinPressures;
  crew: CrewTickResult;
  /** Power the panels could deliver, W. */
  solarAvailableW: number;
  /** Power actually drawn from the panels, W (the rest is curtailed). */
  solarUsedW: number;
  /** Requested and allocated power of each load, W (indexed like LOADS). */
  loadRequestedW: Float64Array;
  loadAllocatedW: Float64Array;
  totalLoadW: number;
  /** Battery terminal power, W (+ charging, - discharging). */
  batteryW: number;
  /** Charge/discharge losses dissipated in the cabin, W. */
  batteryLossW: number;
  /** Fraction of the requested load that could be powered, 0-1. */
  powerSatisfaction: number;
  metabolicHeatW: number;
  /** Heat into the cabin through the hull, W (negative = loss). */
  hullHeatW: number;
  /** Heat removed from the cabin by the coolant loop, W. */
  cabinHeatRemovedW: number;
  /** Heat rejected to space by the radiators, W. */
  radiatorHeatW: number;
  /** Radiator effective sink temperature, K. */
  radiatorSinkK: number;
  /** Radiator temperature (loop temperature, or heat pump hot side), K. */
  radiatorTempK: number;
  heaterW: number;
  co2RemovedKgPerDay: number;
  condensateKgPerDay: number;
  waterProcessedKgPerDay: number;
  o2MakeupKgPerDay: number;
}

export function createTelemetry(): Telemetry {
  return {
    sun: createSunSample(),
    pressures: createCabinPressures(),
    crew: createCrewTickResult(),
    solarAvailableW: 0,
    solarUsedW: 0,
    loadRequestedW: new Float64Array(LOADS.length),
    loadAllocatedW: new Float64Array(LOADS.length),
    totalLoadW: 0,
    batteryW: 0,
    batteryLossW: 0,
    powerSatisfaction: 1,
    metabolicHeatW: 0,
    hullHeatW: 0,
    cabinHeatRemovedW: 0,
    radiatorHeatW: 0,
    radiatorSinkK: 0,
    radiatorTempK: 0,
    heaterW: 0,
    co2RemovedKgPerDay: 0,
    condensateKgPerDay: 0,
    waterProcessedKgPerDay: 0,
    o2MakeupKgPerDay: 0,
  };
}
