/**
 * The simulation: one tick per minute of mission time.
 *
 * Order of one tick:
 *  1. apply the actions queued for this tick
 *  2. Sun, cabin pressures
 *  3. crew metabolism and fatigue
 *  4. controllers (life support, thermal) request power
 *  5. power allocation (array, battery)
 *  6. life support and thermal apply what was powered
 *  7. mass and energy conservation checks
 *  8. advance the clock, game rules (loss / survival)
 */

import { applyAction, validateAction, type Action, type ActionResult, type TimedAction } from './actions.js';
import { sampleSun } from './astro.js';
import { makeConfig, type DeepPartial, type StationConfig } from './config.js';
import { KELVIN_OFFSET } from './constants.js';
import { stepCrew } from './crew.js';
import { hashValue } from './hash.js';
import {
  checkQuantity,
  ConservationError,
  createConservationReport,
  energyInventoryJ,
  massInventoryKg,
  TickFlows,
  type ConservationReport,
} from './ledger.js';
import { createInitialState, type LimitId, type SimState } from './state.js';
import { applyLifeSupport, planLifeSupport, updatePressures } from './systems/lifeSupport.js';
import { allocatePower, requestFixedLoads } from './systems/power.js';
import { applyThermal, createThermalPlan, planThermal } from './systems/thermal.js';
import { createTelemetry, type Telemetry } from './telemetry.js';
import { TICKS_PER_DAY } from './time.js';

export interface SimulationOptions {
  seed: number;
  config?: DeepPartial<StationConfig>;
  /** Throw a ConservationError on a violation (default true). */
  strictConservation?: boolean;
}

export class Simulation {
  readonly seed: number;
  readonly config: StationConfig;
  readonly state: SimState;
  readonly telemetry: Telemetry;
  readonly conservation: ConservationReport = createConservationReport();
  /** Violations seen when strictConservation is off. */
  readonly violations: ConservationError[] = [];
  private readonly strict: boolean;
  private readonly pending: TimedAction[] = [];
  private readonly log: TimedAction[] = [];
  private readonly flows = new TickFlows();
  private readonly thermalPlan = createThermalPlan();

  constructor(options: SimulationOptions) {
    if (!Number.isInteger(options.seed)) throw new Error('seed must be an integer');
    this.seed = options.seed;
    this.config = makeConfig(options.config);
    this.strict = options.strictConservation ?? true;
    this.state = createInitialState(this.config, this.seed);
    this.state.ledger.mass.initial = massInventoryKg(this.state);
    this.state.ledger.energy.initial = energyInventoryJ(this.state, this.config);
    this.telemetry = createTelemetry();
    sampleSun(this.config, 0, this.telemetry.sun);
    updatePressures(this.state, this.config, this.telemetry);
  }

  get tick(): number {
    return this.state.tick;
  }

  get running(): boolean {
    return this.state.outcome.status === 'running';
  }

  get totalTicks(): number {
    return this.config.mission.durationDays * TICKS_PER_DAY;
  }

  /**
   * Queues an action for the start of tick `atTick` (default: the next tick
   * to run). Actions for the same tick apply in submission order.
   */
  submit(action: Action, atTick: number = this.state.tick): ActionResult {
    if (!Number.isInteger(atTick) || atTick < this.state.tick) return { ok: false, error: 'cannot schedule an action in the past' };
    const result = validateAction(this.state, action);
    if (!result.ok) return result;
    const entry: TimedAction = { tick: atTick, action: structuredClone(action) };
    let i = this.pending.length;
    while (i > 0 && this.pending[i - 1].tick > atTick) i--;
    this.pending.splice(i, 0, entry);
    return result;
  }

  /** Actions applied so far, with their tick. Replaying them reproduces the run. */
  get inputLog(): readonly TimedAction[] {
    return this.log;
  }

