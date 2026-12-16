/**
 * Conservation ledgers for mass and energy.
 *
 * The inventory of each quantity is computed from the physical state
 * (tank masses, battery charge, cabin temperature...), independently of the
 * code that changed it. Subsystems update the physical state and post every
 * flow that crosses the station boundary (solar input, heat through the hull,
 * radiator rejection, CO2 vented overboard). Internal transfers (tank to
 * cabin, food to metabolic heat...) are not posted: they must cancel out.
 *
 * Two checks run on every tick:
 *  - local:  inventory(after) - inventory(before) == flows of this tick
 *  - global: inventory(now)   - inventory(tick 0) == all flows so far
 * A subsystem that creates or destroys mass or energy fails the check.
 */

import type { StationConfig } from './config.js';
import { FOOD_ENERGY_J_PER_KG } from './constants.js';
import type { LedgerAccount, SimState } from './state.js';

export type Quantity = 'mass' | 'energy';

/** Total mass inside the station boundary, kg (crew bodies are constant). */
export function massInventoryKg(s: SimState): number {
  return (
    s.stores.o2TankKg +
    s.stores.foodKg +
    s.stores.solidWasteKg +
    s.air.o2Kg +
    s.air.n2Kg +
    s.air.co2Kg +
    s.air.h2oKg +
    s.water.potableKg +
    s.water.wasteKg +
    s.water.brineKg
  );
}

/**
 * Total energy inside the station boundary, J: battery charge, sensible heat
 * of the cabin node (relative to 0 K) and chemical energy of the food store.
 */
export function energyInventoryJ(s: SimState, config: StationConfig): number {
  return (
    s.power.batteryJ +
    config.habitat.heatCapacityJPerK * s.thermal.cabinTempK +
    s.stores.foodKg * FOOD_ENERGY_J_PER_KG
  );
}

export function inventory(q: Quantity, s: SimState, config: StationConfig): number {
  return q === 'mass' ? massInventoryKg(s) : energyInventoryJ(s, config);
}

/** Flows posted during the current tick (transient, not part of the state). */
export class TickFlows {
  mass = 0;
  energy = 0;
  massAbs = 0;
  energyAbs = 0;

  reset(): void {
    this.mass = 0;
    this.energy = 0;
    this.massAbs = 0;
    this.energyAbs = 0;
  }
}

/** Posts a signed boundary inflow (negative = outflow). */
export function post(s: SimState, tickFlows: TickFlows, q: Quantity, flow: string, amount: number): void {
  const account = s.ledger[q];
  if (!(flow in account.flows)) throw new Error(`Unknown ${q} ledger flow "${flow}"`);
  account.flows[flow] += amount;
  if (q === 'mass') {
    tickFlows.mass += amount;
    tickFlows.massAbs += Math.abs(amount);
  } else {
    tickFlows.energy += amount;
    tickFlows.energyAbs += Math.abs(amount);
  }
}

export function totalFlow(account: LedgerAccount): number {
  let sum = 0;
  for (const key of Object.keys(account.flows).sort()) sum += account.flows[key];
  return sum;
}

export class ConservationError extends Error {
  constructor(
    readonly quantity: Quantity,
    readonly check: 'tick' | 'cumulative',
    readonly tick: number,
    readonly residual: number,
    readonly tolerance: number,
  ) {
    super(
      `${quantity} not conserved (${check} check) at tick ${tick}: residual ${residual.toExponential(3)} exceeds ${tolerance.toExponential(3)}`,
    );
    this.name = 'ConservationError';
  }
}

/** Relative tolerances, from double-precision rounding over a full run. */
export const TICK_RELATIVE_TOLERANCE = 1e-11;
export const CUMULATIVE_RELATIVE_TOLERANCE = 1e-9;

export interface ConservationReport {
  maxTickResidual: { mass: number; energy: number };
  maxCumulativeResidual: { mass: number; energy: number };
}

export function createConservationReport(): ConservationReport {
  return { maxTickResidual: { mass: 0, energy: 0 }, maxCumulativeResidual: { mass: 0, energy: 0 } };
}

/**
 * Runs both checks for one quantity. Returns the error (or null) instead of
 * throwing so that the caller decides whether a violation is fatal.
 */
export function checkQuantity(
  q: Quantity,
  s: SimState,
  config: StationConfig,
  before: number,
  tickFlow: number,
  tickFlowAbs: number,
  report: ConservationReport,
): ConservationError | null {
  const after = inventory(q, s, config);
  const tickResidual = after - before - tickFlow;
  const tickTol = TICK_RELATIVE_TOLERANCE * (Math.abs(before) + Math.abs(after) + tickFlowAbs) + 1e-12;
  const account = s.ledger[q];
  const flows = totalFlow(account);
  const cumResidual = after - account.initial - flows;
  const cumTol = CUMULATIVE_RELATIVE_TOLERANCE * (Math.abs(account.initial) + Math.abs(after) + Math.abs(flows)) + 1e-9;

  const absTick = Math.abs(tickResidual);
  const absCum = Math.abs(cumResidual);
  if (absTick > report.maxTickResidual[q]) report.maxTickResidual[q] = absTick;
  if (absCum > report.maxCumulativeResidual[q]) report.maxCumulativeResidual[q] = absCum;

  if (!(absTick <= tickTol)) return new ConservationError(q, 'tick', s.tick, tickResidual, tickTol);
  if (!(absCum <= cumTol)) return new ConservationError(q, 'cumulative', s.tick, cumResidual, cumTol);
  return null;
}
