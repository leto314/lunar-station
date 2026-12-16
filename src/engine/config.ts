/**
 * Station configuration: site, equipment sizing, initial stocks and game
 * rules. Everything here is a design assumption of this simulation (unlike
 * `constants.ts`, which holds reference values). All units are SI unless the
 * field name says otherwise (kWh, kPa, degrees C, hours, kg per day...).
 */

export type PanelTracking = 'horizontal' | 'single-axis-ns' | 'dual-axis';

export interface StationConfig {
  site: {
    name: string;
    /** Selenographic latitude, degrees (+ north). */
    latitudeDeg: number;
    /** Selenographic longitude, degrees (+ east). Display only. */
    longitudeDeg: number;
  };
  mission: {
    durationDays: number;
    /** Calendar day of year at mission start (sets the Earth-Sun distance). */
    startDayOfYear: number;
    /** Local solar time at start, expressed as Earth hours after sunrise. */
    startHoursAfterSunrise: number;
    /** Phase of the Sun's lunar declination cycle at start, days. */
    declinationPhaseDays: number;
    /** Station clock at tick 0, minutes after midnight (07:00 = 420). */
    startClockMinutes: number;
  };
  crew: {
    count: number;
    /** Pool of (invented) names the seed draws from. */
    namePool: string[];
    /** Daily metabolic factor is drawn uniformly in [1 - s, 1 + s]. */
    dailyMetabolicSpread: number;
  };
  solar: {
    areaM2: number;
    /** Cell efficiency at beginning of life. */
    efficiency: number;
    /** Packing, wiring, temperature and dust derating, 0-1. */
    derate: number;
    tracking: PanelTracking;
  };
  battery: {
    capacityKWh: number;
    initialSoc: number;
    chargeEfficiency: number;
    dischargeEfficiency: number;
    maxChargeKW: number;
    maxDischargeKW: number;
  };
  loads: {
    /** Avionics, communications, power conditioning: always on. */
    avionicsW: number;
    /** Cabin fans and condensing heat exchanger. */
    airFansW: number;
    /** Coolant loop pumps. */
    thermalLoopW: number;
    /** CO2 scrubber while running. */
    scrubberW: number;
    /** Water processor while running. */
    waterProcessorW: number;
    lightingFullW: number;
    lightingDimW: number;
    /** Laptops and tools per working crew member. */
    workStationW: number;
    heaterMaxW: number;
    heatPumpMaxW: number;
  };
  habitat: {
    /** Pressurized free volume of all modules, m^3. */
    freeVolumeM3: number;
    /** Effective heat capacity of air, structure and equipment, J/K. */
    heatCapacityJPerK: number;
    /** Effective emittance of the multilayer insulation. */
    mliEffectiveEmittance: number;
    /** Outer area of the pressurized modules, m^2. */
    mliAreaM2: number;
    /** View factor from the hull to the ground (rest is cold sky). */
    groundViewFactor: number;
  };
  thermal: {
    radiatorAreaM2: number;
    radiatorEmissivity: number;
    /** Vertical radiators facing north/south: half ground, half sky. */
    radiatorGroundViewFactor: number;
    /** Coolant loop temperature on the cold side, K. */
    loopTempK: number;
    /** Heat pump efficiency as a fraction of the Carnot COP. */
    heatPumpCarnotFraction: number;
    /** Highest radiator temperature the heat pump can reach, K. */
    maxRadiatorTempK: number;
    /** Time constant of the cabin temperature controller, s. */
    controlTimeConstantS: number;
  };
  atmosphere: {
    initialTempC: number;
    totalPressureKPa: number;
    o2SetpointKPa: number;
    initialPpCO2KPa: number;
    initialRh: number;
    o2MakeupMaxKgPerHour: number;
    /** Scrubber removal capacity at the reference CO2 partial pressure. */
    scrubberRemovalKgPerDayAtRef: number;
    scrubberRefPpCO2KPa: number;
    /** Auto mode hysteresis (on above, off below), kPa. */
    scrubberAutoOnKPa: number;
    scrubberAutoOffKPa: number;
    rhTarget: number;
    condensateMaxKgPerHour: number;
  };
  water: {
    initialPotableKg: number;
    initialWasteKg: number;
    wasteCapacityKg: number;
    processorKgPerHour: number;
    recoveryFraction: number;
    /** Auto mode hysteresis on the waste water tank, kg. */
    autoStartKg: number;
    autoStopKg: number;
  };
  stores: {
    o2TankKg: number;
    foodKg: number;
  };
  /**
   * Game rules: the station is lost when a limit is exceeded continuously
   * for `graceMinutes`, or immediately when water or food runs out. These are
   * rules of the game, not a medical model.
   */
  limits: {
    ppO2MinKPa: number;
    ppO2MaxKPa: number;
    ppCO2MaxKPa: number;
    tempMinC: number;
    tempMaxC: number;
    graceMinutes: number;
  };
}

export type DeepPartial<T> = {
  [K in keyof T]?: T[K] extends (infer U)[] ? U[] : T[K] extends object ? DeepPartial<T[K]> : T[K];
};

