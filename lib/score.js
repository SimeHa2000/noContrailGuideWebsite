// nocontrailguide.org — climate scoring engine (Phase 1)
// One module used by the browser pages, the methods page and the search function,
// so the published method and the ranking can never drift apart.
//
//   S_i = Σ_legs [ L_a + c_a·d + R · c_a·d · w(n) · s_a ]      (kg CO2e per economy passenger)
//
// Every number below is listed on methods.html. Change it here and the page follows.

export const PARAMS = {
  R: 1.7,          // contrail-cirrus warming relative to CO2, per unit fuel (Lee et al. 2021: 57.4 / 34.3 mW m-2)
  W_DAY: 0.4,      // night weighting from Stuber et al. (2006): 25% of traffic at night gives ~70% of contrail forcing
  W_NIGHT: 2.8,    //   w_night = 0.70/0.25, w_day = 0.30/0.75, so the traffic-weighted mean of w is 1
  NIGHT_SHARE_OF_TRAFFIC: 0.25,
  S_LOW_SOOT: 0.7, // provisional: low-soot (lean-burn) families; revisit against Teoh/Ponsonby vPM results
  TRIAL_BAND: 0.05,// trial airlines rank first among flights scoring within 5% of each other
  CRUISE_KMH: 840, // used only when a schedule gives no times
};

// ICAO Carbon Emissions Calculator routing correction to great-circle distance.
export function routingAllowanceKm(gcdKm) {
  if (gcdKm < 550) return 50;
  if (gcdKm <= 5500) return 100;
  return 125;
}

// Aircraft families. c = cruise kg CO2 per economy passenger-km; L = kg CO2 per passenger
// for one take-off/climb/approach/landing cycle on top of cruise burn.
// Derived offline from typical block fuel burn, typical seat count and an 82% load factor
// (CO2 = 3.16 × fuel). Estimates for ranking, not certified figures.
export const FAMILIES = {
  A220:     { name: "Airbus A220",               c: 0.060, L: 20, lowSoot: false },
  A320CEO:  { name: "Airbus A319/A320/A321 (older)", c: 0.066, L: 22, lowSoot: false },
  A320NEO:  { name: "Airbus A320neo family",     c: 0.056, L: 21, lowSoot: true  },
  B737NG:   { name: "Boeing 737 (older)",        c: 0.066, L: 22, lowSoot: false },
  B737MAX:  { name: "Boeing 737 MAX",            c: 0.057, L: 21, lowSoot: true  },
  EJET:     { name: "Embraer E-Jet",             c: 0.075, L: 22, lowSoot: false },
  A330:     { name: "Airbus A330",               c: 0.088, L: 33, lowSoot: false },
  A350:     { name: "Airbus A350",               c: 0.078, L: 33, lowSoot: false },
  B767:     { name: "Boeing 767",                c: 0.100, L: 33, lowSoot: false },
  B777:     { name: "Boeing 777",                c: 0.089, L: 35, lowSoot: false },
  B787:     { name: "Boeing 787",                c: 0.079, L: 33, lowSoot: true  },
  B747:     { name: "Boeing 747",                c: 0.113, L: 39, lowSoot: false },
  A380:     { name: "Airbus A380",               c: 0.099, L: 39, lowSoot: false },
  UNKNOWN:  { name: "Unknown aircraft",          c: 0.080, L: 30, lowSoot: false },
};

// IATA / ICAO type codes → family. Covers the codes flight APIs usually return.
const CODE_MAP = {
  "221":"A220","223":"A220","BCS1":"A220","BCS3":"A220",
  "319":"A320CEO","320":"A320CEO","321":"A320CEO","A319":"A320CEO","A320":"A320CEO","A321":"A320CEO","32A":"A320CEO","32B":"A320CEO",
  "31N":"A320NEO","32N":"A320NEO","32Q":"A320NEO","A19N":"A320NEO","A20N":"A320NEO","A21N":"A320NEO",
  "73G":"B737NG","73H":"B737NG","738":"B737NG","739":"B737NG","B737":"B737NG","B738":"B737NG","B739":"B737NG",
  "7M7":"B737MAX","7M8":"B737MAX","7M9":"B737MAX","B37M":"B737MAX","B38M":"B737MAX","B39M":"B737MAX",
  "E70":"EJET","E75":"EJET","E90":"EJET","E95":"EJET","290":"EJET","295":"EJET","E170":"EJET","E175":"EJET","E190":"EJET","E195":"EJET","E290":"EJET","E295":"EJET",
  "332":"A330","333":"A330","338":"A330","339":"A330","A332":"A330","A333":"A330","A338":"A330","A339":"A330",
  "359":"A350","351":"A350","A359":"A350","A35K":"A350",
  "763":"B767","764":"B767","B763":"B767","B764":"B767",
  "772":"B777","77L":"B777","773":"B777","77W":"B777","779":"B777","B772":"B777","B77L":"B777","B773":"B777","B77W":"B777","B779":"B777",
  "788":"B787","789":"B787","781":"B787","B788":"B787","B789":"B787","B78X":"B787",
  "744":"B747","748":"B747","74H":"B747","B744":"B747","B748":"B747",
  "388":"A380","A388":"A380",
};

