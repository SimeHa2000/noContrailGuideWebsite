// GET /api/book?id=<ignav_id>&fallback=<google flights url>
// Looks up a booking link only when a visitor clicks Book (each lookup is billable), then redirects.
import { getStore } from "@netlify/blobs";
import { handleBook } from "../../lib/search-core.js";

const blobStore = () => {
  const s = getStore({ name: "flight-search", consistency: "strong" });
  return { get: k => s.get(k, { type: "json" }), set: (k, v) => s.setJSON(k, v) };
};

export default async (req) => {
  const params = new URL(req.url).searchParams;
  const r = await handleBook(params, { env: process.env, store: blobStore(), fetchImpl: fetch, now: Date.now() });
  return new Response(r.body, { status: r.status, headers: r.headers });
};

export const config = { path: "/api/book", method: ["GET"] };
