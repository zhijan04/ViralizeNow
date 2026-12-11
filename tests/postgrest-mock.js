// Imita lo mínimo de la API de Supabase (PostgREST + broadcast) sobre un Postgres local,
// para correr la función real (index.ts) con Deno. Uso: node tests/postgrest-mock.js <puerto> <base>
const http = require("http");
const { Pool } = require("pg");
const port = Number(process.argv[2] || 5555);
const pool = new Pool({ host: "/var/run/postgresql", user: "postgres", database: process.argv[3] || "frame_http", max: 8 });
const broadcasts = [];
const TABLES = new Set(["users", "sessions", "clients", "projects", "videos", "reviews", "comments", "activity", "notifications", "settings", "kv"]);

http.createServer(async (req, res) => {
  const send = (code, obj) => { res.writeHead(code, { "Content-Type": "application/json" }); res.end(obj === undefined ? "" : JSON.stringify(obj)); };
  try {
    if (!req.headers.apikey) return send(401, { message: "falta apikey" });
    const url = new URL(req.url, "http://x");
    let body = "";
    for await (const c of req) body += c;
    if (req.method === "POST" && url.pathname === "/rest/v1/rpc/frame_apply") {
      const r = await pool.query("select frame_apply($1::jsonb) as r", [JSON.stringify(JSON.parse(body).changes)]);
      return send(200, r.rows[0].r);
    }
    if (req.method === "POST" && url.pathname === "/realtime/v1/api/broadcast") {
      broadcasts.push(JSON.parse(body));
      return send(202);
    }
    if (req.method === "GET" && url.pathname === "/__broadcasts") return send(200, broadcasts);
    const m = url.pathname.match(/^\/rest\/v1\/([a-z]+)$/);
    if (req.method === "GET" && m && TABLES.has(m[1])) {
      const order = url.searchParams.get("order");
      let sql = `select * from ${m[1]}`;
      if (order) sql += " order by " + order.split(",").map((p) => { const [c, d] = p.split("."); return `"${c.replace(/"/g, "")}" ${d === "desc" ? "desc" : "asc"}`; }).join(", ");
      const limit = Math.min(Number(url.searchParams.get("limit") || 1000), 1000); // Supabase corta en 1000
      sql += ` limit ${limit} offset ${Number(url.searchParams.get("offset") || 0)}`;
      const r = await pool.query(sql);
      return send(200, r.rows.map((row) => { if (row.seq !== undefined) row.seq = Number(row.seq); return row; }));
    }
    send(404, { message: "no existe" });
  } catch (e) {
    send(400, { message: e.message });
  }
}).listen(port, () => console.log("mock de Supabase en", port));
