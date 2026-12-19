import type { Province } from "./lead";

/*
 * Where Freedom Capital's lenders lend. Code checks a property's location against this list
 * (lib/sova/script.ts); the AI never decides it. A property whose city isn't listed gets the
 * script's "outside our area" lines.
 *
 * PLACEHOLDER: these metros are examples so the flow can be tested. Replace them with the real
 * lending areas before going live. Cities are matched case- and accent-insensitively.
 */
export const LENDING_AREAS: { label: string; province: Province; cities: string[] }[] = [
  {
    label: "Greater Vancouver",
    province: "BC",
    cities: [
      "Vancouver", "Burnaby", "Surrey", "Richmond", "Coquitlam", "Port Coquitlam", "Port Moody", "New Westminster",
      "North Vancouver", "West Vancouver", "Delta", "Langley", "White Rock", "Maple Ridge", "Pitt Meadows",
    ],
  },
  { label: "Fraser Valley", province: "BC", cities: ["Abbotsford", "Chilliwack", "Mission"] },
  { label: "Greater Victoria", province: "BC", cities: ["Victoria", "Saanich", "Langford", "Esquimalt", "Oak Bay", "Colwood"] },
  { label: "Calgary", province: "AB", cities: ["Calgary", "Airdrie", "Cochrane", "Chestermere"] },
  { label: "Edmonton", province: "AB", cities: ["Edmonton", "St. Albert", "Sherwood Park", "Spruce Grove", "Leduc"] },
  {
    label: "Greater Toronto Area",
    province: "ON",
    cities: ["Toronto", "Mississauga", "Brampton", "Vaughan", "Markham", "Richmond Hill", "Oakville", "Burlington", "Oshawa", "Pickering", "Ajax", "Whitby", "Milton"],
  },
  { label: "Ottawa", province: "ON", cities: ["Ottawa", "Kanata", "Nepean", "Orleans"] },
];

const normalize = (value: string) =>
  value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

// The lending area a city is in, or null if it isn't in one.
export function lendingAreaFor(city: string, province: Province): string | null {
  const wanted = normalize(city);
  const area = LENDING_AREAS.find((candidate) => candidate.province === province && candidate.cities.some((name) => normalize(name) === wanted));
  return area?.label ?? null;
}
