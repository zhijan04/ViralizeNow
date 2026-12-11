// Corre la función de Supabase (núcleo + Code.gs) en Node contra un Postgres real.
// Necesita PostgreSQL local y el paquete «pg» (NODE_PATH). Crea la base frame_test desde cero.
const vm = require("vm");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { Client, Pool } = require("pg");
const { core } = require("../tools/build-supabase");

const PG = { host: process.env.PGHOST || "/var/run/postgresql", user: process.env.PGUSER || "postgres" };

function orderSql(order, desc) {
  return order.split(",").map((part) => {
    const [col, dir] = part.split(".");
    const d = desc ? (dir === "asc" ? "desc" : "asc") : dir;
    return `"${col}" ${d}`;
  }).join(", ");
}

async function freshDb(name = "frame_test") {
  const admin = new Client({ ...PG, database: "postgres" });
  await admin.connect();
  await admin.query(`drop database if exists ${name} with (force)`);
  await admin.query(`create database ${name}`);
  for (const r of ["anon", "authenticated", "service_role"]) {
    await admin.query(`do $$ begin if not exists (select from pg_roles where rolname = '${r}') then create role ${r}; end if; end $$`);
  }
  await admin.end();
  const db = new Pool({ ...PG, database: name, max: 8 });
  const schema = fs.readFileSync(path.join(__dirname, "../supabase/schema.sql"), "utf8");
  await db.query(schema);
  await db.query(schema); // se puede correr dos veces
  return db;
}

function makeDeps(db, extra = {}) {
  return {
    async loadTable(table, { order, window, limit }) {
      if (limit) return (await db.query(`select * from ${table} limit ${limit}`)).rows;
      if (window) return (await db.query(`select * from ${table} order by ${orderSql(order, true)} limit ${window}`)).rows.reverse();
      return (await db.query(`select * from ${table} order by ${orderSql(order)}`)).rows;
    },
    async loadKv() {
      return (await db.query("select key, value, expires_at from kv")).rows.map((r) => ({ ...r, expires_at: r.expires_at ? r.expires_at.toISOString() : null }));
    },
    async apply(changes) {
      return (await db.query("select frame_apply($1::jsonb) as r", [JSON.stringify(changes)])).rows[0].r;
    },
    broadcast: extra.broadcast || (async () => {}),
    backupKey: extra.backupKey || "",
    sha256: (bytes) => Array.from(crypto.createHash("sha256").update(Buffer.from(bytes.map((b) => (b + 256) % 256))).digest()),
  };
}

function loadCore() {
  const ctx = { console, crypto: { randomUUID: () => crypto.randomUUID() }, TextEncoder, Intl, Date, JSON, Math, Array, Object, String, Number, Map, Set, Promise, Error };
  vm.createContext(ctx);
  vm.runInContext(core() + "\nthis.runRequest = runRequest;", ctx);
  return ctx.runRequest;
}

async function createEdgeRuntime() {
  const db = await freshDb();
  const broadcasts = [];
  const deps = makeDeps(db, { broadcast: async (v) => broadcasts.push(v) });
  const runRequest = loadCore();
  return {
    // Igual que por HTTP: el pedido y la respuesta viajan como JSON
    // (salvo objetos con toString raro, que se pasan tal cual para probar errores internos).
    call: async (body) => JSON.parse(JSON.stringify(await runRequest(body, deps))),
    count: async (name) => Number((await db.query(`select count(*) from ${name.toLowerCase()}`)).rows[0].count),
    db,
    broadcasts,
    close: () => db.end(),
  };
}

/** Habla por HTTP con la función real (index.ts corriendo en Deno). */
async function createHttpRuntime(url, dbName) {
  const db = new Pool({ ...PG, database: dbName, max: 2 });
  return {
    call: async (body) => (await fetch(url, { method: "POST", headers: { "Content-Type": "text/plain" }, body: JSON.stringify(body) })).json(),
    count: async (name) => Number((await db.query(`select count(*) from ${name.toLowerCase()}`)).rows[0].count),
    close: () => db.end(),
  };
}

module.exports = { createEdgeRuntime, createHttpRuntime, freshDb, makeDeps, loadCore };
