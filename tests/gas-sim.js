// Simulador mínimo de Google Apps Script + Sheets para probar Code.gs en Node.
const fs = require("fs");
const vm = require("vm");
const crypto = require("crypto");

function makeSheet(name) {
  let data = []; // filas (arrays)
  const sheet = {
    name,
    _data: () => data,
    getLastRow: () => data.length,
    getLastColumn: () => data.reduce((m, r) => Math.max(m, r.length), 0),
    getMaxRows: () => Math.max(1000, data.length),
    getMaxColumns: () => 26,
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
        setValues(values) {
          values.forEach((line, r) => {
            while (data.length < row + r) data.push([]);
            const target = data[row - 1 + r];
            line.forEach((v, c) => {
              target[col - 1 + c] = v === null || v === undefined ? "" : String(v);
            });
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
        getDisplayValues() { return this.getValues(); },
        setNumberFormat() { return this; },
        setFontWeight() { return this; },
      };
    },
    appendRow(values) {
      data.push(values.map((v) => (v === null || v === undefined ? "" : String(v))));
    },
    deleteRow(row) {
      data.splice(row - 1, 1);
    },
    deleteRows(row, n) {
      data.splice(row - 1, n);
    },
    setFrozenRows() {},
    setName(n) { sheet.name = n; },
  };
  return sheet;
}

function createRuntime({ tz = "America/Argentina/Cordoba", fakeToday, fetch: fakeFetch, supabaseUrl, backupKey } = {}) {
  const sheets = {};
  const props = {};
  const cache = {};
  const ss = {
    getSheetByName: (n) => Object.values(sheets).find((s) => s.name === n) || null,
    insertSheet: (n) => (sheets[n] = makeSheet(n)),
    getSheets: () => Object.values(sheets),
    _sheets: sheets,
    deleteSheet: (s) => delete sheets[s.name],
    _rename: () => {},
    getId: () => "sim-sheet",
    getUrl: () => "https://docs.google.com/spreadsheets/d/sim-sheet",
  };
  const fmt = (date, _tz, pattern) => {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit",
    }).format(date);
    if (pattern === "yyyy-MM-dd") return fakeToday || parts;
    return date.toISOString();
  };
  const context = {
    console,
    Logger: { log() {} },
    SpreadsheetApp: { getActiveSpreadsheet: () => ss, openById: () => ss },
    Utilities: {
      getUuid: () => crypto.randomUUID(),
      DigestAlgorithm: { SHA_256: "sha256" },
      Charset: { UTF_8: "utf8" },
      computeDigest: (_alg, str) => Array.from(crypto.createHash("sha256").update(str, "utf8").digest()).map((b) => (b > 127 ? b - 256 : b)),
      formatDate: fmt,
      base64EncodeWebSafe: (bytes) => Buffer.from(bytes.map((b) => (b + 256) % 256)).toString("base64url"),
    },
    CacheService: {
      getScriptCache: () => ({ get: (k) => cache[k] ?? null, put: (k, v) => (cache[k] = String(v)), remove: (k) => delete cache[k] }),
    },
    LockService: { getScriptLock: () => ({ waitLock() {}, tryLock: () => true, releaseLock() {} }) },
    PropertiesService: {
      getScriptProperties: () => ({ getProperty: (k) => props[k] ?? null, setProperty: (k, v) => (props[k] = String(v)) }),
    },
    ContentService: {
      MimeType: { JSON: "json" },
      createTextOutput: (s) => ({ setMimeType() { return { content: s }; } }),
    },
    ScriptApp: {
      getProjectTriggers: () => [],
      deleteTrigger() {},
      newTrigger: () => { const t = { timeBased: () => t, everyDays: () => t, atHour: () => t, inTimezone: () => t, create: () => t }; return t; },
    },
    UrlFetchApp: { fetch: (url, opts) => fakeFetch(url, opts) },
  };
  vm.createContext(context);
  const dir = require("path").join(__dirname, "../apps-script/");
  let extra = fs.readFileSync(dir + "Supabase.gs", "utf8");
  if (supabaseUrl) extra = extra.replace("https://TU-PROYECTO.supabase.co/functions/v1/frame-ops", supabaseUrl);
  if (backupKey) extra = extra.replace("const SUPABASE_BACKUP_KEY = '';", `const SUPABASE_BACKUP_KEY = '${backupKey}';`);
  const code = fs.readFileSync(dir + "Code.gs", "utf8") + "\n" + extra;
  vm.runInContext(code + "\nthis.__handle = handle_; this.__setup = setup; this.__daily = dailyJob; this.__export = exportarTablas_;", context);
  context.__setup();
  return {
    call: (body) => JSON.parse(JSON.stringify(context.__handle(body))),
    sheets,
    props,
    count: (name) => {
      const label = { Activity: "Actividad", Videos: "Videos" }[name] || name;
      return sheets[label]._data().length - 1;
    },
    setToday: (d) => (fakeToday = d),
    exportTables: () => JSON.parse(JSON.stringify(context.__export())),
    run: (fn) => vm.runInContext(fn, context),
  };
}

module.exports = { createRuntime };
