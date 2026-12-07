// Run with: node --test test/
import test from "node:test";
import assert from "node:assert/strict";
import { PARAMS, FAMILIES, familyOf, scoreItinerary, rankItineraries, breakdown, nightWeight } from "../lib/score.js";

const AP = {
  LHR: { code: "LHR", lat: 51.47, lon: -0.4543 },
  BOS: { code: "BOS", lat: 42.3656, lon: -71.0096 },
  DUB: { code: "DUB", lat: 53.4213, lon: -6.2701 },
  KEF: { code: "KEF", lat: 63.985, lon: -22.6056 },
  STR: { code: "STR", lat: 48.6899, lon: 9.222 },
  FRA: { code: "FRA", lat: 50.0379, lon: 8.5622 },
};
const utc = s => Date.parse(s);
const leg = (f, t, dep, arr, aircraft, airline) => ({ from: AP[f], to: AP[t], depUtc: utc(dep), arrUtc: utc(arr), aircraft, airline });

test("night weights average to 1 over traffic", () => {
  const avg = PARAMS.NIGHT_SHARE_OF_TRAFFIC * PARAMS.W_NIGHT + (1 - PARAMS.NIGHT_SHARE_OF_TRAFFIC) * PARAMS.W_DAY;
  assert.ok(Math.abs(avg - 1) < 1e-9);
  assert.equal(nightWeight(0), 0.4);
  assert.equal(nightWeight(1), 2.8);
});

test("aircraft codes map to families", () => {
  assert.equal(familyOf("789"), "B787");
  assert.equal(familyOf("A20N"), "A320NEO");
  assert.equal(familyOf("Boeing 737 MAX 8"), "B737MAX");
  assert.equal(familyOf("Airbus A350-900"), "A350");
  assert.equal(familyOf("77W"), "B777");
  assert.equal(familyOf(""), "UNKNOWN");
  assert.equal(FAMILIES.A350.lowSoot, false);
  assert.equal(FAMILIES.B787.lowSoot, true);
});

// 10 Dec 2026: LHR→BOS in winter
const dayNonstop   = { id: "day",   legs: [leg("LHR","BOS","2026-12-10T09:30:00Z","2026-12-10T17:10:00Z","A350","BA")] };
const nightNonstop = { id: "night", legs: [leg("LHR","BOS","2026-12-10T19:00:00Z","2026-12-11T02:40:00Z","A350","BA")] };
const dayOneStop   = { id: "1stop", legs: [
  leg("LHR","DUB","2026-12-10T08:00:00Z","2026-12-10T09:20:00Z","A320","EI"),
  leg("DUB","BOS","2026-12-10T11:00:00Z","2026-12-10T18:30:00Z","A330","EI")] };

test("LHR→BOS: day nonstop far below night nonstop", () => {
  const d = scoreItinerary(dayNonstop).score, n = scoreItinerary(nightNonstop).score;
  console.log(`  day nonstop:   ${d.total.toFixed(0)} kg (CO2 ${d.co2.toFixed(0)}, contrail ${d.contrail.toFixed(0)}, night ${(d.night*100).toFixed(0)}%)`);
  console.log(`  night nonstop: ${n.total.toFixed(0)} kg (CO2 ${n.co2.toFixed(0)}, contrail ${n.contrail.toFixed(0)}, night ${(n.night*100).toFixed(0)}%)`);
  assert.ok(d.night < 0.2 && n.night > 0.8);
  assert.ok(n.total > 2 * d.total);
  assert.ok(Math.abs(d.co2 - n.co2) < 1e-6, "same aircraft and route give same CO2");
});

test("daytime one-stop beats overnight nonstop (the controversial result)", () => {
  const ranked = rankItineraries([nightNonstop, dayOneStop, dayNonstop]);
  for (const r of ranked) console.log(`  #${r.score.rank} ${r.id}: ${breakdown(r)}  (×${r.score.vsBest.toFixed(2)})`);
  assert.deepEqual(ranked.map(r => r.id), ["day", "1stop", "night"]);
  const one = ranked.find(r => r.id === "1stop").score;
  assert.ok(one.co2 > scoreItinerary(dayNonstop).score.co2, "connection costs more CO2");
});

test("low-soot factor scales only the contrail term", () => {
  const a = scoreItinerary({ legs: [leg("LHR","BOS","2026-12-10T19:00:00Z","2026-12-11T02:40:00Z","788","BA")] }).score.legs[0];
  assert.equal(a.s, 0.7);
  const expected = PARAMS.R * FAMILIES.B787.c * a.distanceKm * a.w * 0.7;
  assert.ok(Math.abs(a.contrail - expected) < 1e-6);
});

test("trial airline wins within 5%, not beyond", () => {
  const base = scoreItinerary(dayNonstop);
  const mk = (id, total, trial) => ({ id, score: { ...base.score, total, trial } });
  let r = rankItineraries([mk("plain", 1000, false), mk("trial", 1040, true)]);
  assert.equal(r[0].id, "trial");
  r = rankItineraries([mk("plain", 1000, false), mk("trial", 1070, true)]);
  assert.equal(r[0].id, "plain");
});

test("STR→FRA short hop: small but non-zero", () => {
  const s = scoreItinerary({ legs: [leg("STR","FRA","2026-12-10T07:00:00Z","2026-12-10T07:55:00Z","A20N","LH")] }).score;
  console.log(`  STR→FRA A320neo: ${s.total.toFixed(0)} kg`);
  assert.ok(s.total > 20 && s.total < 80);
});
