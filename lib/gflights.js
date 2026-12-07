// Google Flights deep links. Google encodes a search as a base64url protobuf in the `tfs`
// parameter of /travel/flights/search. Field numbers below were read from real Google links:
//   top:  2 = 0, 3 = one leg (repeated), 8 = passengers (1 adult), 9 = seat (1 economy), 19 = trip type (1 return, 2 one way)
//   leg:  2 = date "YYYY-MM-DD", 5 = max stops, 6 = airline code (repeated), 13 / 14 = from / to airport {1: 1, 2: "LHR"}
// This lands on Google's results for that route and date, filtered to the chosen flight's
// airline(s) and number of stops, so the suggested flight is at or near the top.

function varint(n) {
  const out = [];
  let v = BigInt(n);
  do { let b = Number(v & 0x7fn); v >>= 7n; if (v) b |= 0x80; out.push(b); } while (v);
  return out;
}
const tag = (field, wire) => varint((field << 3) | wire);
const enc = new TextEncoder();
const int = (field, n) => [...tag(field, 0), ...varint(n)];
const bytes = (field, arr) => [...tag(field, 2), ...varint(arr.length), ...arr];
const str = (field, s) => bytes(field, [...enc.encode(s)]);

function legMsg({ date, from, to, maxStops, airlines = [] }) {
  return [
    ...str(2, date),
    ...(maxStops == null ? [] : int(5, maxStops)),
    ...[...new Set(airlines.filter(Boolean))].flatMap(a => str(6, a)),
    ...bytes(13, [...int(1, 1), ...str(2, from)]),
    ...bytes(14, [...int(1, 1), ...str(2, to)]),
  ];
}

export function tfs(legs) {
  const msg = [...int(2, 0), ...legs.flatMap(l => bytes(3, legMsg(l))), ...int(8, 1), ...int(9, 1), ...int(19, legs.length > 1 ? 1 : 2)];
  let bin = ""; for (const b of msg) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

// legs: [{ date, from, to, maxStops?, airlines? }] — one entry for one way, two for a return trip.
export function googleFlightsLink(legs, { currency = "GBP", lang = "en-GB" } = {}) {
  return `https://www.google.com/travel/flights/search?tfs=${tfs(legs)}&curr=${currency}&hl=${lang}`;
}

// From one ranked result (and optionally the chosen return), build a link filtered to those flights.
export function linkForResult(out, ret) {
  const leg = r => ({ date: r.legs[0].dep.slice(0, 10), from: r.legs[0].from, to: r.legs[r.legs.length - 1].to,
    maxStops: r.stops, airlines: r.legs.map(l => l.airline) });
  return googleFlightsLink(ret ? [leg(out), leg(ret)] : [leg(out)]);
}
