// GET /api/search?from=LHR&to=BOS&date=2026-12-10[&return=2026-12-17][&market=GB]
import { getStore } from "@netlify/blobs";
import airportTable from "../../lib/airports.json";
import { handleSearch } from "../../lib/search-core.js";

const blobStore = () => {
  const s = getStore({ name: "flight-search", consistency: "strong" });
  return { get: k => s.get(k, { type: "json" }), set: (k, v) => s.setJSON(k, v) };
};

export default async (req) => {
  const params = new URL(req.url).searchParams;
  const r = await handleSearch(params, { env: process.env, store: blobStore(), fetchImpl: fetch, airportTable, now: Date.now() });
  return new Response(JSON.stringify(r.body), { status: r.status, headers: r.headers });
};

export const config = { path: "/api/search", method: ["GET"] };
