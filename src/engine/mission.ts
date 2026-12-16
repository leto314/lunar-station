/**
 * Mission presets: the starting station for a given crew size.
 *
 * The default config is sized for 3 astronauts. For a larger crew, the stores
 * and the equipment that scales with the number of people grow with it:
 * - stores (food, potable water, O2 tank) in proportion to the crew;
 * - CO2 scrubber and water processor capacity (and their power) in proportion;
 * - battery, solar arrays and radiators by a fixed fraction per extra person,
 *   so that every crew size keeps a similar margin through the lunar night.
 * The habitat itself stays the same small module.
 */

import { defaultConfig, type DeepPartial, type StationConfig } from './config.js';

export const CREW_SIZES = { min: 3, max: 6 } as const;

/** Growth of battery, array and radiator size per astronaut above 3. */
const EXTRA_PER_PERSON = { battery: 0.14, solar: 0.25, radiators: 0.1 } as const;

/** Config overrides for a mission with `crewCount` astronauts (3 gives the defaults). */
export function missionConfig(crewCount: number): DeepPartial<StationConfig> {
  if (!(Number.isInteger(crewCount) && crewCount >= CREW_SIZES.min && crewCount <= CREW_SIZES.max))
    throw new Error(`crew count must be an integer in ${CREW_SIZES.min}..${CREW_SIZES.max}`);
  const d = defaultConfig();
  const per = crewCount / d.crew.count;
  const extra = crewCount - d.crew.count;
  return {
    crew: { count: crewCount },
    battery: { capacityKWh: d.battery.capacityKWh * (1 + EXTRA_PER_PERSON.battery * extra) },
    solar: { areaM2: d.solar.areaM2 * (1 + EXTRA_PER_PERSON.solar * extra) },
    thermal: { radiatorAreaM2: d.thermal.radiatorAreaM2 * (1 + EXTRA_PER_PERSON.radiators * extra) },
    loads: { scrubberW: d.loads.scrubberW * per, waterProcessorW: d.loads.waterProcessorW * per },
    atmosphere: { scrubberRemovalKgPerDayAtRef: d.atmosphere.scrubberRemovalKgPerDayAtRef * per },
    water: {
      initialPotableKg: d.water.initialPotableKg * per,
      processorKgPerHour: d.water.processorKgPerHour * per,
      wasteCapacityKg: d.water.wasteCapacityKg * per,
    },
    stores: { o2TankKg: d.stores.o2TankKg * per, foodKg: d.stores.foodKg * per },
  };
}