  /** Advances one tick. Returns false when the run is over. */
  step(): boolean {
    const s = this.state;
    if (s.outcome.status !== 'running') return false;
    const config = this.config;
    const tel = this.telemetry;
    const flows = this.flows;
    flows.reset();

    while (this.pending.length > 0 && this.pending[0].tick <= s.tick) {
      const entry = this.pending.shift()!;
      if (validateAction(s, entry.action).ok) {
        applyAction(s, entry.action);
        this.log.push({ tick: s.tick, action: entry.action });
      }
    }

    const massBefore = massInventoryKg(s);
    const energyBefore = energyInventoryJ(s, config);

    sampleSun(config, s.tick, tel.sun);
    updatePressures(s, config, tel);
    stepCrew(s, config, tel.crew);
    requestFixedLoads(s, config, tel);
    planLifeSupport(s, config, tel);
    planThermal(s, config, tel, this.thermalPlan);
    allocatePower(s, config, tel, flows);
    applyLifeSupport(s, config, tel, flows);
    applyThermal(s, config, tel, this.thermalPlan, flows);
    updatePressures(s, config, tel);

    this.check(checkQuantity('mass', s, config, massBefore, flows.mass, flows.massAbs, this.conservation));
    this.check(checkQuantity('energy', s, config, energyBefore, flows.energy, flows.energyAbs, this.conservation));

    s.tick++;
    this.applyRules();
    return s.outcome.status === 'running';
  }

  /** Runs up to `ticks` ticks (fewer if the run ends); returns how many ran. */
  run(ticks: number): number {
    let n = 0;
    while (n < ticks && this.running) {
      this.step();
      n++;
    }
    return n;
  }

  runDays(days: number): number {
    return this.run(Math.round(days * TICKS_PER_DAY));
  }

  /** Hash of the config and state: equal hashes mean identical runs. */
  hash(): string {
    return hashValue({ config: this.config, state: this.state });
  }

  /** Re-runs a recorded input log from scratch up to `untilTick`. */
  static replay(options: SimulationOptions, log: readonly TimedAction[], untilTick: number): Simulation {
    const sim = new Simulation(options);
    for (const entry of log) sim.submit(entry.action, entry.tick);
    while (sim.tick < untilTick && sim.step());
    return sim;
  }

  private check(error: ConservationError | null): void {
    if (!error) return;
    if (this.strict) throw error;
    this.violations.push(error);
  }

  private applyRules(): void {
    const s = this.state;
    const lim = this.config.limits;
    const p = this.telemetry.pressures;
    const tempC = s.thermal.cabinTempK - KELVIN_OFFSET;
    const exceeded: Record<LimitId, boolean> = {
      ppO2Low: p.ppO2Pa / 1000 < lim.ppO2MinKPa,
      ppO2High: p.ppO2Pa / 1000 > lim.ppO2MaxKPa,
      ppCO2High: p.ppCO2Pa / 1000 > lim.ppCO2MaxKPa,
      tempLow: tempC < lim.tempMinC,
      tempHigh: tempC > lim.tempMaxC,
    };
    const reasons: Record<LimitId, string> = {
      ppO2Low: 'cabin O2 partial pressure too low',
      ppO2High: 'cabin O2 partial pressure too high',
      ppCO2High: 'cabin CO2 partial pressure too high',
      tempLow: 'cabin too cold',
      tempHigh: 'cabin too hot',
    };
    let lost: string | null = null;
    for (const id of Object.keys(exceeded) as LimitId[]) {
      s.limitMinutes[id] = exceeded[id] ? s.limitMinutes[id] + 1 : 0;
      if (!lost && s.limitMinutes[id] >= lim.graceMinutes) lost = reasons[id];
    }
    if (!lost && this.telemetry.crew.waterShort) lost = 'potable water exhausted';
    if (!lost && this.telemetry.crew.foodShort) lost = 'food exhausted';

    if (lost) s.outcome = { status: 'lost', reason: lost, tick: s.tick };
    else if (s.tick >= this.totalTicks) s.outcome = { status: 'survived', reason: null, tick: s.tick };
  }
}
