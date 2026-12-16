# Lunar Station

A survival engine for a crewed lunar surface station, written in TypeScript,
with a 2D pixel-art canvas client that runs the same engine live.

Three to six astronauts must keep a near-equatorial station alive for 365
days. Power, heat, air and water form one coupled network stepped once per
simulated minute (525,600 ticks per year), and mass and energy conservation is
checked on every tick.

## Quick start

Requires Node 22 or newer.

```sh
npm install
npm test        # determinism, conservation, headless 365-day run
npm run dev     # client at http://localhost:5173 (?seed=42 pre-fills the seed)
```

`npm run build` type-checks and builds a static client into `dist/`.

## Playing

The start menu offers **New simulation**, **Load** and, when there is an
autosave, **Continue**. A new simulation asks for the crew size (3 to 6) and a
seed; the starting supplies and equipment grow with the crew (see
`src/engine/mission.ts`).

The mission starts at 07:00 station time in a single small habitat: a 4 m by
10 m cylinder with an airlock, with one bunk per astronaut. Outside are two
solar arrays, a battery pack and two radiators.

- **Only the top bar stays on screen.** It shows the day and station clock,
  the lunar day or night with a countdown, the time controls, five status
  chips (battery, cabin, CO2, O2, water) and the crew portraits.
- **Click to act.** Click a piece of equipment (battery, solar array, scrubber,
  water processor, climate panel, light switch, radiators, console), a status
  chip, an astronaut or the Station button. Each opens a window with the
  details and controls of that system.
- **Crew window:** what the astronaut is doing and why (schedule or order),
  fatigue, "do now" orders for 2 hours, and the daily schedule as a timeline
  and a list of time blocks. Edit any hour under "Edit hours".
- **Camera:** drag, or use WASD / ZQSD / arrow keys, to move. Use the mouse
  wheel or `+` / `-` to zoom.
- **Time:** one tick is one simulated minute. Normal speed runs one minute per
  real second (a day in 24 minutes). Slow runs a minute every 4 seconds, fast
  a day in about 5 minutes, very fast a day in 48 seconds, and +1 day skips
  24 hours. Speeds only change how many ticks run per second, never what a
  tick does. Keys: space pauses or resumes, `1` to `4` pick the speed, `N`
  skips a day, `Esc` closes a window.
- **Saving:** Save in the Station window, or rely on the autosave (every
  simulated day and when the page closes). Saves live in the browser's local
  storage. A save holds the seed, the crew size and the input log; loading
  replays the log, so the loaded game is identical to the saved one.
- **Losing and winning:** the station is lost if a cabin limit (O2, CO2,
  temperature) stays exceeded for 60 minutes, or if potable water or food runs
  out. You win if the station is still running after 365 days.

The lunar night lasts about 14.8 Earth days. With the default settings the
battery ends the first night at about 6 % charge, so a few careless choices
are enough to lose it. Turning the water processor off saves power, but it
drains the potable water.

## Engine

`src/engine` is pure TypeScript with no DOM or Node dependency.

```ts
import { Simulation } from './src/engine/index.js';

const sim = new Simulation({ seed: 1 });
sim.submit({ type: 'setSetting', setting: 'lighting', value: 'dim' });
sim.submit({ type: 'startActivity', crewId: 0, activity: 'exercise', durationMinutes: 60 }, 600);
sim.runDays(30);
sim.hash();            // 64-bit FNV-1a of the canonical state
sim.inputLog;          // every applied action with its tick
sim.state.outcome;     // running | survived | lost (+ reason)
```

- **Determinism.** The state is plain data, and the PRNG (sfc32) has one named
  stream per subsystem. Actions are applied at the start of their tick and
  logged, so a run is fully defined by its seed, config and input log.
  `Simulation.replay` reproduces a run. The hash covers the config and the
  full state. Hashes are reproducible on the same JavaScript engine (Node and
  Chrome both use V8). Cross-engine identity would need a deterministic math
  library for `sin`, `cos` and `exp`.
- **Tick order.** Actions, then Sun and pressures, crew metabolism, controller
  requests, power allocation, life support and thermal, conservation checks,
  game rules.
