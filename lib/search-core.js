// Search request handling, independent of Netlify so it can be tested locally.
// deps: { env, store, fetchImpl, airportTable, now }
//   store: { get(key) -> json|null, set(key, json) }   (Netlify Blobs in production, a Map in tests)

import { searchFlights, bookingLink, ProviderError } from "./ignav.js";
import { makeAirportLookup, rankResults } from "./rank-results.js";
import { greatCircle } from "./score.js";
import { googleFlightsLink } from "./gflights.js";
import { METROS, withMetros } from "./metros.js";

export const CACHE_MINUTES = 30;          // Ignav allows reusing results for up to 30 minutes
const DEFAULT_CAP = 250;                  // searches per calendar month; override with SEARCH_CAP_MONTHLY

const EUROPE = new Set("AL AD AT BA BE BG BY CH CY CZ DE DK EE ES FI FR GB GI GR HR HU IE IS IT LI LT LU LV MC MD ME MK MT NL NO PL PT RO RS SE SI SK SM UA VA XK".split(" "));

const json = (status, body, extra = {}) => ({ status, body, headers: { "content-type": "application/json", ...extra } });
const iata = s => String(s || "").trim().toUpperCase().slice(0, 3);
const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(s || "") && !Number.isNaN(Date.parse(s));
const monthKey = now => `usage:${new Date(now).toISOString().slice(0, 7)}`;

async function underCap(deps) {
  const cap = Number(deps.env.SEARCH_CAP_MONTHLY || DEFAULT_CAP);
  const used = (await deps.store.get(monthKey(deps.now)))?.count || 0;
  return { ok: used < cap, used, cap };
}
async function countUse(deps) {
  const k = monthKey(deps.now);
  const used = (await deps.store.get(k))?.count || 0;
  await deps.store.set(k, { count: used + 1 });
}

function googleFlightsUrl(o, d, date, ret) {
  const main = c => METROS[c]?.main || c;           // Google links need an airport, not a city code
  const legs = [{ date, from: main(o), to: main(d) }];
  if (ret) legs.push({ date: ret, from: main(d), to: main(o) });
  return googleFlightsLink(legs);
}

function trainSuggestion(a, b) {
  if (!a || !b || !EUROPE.has(a.country) || !EUROPE.has(b.country)) return null;
  const km = greatCircle(a, b).km;
  if (km >= 800) return null;
  return {
    distanceKm: Math.round(km),
    db: `https://int.bahn.de/en`,
    trainline: `https://www.thetrainline.com/`,
    from: a.city, to: b.city,
  };
}

export async function handleSearch(params, deps) {
  const origin = iata(params.get("from")), destination = iata(params.get("to"));
  const date = params.get("date"), returnDate = params.get("return") || null;
  const market = (params.get("market") || "GB").toUpperCase().slice(0, 2);
  if (!/^[A-Z]{3}$/.test(origin) || !/^[A-Z]{3}$/.test(destination) || origin === destination)
    return json(400, { error: "Choose two different airports using their three-letter codes, for example LHR and BOS." });
  if (!isDate(date) || (returnDate && !isDate(returnDate)))
    return json(400, { error: "Dates must look like 2026-12-10." });
  const today = new Date(deps.now).toISOString().slice(0, 10);
  if (date < today) return json(400, { error: "The departure date is in the past. Choose today or a later date." });
  if (returnDate && returnDate < date) return json(400, { error: "The return date is before the departure date." });

  const airport = withMetros(makeAirportLookup(deps.airportTable));
  const fallback = { googleFlights: googleFlightsUrl(origin, destination, date, returnDate),
                     train: trainSuggestion(airport(origin), airport(destination)) };

  const cacheKey = `search:v1:${origin}:${destination}:${date}:${returnDate || "-"}:${market}`;
  const cached = await deps.store.get(cacheKey);
  if (cached && deps.now - cached.fetchedAt < CACHE_MINUTES * 60e3)
    return json(200, { ...cached.body, cached: true });

  const cap = await underCap(deps);
  if (!cap.ok) return json(200, { status: "busy", message: "Live search is busy this month. The departure-time guide below still works for your route.", ...fallback });
  if (!deps.env.IGNAV_KEY) return json(200, { status: "unavailable", message: "Live search isn't set up yet.", ...fallback });

  let raw;
  try {
    raw = await searchFlights({ origin, destination, date, returnDate, market }, deps.env.IGNAV_KEY, deps.fetchImpl);
  } catch (e) {
    if (e instanceof ProviderError) {
      if (e.code === "route_not_found") return json(200, { status: "ok", outbound: [], inbound: returnDate ? [] : null, ...fallback, note: "No flights were found for this route and date." });
      if ([402, 429, 503].includes(e.status) || e.code === "unable_to_complete_request")
        return json(200, { status: "busy", message: "Live search is busy right now. Try again in a few minutes, or use the guide below.", ...fallback });
      if (e.status === 400) return json(400, { error: e.message || "The flight search didn't accept that request." });
      if (e.status === 401) return json(200, { status: "unavailable", message: "Live search isn't set up correctly yet.", ...fallback });
    }
    return json(502, { error: "The flight search didn't respond. Try again in a minute.", ...fallback });
  }
  await countUse(deps);

  const out = rankResults(raw.outbound, airport);
  const inb = raw.inbound ? rankResults(raw.inbound, airport) : null;
  const body = {
    status: "ok", origin, destination, date, returnDate, market,
    pricesAreRoundTrip: raw.roundTripPrices,
    outbound: out.results, inbound: inb ? inb.results : null, pairs: raw.pairs || null,
    skipped: out.skipped.length + (inb ? inb.skipped.length : 0),
    ...fallback,
    fetchedAt: new Date(deps.now).toISOString(),
  };
  await deps.store.set(cacheKey, { fetchedAt: deps.now, body });
  return json(200, body);
}

export async function handleBook(params, deps) {
  const id = String(params.get("id") || "").slice(0, 200);
  const back = params.get("fallback");
  const safeBack = back && /^https:\/\/www\.google\.com\/travel\/flights(\/search)?\?/.test(back) ? back : "https://www.google.com/travel/flights";
  if (!id) return { status: 302, headers: { location: safeBack }, body: null };
  const key = `book:v1:${id}`;
  const cached = await deps.store.get(key);
  let link = cached && deps.now - cached.fetchedAt < CACHE_MINUTES * 60e3 ? cached.link : null;
  if (!link && deps.env.IGNAV_KEY && (await underCap(deps)).ok) {
    try {
      link = await bookingLink(id, deps.env.IGNAV_KEY, deps.fetchImpl);
      await countUse(deps);
      if (link) await deps.store.set(key, { fetchedAt: deps.now, link });
    } catch { link = null; }
  }
  const url = link?.url && /^https?:\/\//.test(link.url) ? link.url : safeBack;
  return { status: 302, headers: { location: url, "cache-control": "no-store" }, body: null };
}
