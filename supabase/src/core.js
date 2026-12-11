// -----------------------------------------------------------------------------
// Núcleo de la función «frame-ops» de Supabase.
//
// Corre el MISMO apps-script/Code.gs que usa la versión con planilla, pero en
// vez de Google Sheets le da tablas cargadas desde Postgres. Al terminar cada
// pedido compara las tablas con cómo estaban y guarda solo lo que cambió, en una
// sola transacción (función SQL frame_apply).
//
// Este archivo no se pega en Supabase: tools/build-supabase.js lo junta con
// Code.gs y genera supabase/functions/frame-ops/index.ts.
// -----------------------------------------------------------------------------

const DB_TABLE = {
  Users: "users", Sessions: "sessions", Clients: "clients", Projects: "projects", Videos: "videos",
  Reviews: "reviews", Comments: "comments", Activity: "activity", Notifications: "notifications", Settings: "settings",
};
const ALL_TABLES = Object.keys(DB_TABLE);
// Tablas que solo crecen: se carga lo más reciente (la app muestra las últimas 600 / 150).
const WINDOW = { Activity: 4000, Notifications: 4000 };
// Pedidos livianos: no hace falta cargar todo.
const PRELOAD = { poll: ["Users", "Sessions"], status: ["Users"], login: ["Users", "Sessions"], logout: ["Sessions"] };
const ORDER = "seq.asc"; // orden de llegada, como las filas de la planilla
const KEY_OF = { Sessions: "token", Settings: "key" };

