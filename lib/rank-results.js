// Provider-agnostic glue: normalised itineraries in, scored and ranked results out.
// Every flight provider adapter (Ignav today, others later) returns this shape:
//
//   { id, price:{amount, currency}|null, bookingUrl|null,
//     legs:[{ from:"LHR", to:"BOS", dep:"2026-12-10T09:30", arr:"2026-12-10T12:10",   // local times at each airport
//             depUtc?:ms, arrUtc?:ms, airline:"BA", flightNumber:"BA213", aircraft:"A350"|null }] }
//
// Local times are converted to UTC with each airport's time zone when the provider gives no UTC.

import { scoreItinerary, rankItineraries, breakdown, familyOf, FAMILIES, TRIAL_AIRLINES } from "./score.js";

export function makeAirportLookup(table) {
  return code => {
    const r = table[String(code || "").toUpperCase()];
    return r ? { code: String(code).toUpperCase(), name: r[0], city: r[1], country: r[2], lat: r[3], lon: r[4], tz: r[5], size: r[6] ?? 0 } : null;
  };
}

function tzOffsetMs(tz, utcMs) {
  const p = {};
  new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(new Date(utcMs)).forEach(x => (p[x.type] = x.value));
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(utcMs / 1000) * 1000;
}

// "2026-12-10T09:30" (wall-clock time in tz) → UTC ms. Strings with an explicit offset or Z are parsed directly.
export function localToUtc(local, tz) {
  if (/[zZ]|[+-]\d\d:?\d\d$/.test(local)) return Date.parse(local);
  const [d, t = "00:00"] = local.split("T");
  const [y, m, day] = d.split("-").map(Number);
  const [hh, mm] = t.split(":").map(Number);
  const guess = Date.UTC(y, m - 1, day, hh, mm);
  let utc = guess - tzOffsetMs(tz, guess);
  utc = guess - tzOffsetMs(tz, utc);
  return utc;
}

export function rankResults(itineraries, airport) {
  const usable = [], skipped = [];
  for (const it of itineraries) {
    try {
      const legs = it.legs.map(l => {
        const from = airport(l.from), to = airport(l.to);
        if (!from || !to) throw new Error(`unknown airport ${!from ? l.from : l.to}`);
        return { ...l, from, to,
          depUtc: l.depUtc ?? localToUtc(l.dep, from.tz),
          arrUtc: l.arrUtc ?? (l.arr ? localToUtc(l.arr, to.tz) : undefined) };
      });
      usable.push({ ...it, legs });
    } catch (e) { skipped.push({ id: it.id, reason: e.message }); }
  }
  const ranked = rankItineraries(usable);
  return {
    results: ranked.map(r => ({
      id: r.id,
      sig: r.sig || null,
      carrier: r.carrier || null,
      rank: r.score.rank,
      price: r.price || null,
      bookingUrl: r.bookingUrl || null,
      kgCO2e: Math.round(r.score.total),
      kgCO2: Math.round(r.score.co2),
      kgContrail: Math.round(r.score.contrail),
      vsBest: Math.round(r.score.vsBest * 100) / 100,
      nightShare: Math.round(r.score.night * 100) / 100,
      stops: r.score.stops,
      trialAirline: r.score.trial,
      trialNote: r.score.trial ? [...new Set(r.legs.map(l => TRIAL_AIRLINES[l.airline]).filter(Boolean))].join("; ") : null,
      summary: breakdown(r),
      legs: r.legs.map((l, i) => ({
        from: l.from.code, fromCity: l.from.city, fromName: l.from.name, to: l.to.code, toCity: l.to.city, toName: l.to.name,
        dep: l.dep, arr: l.arr || null, depUtc: l.depUtc, arrUtc: l.arrUtc ?? null,
        airline: l.airline || null, flightNumber: l.flightNumber || null,
        aircraft: l.aircraft || null, family: r.score.legs[i].familyName, lowSoot: r.score.legs[i].lowSoot,
        operatedBy: l.operatedBy || null, minutes: l.minutes ?? null, distanceKm: Math.round(r.score.legs[i].distanceKm),
        kgCO2: Math.round(r.score.legs[i].co2), kgContrail: Math.round(r.score.legs[i].contrail),
        night: Math.round(r.score.legs[i].night * 100) / 100,
      })),
    })),
    skipped,
  };
}

export const knownFamily = code => familyOf(code) !== "UNKNOWN";
export { FAMILIES };
