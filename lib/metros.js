// City codes that cover every airport in a city. Ignav accepts these directly (e.g. LON, PAR).
// `main` is the busiest airport, used where one location is needed (departure-time guide, train check).
export const METROS = {
  LON: { city: "London",         country: "GB", airports: ["LHR", "LGW", "STN", "LTN", "LCY", "SEN"], main: "LHR" },
  NYC: { city: "New York",       country: "US", airports: ["JFK", "EWR", "LGA"], main: "JFK" },
  PAR: { city: "Paris",          country: "FR", airports: ["CDG", "ORY", "BVA"], main: "CDG" },
  TYO: { city: "Tokyo",          country: "JP", airports: ["HND", "NRT"], main: "HND" },
  CHI: { city: "Chicago",        country: "US", airports: ["ORD", "MDW"], main: "ORD" },
  WAS: { city: "Washington",     country: "US", airports: ["IAD", "DCA", "BWI"], main: "IAD" },
  MIL: { city: "Milan",          country: "IT", airports: ["MXP", "LIN", "BGY"], main: "MXP" },
  ROM: { city: "Rome",           country: "IT", airports: ["FCO", "CIA"], main: "FCO" },
  STO: { city: "Stockholm",      country: "SE", airports: ["ARN", "BMA", "NYO"], main: "ARN" },
  OSA: { city: "Osaka",          country: "JP", airports: ["KIX", "ITM"], main: "KIX" },
  SEL: { city: "Seoul",          country: "KR", airports: ["ICN", "GMP"], main: "ICN" },
  BJS: { city: "Beijing",        country: "CN", airports: ["PEK", "PKX"], main: "PEK" },
  SAO: { city: "São Paulo",      country: "BR", airports: ["GRU", "CGH", "VCP"], main: "GRU" },
  RIO: { city: "Rio de Janeiro", country: "BR", airports: ["GIG", "SDU"], main: "GIG" },
  BUE: { city: "Buenos Aires",   country: "AR", airports: ["EZE", "AEP"], main: "EZE" },
  YTO: { city: "Toronto",        country: "CA", airports: ["YYZ", "YTZ"], main: "YYZ" },
  JKT: { city: "Jakarta",        country: "ID", airports: ["CGK", "HLP"], main: "CGK" },
};

// Wraps an airport lookup so city codes resolve to their main airport's location.
export function withMetros(lookup) {
  return code => {
    const c = String(code || "").toUpperCase(), m = METROS[c];
    if (!m) return lookup(c);
    const a = lookup(m.main);
    return a ? { ...a, code: c, name: `${m.city} (all airports)`, city: m.city, metro: true, airports: m.airports } : null;
  };
}
