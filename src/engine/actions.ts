/**
 * Player actions. An action is plain data; the simulation applies it at the
 * start of a given tick and records it in the input log, so a run is fully
 * described by (seed, config, input log).
 */

import { ACTIVITIES, type Activity, type Settings, type SimState } from './state.js';

export type SettingAction =
  | { type: 'setSetting'; setting: 'thermostatC'; value: number }
  | { type: 'setSetting'; setting: 'lighting'; value: Settings['lighting'] }
  | { type: 'setSetting'; setting: 'scrubber'; value: Settings['scrubber'] }
  | { type: 'setSetting'; setting: 'waterProcessor'; value: Settings['waterProcessor'] };

export type Action =
  | SettingAction
  /** Changes one hour of a crew member's daily schedule. */
  | { type: 'setSchedule'; crewId: number; hour: number; activity: Activity }
  /** Starts an activity now, overriding the schedule for a duration. */
  | { type: 'startActivity'; crewId: number; activity: Activity; durationMinutes: number }
  /** Ends an activity override: the crew member returns to the schedule. */
  | { type: 'cancelActivity'; crewId: number };

export interface TimedAction {
  tick: number;
  action: Action;
}

export type ActionResult = { ok: true } | { ok: false; error: string };

export const THERMOSTAT_RANGE_C = { min: 16, max: 28 } as const;
export const MAX_ACTIVITY_MINUTES = 24 * 60;

const SETTING_VALUES: Record<string, readonly string[]> = {
  lighting: ['full', 'dim', 'off'],
  scrubber: ['auto', 'on', 'off'],
  waterProcessor: ['auto', 'off'],
};

function isActivity(v: unknown): v is Activity {
  return typeof v === 'string' && (ACTIVITIES as readonly string[]).includes(v);
}

/** Checks an action against the state it would be applied to. */
export function validateAction(state: SimState, action: Action): ActionResult {
  const fail = (error: string): ActionResult => ({ ok: false, error });
  const crewOk = (id: unknown): boolean => Number.isInteger(id) && state.crew.some((m) => m.id === id);
  switch (action.type) {
    case 'setSetting': {
      if (action.setting === 'thermostatC') {
        const v = action.value;
        if (typeof v !== 'number' || !Number.isFinite(v)) return fail('thermostatC must be a number');
        if (v < THERMOSTAT_RANGE_C.min || v > THERMOSTAT_RANGE_C.max)
          return fail(`thermostatC must be within ${THERMOSTAT_RANGE_C.min}..${THERMOSTAT_RANGE_C.max} C`);
        return { ok: true };
      }
      const allowed = SETTING_VALUES[action.setting];
      if (!allowed) return fail(`unknown setting "${String((action as { setting: unknown }).setting)}"`);
      if (!allowed.includes(action.value as string)) return fail(`invalid value for ${action.setting}`);
      return { ok: true };
    }
    case 'setSchedule':
      if (!crewOk(action.crewId)) return fail('unknown crew member');
      if (!(Number.isInteger(action.hour) && action.hour >= 0 && action.hour < 24)) return fail('hour must be 0..23');
      if (!isActivity(action.activity)) return fail('unknown activity');
      return { ok: true };
    case 'startActivity':
      if (!crewOk(action.crewId)) return fail('unknown crew member');
      if (!isActivity(action.activity)) return fail('unknown activity');
      if (!(Number.isInteger(action.durationMinutes) && action.durationMinutes >= 1 && action.durationMinutes <= MAX_ACTIVITY_MINUTES))
        return fail(`durationMinutes must be an integer in 1..${MAX_ACTIVITY_MINUTES}`);
      return { ok: true };
    case 'cancelActivity':
      if (!crewOk(action.crewId)) return fail('unknown crew member');
      return { ok: true };
    default:
      return fail(`unknown action type "${String((action as { type: unknown }).type)}"`);
  }
}

/** Applies a validated action at the start of `state.tick`. */
export function applyAction(state: SimState, action: Action): void {
  switch (action.type) {
    case 'setSetting':
      (state.settings as unknown as Record<string, unknown>)[action.setting] = action.value;
      break;
    case 'setSchedule':
      state.crew[action.crewId].schedule[action.hour] = action.activity;
      break;
    case 'startActivity':
      state.crew[action.crewId].override = {
        activity: action.activity,
        untilTick: state.tick + action.durationMinutes,
      };
      break;
    case 'cancelActivity':
      state.crew[action.crewId].override = null;
      break;
  }
}
