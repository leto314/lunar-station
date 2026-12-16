import { describe, expect, it } from 'vitest';
import { ConservationError, Simulation, TICKS_PER_DAY, totalFlow } from '../src/engine/index.js';

describe('conservation', () => {
  it('holds on every tick through a lunar day and night', () => {
    // 32 days: the first lunar night starts around day 13.8 and ends around 28.5.
    const sim = new Simulation({ seed: 5 });
    sim.submit({ type: 'setSetting', setting: 'lighting', value: 'off' }, 15 * TICKS_PER_DAY);
    sim.submit({ type: 'setSetting', setting: 'waterProcessor', value: 'off' }, 16 * TICKS_PER_DAY);
    sim.submit({ type: 'setSetting', setting: 'waterProcessor', value: 'auto' }, 18 * TICKS_PER_DAY);
    sim.submit({ type: 'setSetting', setting: 'thermostatC', value: 18 }, 20 * TICKS_PER_DAY);
    const ran = sim.run(32 * TICKS_PER_DAY); // strict: throws on the first violation
    expect(ran).toBe(32 * TICKS_PER_DAY);
    expect(sim.violations).toEqual([]);
    // Something actually crossed the boundary.
    expect(sim.state.ledger.energy.flows.solar).toBeGreaterThan(0);
    expect(sim.state.ledger.energy.flows.radiator).toBeLessThan(0);
    expect(sim.state.ledger.mass.flows.co2Vent).toBeLessThan(0);
    expect(totalFlow(sim.state.ledger.mass)).toBeLessThan(0);
  });

  it('holds during a brownout with load shedding', () => {
    // A small battery dies during the first night: loads are shed by priority.
    const sim = new Simulation({ seed: 8, config: { battery: { capacityKWh: 150 } } });
    let shed = 0;
    while (sim.step()) if (sim.telemetry.powerSatisfaction < 1) shed++;
    expect(shed).toBeGreaterThan(0);
    expect(sim.state.outcome.status).toBe('lost');
    expect(sim.violations).toEqual([]);
  });

  it('detects mass created outside a subsystem', () => {
    const sim = new Simulation({ seed: 1 });
    sim.run(100);
    sim.state.air.o2Kg += 0.001;
    expect(() => sim.step()).toThrow(ConservationError);
  });

  it('detects energy created outside a subsystem', () => {
    const sim = new Simulation({ seed: 1 });
    sim.run(100);
    sim.state.thermal.cabinTempK += 1e-4; // 250 J with the default heat capacity
    expect(() => sim.step()).toThrow(ConservationError);
  });

  it('records violations instead of throwing when not strict', () => {
    const sim = new Simulation({ seed: 1, strictConservation: false });
    sim.run(10);
    sim.state.power.batteryJ -= 1000;
    sim.step();
    expect(sim.violations.length).toBe(1);
    expect(sim.violations[0].quantity).toBe('energy');
  });
});
