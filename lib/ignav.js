// Ignav adapter: the only file that knows Ignav's request and response format.
// To switch provider later, write another adapter that returns the same normalised shape.
// Docs: https://ignav.com/docs/reference  ·  OpenAPI: https://ignav.com/api/openapi.json

const BASE = "https://ignav.com/api";

export class ProviderError extends Error {
  constructor(status, code, message) { super(message || code); this.status = status; this.code = code; }
}

async function post(path, body, key, fetchImpl) {
  const res = await fetchImpl(`${BASE}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Api-Key": key },
    body: JSON.stringify(body),
  });
  let data = null;
  try { data = await res.json(); } catch { /* non-JSON error page */ }
  if (!res.ok) {
    const e = data?.error || {};
    throw new ProviderError(res.status, e.code || `http_${res.status}`, e.message);
  }
  return data;
}

function flightNo(seg) {
  const code = seg.marketing_carrier_code || "";
  const num = seg.flight_number == null ? "" : String(seg.flight_number);
  if (!num) return null;
  return num.toUpperCase().startsWith(code.toUpperCase()) && code ? num.toUpperCase() : `${code}${num}`.toUpperCase();
}

function normLeg(seg) {
  const utc = s => (s ? Date.parse(s) : undefined);
  return {
    from: seg.departure_airport, to: seg.arrival_airport,
    dep: (seg.departure_time_local || "").slice(0, 16), arr: (seg.arrival_time_local || "").slice(0, 16) || null,
    depUtc: utc(seg.departure_time_utc), arrUtc: utc(seg.arrival_time_utc),
    airline: seg.marketing_carrier_code || null, flightNumber: flightNo(seg),
    operatedBy: seg.operating_carrier_name || null, aircraft: seg.aircraft || null,
    minutes: seg.duration_minutes ?? null,
  };
}

const signature = legs => legs.map(l => `${l.flightNumber || l.airline}@${l.dep}`).join("|");

// Collapse itineraries into distinct options for one direction, keeping the cheapest price seen.
function collapse(list, pick) {
  const byKey = new Map();
  for (const it of list) {
    const part = pick(it);
    if (!part?.segments?.length) continue;
    const legs = part.segments.map(normLeg);
    const key = signature(legs);
    const price = it.price ? { amount: it.price.amount, currency: it.price.currency } : null;
    const prev = byKey.get(key);
    if (!prev || (price && (!prev.price || price.amount < prev.price.amount))) {
      byKey.set(key, { id: it.ignav_id ? `${it.ignav_id}` : key, sig: key,
        carrier: part.carrier || null, price, legs });
    }
  }
  return [...byKey.values()];
}

// Returns { outbound:[normalised], inbound:[normalised]|null, roundTripPrices:boolean }
export async function searchFlights({ origin, destination, date, returnDate, market = "GB" }, key, fetchImpl = fetch) {
  const body = { origin, destination, departure_date: date, adults: 1, cabin_class: "economy", market };
  if (returnDate) {
    const data = await post("/fares/round-trip", { ...body, return_date: returnDate }, key, fetchImpl);
    const its = data?.itineraries || [];
    const pairs = its.filter(i => i.outbound?.segments?.length && i.inbound?.segments?.length).map(i => ({
      out: signature(i.outbound.segments.map(normLeg)), in: signature(i.inbound.segments.map(normLeg)),
      id: i.ignav_id || null, price: i.price ? { amount: i.price.amount, currency: i.price.currency } : null }));
    return { outbound: collapse(its, i => i.outbound), inbound: collapse(its, i => i.inbound), pairs, roundTripPrices: true };
  }
  const data = await post("/fares/one-way", body, key, fetchImpl);
  return { outbound: collapse(data?.itineraries || [], i => i.outbound), inbound: null, roundTripPrices: false };
}

// One billable request: only called when a visitor clicks "Book".
export async function bookingLink(ignavId, key, fetchImpl = fetch) {
  const data = await post("/fares/booking-links", { ignav_id: ignavId }, key, fetchImpl);
  const links = (data?.booking_options || []).flatMap(o => (o.links || []).map(l => ({ ...l, fare: o.fare_name })));
  const pref = links.find(l => /airline/i.test(l.provider_type || "")) || links[0];
  return pref ? { url: pref.url, provider: pref.provider_name || null, price: pref.price ?? null } : null;
}
