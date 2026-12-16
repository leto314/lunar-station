import { describe, expect, it } from 'vitest';
import { Simulation, TICKS_PER_DAY, type Action } from '../src/engine/index.js';

const SCRIPT: { tick: number; action: Action }[] = [
  { tick: 0, action: { type: 'setSetting', setting: 'lighting', value: 'dim' } },
  { tick: 90, action: { type: 'startActivity', crewId: 1, activity: 'exercise', durationMinutes: 45 } },
  { tick: 600, action: { type: 'setSchedule', crewId: 2, hour: 20, activity: 'work' } },
  { tick: 1500, action: { type: 'setSetting', setting: 'thermostatC', value: 20.5 } },
  { tick: 2000, action: { type: 'setSetting', setting: 'scrubber', value: 'off' } },
  { tick: 2300, action: { type: 'setSetting', setting: 'scrubber', value: 'auto' } },
];

function runScripted(seed: number, days: number, script = SCRIPT): Simulation {
  const sim = new Simulation({ seed });
  for (const { tick, action } of script) expect(sim.submit(action, tick).ok).toBe(true);
  sim.run(days * TICKS_PER_DAY);
  return sim;
}

describe('determinism', () => {
  it('gives the same state hash for the same seed and inputs', () => {
    const a = runScripted(42, 3);
    const b = runScripted(42, 3);
    expect(a.tick).toBe(3 * TICKS_PER_DAY);
    expect(a.hash()).toBe(b.hash());
    expect(a.state).toEqual(b.state);
  });

  it('reproduces a run from its input log', () => {
    const original = runScripted(7, 2);
    const replayed = Simulation.replay({ seed: 7 }, original.inputLog, original.tick);
    expect(original.inputLog.length).toBe(SCRIPT.length);
    expect(replayed.hash()).toBe(original.hash());
  });

  it('gives the same hash when actions are submitted live, tick by tick', () => {
    const scripted = runScripted(11, 2);
    const live = new Simulation({ seed: 11 });
    while (live.tick < 2 * TICKS_PER_DAY) {
      for (const { tick, action } of SCRIPT) if (tick === live.tick) live.submit(action);
      live.step();
    }
    expect(live.hash()).toBe(scripted.hash());
  });

  it('changes the hash when the seed changes', () => {
    expect(runScripted(1, 2).hash()).not.toBe(runScripted(2, 2).hash());
  });

  it('changes the hash when one input changes', () => {
    const other = SCRIPT.map((e) =>
      e.tick === 1500 ? { tick: e.tick, action: { ...e.action, value: 21 } as Action } : e,
    );
    expect(runScripted(42, 3, other).hash()).not.toBe(runScripted(42, 3).hash());
  });

  it('rejects invalid actions without recording them', () => {
    const sim = new Simulation({ seed: 3 });
    expect(sim.submit({ type: 'setSetting', setting: 'thermostatC', value: 99 }).ok).toBe(false);
    expect(sim.submit({ type: 'startActivity', crewId: 9, activity: 'sleep', durationMinutes: 60 }).ok).toBe(false);
    sim.run(10);
    expect(sim.inputLog.length).toBe(0);
  });
});
