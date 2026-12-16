/** Ideal-gas helpers for the cabin atmosphere. */

import { KELVIN_OFFSET, MAGNUS, MOLAR_MASS, R_GAS } from './constants.js';

/** Partial pressure (Pa) of `massKg` of a gas in `volumeM3` at `tempK`. */
export function partialPressurePa(massKg: number, molarMass: number, tempK: number, volumeM3: number): number {
  return ((massKg / molarMass) * R_GAS * tempK) / volumeM3;
}

/** Mass (kg) of a gas giving partial pressure `pPa` in `volumeM3` at `tempK`. */
export function massForPressureKg(pPa: number, molarMass: number, tempK: number, volumeM3: number): number {
  return (pPa * volumeM3 * molarMass) / (R_GAS * tempK);
}

/** Saturation vapor pressure over liquid water, Pa (Magnus form). */
export function saturationPressurePa(tempK: number): number {
  const t = tempK - KELVIN_OFFSET;
  return MAGNUS.a * Math.exp((MAGNUS.b * t) / (t + MAGNUS.c));
}

export interface CabinAir {
  o2Kg: number;
  n2Kg: number;
  co2Kg: number;
  h2oKg: number;
}

export interface CabinPressures {
  ppO2Pa: number;
  ppN2Pa: number;
  ppCO2Pa: number;
  ppH2OPa: number;
  totalPa: number;
  rh: number;
}

export function cabinPressures(air: CabinAir, tempK: number, volumeM3: number, out: CabinPressures): CabinPressures {
  out.ppO2Pa = partialPressurePa(air.o2Kg, MOLAR_MASS.O2, tempK, volumeM3);
  out.ppN2Pa = partialPressurePa(air.n2Kg, MOLAR_MASS.N2, tempK, volumeM3);
  out.ppCO2Pa = partialPressurePa(air.co2Kg, MOLAR_MASS.CO2, tempK, volumeM3);
  out.ppH2OPa = partialPressurePa(air.h2oKg, MOLAR_MASS.H2O, tempK, volumeM3);
  out.totalPa = out.ppO2Pa + out.ppN2Pa + out.ppCO2Pa + out.ppH2OPa;
  out.rh = out.ppH2OPa / saturationPressurePa(tempK);
  return out;
}

export function createCabinPressures(): CabinPressures {
  return { ppO2Pa: 0, ppN2Pa: 0, ppCO2Pa: 0, ppH2OPa: 0, totalPa: 0, rh: 0 };
}
