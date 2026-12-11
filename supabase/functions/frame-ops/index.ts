// @ts-nocheck
import { createHash } from "node:crypto";
// ============================================================================
// Frame Ops · función de Supabase «frame-ops»
// ARCHIVO GENERADO por tools/build-supabase.js: no lo edites a mano.
// Pegalo entero en Supabase → Edge Functions → frame-ops.
// ============================================================================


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
    /**
   * Frame Ops — backend en Google Apps Script.
   *
   * Los datos viven en la planilla donde está pegado este script (una pestaña
   * por tabla). La página publicada en GitHub Pages le habla a este script por
   * HTTPS. Todas las reglas (permisos por rol, transiciones de estado, backup
   * obligatorio antes de entregar) se validan acá, no en el navegador.
   *
   * Instalación: ver README.md del repositorio.
   */
  
  // =============================================================================
  // Configuración
  // =============================================================================
  const TZ = 'America/Argentina/Cordoba';
  const SESSION_DAYS = 30;
  const HASH_ROUNDS = 150;
  
  const TABLES = {
    Users: ['id', 'email', 'name', 'role', 'active', 'salt', 'hash', 'whatsapp', 'telegram', 'created_at'],
    Sessions: ['token', 'user_id', 'expires_at', 'created_at'],
    Clients: ['id', 'name', 'brand', 'socials', 'drive_root_url', 'notes', 'editor_ids', 'archived_at', 'created_at'],
    Projects: ['id', 'client_id', 'name', 'description', 'period_start', 'period_end', 'contracted', 'status', 'created_at'],
    Videos: [
      'id', 'project_id', 'client_id', 'number', 'title', 'brief', 'editor_id', 'status', 'priority', 'platforms',
      'assigned_at', 'due_date', 'source_url', 'edited_url', 'drive_url', 'editor_notes', 'position', 'checklist',
      'started_at', 'first_submitted_at', 'submitted_at', 'approved_at', 'delivered_at', 'rejected_at',
      'revision_count', 'overdue_notified_at', 'created_by', 'created_at', 'updated_at',
    ],
    Reviews: [
      'id', 'video_id', 'round', 'submitted_by', 'submitted_at', 'drive_url', 'editor_notes', 'checked_by',
      'checked_at', 'decision', 'decision_stage', 'feedback', 'decided_by', 'decided_at',
    ],
    Comments: ['id', 'video_id', 'author_id', 'body', 'created_at'],
    Activity: ['id', 'video_id', 'actor_id', 'action', 'from_status', 'to_status', 'meta', 'created_at'],
    Notifications: ['id', 'user_id', 'type', 'video_id', 'title', 'body', 'read_at', 'created_at', 'whatsapp', 'telegram', 'external_sent_at'],
    Settings: ['key', 'value'],
  };
  
  // Nombres visibles en la planilla (en castellano). El código usa las claves internas.
  const SHEET_NAMES = {
    Users: 'Usuarios', Sessions: 'Sesiones', Clients: 'Clientes', Projects: 'Proyectos', Videos: 'Videos',
    Reviews: 'Revisiones', Comments: 'Comentarios', Activity: 'Actividad', Notifications: 'Notificaciones', Settings: 'Ajustes',
  };
  const LABELS = {
    id: 'ID', email: 'Email', name: 'Nombre', role: 'Rol', active: 'Activo', salt: 'Sal (seguridad)', hash: 'Clave cifrada',
    whatsapp: 'WhatsApp', telegram: 'Telegram', created_at: 'Creado', token: 'Token', user_id: 'ID usuario',
    expires_at: 'Vence', brand: 'Marca', socials: 'Redes', drive_root_url: 'Carpeta de Drive', notes: 'Notas',
    editor_ids: 'Editores asignados', archived_at: 'Archivado', client_id: 'ID cliente', description: 'Descripción',
    period_start: 'Desde', period_end: 'Hasta', contracted: 'Videos contratados', status: 'Estado',
    project_id: 'ID proyecto', number: 'Número', title: 'Título', brief: 'Indicaciones', editor_id: 'ID editor',
    priority: 'Prioridad', platforms: 'Plataformas', assigned_at: 'Asignado', due_date: 'Fecha de entrega',
    source_url: 'Material original', edited_url: 'Video editado', drive_url: 'Link de Drive',
    editor_notes: 'Observaciones del editor', position: 'Posición en tablero', checklist: 'Checklist',
    started_at: 'Empezó', first_submitted_at: 'Primera entrega', submitted_at: 'Última entrega',
    approved_at: 'Aprobado', delivered_at: 'Entregado', rejected_at: 'Rechazado', revision_count: 'Rondas de cambios',
    overdue_notified_at: 'Aviso de atraso', created_by: 'Creado por', updated_at: 'Actualizado', video_id: 'ID video',
    round: 'Ronda', submitted_by: 'Entregó', checked_by: 'Revisó', checked_at: 'Revisado', decision: 'Decisión',
    decision_stage: 'Etapa', feedback: 'Comentario', decided_by: 'Decidió', decided_at: 'Decidido',
    author_id: 'ID autor', body: 'Texto', actor_id: 'Quién (ID)', action: 'Acción', from_status: 'Estado anterior',
    to_status: 'Estado nuevo', meta: 'Detalle', type: 'Tipo', read_at: 'Leída',
    external_sent_at: 'Enviada por WhatsApp/Telegram', key: 'Clave', value: 'Valor',
  };
  const headerOf_ = (name) => TABLES[name].map((c) => LABELS[c] || c);
  
  const KEYS = { Sessions: 'token', Settings: 'key' };
  const JSON_FIELDS = { Clients: ['socials', 'editor_ids'], Videos: ['platforms', 'checklist'], Activity: ['meta'] };
  const NUM_FIELDS = { Videos: ['number', 'position', 'revision_count'], Projects: ['contracted'], Reviews: ['round'] };
  const BOOL_FIELDS = { Users: ['active'] };
  
  const STATUSES = ['pendiente_edicion', 'en_edicion', 'falta_revisar', 'falta_aprobar', 'aprobado', 'entregado', 'rechazado'];
  const STATUS_LABEL = {
    pendiente_edicion: 'Pendiente de edición', en_edicion: 'En edición', falta_revisar: 'Falta por revisar',
    falta_aprobar: 'Falta por aprobar', aprobado: 'Aprobado', entregado: 'Entregado', rechazado: 'Rechazado',
  };
  const PRIORITIES = ['baja', 'media', 'alta', 'urgente'];
  const PLATFORMS = ['instagram_reel', 'instagram_story', 'tiktok', 'youtube_shorts', 'youtube', 'facebook', 'linkedin', 'otro'];
  const PROJECT_STATUSES = ['activo', 'pausado', 'cerrado'];
  const MAX_BATCH_VIDEOS = 300;
  
  // Máquina de estados. El editor solo puede lo primero, y solo en sus videos.
  const EDITOR_MOVES = ['pendiente_edicion>en_edicion', 'en_edicion>falta_revisar'];
  const ADMIN_MOVES = [
    'falta_revisar>falta_aprobar', 'falta_revisar>en_edicion', 'falta_revisar>rechazado',
    'falta_aprobar>aprobado', 'falta_aprobar>en_edicion', 'falta_aprobar>rechazado',
    'aprobado>entregado',
    'en_edicion>pendiente_edicion', 'aprobado>falta_aprobar', 'entregado>aprobado', 'rechazado>pendiente_edicion',
  ];
  
  const DEFAULT_TEMPLATES = [
    { label: 'Corte y ritmo revisados', kind: 'produccion', required: false },
    { label: 'Subtítulos y textos sin errores', kind: 'produccion', required: false },
    { label: 'Audio y música nivelados', kind: 'produccion', required: false },
    { label: 'Formato y duración según la plataforma', kind: 'produccion', required: false },
    { label: 'Video final subido a Drive: CLIENTE / MES / DÍA / VIDEOS EDITADOS', kind: 'backup', required: true },
  ];
  
  // =============================================================================
  // Instalación (ejecutar una vez desde el editor de Apps Script)
  // =============================================================================
  function setup() {
    const props = PropertiesService.getScriptProperties();
    let ss = SpreadsheetApp.getActiveSpreadsheet();
    if (!ss && props.getProperty('SHEET_ID')) {
      try { ss = SpreadsheetApp.openById(props.getProperty('SHEET_ID')); } catch (e) { ss = null; }
    }
    if (!ss) {
      // Script abierto desde script.google.com (no vinculado a una planilla): creamos una.
      ss = SpreadsheetApp.create('Frame Ops · Datos');
      Logger.log('Se creó la planilla de datos: ' + ss.getUrl());
    }
    props.setProperty('SHEET_ID', ss.getId());
    Object.keys(TABLES).forEach(function (name) {
      const label = SHEET_NAMES[name];
      let sh = ss.getSheetByName(label);
      if (!sh && ss.getSheetByName(name)) {
        // Pestaña creada por una versión anterior con nombre en inglés: se renombra.
        sh = ss.getSheetByName(name);
        sh.setName(label);
      }
      if (!sh) sh = ss.insertSheet(label);
      // Todo como texto plano: evita que Sheets convierta fechas o números.
      sh.getRange(1, 1, sh.getMaxRows(), Math.max(TABLES[name].length, sh.getMaxColumns())).setNumberFormat('@');
      const wanted = headerOf_(name);
      const header = sh.getRange(1, 1, 1, wanted.length).getValues()[0];
      const differs = wanted.some(function (h, i) { return header[i] !== h; });
      if (differs) {
        sh.getRange(1, 1, 1, wanted.length).setValues([wanted]).setFontWeight('bold');
        sh.setFrozenRows(1);
      }
    });
    const def = ss.getSheetByName('Hoja 1') || ss.getSheetByName('Sheet1');
    if (def && def.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(def);
    resetCache_();
    if (!getSetting_('checklist_templates')) setSetting_('checklist_templates', DEFAULT_TEMPLATES);
    Logger.log('Listo: tablas creadas en ' + ss.getUrl());
    return 'Listo: tablas creadas.';
  }
  
  /** Opcional: aviso diario de atrasados aunque nadie abra la app. */
  function installDailyTrigger() {
    ScriptApp.getProjectTriggers().forEach(function (t) {
      if (t.getHandlerFunction() === 'dailyJob') ScriptApp.deleteTrigger(t);
    });
    ScriptApp.newTrigger('dailyJob').timeBased().everyDays(1).atHour(9).inTimezone(TZ).create();
    return 'Listo: aviso diario a las 9.';
  }
  
  function dailyJob() {
    resetCache_();
    checkOverdue_(true);
    cleanupSessions_();
  }
  
  // =============================================================================
  // Entrada HTTP
  // =============================================================================
  function doGet() {
    return json_({ ok: true, app: 'Frame Ops', time: now_() });
  }
  
  function doPost(e) {
    let body = {};
    try {
      body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    } catch (err) {
      return json_({ ok: false, error: 'Pedido inválido' });
    }
    return json_(handle_(body));
  }
  
  /** Separado de doPost para poder probarlo sin HTTP. */
  function handle_(body) {
    resetCache_();
    const action = String(body.action || '');
    const fn = ACTIONS[action];
    if (!fn) return { ok: false, error: 'Acción desconocida: ' + action };
    const lock = LockService.getScriptLock();
    const mutating = !READ_ONLY[action];
    try {
      if (mutating) lock.waitLock(25000);
      const me = PUBLIC[action] ? null : (action === 'poll' ? fastAuth_(body.token) : auth_(body.token));
      const data = fn(body, me);
      // Cada cambio sube la versión: así los demás se enteran con una consulta liviana.
      if (mutating) {
        const v = bumpVersion_();
        if (data && data.videos) data.version = v;
      }
      return { ok: true, data: data === undefined ? null : data };
    } catch (err) {
      if (err && err.userMessage) return { ok: false, error: err.userMessage };
      // El detalle técnico queda en Apps Script (Ejecuciones), no se le muestra a nadie.
      console.error(err);
      return { ok: false, error: 'Ocurrió un error en el servidor. Probá de nuevo en un momento.' };
    } finally {
      if (mutating) {
        try { lock.releaseLock(); } catch (e2) { /* nada */ }
      }
    }
  }
  
  function json_(obj) {
    return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
  }
  
  function fail_(message) {
    const err = new Error(message);
    err.userMessage = message;
    throw err;
  }
  
  // =============================================================================
  // Almacenamiento: una pestaña por tabla, fila 1 = encabezados
  // =============================================================================
  let CACHE = {};
  function resetCache_() { CACHE = {}; BATCH = null; }
  
  function spreadsheet_() {
    const active = SpreadsheetApp.getActiveSpreadsheet();
    if (active) return active;
    const id = PropertiesService.getScriptProperties().getProperty('SHEET_ID');
    if (!id) fail_('Ejecutá la función setup() en Apps Script antes de usar la app.');
    return SpreadsheetApp.openById(id);
  }
  
  function sheet_(name) {
    const ss = spreadsheet_();
    const sh = ss.getSheetByName(SHEET_NAMES[name]) || ss.getSheetByName(name);
    if (!sh) fail_('Falta la pestaña "' + SHEET_NAMES[name] + '". Ejecutá la función setup() en Apps Script.');
    return sh;
  }
  
  function decode_(table, key, value) {
    if (value instanceof Date) {
      return isNaN(value.getTime()) ? '' : Utilities.formatDate(value, TZ, "yyyy-MM-dd'T'HH:mm:ss.SSSXXX");
    }
    if ((JSON_FIELDS[table] || []).indexOf(key) >= 0) {
      if (value === '' || value === null || value === undefined) return key === 'socials' || key === 'meta' ? {} : [];
      try { return JSON.parse(value); } catch (e) { return key === 'socials' || key === 'meta' ? {} : []; }
    }
    if ((NUM_FIELDS[table] || []).indexOf(key) >= 0) {
      if (value === '' || value === null) return key === 'number' ? null : 0;
      const n = Number(value);
      return isNaN(n) ? 0 : n;
    }
    if ((BOOL_FIELDS[table] || []).indexOf(key) >= 0) return value === true || String(value).toLowerCase() === 'true';
    return value === null || value === undefined ? '' : String(value);
  }
  
  function encode_(table, key, value) {
    if ((JSON_FIELDS[table] || []).indexOf(key) >= 0) return JSON.stringify(value === undefined || value === '' ? null : value) || '';
    if (value === null || value === undefined) return '';
    if (typeof value === 'boolean') return value ? 'true' : 'false';
    return String(value);
  }
  
  function load_(name) {
    if (CACHE[name]) return CACHE[name];
    const sh = sheet_(name);
    const cols = TABLES[name];
    const last = sh.getLastRow();
    const values = last > 1 ? sh.getRange(2, 1, last - 1, cols.length).getValues() : [];
    const rows = [];
    values.forEach(function (r, i) {
      if (r.every(function (c) { return c === '' || c === null; })) return;
      const o = { _row: i + 2 };
      cols.forEach(function (c, j) { o[c] = decode_(name, c, r[j]); });
      rows.push(o);
    });
    CACHE[name] = rows;
    return rows;
  }
  
  function all_(name) { return load_(name); }
  
  function find_(name, id) {
    const key = KEYS[name] || 'id';
    return load_(name).filter(function (r) { return r[key] === id; })[0] || null;
  }
  
  // Con BATCH activo, las filas nuevas se juntan y se escriben de una sola vez (mucho más rápido).
  let BATCH = null;
  
  function insert_(name, obj) {
    const cols = TABLES[name];
    const sh = sheet_(name);
    const values = cols.map(function (c) { return encode_(name, c, obj[c]); });
    const rows = load_(name);
    const copy = clone_(obj);
    if (BATCH) {
      const pending = BATCH[name] || (BATCH[name] = { start: sh.getLastRow() + 1, values: [] });
      copy._row = pending.start + pending.values.length;
      pending.values.push(values);
    } else {
      sh.appendRow(values);
      copy._row = sh.getLastRow();
    }
    rows.push(copy);
    return copy;
  }
  
  function flushBatch_() {
    const pending = BATCH;
    BATCH = null;
    if (!pending) return;
    Object.keys(pending).forEach(function (name) {
      const p = pending[name];
      if (p.values.length) sheet_(name).getRange(p.start, 1, p.values.length, TABLES[name].length).setValues(p.values);
    });
  }
  
  function update_(name, id, patch) {
    const row = find_(name, id);
    if (!row) fail_('No existe el registro');
    Object.keys(patch).forEach(function (k) { if (k !== '_row') row[k] = patch[k]; });
    const cols = TABLES[name];
    sheet_(name).getRange(row._row, 1, 1, cols.length).setValues([cols.map(function (c) { return encode_(name, c, row[c]); })]);
    return row;
  }
  
  function remove_(name, id) {
    const row = find_(name, id);
    if (!row) return;
    sheet_(name).deleteRow(row._row);
    delete CACHE[name];
  }
  
  function removeWhere_(name, pred) {
    const rows = load_(name).filter(pred).sort(function (a, b) { return b._row - a._row; });
    if (!rows.length) return;
    const sh = sheet_(name);
    if (rows.length <= 5) {
      rows.forEach(function (r) { sh.deleteRow(r._row); });
    } else {
      // Muchas filas: se reescribe la tabla de una vez (borrar fila por fila es muy lento).
      const gone = {};
      rows.forEach(function (r) { gone[r._row] = true; });
      const last = sh.getLastRow();
      const ncols = TABLES[name].length;
      const range = sh.getRange(2, 1, last - 1, ncols);
      const kept = range.getValues().filter(function (r, i) { return !gone[i + 2]; });
      range.clearContent();
      if (kept.length) sh.getRange(2, 1, kept.length, ncols).setValues(kept);
      if (last - 1 > kept.length) sh.deleteRows(2 + kept.length, last - 1 - kept.length);
    }
    delete CACHE[name];
  }
  
  function getSetting_(key) {
    const row = find_('Settings', key);
    if (!row || row.value === '') return null;
    try { return JSON.parse(row.value); } catch (e) { return null; }
  }
  
  function setSetting_(key, value) {
    const row = find_('Settings', key);
    if (row) update_('Settings', key, { value: JSON.stringify(value) });
    else insert_('Settings', { key: key, value: JSON.stringify(value) });
  }
  
  // =============================================================================
  // Utilidades
  // =============================================================================
  function uuid_() { return Utilities.getUuid(); }
  function now_() { return new Date().toISOString(); }
  function today_() { return Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd'); }
  function clone_(o) { return JSON.parse(JSON.stringify(o)); }
  function str_(v, max) {
    const s = v === null || v === undefined ? '' : String(v).trim();
    if (max && s.length > max) fail_('Texto demasiado largo (máximo ' + max + ' caracteres)');
    return s;
  }
  function req_(v, label, max) {
    const s = str_(v, max);
    if (!s) fail_('Completá: ' + label);
    return s;
  }
  function oneOf_(v, list, label) {
    if (list.indexOf(v) < 0) fail_('Valor inválido en ' + label);
    return v;
  }
  function date_(v) {
    const s = str_(v);
    if (!s) return '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) fail_('Fecha inválida');
    return s;
  }
  function url_(v, label) {
    const s = str_(v, 2000);
    if (s && !/^https?:\/\//i.test(s)) fail_(label + ' tiene que empezar con http:// o https://');
    return s;
  }
  function driveUrl_(v) {
    const s = str_(v, 2000);
    if (s && !/^https:\/\/(drive|docs)\.google\.com\//i.test(s)) fail_('El link de Drive tiene que empezar con https://drive.google.com/');
    return s;
  }
  function addDays_(iso, days) {
    const d = new Date(iso + 'T12:00:00Z');
    d.setUTCDate(d.getUTCDate() + days);
    return d.toISOString().slice(0, 10);
  }
  function bytesToHex_(bytes) {
    return bytes.map(function (b) { return ('0' + (b & 0xff).toString(16)).slice(-2); }).join('');
  }
  function hash_(password, salt) {
    let h = salt + ':' + password;
    for (let i = 0; i < HASH_ROUNDS; i++) {
      h = bytesToHex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, h + salt, Utilities.Charset.UTF_8));
    }
    return h;
  }
  function userName_(id) {
    const u = id ? find_('Users', id) : null;
    return u ? (u.name || u.email) : 'Sistema';
  }
  function videoLabel_(v) {
    const c = find_('Clients', v.client_id);
    return (v.title || 'Video') + ' · ' + (c ? c.name : '');
  }
  /**
   * Lo que un usuario puede saber de otro. Un editor solo recibe nombre y rol de
   * los demás: nunca emails, teléfonos ni datos de contacto (tampoco del admin).
   * Hash y sal de contraseñas no salen nunca del servidor.
   */
  function publicUser_(u, viewer) {
    const full = !viewer || viewer.role === 'admin' || viewer.id === u.id;
    return {
      id: u.id,
      name: u.name,
      role: u.role,
      active: u.active,
      email: full ? u.email : '',
      whatsapp: full ? u.whatsapp : '',
      telegram: full ? u.telegram : '',
      created_at: full ? u.created_at : '',
    };
  }
  
  // =============================================================================
  // Sesión y permisos
  // =============================================================================
  function auth_(token) {
    if (!token) fail_('SESION_VENCIDA');
    const s = find_('Sessions', String(token));
    if (!s || s.expires_at < now_()) fail_('SESION_VENCIDA');
    const u = find_('Users', s.user_id);
    if (!u || !u.active) fail_('SESION_VENCIDA');
    return u;
  }
  
  // =============================================================================
  // Versión de los datos: permite saber si hubo cambios sin leer la planilla
  // =============================================================================
  function dataVersion_() {
    return PropertiesService.getScriptProperties().getProperty('data_version') || '0';
  }
  
  function bumpVersion_() {
    const v = Date.now() + '-' + Math.floor(Math.random() * 1e6);
    PropertiesService.getScriptProperties().setProperty('data_version', v);
    return v;
  }
  
  /** Login rápido para el chequeo de cambios: recuerda la sesión unos minutos sin leer la planilla. */
  function fastAuth_(token) {
    if (!token) fail_('SESION_VENCIDA');
    const cache = CacheService.getScriptCache();
    const key = 'sess_' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(token)));
    const hit = cache.get(key);
    if (hit) return JSON.parse(hit);
    const u = auth_(token);
    cache.put(key, JSON.stringify({ id: u.id, role: u.role, cached: true }), 300);
    return u;
  }
  
  function requireAdmin_(me) {
    if (!me || me.role !== 'admin') fail_('Solo un administrador puede hacer esto');
  }
  
  function canSeeVideo_(me, v) {
    return me.role === 'admin' || v.editor_id === me.id;
  }
  
  function getVideo_(me, id) {
    const v = find_('Videos', String(id || ''));
    if (!v || !canSeeVideo_(me, v)) fail_('El video no existe o no tenés acceso');
    return v;
  }
  
  function newSession_(user) {
    const token = (uuid_() + uuid_()).replace(/-/g, '');
    const expires = new Date(Date.now() + SESSION_DAYS * 864e5).toISOString();
    insert_('Sessions', { token: token, user_id: user.id, expires_at: expires, created_at: now_() });
    return token;
  }
  
  function cleanupSessions_() {
    const n = now_();
    removeWhere_('Sessions', function (s) { return s.expires_at < n; });
  }
  
  // =============================================================================
  // Historial y notificaciones
  // =============================================================================
  function log_(videoId, actorId, action, from, to, meta) {
    insert_('Activity', {
      id: uuid_(), video_id: videoId || '', actor_id: actorId || '', action: action,
      from_status: from || '', to_status: to || '', meta: meta || {}, created_at: now_(),
    });
  }
  
  function notify_(userId, actorId, type, videoId, title, body) {
    if (!userId || userId === actorId) return;
    const u = find_('Users', userId);
    if (!u || !u.active) return;
    insert_('Notifications', {
      id: uuid_(), user_id: userId, type: type, video_id: videoId || '', title: title, body: body || '',
      read_at: '', created_at: now_(), whatsapp: u.whatsapp || '', telegram: u.telegram || '', external_sent_at: '',
    });
  }
  
  function notifyAdmins_(actorId, type, videoId, title, body) {
    all_('Users').filter(function (u) { return u.role === 'admin' && u.active; }).forEach(function (u) {
      notify_(u.id, actorId, type, videoId, title, body);
    });
  }
  
  function checkOverdue_(force) {
    const props = PropertiesService.getScriptProperties();
    const today = today_();
    if (!force && props.getProperty('overdue_checked') === today) return 0;
    const lock = LockService.getScriptLock();
    if (!force && !lock.tryLock(5000)) return 0;
    try {
      return runOverdue_(props, today);
    } finally {
      if (!force) lock.releaseLock();
    }
  }
  
  function runOverdue_(props, today) {
    props.setProperty('overdue_checked', today);
    let n = 0;
    all_('Videos').forEach(function (v) {
      if (v.due_date && v.due_date < today && (v.status === 'pendiente_edicion' || v.status === 'en_edicion') && !v.overdue_notified_at) {
        const body = videoLabel_(v) + ' venció el ' + v.due_date.split('-').reverse().slice(0, 2).join('/');
        notify_(v.editor_id, null, 'video_atrasado', v.id, 'Video atrasado', body);
        notifyAdmins_(null, 'video_atrasado', v.id, 'Video atrasado', body);
        update_('Videos', v.id, { overdue_notified_at: now_() });
        n++;
      }
    });
    return n;
  }
  
  // =============================================================================
  // Lectura: todo lo que el usuario puede ver
  // =============================================================================
  function sync_(me) {
    const isAdmin = me.role === 'admin';
    const videos = all_('Videos').filter(function (v) { return canSeeVideo_(me, v); });
    const videoIds = {};
    videos.forEach(function (v) { videoIds[v.id] = true; });
  
    const clientIds = {};
    const projectIds = {};
    videos.forEach(function (v) { clientIds[v.client_id] = true; projectIds[v.project_id] = true; });
    const clients = all_('Clients').filter(function (c) {
      return isAdmin || clientIds[c.id] || (c.editor_ids || []).indexOf(me.id) >= 0;
    }).map(function (c) {
      const copy = clone_(c);
      delete copy._row;
      if (!isAdmin) {
        // Datos internos del cliente que un editor no necesita.
        copy.notes = '';
        copy.editor_ids = (c.editor_ids || []).filter(function (id) { return id === me.id; });
      }
      return copy;
    });
    const visibleClients = {};
    clients.forEach(function (c) { visibleClients[c.id] = true; });
    const projects = all_('Projects').filter(function (p) { return isAdmin || projectIds[p.id] || visibleClients[p.client_id]; })
      .map(function (p) {
        if (isAdmin) return p;
        // Lo contratado con el cliente es información comercial: no va a los editores.
        const copy = clone_(p);
        copy.contracted = 0;
        copy.description = '';
        return copy;
      });
  
    const inVideos = function (r) { return videoIds[r.video_id]; };
    const activity = all_('Activity')
      .filter(function (a) { return isAdmin || (a.video_id && videoIds[a.video_id]); })
      .slice(-600);
  
    return {
      me: publicUser_(me, me),
      users: all_('Users').map(function (u) { return publicUser_(u, me); }),
      clients: clients,
      projects: strip_(projects),
      videos: strip_(videos),
      reviews: strip_(all_('Reviews').filter(inVideos)),
      comments: strip_(all_('Comments').filter(inVideos)),
      activity: strip_(activity),
      notifications: strip_(all_('Notifications').filter(function (n) { return n.user_id === me.id; }).slice(-150)),
      templates: getSetting_('checklist_templates') || DEFAULT_TEMPLATES,
      today: today_(),
      server_time: now_(),
    };
  }
  
  function strip_(rows) {
    return rows.map(function (r) { const c = {}; Object.keys(r).forEach(function (k) { if (k !== '_row') c[k] = r[k]; }); return c; });
  }
  
  // =============================================================================
  // Acciones
  // =============================================================================
  const PUBLIC = { status: true, setupAdmin: true, login: true };
  const READ_ONLY = { status: true, sync: true, poll: true };
  
  const ACTIONS = {
    // --- Sesión -----------------------------------------------------------------
    status: function () {
      return { needsSetup: all_('Users').length === 0 };
    },
  
    setupAdmin: function (b) {
      if (all_('Users').length > 0) fail_('El sistema ya tiene usuarios. Iniciá sesión.');
      const user = createUser_(b, 'admin');
      if (!getSetting_('checklist_templates')) setSetting_('checklist_templates', DEFAULT_TEMPLATES);
      return { token: newSession_(user) };
    },
  
    login: function (b) {
      const email = str_(b.email, 200).toLowerCase();
      const cache = CacheService.getScriptCache();
      const key = 'login_fail_' + email;
      const fails = Number(cache.get(key) || 0);
      if (fails >= 5) fail_('Demasiados intentos fallidos. Esperá 15 minutos y probá de nuevo.');
      const u = all_('Users').filter(function (x) { return x.email === email; })[0];
      if (!u || hash_(String(b.password || ''), u.salt) !== u.hash) {
        cache.put(key, String(fails + 1), 900);
        fail_('Email o contraseña incorrectos');
      }
      cache.remove(key);
      if (!u.active) fail_('Tu usuario está desactivado. Hablá con el administrador.');
      if (Math.random() < 0.1) cleanupSessions_();
      return { token: newSession_(u) };
    },
  
    logout: function (b) {
      remove_('Sessions', String(b.token));
      try {
        CacheService.getScriptCache().remove('sess_' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(b.token))));
      } catch (e) { /* nada */ }
      return true;
    },
  
    sync: function (b, me) {
      if (checkOverdue_(false) > 0) bumpVersion_();
      const data = sync_(me);
      data.version = dataVersion_();
      return data;
    },
  
    /** Consulta liviana: si nada cambió desde «version», no lee la planilla. */
    poll: function (b, me) {
      const current = dataVersion_();
      if (b.version && String(b.version) === current) return { unchanged: true, version: current };
      const full = me.cached ? auth_(b.token) : me;
      return ACTIONS.sync(b, full);
    },
  
    // --- Videos -----------------------------------------------------------------
    createVideos: function (b, me) {
      requireAdmin_(me);
      const project = find_('Projects', str_(b.project_id));
      if (!project) fail_('Elegí un proyecto');
      const count = Math.floor(Number(b.count || 1));
      if (!(count >= 1 && count <= MAX_BATCH_VIDEOS)) fail_('Podés crear entre 1 y ' + MAX_BATCH_VIDEOS + ' videos por vez');
      const editorId = str_(b.editor_id);
      if (editorId && !find_('Users', editorId)) fail_('El editor no existe');
      const priority = oneOf_(b.priority || 'media', PRIORITIES, 'prioridad');
      const platforms = (b.platforms || []).filter(function (p) { return PLATFORMS.indexOf(p) >= 0; });
      const due = date_(b.due_date);
      const interval = Math.max(0, Math.min(31, Math.floor(Number(b.interval_days || 0))));
      const baseTitle = str_(b.title, 160);
      const source = url_(b.source_url, 'El link del material');
      const brief = str_(b.brief, 4000);
      const templates = getSetting_('checklist_templates') || DEFAULT_TEMPLATES;
      let number = all_('Videos').filter(function (v) { return v.project_id === project.id; })
        .reduce(function (m, v) { return Math.max(m, v.number || 0); }, 0);
      let pos = Date.now() / 1000;
      const created = [];
      const pad = function (n, width) { const t = String(n); return t.length >= width ? t : ('000' + t).slice(-width); };
      const titleWidth = Math.max(2, String(count).length);
      const numberWidth = Math.max(2, String(number + count).length);
      BATCH = {};
      for (let i = 0; i < count; i++) {
        number++;
        const id = uuid_();
        const title = baseTitle ? (count > 1 ? baseTitle + ' ' + pad(i + 1, titleWidth) : baseTitle) : 'Video ' + pad(number, numberWidth);
        const v = {
          id: id, project_id: project.id, client_id: project.client_id, number: number, title: title, brief: brief,
          editor_id: editorId, status: 'pendiente_edicion', priority: priority, platforms: platforms,
          assigned_at: editorId ? now_() : '', due_date: due ? addDays_(due, i * interval) : '', source_url: source,
          edited_url: '', drive_url: '', editor_notes: '', position: pos + i,
          checklist: templates.map(function (t) {
            return { id: uuid_(), label: t.label, kind: t.kind, required: !!t.required, done: false, done_by: '', done_at: '' };
          }),
          started_at: '', first_submitted_at: '', submitted_at: '', approved_at: '', delivered_at: '', rejected_at: '',
          revision_count: 0, overdue_notified_at: '', created_by: me.id, created_at: now_(), updated_at: now_(),
        };
        insert_('Videos', v);
        log_(id, me.id, 'created', '', 'pendiente_edicion', { title: title });
        if (editorId) {
          log_(id, me.id, 'assigned', '', '', { editor_id: editorId });
          notify_(editorId, me.id, 'video_asignado', id, 'Nuevo video asignado',
            videoLabel_(v) + (v.due_date ? ' · entrega ' + v.due_date.split('-').reverse().slice(0, 2).join('/') : ''));
        }
        created.push(id);
      }
      flushBatch_();
      return sync_(me);
    },
  
    updateVideo: function (b, me) {
      requireAdmin_(me);
      const v = getVideo_(me, b.id);
      const project = find_('Projects', str_(b.project_id || v.project_id));
      if (!project) fail_('Elegí un proyecto');
      const editorId = str_(b.editor_id);
      if (editorId && !find_('Users', editorId)) fail_('El editor no existe');
      const patch = {
        title: req_(b.title, 'el título', 160),
        brief: str_(b.brief, 4000),
        project_id: project.id,
        client_id: project.client_id,
        editor_id: editorId,
        priority: oneOf_(b.priority, PRIORITIES, 'prioridad'),
        platforms: (b.platforms || []).filter(function (p) { return PLATFORMS.indexOf(p) >= 0; }),
        due_date: date_(b.due_date),
        source_url: url_(b.source_url, 'El link del material'),
        updated_at: now_(),
      };
      const before = clone_(v);
      if (patch.editor_id !== before.editor_id) patch.assigned_at = patch.editor_id ? now_() : '';
      if (patch.due_date !== before.due_date) patch.overdue_notified_at = '';
      update_('Videos', v.id, patch);
  
      if (patch.editor_id !== before.editor_id) {
        log_(v.id, me.id, 'assigned', '', '', { editor_id: patch.editor_id, previous_editor_id: before.editor_id });
        notify_(patch.editor_id, me.id, 'video_asignado', v.id, 'Nuevo video asignado', videoLabel_(v));
      }
      if (patch.due_date !== before.due_date) {
        log_(v.id, me.id, 'due_date_changed', '', '', { from: before.due_date, to: patch.due_date });
        if (patch.editor_id === before.editor_id) {
          notify_(patch.editor_id, me.id, 'fecha_cambiada', v.id, 'Nueva fecha de entrega',
            videoLabel_(v) + (patch.due_date ? ' · ahora vence el ' + patch.due_date.split('-').reverse().slice(0, 2).join('/') : ' · sin fecha'));
        }
      }
      if (patch.priority !== before.priority) log_(v.id, me.id, 'priority_changed', '', '', { from: before.priority, to: patch.priority });
      if (patch.source_url !== before.source_url) log_(v.id, me.id, 'links_updated', '', '', { source_url: patch.source_url });
      return sync_(me);
    },
  
    deleteVideo: function (b, me) {
      requireAdmin_(me);
      const v = getVideo_(me, b.id);
      remove_('Videos', v.id);
      ['Reviews', 'Comments', 'Activity', 'Notifications'].forEach(function (t) {
        removeWhere_(t, function (r) { return r.video_id === v.id; });
      });
      return sync_(me);
    },
  
    /** Acciones sobre varios videos a la vez (solo admin). */
    bulkVideos: function (b, me) {
      requireAdmin_(me);
      const ids = (Array.isArray(b.ids) ? b.ids : []).map(function (x) { return str_(x, 80); }).filter(String).slice(0, 500);
      if (!ids.length) fail_('No elegiste ningún video');
      const set = {};
      ids.forEach(function (id) { set[id] = true; });
      const videos = all_('Videos').filter(function (v) { return set[v.id]; });
      if (!videos.length) fail_('Esos videos ya no existen');
      const op = String(b.op || '');
  
      if (op === 'delete') {
        removeWhere_('Videos', function (v) { return set[v.id]; });
        ['Reviews', 'Comments', 'Activity', 'Notifications'].forEach(function (t) {
          removeWhere_(t, function (r) { return set[r.video_id]; });
        });
        return sync_(me);
      }
  
      if (op === 'editor') {
        const editorId = str_(b.value);
        if (editorId && !find_('Users', editorId)) fail_('El editor no existe');
        videos.forEach(function (v) {
          if (v.editor_id === editorId) return;
          const prev = v.editor_id;
          update_('Videos', v.id, { editor_id: editorId, assigned_at: editorId ? now_() : '', updated_at: now_() });
          log_(v.id, me.id, 'assigned', '', '', { editor_id: editorId, previous_editor_id: prev });
          notify_(editorId, me.id, 'video_asignado', v.id, 'Nuevo video asignado', videoLabel_(v));
        });
      } else if (op === 'priority') {
        const p = oneOf_(b.value, PRIORITIES, 'prioridad');
        videos.forEach(function (v) {
          if (v.priority === p) return;
          log_(v.id, me.id, 'priority_changed', '', '', { from: v.priority, to: p });
          update_('Videos', v.id, { priority: p, updated_at: now_() });
        });
      } else if (op === 'due') {
        const d = date_(b.value);
        videos.forEach(function (v) {
          if (v.due_date === d) return;
          log_(v.id, me.id, 'due_date_changed', '', '', { from: v.due_date, to: d });
          update_('Videos', v.id, { due_date: d, overdue_notified_at: '', updated_at: now_() });
          notify_(v.editor_id, me.id, 'fecha_cambiada', v.id, 'Nueva fecha de entrega',
            videoLabel_(v) + (d ? ' · ahora vence el ' + d.split('-').reverse().slice(0, 2).join('/') : ' · sin fecha'));
        });
      } else if (op === 'status') {
        // El admin puede forzar el estado: no pasa por los controles de entrega ni de revisión.
        const to = oneOf_(b.value, STATUSES, 'estado');
        const stamp = { en_edicion: 'started_at', aprobado: 'approved_at', entregado: 'delivered_at', rechazado: 'rejected_at' };
        videos.forEach(function (v) {
          if (v.status === to) return;
          const patch = { status: to, updated_at: now_() };
          if (stamp[to] && !v[stamp[to]]) patch[stamp[to]] = now_();
          if (to !== 'rechazado') patch.rejected_at = '';
          update_('Videos', v.id, patch);
          log_(v.id, me.id, 'status_changed', v.status, to, { bulk: true });
        });
      } else {
        fail_('Acción desconocida');
      }
      return sync_(me);
    },
  
    transition: function (b, me) {
      const v = getVideo_(me, b.id);
      const to = oneOf_(b.to, STATUSES, 'estado');
      const from = v.status;
      const comment = str_(b.comment, 4000);
      const position = b.position === undefined || b.position === null || b.position === '' ? null : Number(b.position);
      if (from === to) {
        if (position !== null && !isNaN(position)) update_('Videos', v.id, { position: position });
        return sync_(me);
      }
      const key = from + '>' + to;
      const allowed = EDITOR_MOVES.indexOf(key) >= 0 || (me.role === 'admin' && ADMIN_MOVES.indexOf(key) >= 0);
      if (!allowed) {
        if (ADMIN_MOVES.indexOf(key) >= 0) fail_('Ese paso lo hace el administrador');
        fail_('No se puede pasar de "' + STATUS_LABEL[from] + '" a "' + STATUS_LABEL[to] + '"');
      }
      if (to !== 'pendiente_edicion' && to !== 'rechazado' && !v.editor_id) fail_('Asigná un editor antes de avanzar el video');
  
      const patch = { status: to, updated_at: now_() };
      if (position !== null && !isNaN(position)) patch.position = position;
      const reviews = all_('Reviews').filter(function (r) { return r.video_id === v.id; })
        .sort(function (a, b2) { return b2.round - a.round; });
      const last = reviews[0];
      const label = videoLabel_(v);
  
      if (key === 'pendiente_edicion>en_edicion') {
        patch.started_at = v.started_at || now_();
      } else if (to === 'falta_revisar') {
        if (!v.drive_url) fail_('Falta el link de Google Drive del video terminado');
        const pendingBackup = (v.checklist || []).some(function (i) { return i.kind === 'backup' && i.required && !i.done; });
        if (pendingBackup) fail_('Falta confirmar el backup en Google Drive');
        const round = (last ? last.round : 0) + 1;
        insert_('Reviews', {
          id: uuid_(), video_id: v.id, round: round, submitted_by: me.id, submitted_at: now_(),
          drive_url: v.drive_url, editor_notes: v.editor_notes, checked_by: '', checked_at: '', decision: '',
          decision_stage: '', feedback: '', decided_by: '', decided_at: '',
        });
        patch.submitted_at = now_();
        patch.first_submitted_at = v.first_submitted_at || now_();
        notifyAdmins_(me.id, 'entregado_revision', v.id, 'Video entregado para revisión',
          userName_(me.id) + ' entregó ' + label + (round > 1 ? ' (ronda ' + round + ')' : ''));
      } else if (key === 'falta_revisar>falta_aprobar') {
        if (last) update_('Reviews', last.id, { checked_by: me.id, checked_at: now_() });
      } else if (to === 'en_edicion' && (from === 'falta_revisar' || from === 'falta_aprobar')) {
        if (!comment) fail_('Escribí qué cambios hay que hacer');
        if (last) {
          update_('Reviews', last.id, {
            decision: 'cambios_solicitados', decision_stage: from === 'falta_revisar' ? 'revision' : 'aprobacion',
            feedback: comment, decided_by: me.id, decided_at: now_(),
          });
        }
        // La nueva versión necesita un backup nuevo.
        patch.checklist = (v.checklist || []).map(function (i) {
          return i.kind === 'backup' ? Object.assign({}, i, { done: false, done_by: '', done_at: '' }) : i;
        });
        patch.revision_count = (v.revision_count || 0) + 1;
        notify_(v.editor_id, me.id, 'cambios_solicitados', v.id, 'Te pidieron cambios', label + ': ' + comment.slice(0, 200));
      } else if (key === 'falta_aprobar>aprobado') {
        if (last) update_('Reviews', last.id, { decision: 'aprobado', decision_stage: 'aprobacion', feedback: comment, decided_by: me.id, decided_at: now_() });
        patch.approved_at = now_();
        notify_(v.editor_id, me.id, 'video_aprobado', v.id, 'Video aprobado', label);
      } else if (to === 'rechazado') {
        if (!comment) fail_('Escribí el motivo del rechazo');
        if (last) {
          update_('Reviews', last.id, {
            decision: 'rechazado', decision_stage: from === 'falta_revisar' ? 'revision' : 'aprobacion',
            feedback: comment, decided_by: me.id, decided_at: now_(),
          });
        }
        patch.rejected_at = now_();
        notify_(v.editor_id, me.id, 'video_rechazado', v.id, 'Video rechazado', label + ': ' + comment.slice(0, 200));
      } else if (key === 'aprobado>entregado') {
        patch.delivered_at = now_();
        notify_(v.editor_id, me.id, 'video_entregado', v.id, 'Video entregado al cliente', label);
      } else if (key === 'aprobado>falta_aprobar') {
        patch.approved_at = '';
      } else if (key === 'entregado>aprobado') {
        patch.delivered_at = '';
      } else if (key === 'rechazado>pendiente_edicion') {
        patch.rejected_at = '';
      }
  
      update_('Videos', v.id, patch);
      log_(v.id, me.id, 'status_changed', from, to, comment ? { comment: comment } : {});
      return sync_(me);
    },
  
    setPosition: function (b, me) {
      const v = getVideo_(me, b.id);
      const p = Number(b.position);
      if (isNaN(p)) fail_('Posición inválida');
      update_('Videos', v.id, { position: p });
      return true;
    },
  
    updateWork: function (b, me) {
      const v = getVideo_(me, b.id);
      if (me.role !== 'admin' && v.status !== 'pendiente_edicion' && v.status !== 'en_edicion') {
        fail_('El video ya fue entregado: si hay que corregirlo, el admin tiene que pedir cambios');
      }
      const patch = {
        drive_url: driveUrl_(b.drive_url),
        edited_url: url_(b.edited_url, 'El link del video editado'),
        editor_notes: str_(b.editor_notes, 4000),
        updated_at: now_(),
      };
      const changed = {};
      if (patch.drive_url !== v.drive_url) changed.drive_url = patch.drive_url;
      if (patch.edited_url !== v.edited_url) changed.edited_url = patch.edited_url;
      update_('Videos', v.id, patch);
      if (Object.keys(changed).length) log_(v.id, me.id, 'links_updated', '', '', changed);
      return sync_(me);
    },
  
    toggleChecklist: function (b, me) {
      const v = getVideo_(me, b.id);
      if (me.role !== 'admin' && v.status !== 'pendiente_edicion' && v.status !== 'en_edicion') {
        fail_('El checklist se completa mientras el video está en edición');
      }
      const done = !!b.done;
      let label = '';
      const list = (v.checklist || []).map(function (i) {
        if (i.id !== b.item_id) return i;
        if (i.kind === 'backup' && done && !v.drive_url) fail_('Primero guardá el link de Google Drive del video');
        label = i.label;
        return Object.assign({}, i, { done: done, done_by: done ? me.id : '', done_at: done ? now_() : '' });
      });
      if (!label) fail_('El ítem no existe');
      update_('Videos', v.id, { checklist: list, updated_at: now_() });
      log_(v.id, me.id, 'checklist', '', '', { label: label, done: done });
      return sync_(me);
    },
  
    addChecklistItem: function (b, me) {
      requireAdmin_(me);
      const v = getVideo_(me, b.id);
      const label = req_(b.label, 'el ítem', 200);
      const list = (v.checklist || []).concat([{ id: uuid_(), label: label, kind: 'produccion', required: false, done: false, done_by: '', done_at: '' }]);
      update_('Videos', v.id, { checklist: list });
      return sync_(me);
    },
  
    removeChecklistItem: function (b, me) {
      requireAdmin_(me);
      const v = getVideo_(me, b.id);
      update_('Videos', v.id, { checklist: (v.checklist || []).filter(function (i) { return i.id !== b.item_id || i.kind === 'backup'; }) });
      return sync_(me);
    },
  
    addComment: function (b, me) {
      const v = getVideo_(me, b.id);
      const body = req_(b.body, 'el comentario', 4000);
      const id = uuid_();
      insert_('Comments', { id: id, video_id: v.id, author_id: me.id, body: body, created_at: now_() });
      log_(v.id, me.id, 'comment', '', '', { excerpt: body.slice(0, 140) });
      const text = userName_(me.id) + ' en ' + videoLabel_(v) + ': ' + body.slice(0, 160);
      if (me.role === 'admin') notify_(v.editor_id, me.id, 'nuevo_comentario', v.id, 'Nuevo comentario', text);
      else notifyAdmins_(me.id, 'nuevo_comentario', v.id, 'Nuevo comentario', text);
      return sync_(me);
    },
  
    // --- Clientes y proyectos ------------------------------------------------------
    saveClient: function (b, me) {
      requireAdmin_(me);
      const socials = {};
      Object.keys(b.socials || {}).forEach(function (k) {
        const val = str_(b.socials[k], 300);
        if (val) socials[k] = val;
      });
      const data = {
        name: req_(b.name, 'el nombre del cliente', 120),
        brand: str_(b.brand, 120),
        socials: socials,
        drive_root_url: url_(b.drive_root_url, 'El link de Drive'),
        notes: str_(b.notes, 4000),
      };
      if (b.id) {
        if (!find_('Clients', b.id)) fail_('El cliente no existe');
        update_('Clients', b.id, data);
      } else {
        data.id = uuid_();
        data.editor_ids = [];
        data.archived_at = '';
        data.created_at = now_();
        insert_('Clients', data);
      }
      const result = sync_(me);
      result.saved_id = b.id || data.id;
      return result;
    },
  
    setClientEditors: function (b, me) {
      requireAdmin_(me);
      if (!find_('Clients', b.id)) fail_('El cliente no existe');
      const ids = (b.editor_ids || []).filter(function (id) { return !!find_('Users', id); });
      update_('Clients', b.id, { editor_ids: ids });
      return sync_(me);
    },
  
    archiveClient: function (b, me) {
      requireAdmin_(me);
      if (!find_('Clients', b.id)) fail_('El cliente no existe');
      update_('Clients', b.id, { archived_at: b.archived ? now_() : '' });
      return sync_(me);
    },
  
    saveProject: function (b, me) {
      requireAdmin_(me);
      const client = find_('Clients', str_(b.client_id));
      if (!client) fail_('El cliente no existe');
      const contracted = Math.floor(Number(b.contracted || 0));
      if (!(contracted >= 0 && contracted <= 10000)) fail_('Cantidad de videos contratados inválida');
      const data = {
        client_id: client.id,
        name: req_(b.name, 'el nombre del proyecto', 160),
        description: str_(b.description, 4000),
        period_start: date_(b.period_start),
        period_end: date_(b.period_end),
        contracted: contracted,
        status: oneOf_(b.status || 'activo', PROJECT_STATUSES, 'estado del proyecto'),
      };
      if (b.id) {
        if (!find_('Projects', b.id)) fail_('El proyecto no existe');
        update_('Projects', b.id, data);
      } else {
        data.id = uuid_();
        data.created_at = now_();
        insert_('Projects', data);
      }
      return sync_(me);
    },
  
    deleteProject: function (b, me) {
      requireAdmin_(me);
      if (all_('Videos').some(function (v) { return v.project_id === b.id; })) fail_('El proyecto tiene videos. Cerralo en lugar de borrarlo.');
      remove_('Projects', b.id);
      return sync_(me);
    },
  
    // --- Usuarios --------------------------------------------------------------------
    createUser: function (b, me) {
      requireAdmin_(me);
      createUser_(b, oneOf_(b.role || 'editor', ['admin', 'editor'], 'rol'));
      return sync_(me);
    },
  
    updateUser: function (b, me) {
      requireAdmin_(me);
      const u = find_('Users', b.id);
      if (!u) fail_('El usuario no existe');
      const role = oneOf_(b.role, ['admin', 'editor'], 'rol');
      const active = !!b.active;
      if (u.id === me.id && (role !== 'admin' || !active)) fail_('No podés desactivarte ni quitarte el rol de admin a vos mismo');
      const patch = { name: req_(b.name, 'el nombre', 120), role: role, active: active };
      if (b.password) {
        if (String(b.password).length < 8) fail_('La contraseña tiene que tener al menos 8 caracteres');
        patch.salt = uuid_();
        patch.hash = hash_(String(b.password), patch.salt);
        removeWhere_('Sessions', function (s) { return s.user_id === u.id; });
      }
      if (!active) removeWhere_('Sessions', function (s) { return s.user_id === u.id; });
      update_('Users', u.id, patch);
      return sync_(me);
    },
  
    updateProfile: function (b, me) {
      const whatsapp = str_(b.whatsapp, 30).replace(/\s/g, '');
      if (whatsapp && !/^\+?[0-9]{8,20}$/.test(whatsapp)) fail_('WhatsApp: usá el formato +5493541123456');
      update_('Users', me.id, { name: req_(b.name, 'tu nombre', 120), whatsapp: whatsapp, telegram: str_(b.telegram, 40) });
      return sync_(me);
    },
  
    changePassword: function (b, me) {
      if (hash_(String(b.current || ''), me.salt) !== me.hash) fail_('La contraseña actual no es correcta');
      if (String(b.password || '').length < 8) fail_('La nueva contraseña tiene que tener al menos 8 caracteres');
      const salt = uuid_();
      update_('Users', me.id, { salt: salt, hash: hash_(String(b.password), salt) });
      return true;
    },
  
    // --- Notificaciones y ajustes ---------------------------------------------------
    markRead: function (b, me) {
      all_('Notifications').filter(function (n) {
        return n.user_id === me.id && !n.read_at && (b.all || n.id === b.id);
      }).forEach(function (n) { update_('Notifications', n.id, { read_at: now_() }); });
      return true;
    },
  
    saveTemplates: function (b, me) {
      requireAdmin_(me);
      const list = (b.templates || []).map(function (t) {
        return { label: req_(t.label, 'el ítem', 200), kind: oneOf_(t.kind, ['produccion', 'backup'], 'tipo'), required: !!t.required };
      });
      setSetting_('checklist_templates', list);
      return sync_(me);
    },
  };
  
  function createUser_(b, role) {
    const email = req_(b.email, 'el email', 200).toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail_('Revisá el email');
    if (all_('Users').some(function (u) { return u.email === email; })) fail_('Ya existe un usuario con ese email');
    const password = String(b.password || '');
    if (password.length < 8) fail_('La contraseña tiene que tener al menos 8 caracteres');
    const salt = uuid_();
    return insert_('Users', {
      id: uuid_(), email: email, name: req_(b.name, 'el nombre', 120), role: role, active: true,
      salt: salt, hash: hash_(password, salt), whatsapp: '', telegram: '', created_at: now_(),
    });
  }
  
  return { handle_, TABLES, SHEET_NAMES, headerOf_ };
}
