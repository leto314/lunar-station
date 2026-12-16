/**
 * Physical constants and reference values used by the engine.
 *
 * Every value names its source (see "Data sources" in the README for their
 * terms of use). Values marked "rounded" are taken from the
 * cited reference at the precision this model needs; check them against the
 * table of the cited revision before relying on them for anything else.
 * Equipment sizing (panels, battery, loads...) is NOT here: it lives in
 * `config.ts` because it is a design choice, not a reference value.
 */

// ---------------------------------------------------------------------------
// Fundamental constants
// ---------------------------------------------------------------------------

/** Molar gas constant, J/(mol K). CODATA 2018 (exact since the 2019 SI). */
export const R_GAS = 8.314462618;

/** Stefan-Boltzmann constant, W/(m^2 K^4). CODATA 2018 (exact since the 2019 SI). */
export const STEFAN_BOLTZMANN = 5.670374419e-8;

/** Molar masses, kg/mol. IUPAC standard atomic weights (rounded). */
export const MOLAR_MASS = {
  O2: 0.031998,
  N2: 0.028014,
  CO2: 0.04401,
  H2O: 0.018015,
} as const;

export const KELVIN_OFFSET = 273.15;
export const SECONDS_PER_DAY = 86_400;
export const J_PER_KWH = 3.6e6;

// ---------------------------------------------------------------------------
// Sun, Earth orbit and Moon geometry
// ---------------------------------------------------------------------------

/**
 * Total solar irradiance at 1 AU, W/m^2.
 * Kopp, G. & Lean, J. L. (2011), "A new, lower value of total solar
 * irradiance: Evidence and climate significance", GRL 38, L01706.
 */
export const SOLAR_CONSTANT = 1361;

/**
 * Earth-Moon system orbital eccentricity around the Sun (rounded). The solar
 * flux at the Moon varies as 1/r^2, i.e. about +/- 2e = +/- 3.3 % over a year.
 * Standard orbital element (e.g. NASA Earth Fact Sheet).
 */
export const EARTH_ORBIT_ECCENTRICITY = 0.0167;

/** Day of year of Earth's perihelion (early January, rounded). */
export const PERIHELION_DAY_OF_YEAR = 3;

/** Anomalistic year, days (rounded). */
export const ANOMALISTIC_YEAR_DAYS = 365.2596;

/**
 * Synodic month (new Moon to new Moon), days. This is the length of one
 * lunar solar day at a fixed site: about 14.77 days of light, 14.77 of night
 * at the equator. Mean value, e.g. Meeus, "Astronomical Algorithms" (1998).
 */
export const SYNODIC_MONTH_DAYS = 29.530589;

/**
 * Inclination of the lunar equator to the ecliptic, degrees (Cassini's laws).
 * It bounds the Sun's declination as seen from the Moon: +/- 1.54 deg.
 */
export const LUNAR_EQUATOR_TO_ECLIPTIC_DEG = 1.543;

/**
 * Eclipse year, days: the period of the Sun's motion relative to the lunar
 * orbit nodes, hence the period of the Sun's declination seen from the Moon.
 */
export const ECLIPSE_YEAR_DAYS = 346.62;

// ---------------------------------------------------------------------------
// Lunar surface thermal environment
// ---------------------------------------------------------------------------

/**
 * Lunar regolith optical and thermal reference values.
 * - Bond albedo and IR emissivity: rounded values commonly used with the
 *   Diviner data, which give a ~385-390 K equatorial noon in radiative
 *   equilibrium.
 * - Night curve: equatorial surface cools quickly to ~120 K after sunset and
 *   slowly to ~95 K before sunrise.
 * Source: Williams, J.-P., Paige, D. A., Greenhagen, B. T., Sefton-Nash, E.
 * (2017), "The global surface temperatures of the Moon as measured by the
 * Diviner Lunar Radiometer Experiment", Icarus 283, 300-325.
 * The exponential night curve is a fit of this model, not of the paper.
 */
export const LUNAR_SURFACE = {
  bondAlbedo: 0.12,
  irEmissivity: 0.95,
  nightStartK: 120,
  nightMinK: 95,
  nightCoolingTimeHours: 100,
} as const;

