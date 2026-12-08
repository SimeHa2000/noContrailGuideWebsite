// Search handler tests with a fake Ignav and an in-memory store. No network, no keys.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { handleSearch, handleBook } from "../lib/search-core.js";

const airportTable = JSON.parse(fs.readFileSync(new URL("../lib/airports.json", import.meta.url)));
const NOW = Date.parse("2026-12-07T12:00:00Z");

const seg = (from, to, depL, arrL, depU, arrU, cc, fn, aircraft) => ({
  marketing_carrier_code: cc, flight_number: fn, operating_carrier_name: cc,
  departure_airport: from, arrival_airport: to,
  departure_time_local: depL + ":00", arrival_time_local: arrL + ":00",
  departure_time_utc: depU, arrival_time_utc: arrU, duration_minutes: 460, aircraft });

const oneWayFixture = { origin: "LHR", destination: "BOS", departure_date: "2026-12-10", itineraries: [
  { ignav_id: "night-ba", price: { amount: 310, currency: "GBP", status: "verified" },
    outbound: { carrier: "British Airways", segments: [seg("LHR","BOS","2026-12-10T19:00","2026-12-10T21:40","2026-12-10T19:00:00Z","2026-12-11T02:40:00Z","BA","203","Airbus A350-1000")] } },
  { ignav_id: "day-ba", price: { amount: 420, currency: "GBP", status: "verified" },
    outbound: { carrier: "British Airways", segments: [seg("LHR","BOS","2026-12-10T09:30","2026-12-10T12:10","2026-12-10T09:30:00Z","2026-12-10T17:10:00Z","BA","213","Airbus A350-1000")] } },
  { ignav_id: "via-dub", price: { amount: 290, currency: "GBP", status: "verified" },
    outbound: { carrier: "Aer Lingus", segments: [
      seg("LHR","DUB","2026-12-10T08:00","2026-12-10T09:20",null,null,"EI","EI151","Airbus A320"),
      seg("DUB","BOS","2026-12-10T11:00","2026-12-10T13:30",null,null,"EI","135","Airbus A330-300")] } },
]};

function fakeFetch(handlers) {
  const calls = [];
  const f = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body), key: init.headers["X-Api-Key"] });
    const h = handlers[new URL(url).pathname];
    const [status, body] = typeof h === "function" ? h(JSON.parse(init.body)) : h;
    return { ok: status < 400, status, json: async () => body };
  };
  f.calls = calls; return f;
}
const memStore = () => { const m = new Map(); return { get: async k => m.get(k) ?? null, set: async (k, v) => m.set(k, v), m }; };
const P = o => new URLSearchParams(o);
const deps = (fetchImpl, store = memStore(), env = { IGNAV_KEY: "test-key" }) => ({ env, store, fetchImpl, airportTable, now: NOW });

test("one-way search: calls Ignav correctly and ranks day nonstop first", async () => {
  const f = fakeFetch({ "/api/fares/one-way": [200, oneWayFixture] });
  const r = await handleSearch(P({ from: "lhr", to: "BOS", date: "2026-12-10" }), deps(f));
  assert.equal(r.status, 200);
  assert.equal(f.calls[0].key, "test-key");
  assert.deepEqual(f.calls[0].body, { origin: "LHR", destination: "BOS", departure_date: "2026-12-10", adults: 1, cabin_class: "economy", market: "GB" });
  const ids = r.body.outbound.map(x => x.id);
  for (const x of r.body.outbound) console.log(`  #${x.rank} ${x.id}: ${x.summary} · £${x.price.amount}`);
  assert.deepEqual(ids, ["day-ba", "via-dub", "night-ba"]);
  assert.equal(r.body.outbound[1].legs[1].flightNumber, "EI135", "carrier code added to bare numbers");
  assert.equal(r.body.outbound[1].legs[0].flightNumber, "EI151", "not doubled when already prefixed");
  assert.equal(r.body.outbound[0].legs[0].family, "Airbus A350");
  assert.equal(r.body.train, null);
  assert.match(r.body.googleFlights, /google\.com\/travel\/flights/);
});

test("results are cached for 30 minutes and count once against the cap", async () => {
  const f = fakeFetch({ "/api/fares/one-way": [200, oneWayFixture] });
  const store = memStore();
  const d = deps(f, store);
  await handleSearch(P({ from: "LHR", to: "BOS", date: "2026-12-10" }), d);
  const again = await handleSearch(P({ from: "LHR", to: "BOS", date: "2026-12-10" }), d);
  assert.equal(f.calls.length, 1);
  assert.equal(again.body.cached, true);
  assert.equal(store.m.get("usage:2026-12").count, 1);
  const later = await handleSearch(P({ from: "LHR", to: "BOS", date: "2026-12-10" }), { ...d, now: NOW + 31 * 60e3 });
  assert.equal(f.calls.length, 2);
  assert.notEqual(later.body.cached, true);
});

test("monthly cap reached: no API call, busy fallback", async () => {
  const f = fakeFetch({ "/api/fares/one-way": [200, oneWayFixture] });
  const store = memStore(); await store.set("usage:2026-12", { count: 5 });
  const r = await handleSearch(P({ from: "LHR", to: "BOS", date: "2026-12-10" }), deps(f, store, { IGNAV_KEY: "k", SEARCH_CAP_MONTHLY: "5" }));
  assert.equal(f.calls.length, 0);
  assert.equal(r.body.status, "busy");
  assert.ok(r.body.googleFlights);
});

