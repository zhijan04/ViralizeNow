/**
 * Frame Ops — conexión entre la planilla y Supabase.
 *
 * En Apps Script: «+» al lado de Archivos → Secuencia de comandos → llamala «Supabase»
 * y pegá este archivo entero. Después completá las dos constantes de abajo.
 *
 * - migrarASupabase(): copia única de la planilla a Supabase. No borra ni cambia
 *   nada de la planilla, y solo funciona con la base de Supabase vacía.
 * - copiarDesdeSupabase(): trae todo de Supabase y lo guarda en esta planilla
 *   (copia de seguridad). activarCopiaDiaria() la deja programada todas las noches.
 */
const SUPABASE_FUNCTION_URL = 'https://TU-PROYECTO.supabase.co/functions/v1/frame-ops';
// La misma clave que cargues en Supabase como secreto BACKUP_KEY (generala con generarClave()).
const SUPABASE_BACKUP_KEY = '';

function checkUrl_() {
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co\/functions\/v1\/frame-ops\/?$/.test(SUPABASE_FUNCTION_URL)) {
    throw new Error('Primero pegá la URL de tu función de Supabase en SUPABASE_FUNCTION_URL (arriba de todo).');
  }
}

function callSupabase_(payload) {
  const res = UrlFetchApp.fetch(SUPABASE_FUNCTION_URL, {
    method: 'post',
    contentType: 'text/plain',
    payload: JSON.stringify(payload),
    muteHttpExceptions: true,
  });
  try {
    return JSON.parse(res.getContentText());
  } catch (e) {
    throw new Error('Supabase respondió algo inesperado (' + res.getResponseCode() + '). ¿Desactivaste «Verify JWT» en la función?');
  }
}

/** Copia única: planilla → Supabase. */
function migrarASupabase() {
  checkUrl_();
  const exported = exportarTablas_();
  const out = callSupabase_({ action: 'importAll', tables: exported.tables });
  if (!out.ok) throw new Error(out.error || 'No se pudo importar');

  let todoBien = true;
  Object.keys(TABLES).forEach(function (name) {
    const enPlanilla = exported.counts[name];
    const enSupabase = out.data.imported[name];
    const bien = enPlanilla === enSupabase;
    if (!bien) todoBien = false;
    Logger.log((bien ? '✔ ' : '✘ ') + SHEET_NAMES[name] + ': ' + enPlanilla + ' en la planilla → ' + enSupabase + ' en Supabase');
  });
  Logger.log(todoBien ? 'Listo: se copió todo. Ya podés cambiar config.js.' : 'Ojo: hay diferencias. No cambies config.js y avisá.');
  return out.data.imported;
}

/** Lee todas las pestañas usando los encabezados (no depende del orden de las columnas). */
function exportarTablas_() {
  const ss = spreadsheet_();
  const tables = {};
  const counts = {};
  Object.keys(TABLES).forEach(function (name) {
    tables[name] = [];
    counts[name] = 0;
    const sh = ss.getSheetByName(SHEET_NAMES[name]) || ss.getSheetByName(name);
    if (!sh || sh.getLastRow() < 2) return;
    const values = sh.getRange(1, 1, sh.getLastRow(), sh.getLastColumn()).getValues();
    const byHeader = {};
    TABLES[name].forEach(function (k) { byHeader[LABELS[k] || k] = k; byHeader[k] = k; });
    const cols = values[0].map(function (h) { return byHeader[String(h).trim()] || null; });
    const keyCol = KEYS[name] || 'id';
    values.slice(1).forEach(function (line) {
      const row = {};
      cols.forEach(function (k, i) {
        if (!k) return;
        const v = line[i];
        row[k] = v instanceof Date
          ? Utilities.formatDate(v, TZ, "yyyy-MM-dd'T'HH:mm:ss.SSSXXX")
          : (v === null || v === undefined ? '' : String(v));
      });
      if (!row[keyCol]) return; // fila vacía
      tables[name].push(row);
    });
    counts[name] = tables[name].length;
  });
  return { tables: tables, counts: counts };
}

/** Trae todo de Supabase y lo escribe en esta planilla (reemplaza lo que había). */
function copiarDesdeSupabase() {
  checkUrl_();
  if (String(SUPABASE_BACKUP_KEY).length < 24) throw new Error('Completá SUPABASE_BACKUP_KEY (arriba de todo).');
  const out = callSupabase_({ action: 'backupExport', key: SUPABASE_BACKUP_KEY });
  if (!out.ok) throw new Error(out.error || 'No se pudo copiar');
  const ss = spreadsheet_();
  const resumen = [];
  Object.keys(TABLES).forEach(function (name) {
    const sh = ss.getSheetByName(SHEET_NAMES[name]) || ss.getSheetByName(name) || ss.insertSheet(SHEET_NAMES[name]);
    const cols = TABLES[name];
    const rows = (out.data.tables[name] || []).map(function (r) {
      return cols.map(function (c) { return r[c] === null || r[c] === undefined ? '' : String(r[c]); });
    });
    sh.getRange(1, 1, 1, cols.length).setValues([headerOf_(name)]);
    const last = sh.getLastRow();
    if (last > 1) sh.getRange(2, 1, last - 1, Math.max(cols.length, sh.getLastColumn())).clearContent();
    if (rows.length) {
      sh.getRange(2, 1, rows.length, cols.length).setNumberFormat('@');
      sh.getRange(2, 1, rows.length, cols.length).setValues(rows);
    }
    resumen.push(SHEET_NAMES[name] + ': ' + rows.length);
  });
  Logger.log('Copia de Supabase guardada (' + out.data.exported_at + ') → ' + resumen.join(' · '));
  return resumen;
}

/** Programa la copia de seguridad todas las noches a las 3. */
function activarCopiaDiaria() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'copiarDesdeSupabase') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('copiarDesdeSupabase').timeBased().everyDays(1).atHour(3).inTimezone(TZ).create();
  Logger.log('Listo: la copia de seguridad corre todas las noches a las 3.');
}

/** Genera una clave al azar para SUPABASE_BACKUP_KEY y el secreto BACKUP_KEY de Supabase. */
function generarClave() {
  const clave = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
  Logger.log('Tu clave: ' + clave);
  return clave;
}