- **Conservation.** `ledger.ts` computes the inventories from the physical state:
  - mass: tanks, cabin gases, water tanks, food and waste;
  - energy: battery, cabin heat `C·T` and food chemical energy.

  Subsystems post only the flows that cross the station boundary: solar
  input, heat through the hull, radiator rejection and CO2 vented overboard.
  Each tick checks the inventory change against that tick's flows, and the
  total change since tick 0 against all flows so far. Both checks run with
  tight relative tolerances. In a default year, the largest per-tick
  residuals are about 2e-12 kg and 6e-6 J.

### Model

| Subsystem | Model |
|---|---|
| Sun | Hour angle over the synodic month, solar declination ±1.54° over the eclipse year, 1/r² flux over Earth's orbit |
| Regolith | Radiative equilibrium by day, exponential cooling curve by night (about 120 K down to 95 K) |
| Power | Solar array on a single-axis north-south tracker, then battery with charge and discharge efficiency; loads served in priority order (load shedding) |
| Thermal | One cabin heat node. MLI hull exchanging radiatively with ground and sky. Proportional heater. Radiators whose sink sees the hot ground, plus a heat pump at a fraction of Carnot when passive rejection is not enough (equatorial noon) |
| Air | Ideal-gas cabin (O2, N2, CO2, H2O). O2 make-up from a tank. CO2 scrubber removing in proportion to concentration, vented overboard. Condensing heat exchanger holding relative humidity |
| Water | Potable, waste and brine tanks; processor with 90 % recovery |
| Crew | 3 to 6 astronauts, mass-neutral metabolism scaled by activity and a daily random factor. Food energy becomes metabolic heat. Fatigue is a game state |

Reference values are in `src/engine/constants.ts`, each with its source.
Equipment sizing and game rules are design choices, kept in
`src/engine/config.ts` (3 astronauts) and `src/engine/mission.ts` (scaling for
larger crews). Units are SI.

### Data sources

The engine uses only numeric values, physical constants and well-known
formulas from the references below. No text, table, figure or data file from
them is copied into this repository. Each value is cited in
`src/engine/constants.ts`.

| Values | Source | Terms |
|---|---|---|
| Gas constant, Stefan-Boltzmann constant | CODATA 2018, NIST | Exact constants of the 2019 SI; NIST data are public |
| Crew O2 use and CO2 output | NASA Life Support Baseline Values and Assumptions Document, NASA/TP-2015-218570 | NASA technical publication, released for public distribution (work of the US Government) |
| Food solids and metabolic energy | Hanford, NASA/CR-2004-208941 | NASA contractor report, released for public distribution on the NASA Technical Reports Server |
| Cabin habitability ranges | NASA-STD-3001 Volume 2 | NASA standard, released for public distribution |
| Earth orbit eccentricity | NASA Earth Fact Sheet | NASA public web page (work of the US Government) |
| Total solar irradiance, 1361 W/m² | Kopp & Lean (2011), GRL 38, L01706; also in the NASA Sun Fact Sheet | Single measured value, cited |
| Synodic month, lunar equator inclination, eclipse year | Meeus, *Astronomical Algorithms* (1998); the synodic month also in the NASA Moon Fact Sheet | Astronomical constants, cited |
| Regolith albedo, emissivity, night temperatures | Williams et al. (2017), Icarus 283, from NASA's Diviner instrument | Measured values, cited and rounded |
| Saturation vapour pressure (Magnus coefficients) | Alduchov & Eskridge (1996), J. Appl. Meteor. 35 | Three formula coefficients, cited |

Facts and measured values like these are generally not subject to copyright,
and the NASA documents are public releases; the journal and book references
are cited for traceability only.

## Layout

```
src/engine/       simulation (no DOM): sim, state, config, mission, constants,
                  ledger, astro, gas, crew, actions, hash, rng, systems/
src/client/       browser client: base layout (base.ts), pixel-art helpers and
                  sprites drawn from code (art.ts, sprites.ts), world renderer
                  with camera, shadows and lighting (world.ts), crew movement
                  (crewView.ts), HTML interface (ui.ts, style.css), start
                  menu (menu.ts) and saved games (saves.ts)
test/             vitest: determinism, conservation, headless year
```

All graphics are drawn from code: pixel-art patterns, outlines and rounded
shapes, with no image assets. The interface uses the system font.

## License

MIT, see `LICENSE`.
