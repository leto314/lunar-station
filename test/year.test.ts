import { describe, expect, it } from 'vitest';
import { Simulation, TICKS_PER_DAY } from '../src/engine/index.js';

/** Generous budget for a slow machine; a full year takes ~2 s on a laptop. */
const BUDGET_MS = 20_000;

describe('headless year', () => {
  it('simulates 365 days without a UI within the time budget', () => {
    const sim = new Simulation({ seed: 2026 });
    const start = performance.now();
    const ran = sim.run(Number.MAX_SAFE_INTEGER);
    const elapsed = performance.now() - start;

    expect(ran).toBe(365 * TICKS_PER_DAY);
    expect(sim.tick).toBe(525_600);
    expect(elapsed).toBeLessThan(BUDGET_MS);
    // The nominal station, with default settings and no failures, survives.
    expect(sim.state.outcome.status).toBe('survived');
    expect(sim.violations).toEqual([]);
    console.log(
      `365 days: ${elapsed.toFixed(0)} ms, ${((ran / elapsed) * 1000).toFixed(0)} ticks/s, hash ${sim.hash()}, ` +
        `max tick residual ${sim.conservation.maxTickResidual.mass.toExponential(1)} kg / ` +
        `${sim.conservation.maxTickResidual.energy.toExponential(1)} J`,
    );
  });
});