// ---------------------------------------------------------------- utilidades
function toSigned(bytes) {
  return Array.from(bytes, (b) => (b > 127 ? b - 256 : b));
}
const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
function base64(bytes, webSafe) {
  const u = Array.from(bytes, (b) => (b + 256) % 256);
  let out = "";
  for (let i = 0; i < u.length; i += 3) {
    const n = (u[i] << 16) | ((u[i + 1] || 0) << 8) | (u[i + 2] || 0);
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + (i + 1 < u.length ? B64[(n >> 6) & 63] : "=") + (i + 2 < u.length ? B64[n & 63] : "=");
  }
  return webSafe ? out.replace(/\+/g, "-").replace(/\//g, "_") : out;
}
function toBytes(v) {
  if (Array.isArray(v)) return v;
  return Array.from(new TextEncoder().encode(String(v)));
}

// ------------------------------------------------- hoja de cálculo simulada
function makeSheet(label, rows) {
  const data = rows; // array de arrays (fila 1 = encabezado)
  const sheet = {
    getName: () => label,
    getLastRow: () => data.length,
    getLastColumn: () => (data[0] ? data[0].length : 0),
    getMaxRows: () => Math.max(1000, data.length),
    getMaxColumns: () => Math.max(26, data[0] ? data[0].length : 0),
    getRange(row, col, nrows = 1, ncols = 1) {
      return {
        getValues() {
          const out = [];
          for (let r = 0; r < nrows; r++) {
            const src = data[row - 1 + r] || [];
            const line = [];
            for (let c = 0; c < ncols; c++) line.push(src[col - 1 + c] ?? "");
            out.push(line);
          }
          return out;
        },
        getDisplayValues() { return this.getValues(); },
        setValues(values) {
          values.forEach((line, r) => {
            while (data.length < row + r) data.push([]);
            const target = data[row - 1 + r];
            line.forEach((v, c) => { target[col - 1 + c] = v === null || v === undefined ? "" : String(v); });
          });
          return this;
        },
        clearContent() {
          for (let r = 0; r < nrows; r++) {
            const t = data[row - 1 + r];
            if (t) for (let c = 0; c < ncols; c++) t[col - 1 + c] = "";
          }
          return this;
        },
        setNumberFormat() { return this; },
        setFontWeight() { return this; },
      };
    },
    appendRow(values) { data.push(values.map((v) => (v === null || v === undefined ? "" : String(v)))); },
    deleteRow(row) { data.splice(row - 1, 1); },
    deleteRows(row, n) { data.splice(row - 1, n); },
    setFrozenRows() {},
    setName() {},
  };
  return sheet;
}

// ------------------------------------------------------- entorno de Apps Script
function makeEnv(store, deps) {
  let tables = null; // TABLES de Code.gs
  let labels = null; // SHEET_NAMES de Code.gs
  let header = null; // headerOf_ de Code.gs
  const sheets = {}; // nombre interno -> { sheet, data }
  const missing = new Set();
  const kv = new Map(store.kv); // clave -> { value, expires_at }
  const kvChanged = new Set();
  const nowMs = () => Date.now();

  function nameFor(label) {
    if (DB_TABLE[label]) return label;
    return Object.keys(labels || {}).find((k) => labels[k] === label) || null;
  }
  const ss = {
    getSheetByName(label) {
      const name = nameFor(label);
      if (!name) return null;
      if (!sheets[name]) {
        if (!store.tables[name]) { missing.add(name); return null; }
        const cols = tables[name];
        const data = [header(name)].concat(store.tables[name].map((r) => cols.map((c) => (r[c] === null || r[c] === undefined ? "" : String(r[c])))));
        sheets[name] = { data, sheet: makeSheet(label, data) };
      }
      return sheets[name].sheet;
    },
    getSheets: () => Object.values(sheets).map((s) => s.sheet),
    insertSheet: () => { throw new Error("No disponible en Supabase"); },
    deleteSheet() {},
    getId: () => "supabase",
    getUrl: () => "",
  };

  const live = (key) => {
    const e = kv.get(key);
    if (!e) return null;
    if (e.expires_at && Date.parse(e.expires_at) < nowMs()) return null;
    return e.value;
  };
  const setKv = (key, value, ttlSec) => {
    kv.set(key, { value: String(value), expires_at: ttlSec ? new Date(nowMs() + ttlSec * 1000).toISOString() : null });
    kvChanged.add(key);
  };
  const delKv = (key) => { kv.delete(key); kvChanged.add(key); };

  const fmt = (date, tz, pattern) => {
    if (pattern === "yyyy-MM-dd") {
      return deps.today ? deps.today() : new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
    }
    return date.toISOString();
  };

  const gas = {
    SpreadsheetApp: { getActiveSpreadsheet: () => ss, openById: () => ss, create: () => ss },
    Utilities: {
      getUuid: () => crypto.randomUUID(),
      DigestAlgorithm: { SHA_256: "sha256" },
      Charset: { UTF_8: "utf8" },
      computeDigest: (_alg, value) => toSigned(deps.sha256(toBytes(value))),
      formatDate: fmt,
      base64Encode: (v) => base64(toBytes(v), false),
      base64EncodeWebSafe: (v) => base64(toBytes(v), true),
      sleep() {},
    },
    CacheService: {
      getScriptCache: () => ({
        get: (k) => live("c:" + k),
        put: (k, v, ttl) => setKv("c:" + k, v, Math.min(ttl || 600, 21600)),
        remove: (k) => delKv("c:" + k),
      }),
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k) => live("p:" + k),
        setProperty: (k, v) => setKv("p:" + k, v),
        deleteProperty: (k) => delKv("p:" + k),
      }),
    },
    LockService: { getScriptLock: () => ({ waitLock() {}, tryLock: () => true, releaseLock() {} }) },
    ContentService: { MimeType: { JSON: "json" }, createTextOutput: (s) => ({ setMimeType: () => ({ content: s }) }) },
    ScriptApp: { getProjectTriggers: () => [], deleteTrigger() {}, newTrigger: () => ({}) },
    Logger: { log: (...a) => console.log(...a) },
    UrlFetchApp: { fetch() { throw new Error("No disponible en Supabase"); } },
  };

  return {
    gas,
    missing,
    attach(rt) { tables = rt.TABLES; labels = rt.SHEET_NAMES; header = rt.headerOf_; },
    version: () => live("p:data_version"),
    // Diferencias entre las tablas cargadas y cómo quedaron.
    changes() {
      const out = { inserts: {}, updates: {}, deletes: {}, kv_set: [], kv_del: [] };
      let any = false;
      Object.keys(sheets).forEach((name) => {
        const cols = tables[name];
        const keyCol = KEY_OF[name] || "id";
        const ki = cols.indexOf(keyCol);
        const before = new Map(store.tables[name].map((r) => [String(r[keyCol]), r]));
        const after = new Map();
        sheets[name].data.slice(1).forEach((line) => {
          if (!line || line.every((c) => c === "" || c === null || c === undefined)) return;
          const key = String(line[ki] ?? "");
          if (!key) return;
          const row = {};
          cols.forEach((c, i) => { row[c] = line[i] === null || line[i] === undefined ? "" : String(line[i]); });
          after.set(key, row);
        });
        const t = DB_TABLE[name];
        after.forEach((row, key) => {
          const old = before.get(key);
          if (!old) {
            (out.inserts[t] = out.inserts[t] || []).push(row);
            any = true;
            return;
          }
          const set = {};
          let changed = false;
          cols.forEach((c) => {
            const prev = old[c] === null || old[c] === undefined ? "" : String(old[c]);
            if (prev !== row[c]) { set[c] = row[c]; changed = true; }
          });
          if (changed) { (out.updates[t] = out.updates[t] || []).push({ key, set }); any = true; }
        });
        before.forEach((_r, key) => {
          if (!after.has(key)) { (out.deletes[t] = out.deletes[t] || []).push(key); any = true; }
        });
      });
      kvChanged.forEach((key) => {
        const e = kv.get(key);
        if (e) out.kv_set.push({ key, value: e.value, expires_at: e.expires_at });
        else out.kv_del.push(key);
        any = true;
      });
      return any ? out : null;
    },
  };
}

