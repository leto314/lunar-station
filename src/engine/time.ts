/**
 * Simulation clock: one tick is one minute of mission time.
 *
 * Tick 0 is the start of the mission. The station clock (used by the crew
 * schedules) starts at `mission.startClockMinutes` after midnight, so a run
 * can begin in the morning.
 */

export const TICK_SECONDS = 60;
export const TICKS_PER_HOUR = 60;
export const TICKS_PER_DAY = 24 * TICKS_PER_HOUR;

/** 0-based number of full days elapsed since the start of the mission. */
export function missionDay(tick: number): number {
  return Math.floor(tick / TICKS_PER_DAY);
}

/** Minutes since midnight on the station clock, 0-1439. */
export function clockMinutes(tick: number, startClockMinutes: number): number {
  return (tick + startClockMinutes) % TICKS_PER_DAY;
}

/** Hour of the station clock, 0-23. */
export function hourOfDay(tick: number, startClockMinutes: number): number {
  return Math.floor(clockMinutes(tick, startClockMinutes) / TICKS_PER_HOUR);
}

export function pad2(n: number): string {
  return n < 10 ? `0${n}` : `${n}`;
}

/** "HH:MM" station clock. */
export function formatClock(tick: number, startClockMinutes: number): string {
  const m = clockMinutes(tick, startClockMinutes);
  return `${pad2(Math.floor(m / 60))}:${pad2(m % 60)}`;
}