test("round trip: one request, separate outbound and return lists", async () => {
  const rt = { itineraries: [
    { ignav_id: "rt1", price: { amount: 600, currency: "GBP" }, outbound: oneWayFixture.itineraries[1].outbound,
      inbound: { segments: [seg("BOS","LHR","2026-12-17T18:30","2026-12-18T06:10","2026-12-17T23:30:00Z","2026-12-18T06:10:00Z","BA","212","Boeing 777-200")] } },
    { ignav_id: "rt2", price: { amount: 560, currency: "GBP" }, outbound: oneWayFixture.itineraries[1].outbound,
      inbound: { segments: [seg("BOS","LHR","2026-12-17T08:15","2026-12-17T19:50","2026-12-17T13:15:00Z","2026-12-17T19:50:00Z","BA","238","Boeing 777-200")] } },
  ]};
  const f = fakeFetch({ "/api/fares/round-trip": [200, rt] });
  const r = await handleSearch(P({ from: "LHR", to: "BOS", date: "2026-12-10", return: "2026-12-17" }), deps(f));
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0].body.return_date, "2026-12-17");
  assert.equal(r.body.outbound.length, 1, "same outbound flight collapsed");
  assert.equal(r.body.outbound[0].price.amount, 560, "cheapest combination kept");
  assert.equal(r.body.inbound.length, 2);
  for (const x of r.body.inbound) console.log(`  return #${x.rank}: ${x.summary}`);
  assert.equal(r.body.inbound[0].legs[0].flightNumber, "BA238", "daytime return ranks above the overnight");
  assert.equal(r.body.pricesAreRoundTrip, true);
  assert.equal(r.body.pairs.length, 2);
  const pick = r.body.pairs.find(p => p.out === r.body.outbound[0].sig && p.in === r.body.inbound[0].sig);
  assert.equal(pick.id, "rt2", "pair lookup finds the bookable combination");
});

test("city code: LON is sent to Ignav as-is; Google fallback uses Heathrow", async () => {
  const f = fakeFetch({ "/api/fares/one-way": [200, oneWayFixture] });
  const r = await handleSearch(P({ from: "LON", to: "BOS", date: "2026-12-10" }), deps(f));
  assert.equal(f.calls[0].body.origin, "LON");
  assert.equal(r.body.outbound.length, 3);
  assert.equal(r.body.outbound[0].legs[0].fromName, "London Heathrow");
  assert.ok(r.body.outbound[0].legs[0].kgCO2 > 0 && r.body.outbound[0].legs[0].distanceKm > 5000);
  const { tfs } = await import("../lib/gflights.js");
  assert.equal(r.body.googleFlights.includes(tfs([{ date: "2026-12-10", from: "LHR", to: "BOS" }])), true);
});

test("short European route gets a train suggestion", async () => {
  const f = fakeFetch({ "/api/fares/one-way": [200, { itineraries: [] }] });
  const r = await handleSearch(P({ from: "STR", to: "FRA", date: "2026-12-10" }), deps(f));
  assert.equal(r.body.train.distanceKm < 200, true);
  assert.equal(r.body.outbound.length, 0);
});

test("input validation and provider errors", async () => {
  const f = fakeFetch({ "/api/fares/one-way": [404, { error: { code: "route_not_found", message: "No route" } }] });
  assert.equal((await handleSearch(P({ from: "LHR", to: "LHR", date: "2026-12-10" }), deps(f))).status, 400);
  assert.equal((await handleSearch(P({ from: "LHR", to: "BOS", date: "2026-11-01" }), deps(f))).status, 400);
  assert.equal((await handleSearch(P({ from: "LHR", to: "BOS", date: "10/12/2026" }), deps(f))).status, 400);
  const nf = await handleSearch(P({ from: "LHR", to: "BOS", date: "2026-12-10" }), deps(f));
  assert.equal(nf.body.status, "ok"); assert.equal(nf.body.outbound.length, 0);
  const f2 = fakeFetch({ "/api/fares/one-way": [429, { error: { code: "monthly_spend_limit_reached" } }] });
  assert.equal((await handleSearch(P({ from: "LHR", to: "BOS", date: "2026-12-10" }), deps(f2))).body.status, "busy");
  const nokey = await handleSearch(P({ from: "LHR", to: "BOS", date: "2026-12-10" }), deps(f, memStore(), {}));
  assert.equal(nokey.body.status, "unavailable");
});

test("book: looks up the link once, then redirects; falls back to Google Flights", async () => {
  const f = fakeFetch({ "/api/fares/booking-links": [200, { booking_options: [{ fare_name: "Basic", links: [
    { url: "https://agent.example/x", provider_name: "Agent", provider_type: "ota" },
    { url: "https://www.britishairways.com/book?x", provider_name: "British Airways", provider_type: "airline" }] }] }] });
  const store = memStore();
  const r = await handleBook(P({ id: "day-ba" }), deps(f, store));
  assert.equal(r.status, 302);
  assert.match(r.headers.location, /britishairways/);
  await handleBook(P({ id: "day-ba" }), deps(f, store));
  assert.equal(f.calls.length, 1, "cached");
  const bad = await handleBook(P({ fallback: "https://evil.example" }), deps(f, store));
  assert.equal(bad.headers.location, "https://www.google.com/travel/flights");
});