// ------------------------------------------------------------------ pedido
async function loadInto(store, names, deps) {
  await Promise.all(names.filter((n) => !store.tables[n]).map(async (n) => {
    store.tables[n] = await deps.loadTable(DB_TABLE[n], { order: ORDER, window: WINDOW[n] || 0 });
  }));
}

/**
 * Atiende un pedido de la app. deps:
 *   loadTable(table, {order, window}) -> filas
 *   loadKv() -> [{key, value, expires_at}]
 *   apply(changes) -> guarda en una transacción
 *   broadcast(version) -> avisa a las pantallas abiertas que hubo cambios
 *   sha256(bytes) -> bytes
 */
async function runRequest(body, deps) {
  if (body && body.action === "importAll") return importAll(body, deps);
  if (body && body.action === "backupExport") return backupExport(body, deps);
  const store = { tables: {}, kv: [] };
  const first = (body && PRELOAD[body.action]) || ALL_TABLES;
  const [kvRows] = await Promise.all([deps.loadKv(), loadInto(store, first, deps)]);
  store.kv = kvRows.map((r) => [r.key, { value: r.value, expires_at: r.expires_at }]);

  for (let attempt = 0; attempt < 3; attempt++) {
    const env = makeEnv(store, deps);
    const rt = __frameOpsRuntime(env.gas);
    env.attach(rt);
    const versionBefore = env.version();
    const result = rt.handle_(body);
    if (env.missing.size) {
      // Necesitó una tabla que no se había cargado: se cargan todas y se repite (todavía no se guardó nada).
      await loadInto(store, ALL_TABLES, deps);
      continue;
    }
    const changes = env.changes();
    if (changes) await deps.apply(changes);
    const versionAfter = env.version();
    if (versionAfter && versionAfter !== versionBefore && deps.broadcast) {
      try { await deps.broadcast(versionAfter); } catch (e) { console.error("broadcast", e); }
    }
    return result;
  }
  throw new Error("No se pudieron cargar las tablas");
}

/** Copia única de la planilla a Supabase. Solo funciona con la base vacía. */
async function importAll(body, deps) {
  const users = await deps.loadTable("users", { order: "id.asc", window: 0, limit: 1 });
  if (users.length) return { ok: false, error: "La base ya tiene datos: la importación solo se puede hacer una vez." };
  const tables = (body && body.tables) || {};
  if (!Array.isArray(tables.Users) || !tables.Users.length) return { ok: false, error: "No llegaron usuarios para importar." };
  const COLS = __frameOpsRuntime(makeEnv({ tables: {}, kv: [] }, deps).gas).TABLES;
  const counts = {};
  for (const name of ALL_TABLES) {
    const rows = (tables[name] || []).filter((r) => r && r[KEY_OF[name] || "id"]);
    counts[name] = rows.length;
    for (let i = 0; i < rows.length; i += 500) {
      const chunk = rows.slice(i, i + 500).map((r) => {
        const o = {};
        COLS[name].forEach((k) => { o[k] = r[k] === null || r[k] === undefined ? "" : String(r[k]); });
        return o;
      });
      await deps.apply({ inserts: { [DB_TABLE[name]]: chunk } });
    }
  }
  await deps.apply({ kv_set: [{ key: "p:data_version", value: "import-" + Date.now(), expires_at: null }] });
  return { ok: true, data: { imported: counts } };
}

/** Copia de seguridad completa (la pide Apps Script para guardarla en la planilla). */
async function backupExport(body, deps) {
  const key = String((body && body.key) || "");
  const expected = String(deps.backupKey || "");
  let same = key.length === expected.length && expected.length >= 24;
  for (let i = 0; i < expected.length; i++) if (key.charCodeAt(i) !== expected.charCodeAt(i)) same = false;
  if (!same) return { ok: false, error: "Clave de copia de seguridad incorrecta o no configurada." };
  const tables = {};
  await Promise.all(ALL_TABLES.map(async (n) => {
    tables[n] = (await deps.loadTable(DB_TABLE[n], { order: ORDER, window: 0 })).map((r) => {
      const o = { ...r };
      delete o.seq;
      return o;
    });
  }));
  return { ok: true, data: { tables, exported_at: new Date().toISOString() } };
}

// Code.gs, envuelto para recibir el entorno simulado (lo inserta el build).
function __frameOpsRuntime(gas) {
  const { SpreadsheetApp, Utilities, CacheService, PropertiesService, LockService, ContentService, ScriptApp, Logger, UrlFetchApp } = gas;
  /*__CODE_GS__*/
  return { handle_, TABLES, SHEET_NAMES, headerOf_ };
}