// ---------------------------------------------------------------------------
// Crew metabolic reference values (per crew member per day, "CM-d")
// ---------------------------------------------------------------------------

/**
 * Nominal metabolic inputs and outputs, per crew member per day.
 *
 * Sources:
 * - O2 consumed 0.82 kg and CO2 produced 1.04 kg: NASA Life Support Baseline
 *   Values and Assumptions Document (BVAD), Anderson, M. S., Ewert, M. K.,
 *   Keener, J. F., NASA/TP-2015-218570 (Rev. 1, 2018; Rev. 2, 2022), nominal
 *   crew member (rounded).
 * - Food solids 0.62 kg and metabolic energy 11.82 MJ: Hanford, A. J. (2004),
 *   "Advanced Life Support Baseline Values and Assumptions Document",
 *   NASA/CR-2004-208941 (rounded).
 * - Water intake 3.30 kg (drink + food preparation + food moisture), urine
 *   1.60 kg and feces 0.12 kg (water + solids): rounded values within the
 *   ranges of the two documents above.
 * - Respiration + perspiration vapor is DERIVED so that the crew member is
 *   exactly mass-neutral (body mass constant): 0.82 + 0.62 + 3.30 - 1.04 -
 *   1.60 - 0.12 = 1.98 kg, within the BVAD range (about 1.9-2.3 kg).
 *   Metabolic water is implicitly included in this balance.
 *
 * The values include an exercise allowance. The engine scales them by an
 * activity factor whose daily average over the default schedule is ~1.
 */
export const CREW_PER_DAY = {
  o2ConsumedKg: 0.82,
  foodSolidsKg: 0.62,
  waterIntakeKg: 3.3,
  co2ProducedKg: 1.04,
  urineKg: 1.6,
  fecesKg: 0.12,
  metabolicEnergyJ: 11.82e6,
} as const;

/** Derived: respiration + perspiration water vapor per CM-d (mass balance). */
export const CREW_VAPOR_PER_DAY_KG =
  CREW_PER_DAY.o2ConsumedKg +
  CREW_PER_DAY.foodSolidsKg +
  CREW_PER_DAY.waterIntakeKg -
  CREW_PER_DAY.co2ProducedKg -
  CREW_PER_DAY.urineKg -
  CREW_PER_DAY.fecesKg;

/**
 * Chemical energy of the food store, J per kg of food solids. Derived so that
 * eating 0.62 kg releases the 11.82 MJ of metabolic heat (about 19 MJ/kg,
 * consistent with a mixed dry diet).
 */
export const FOOD_ENERGY_J_PER_KG = CREW_PER_DAY.metabolicEnergyJ / CREW_PER_DAY.foodSolidsKg;

// ---------------------------------------------------------------------------
// Habitability ranges (warning bands shown to the player)
// ---------------------------------------------------------------------------

/**
 * Nominal cabin ranges, rounded, after NASA-STD-3001 Volume 2, "NASA Space
 * Flight Human-System Standard: Human Factors, Habitability, and
 * Environmental Health" (check the current revision for exact limits).
 * These are UI warning bands. The game-over rules are separate game rules in
 * `config.ts` (`limits`), not a medical model of the crew.
 */
export const HABITABILITY = {
  ppO2MinKPa: 19.5,
  ppO2MaxKPa: 23.1,
  ppCO2MaxKPa: 0.4, // about 3 mmHg
  tempMinC: 18,
  tempMaxC: 27,
  rhMin: 0.25,
  rhMax: 0.75,
} as const;

// ---------------------------------------------------------------------------
// Water vapor
// ---------------------------------------------------------------------------

/**
 * Saturation vapor pressure over water, Pa (Magnus form).
 * Alduchov, O. A. & Eskridge, R. E. (1996), "Improved Magnus form
 * approximation of saturation vapor pressure", J. Appl. Meteor. 35, 601-609.
 */
export const MAGNUS = { a: 610.94, b: 17.625, c: 243.04 } as const;
