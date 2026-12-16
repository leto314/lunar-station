/**
 * Sun position, irradiance and surface temperature at the station site.
 * Everything here is a pure function of the tick and the config, so it can be
 * sampled at any time without running the engine.
 */

import type { PanelTracking, StationConfig } from './config.js';
import {
  ANOMALISTIC_YEAR_DAYS,
  EARTH_ORBIT_ECCENTRICITY,
  ECLIPSE_YEAR_DAYS,
  LUNAR_EQUATOR_TO_ECLIPTIC_DEG,
  LUNAR_SURFACE,
  PERIHELION_DAY_OF_YEAR,
  SOLAR_CONSTANT,
  STEFAN_BOLTZMANN,
  SYNODIC_MONTH_DAYS,
} from './constants.js';
import { TICKS_PER_DAY } from './time.js';

const TWO_PI = 2 * Math.PI;
const DEG = Math.PI / 180;
const SYNODIC_HOURS = SYNODIC_MONTH_DAYS * 24;

export interface SunSample {
  /** Local hour angle, rad, 0 at local noon, increasing with time. */
  hourAngleRad: number;
  /** Sun declination relative to the lunar equator, rad. */
  declinationRad: number;
  elevationRad: number;
  /** Azimuth from north towards east, rad. */
  azimuthRad: number;
  /** Unit vector to the Sun in local east-north-up coordinates. */
  east: number;
  north: number;
  up: number;
  /** Solar flux at the Moon (no atmosphere), W/m^2. */
  irradianceWm2: number;
  isDay: boolean;
  /** Local lunar solar time on a 24 "lunar hour" dial, 12 = noon. */
  lunarLocalHours: number;
  /** Earth hours until the next sunset (day) or sunrise (night). */
  hoursToTransition: number;
  /** Earth hours since the last sunset. */
  hoursSinceSunset: number;
  surfaceTempK: number;
}

export function createSunSample(): SunSample {
  return {
    hourAngleRad: 0,
    declinationRad: 0,
    elevationRad: 0,
    azimuthRad: 0,
    east: 0,
    north: 0,
    up: 0,
    irradianceWm2: 0,
    isDay: false,
    lunarLocalHours: 0,
    hoursToTransition: 0,
    hoursSinceSunset: 0,
    surfaceTempK: 0,
  };
}

function wrap2Pi(x: number): number {
  const r = x % TWO_PI;
  return r < 0 ? r + TWO_PI : r;
}

export function sunDeclinationRad(config: StationConfig, days: number): number {
  return (
    LUNAR_EQUATOR_TO_ECLIPTIC_DEG * DEG * Math.sin((TWO_PI * (days + config.mission.declinationPhaseDays)) / ECLIPSE_YEAR_DAYS)
  );
}

/** Half-length of the day expressed as an hour angle (sunset hour angle). */
function sunsetHourAngle(latRad: number, decRad: number): number {
  const c = -Math.tan(latRad) * Math.tan(decRad);
  return c <= -1 ? Math.PI : c >= 1 ? 0 : Math.acos(c);
}

/** Hour angle at tick 0, from `startHoursAfterSunrise`. */
export function initialHourAngle(config: StationConfig): number {
  const lat = config.site.latitudeDeg * DEG;
  const h0 = sunsetHourAngle(lat, sunDeclinationRad(config, 0));
  return -h0 + (TWO_PI * config.mission.startHoursAfterSunrise) / SYNODIC_HOURS;
}

/** Fills `out` with the Sun as seen from the site at the start of `tick`. */
export function sampleSun(config: StationConfig, tick: number, out: SunSample): SunSample {
  const days = tick / TICKS_PER_DAY;
  const lat = config.site.latitudeDeg * DEG;
  const h = initialHourAngle(config) + (TWO_PI * days) / SYNODIC_MONTH_DAYS;
  const dec = sunDeclinationRad(config, days);

  const cosDec = Math.cos(dec);
  const sinDec = Math.sin(dec);
  const cosLat = Math.cos(lat);
  const sinLat = Math.sin(lat);
  const cosH = Math.cos(h);
  const east = -cosDec * Math.sin(h);
  const north = cosLat * sinDec - sinLat * cosDec * cosH;
  const up = sinLat * sinDec + cosLat * cosDec * cosH;

  const doy = config.mission.startDayOfYear + days;
  const flux =
    SOLAR_CONSTANT *
    (1 + 2 * EARTH_ORBIT_ECCENTRICITY * Math.cos((TWO_PI * (doy - PERIHELION_DAY_OF_YEAR)) / ANOMALISTIC_YEAR_DAYS));

  const hWrapped = wrap2Pi(h);
  const hSet = sunsetHourAngle(lat, dec);
  const sinceSunset = wrap2Pi(hWrapped - hSet);
  const isDay = up > 0;
  const toTransition = isDay ? wrap2Pi(hSet - hWrapped) : wrap2Pi(-hSet - hWrapped);

  out.hourAngleRad = hWrapped;
  out.declinationRad = dec;
  out.east = east;
  out.north = north;
  out.up = up;
  out.elevationRad = Math.asin(Math.max(-1, Math.min(1, up)));
  out.azimuthRad = wrap2Pi(Math.atan2(east, north));
  out.irradianceWm2 = flux;
  out.isDay = isDay;
  out.lunarLocalHours = ((hWrapped / TWO_PI) * 24 + 12) % 24;
  out.hoursToTransition = (toTransition / TWO_PI) * SYNODIC_HOURS;
  out.hoursSinceSunset = (sinceSunset / TWO_PI) * SYNODIC_HOURS;
  out.surfaceTempK = surfaceTemperatureK(flux, up, out.hoursSinceSunset);
  return out;
}

/**
 * Regolith surface temperature: radiative equilibrium by day, exponential
 * cooling curve by night; the warmer of the two (see LUNAR_SURFACE).
 * Thermal inertia of the regolith during the day is neglected.
 */
export function surfaceTemperatureK(fluxWm2: number, sinElevation: number, hoursSinceSunset: number): number {
  const s = LUNAR_SURFACE;
  const night = s.nightMinK + (s.nightStartK - s.nightMinK) * Math.exp(-hoursSinceSunset / s.nightCoolingTimeHours);
  if (sinElevation <= 0) return night;
  const absorbed = (1 - s.bondAlbedo) * fluxWm2 * sinElevation;
  const day = Math.sqrt(Math.sqrt(absorbed / (s.irEmissivity * STEFAN_BOLTZMANN)));
  return day > night ? day : night;
}

/** Cosine of the incidence angle on the panels for a tracking mode. */
export function panelIncidence(tracking: PanelTracking, sun: SunSample): number {
  if (sun.up <= 0) return 0;
  switch (tracking) {
    case 'horizontal':
      return sun.up;
    case 'single-axis-ns':
      // Horizontal north-south axis: the panel normal turns in the east-up
      // plane and follows the Sun's projection on it.
      return Math.sqrt(sun.east * sun.east + sun.up * sun.up);
    case 'dual-axis':
      return 1;
  }
}

/** Tilt of a north-south single-axis tracker, rad (0 = flat, + = west). */
export function trackerTiltRad(sun: SunSample): number {
  if (sun.up <= 0) return 0;
  return Math.atan2(-sun.east, sun.up);
}