export function familyOf(code) {
  if (!code) return "UNKNOWN";
  const k = String(code).trim().toUpperCase();
  if (FAMILIES[k]) return k;
  if (CODE_MAP[k]) return CODE_MAP[k];
  // Free-text names, e.g. "Boeing 787-9", "Airbus A320neo"
  const t = k.replace(/[\s-]/g, "");
  if (/A?380/.test(t)) return "A380";
  if (/747/.test(t)) return "B747";
  if (/787/.test(t)) return "B787";
  if (/777/.test(t)) return "B777";
  if (/767/.test(t)) return "B767";
  if (/A?350/.test(t)) return "A350";
  if (/A?330/.test(t)) return "A330";
  if (/737MAX|MAX8|MAX9/.test(t)) return "B737MAX";
  if (/737/.test(t)) return "B737NG";
  if (/A?3(19|20|21)NEO|A2[01]N/.test(t)) return "A320NEO";
  if (/A?3(19|20|21)/.test(t)) return "A320CEO";
  if (/A220|CS[13]00/.test(t)) return "A220";
  if (/E1[79]\d|EJET|EMBRAER/.test(t)) return "EJET";
  return "UNKNOWN";
}

// Airlines running operational contrail-avoidance trials (IATA codes). Shown as a badge
// and used only to order flights that score within TRIAL_BAND of each other.
export const TRIAL_AIRLINES = {
  CX: "Cathay Pacific: contrail-avoidance trials with Google",
  AA: "American Airlines: contrail-avoidance trials with Google and Breakthrough Energy",
};

// ---------- geometry and sun ----------
const D2R = Math.PI / 180, R2D = 180 / Math.PI;

export function greatCircle(a, b) {
  const [p1, l1, p2, l2] = [a.lat * D2R, a.lon * D2R, b.lat * D2R, b.lon * D2R];
  const del = 2 * Math.asin(Math.sqrt(Math.sin((p2 - p1) / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin((l2 - l1) / 2) ** 2));
  const point = f => {
    if (del === 0) return [a.lat, a.lon];
    const A = Math.sin((1 - f) * del) / Math.sin(del), B = Math.sin(f * del) / Math.sin(del);
    const x = A * Math.cos(p1) * Math.cos(l1) + B * Math.cos(p2) * Math.cos(l2);
    const y = A * Math.cos(p1) * Math.sin(l1) + B * Math.cos(p2) * Math.sin(l2);
    const z = A * Math.sin(p1) + B * Math.sin(p2);
    return [Math.atan2(z, Math.hypot(x, y)) * R2D, Math.atan2(y, x) * R2D];
  };
  return { km: del * 6371, point };
}

export function sunElevation(ms, lat, lon) {
  const d = ms / 86400000 + 2440587.5 - 2451545.0;
  const g = (357.529 + 0.98560028 * d) * D2R, q = 280.459 + 0.98564736 * d;
  const L = (q + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) * D2R;
  const e = (23.439 - 0.00000036 * d) * D2R;
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L));
  const dec = Math.asin(Math.sin(e) * Math.sin(L));
  const gmst = ((18.697374558 + 24.06570982441908 * d) % 24) * 15;
  const H = (gmst + lon) * D2R - ra;
  return Math.asin(Math.sin(lat * D2R) * Math.sin(dec) + Math.cos(lat * D2R) * Math.cos(dec) * Math.cos(H)) * R2D;
}