export function defaultConfig(): StationConfig {
  return {
    site: {
      name: 'Mare Tranquillitatis (near-equatorial)',
      latitudeDeg: 0.67,
      longitudeDeg: 23.47,
    },
    mission: {
      durationDays: 365,
      startDayOfYear: 60,
      startHoursAfterSunrise: 24,
      declinationPhaseDays: 0,
      startClockMinutes: 7 * 60,
    },
    crew: {
      count: 3,
      namePool: ['Mira', 'Tomas', 'Ines', 'Kofi', 'Yuki', 'Lena', 'Arjun', 'Sofia', 'Pavel', 'Noor', 'Emil', 'Zara'],
      dailyMetabolicSpread: 0.05,
    },
    solar: {
      areaM2: 20,
      efficiency: 0.3,
      derate: 0.85,
      tracking: 'single-axis-ns',
    },
    battery: {
      capacityKWh: 640,
      initialSoc: 1,
      chargeEfficiency: 0.95,
      dischargeEfficiency: 0.95,
      maxChargeKW: 10,
      maxDischargeKW: 10,
    },
    loads: {
      avionicsW: 400,
      airFansW: 150,
      thermalLoopW: 100,
      scrubberW: 500,
      waterProcessorW: 350,
      lightingFullW: 300,
      lightingDimW: 90,
      workStationW: 60,
      heaterMaxW: 3000,
      heatPumpMaxW: 3000,
    },
    // Starter base: one horizontal cylinder, 4 m in diameter and 10 m long,
    // plus a small airlock (about 125 m^3 gross, 175 m^2 of outer surface).
    habitat: {
      freeVolumeM3: 80,
      heatCapacityJPerK: 2.0e6,
      mliEffectiveEmittance: 0.02,
      mliAreaM2: 175,
      groundViewFactor: 0.5,
    },
    thermal: {
      radiatorAreaM2: 40,
      radiatorEmissivity: 0.9,
      radiatorGroundViewFactor: 0.5,
      loopTempK: 280,
      heatPumpCarnotFraction: 0.4,
      maxRadiatorTempK: 400,
      controlTimeConstantS: 1800,
    },
    atmosphere: {
      initialTempC: 22,
      totalPressureKPa: 101.3,
      o2SetpointKPa: 21.3,
      initialPpCO2KPa: 0.2,
      initialRh: 0.45,
      o2MakeupMaxKgPerHour: 0.5,
      scrubberRemovalKgPerDayAtRef: 4.2,
      scrubberRefPpCO2KPa: 0.4,
      scrubberAutoOnKPa: 0.37,
      scrubberAutoOffKPa: 0.3,
      rhTarget: 0.5,
      condensateMaxKgPerHour: 1,
    },
    water: {
      initialPotableKg: 300,
      initialWasteKg: 0,
      wasteCapacityKg: 250,
      processorKgPerHour: 1,
      recoveryFraction: 0.9,
      autoStartKg: 20,
      autoStopKg: 2,
    },
    stores: {
      o2TankKg: 1000,
      foodKg: 720,
    },
    limits: {
      ppO2MinKPa: 15,
      ppO2MaxKPa: 30,
      ppCO2MaxKPa: 1.3,
      tempMinC: 10,
      tempMaxC: 32,
      graceMinutes: 60,
    },
  };
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Returns a new config: the defaults overridden by `partial`. */
export function makeConfig(partial: DeepPartial<StationConfig> = {}): StationConfig {
  const merge = (base: Record<string, unknown>, over: Record<string, unknown>): Record<string, unknown> => {
    const out: Record<string, unknown> = { ...base };
    for (const key of Object.keys(over)) {
      const b = base[key];
      const o = over[key];
      if (o === undefined) continue;
      out[key] = isPlainObject(b) && isPlainObject(o) ? merge(b, o) : Array.isArray(o) ? [...o] : o;
    }
    return out;
  };
  const config = merge(defaultConfig() as unknown as Record<string, unknown>, partial as Record<string, unknown>);
  return validateConfig(config as unknown as StationConfig);
}

function validateConfig(c: StationConfig): StationConfig {
  const fail = (msg: string): never => {
    throw new Error(`Invalid station config: ${msg}`);
  };
  if (!(c.crew.count >= 1 && c.crew.count <= 6 && Number.isInteger(c.crew.count))) fail('crew.count must be an integer in 1..6');
  if (c.crew.namePool.length < c.crew.count) fail('crew.namePool is smaller than crew.count');
  if (Math.abs(c.site.latitudeDeg) > 89) fail('site.latitudeDeg must be within +/-89 degrees');
  if (!(c.mission.durationDays > 0)) fail('mission.durationDays must be positive');
  if (!(Number.isInteger(c.mission.startClockMinutes) && c.mission.startClockMinutes >= 0 && c.mission.startClockMinutes < 1440))
    fail('mission.startClockMinutes must be an integer in 0..1439');
  if (!(c.battery.initialSoc >= 0 && c.battery.initialSoc <= 1)) fail('battery.initialSoc must be in 0..1');
  if (!(c.water.recoveryFraction >= 0 && c.water.recoveryFraction <= 1)) fail('water.recoveryFraction must be in 0..1');
  if (!(c.thermal.maxRadiatorTempK > c.thermal.loopTempK)) fail('thermal.maxRadiatorTempK must exceed thermal.loopTempK');
  if (!(c.atmosphere.scrubberAutoOnKPa > c.atmosphere.scrubberAutoOffKPa)) fail('scrubber auto thresholds are inverted');
  if (!(c.water.autoStartKg > c.water.autoStopKg)) fail('water processor auto thresholds are inverted');
  return c;
}
