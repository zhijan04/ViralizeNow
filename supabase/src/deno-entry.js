// ------------------------------------------------------------- servidor HTTP
import { createHash } from "node:crypto";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL");
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || Deno.env.get("SERVICE_KEY") || "";
const CHANNEL = "frame-ops";

function dbHeaders() {
  const h = { apikey: SERVICE_KEY, "Content-Type": "application/json" };
  // Las claves viejas son JWT y van también en Authorization; las nuevas (sb_secret_…) solo en apikey.
  if (SERVICE_KEY.split(".").length === 3) h.Authorization = "Bearer " + SERVICE_KEY;
  return h;
}

async function rest(path, init = {}) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { ...init, headers: dbHeaders() });
  if (!res.ok) throw new Error(`Base de datos ${res.status}: ${await res.text()}`);
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}

const PAGE = 1000; // máximo de filas por consulta en Supabase
const deps = {
  async loadTable(table, { order, window, limit }) {
    if (limit) return rest(`${table}?select=*&limit=${limit}`);
    const out = [];
    const ord = window ? order.replace(/\.asc/g, ".desc") : order;
    for (let off = 0; ; off += PAGE) {
      const size = window ? Math.min(PAGE, window - off) : PAGE;
      if (size <= 0) break;
      const rows = await rest(`${table}?select=*&order=${ord}&limit=${size}&offset=${off}`);
      out.push(...rows);
      if (rows.length < size) break;
    }
    return window ? out.reverse() : out;
  },
  loadKv: () => rest("kv?select=*"),
  apply: (changes) => rest("rpc/frame_apply", { method: "POST", body: JSON.stringify({ changes }) }),
  async broadcast(version) {
    await fetch(`${SUPABASE_URL}/realtime/v1/api/broadcast`, {
      method: "POST",
      headers: dbHeaders(),
      body: JSON.stringify({ messages: [{ topic: CHANNEL, event: "changed", payload: { version }, private: false }] }),
    });
  },
  backupKey: Deno.env.get("BACKUP_KEY") || "",
  sha256: (bytes) => Array.from(createHash("sha256").update(new Uint8Array(bytes.map((b) => (b + 256) % 256))).digest()),
};

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const reply = (obj, status = 200) =>
  new Response(JSON.stringify(obj), { status, headers: { ...CORS, "Content-Type": "application/json; charset=utf-8" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method === "GET") return reply({ ok: true, app: "Frame Ops", time: new Date().toISOString() });
  let body;
  try {
    body = JSON.parse((await req.text()) || "{}");
  } catch {
    return reply({ ok: false, error: "Pedido inválido" });
  }
  try {
    return reply(await runRequest(body, deps));
  } catch (e) {
    console.error(e);
    return reply({ ok: false, error: "Ocurrió un error en el servidor. Probá de nuevo en un momento." });
  }
});