// Share of cruise whose contrails would form at night or last past sunset (within 2 h).
// depUtc/arrUtc in ms. If arrival is unknown, flight time is estimated from distance.
export function nightExposure(from, to, depUtc, arrUtc) {
  const gc = greatCircle(from, to);
  const airborne = arrUtc ? Math.max(arrUtc - depUtc - 20 * 60e3, 30 * 60e3) : (gc.km / PARAMS.CRUISE_KMH) * 3600e3;
  const t0 = depUtc + (arrUtc ? 10 * 60e3 : 0);       // taxi-out allowance when times are block times
  const start = 25 * 60e3, end = airborne - 30 * 60e3, step = 5 * 60e3;
  let n = 0, night = 0, dusk = 0;
  for (let t = start; t <= end; t += step) {
    const [lat, lon] = gc.point(t / airborne), now = t0 + t;
    if (sunElevation(now, lat, lon) < 0) night++;
    else if (sunElevation(now + 2 * 3600e3, lat, lon) < 0) dusk++;
    n++;
  }
  if (!n) return { n: 0, night: 0, dusk: 0 };
  return { n: (night + dusk) / n, night: night / n, dusk: dusk / n };
}

export const nightWeight = n => PARAMS.W_DAY * (1 - n) + PARAMS.W_NIGHT * n;

// ---------- scoring ----------
// leg: { from:{code,lat,lon}, to:{code,lat,lon}, depUtc, arrUtc?, aircraft?, airline? }
export function scoreLeg(leg) {
  const gcd = greatCircle(leg.from, leg.to).km;
  const d = gcd + routingAllowanceKm(gcd);
  const famKey = familyOf(leg.aircraft);
  const fam = FAMILIES[famKey];
  const exp = nightExposure(leg.from, leg.to, leg.depUtc, leg.arrUtc);
  const w = nightWeight(exp.n);
  const s = fam.lowSoot ? PARAMS.S_LOW_SOOT : 1;
  const cruise = fam.c * d;
  const co2 = fam.L + cruise;
  const contrail = PARAMS.R * cruise * w * s;
  return { distanceKm: d, family: famKey, familyName: fam.name, lowSoot: fam.lowSoot,
           night: exp.n, w, s, co2, contrail, total: co2 + contrail };
}

// itinerary: { legs:[...], price?, airlines?:[codes] }
export function scoreItinerary(it) {
  const legs = it.legs.map(scoreLeg);
  const total = legs.reduce((a, l) => a + l.total, 0);
  const co2 = legs.reduce((a, l) => a + l.co2, 0);
  const contrail = legs.reduce((a, l) => a + l.contrail, 0);
  // night exposure weighted by each leg's cruise distance
  const dsum = legs.reduce((a, l) => a + l.distanceKm, 0);
  const night = legs.reduce((a, l) => a + l.night * l.distanceKm, 0) / dsum;
  const airlines = it.airlines || [...new Set(it.legs.map(l => l.airline).filter(Boolean))];
  const trial = airlines.some(a => TRIAL_AIRLINES[a]);
  return { ...it, score: { total, co2, contrail, night, stops: legs.length - 1, legs, trial } };
}

// Rank: by total; a trial airline moves ahead of any flight it is within TRIAL_BAND of.
export function rankItineraries(its) {
  const scored = its.map(i => (i.score ? i : scoreItinerary(i)));
  const key = i => i.score.total * (i.score.trial ? 1 - PARAMS.TRIAL_BAND : 1);
  scored.sort((a, b) => key(a) - key(b) || a.score.total - b.score.total);
  const best = Math.min(...scored.map(i => i.score.total));
  scored.forEach((i, k) => { i.score.rank = k + 1; i.score.vsBest = i.score.total / best; });
  return scored;
}

// One-line explanation shown under each result.
export function breakdown(it) {
  const s = it.score;
  const parts = [s.stops === 0 ? "Nonstop" : s.stops === 1 ? "1 stop" : `${s.stops} stops`];
  parts.push(`${Math.round(s.night * 100)}% night`);
  const fams = [...new Set(s.legs.map(l => l.familyName))].filter(n => n !== "Unknown aircraft");
  const low = s.legs.every(l => l.lowSoot);
  if (fams.length) parts.push((low ? "low-soot " : "") + fams.join(" + "));
  if (s.trial) parts.push("contrail-avoidance airline");
  parts.push(`≈ ${Math.round(s.total).toLocaleString("en-GB")} kg CO₂e`);
  return parts.join(" · ");
}
