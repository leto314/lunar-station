/**
 * Saved games in the browser's localStorage.
 *
 * A save holds only what defines a run: the seed, the crew size and the
 * input log. Loading replays the log from tick 0, so a loaded game is
 * identical to the original; the stored state hash confirms it.
 */

import { missionConfig, Simulation, type TimedAction } from '../engine/index.js';

const KEY = 'lunar-station:saves';
const VERSION = 1;
export const AUTOSAVE_ID = 'autosave';

export interface SaveData {
  version: number;
  id: string;
  name: string;
  /** ISO date of the save (display only). */
  savedAt: string;
  seed: number;
  crewCount: number;
  tick: number;
  hash: string;
  log: TimedAction[];
}

export interface MissionSetup {
  seed: number;
  crewCount: number;
}

export function newSimulation(setup: MissionSetup): Simulation {
  return new Simulation({ seed: setup.seed, config: missionConfig(setup.crewCount) });
}

function isSave(v: unknown): v is SaveData {
  const s = v as SaveData;
  return (
    typeof s === 'object' &&
    s !== null &&
    s.version === VERSION &&
    typeof s.id === 'string' &&
    Number.isInteger(s.seed) &&
    Number.isInteger(s.crewCount) &&
    Number.isInteger(s.tick) &&
    Array.isArray(s.log)
  );
}

/** All saves, newest first (the autosave included). */
export function listSaves(): SaveData[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '[]') as unknown;
    if (!Array.isArray(raw)) return [];
    return raw.filter(isSave).sort((a, b) => b.savedAt.localeCompare(a.savedAt));
  } catch {
    return [];
  }
}

function writeAll(saves: SaveData[]): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(saves));
    return true;
  } catch {
    return false;
  }
}

/** Stores the current run. Returns the save, or null if storage failed. */
export function saveGame(sim: Simulation, crewCount: number, id: string, name: string): SaveData | null {
  const save: SaveData = {
    version: VERSION,
    id,
    name,
    savedAt: new Date().toISOString(),
    seed: sim.seed,
    crewCount,
    tick: sim.tick,
    hash: sim.hash(),
    log: sim.inputLog.map((e) => structuredClone(e)),
  };
  const others = listSaves().filter((s) => s.id !== id);
  return writeAll([save, ...others]) ? save : null;
}

export function deleteSave(id: string): void {
  writeAll(listSaves().filter((s) => s.id !== id));
}

/** Rebuilds a saved run. `matches` is false if the replay ends on a different state. */
export function loadGame(save: SaveData): { sim: Simulation; matches: boolean } {
  const sim = Simulation.replay({ seed: save.seed, config: missionConfig(save.crewCount) }, save.log, save.tick);
  return { sim, matches: sim.hash() === save.hash };
}

export function newSaveId(): string {
  return `save-${Date.now().toString(36)}`;
}
