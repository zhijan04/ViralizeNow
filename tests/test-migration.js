// Pruebas del paso a Supabase: migración desde la planilla, tiempo real,
// cambios simultáneos y tablas grandes. Necesita PostgreSQL local y «pg».
//   NODE_PATH=... node tests/test-migration.js
const assert = require("assert");
const { createRuntime } = require("./gas-sim");
const { freshDb, makeDeps, loadCore } = require("./edge-sim");

(async () => {
  let pass = 0;
  const check = (cond, msg) => { assert.ok(cond, msg); pass++; };
  const ok = (res, msg) => { if (!res.ok) throw new Error(`${msg}: ${res.error}`); pass++; return res.data; };

  // ---------------------------------------------------------- 1. Planilla con datos reales de uso
  // Apps Script llama a Supabase de forma sincrónica: la respuesta se prepara antes.
  let nextReply = null;
  const requests = [];
  const fakeFetch = (url, opts) => {
    requests.push({ url, body: JSON.parse(opts.payload) });
    return { getContentText: () => JSON.stringify(nextReply), getResponseCode: () => 200 };
  };
  const FN = "https://abcdefgh.supabase.co/functions/v1/frame-ops";
  const KEY = "k".repeat(40);
  const sheets = createRuntime({ fetch: fakeFetch, supabaseUrl: FN, backupKey: KEY });
  const g = (b) => sheets.call(b);
  ok(g({ action: "setupAdmin", name: "Leo", email: "leo@frame.ag", password: "secreta123" }), "setup");
  const A = ok(g({ action: "login", email: "leo@frame.ag", password: "secreta123" }), "login").token;
  let s = ok(g({ action: "createUser", token: A, name: "Daniel", email: "daniel@frame.ag", password: "daniel123", role: "editor" }), "editor");
  const dani = s.users.find((u) => u.email === "daniel@frame.ag");
  s = ok(g({ action: "saveClient", token: A, name: "ViralizeNow", brand: "Viralize", notes: "nota interna", editor_ids: [dani.id] }), "cliente");
  const clientId = s.saved_id;
  s = ok(g({ action: "saveProject", token: A, client_id: clientId, name: "Contenido Mensual | Diciembre", contracted: 60 }), "proyecto");
  const projectId = s.projects[0].id;
  s = ok(g({ action: "createVideos", token: A, project_id: projectId, count: 25, title: "TikTok | Viralize", editor_id: dani.id, platforms: ["tiktok"], due_date: "2026-12-20", interval_days: 1 }), "25 videos");
  const vid = s.videos[0].id;
  const D = ok(g({ action: "login", email: "daniel@frame.ag", password: "daniel123" }), "login editor").token;
  ok(g({ action: "transition", token: D, id: vid, to: "en_edicion" }), "empieza");
  ok(g({ action: "addComment", token: A, id: vid, body: "Usá la música nueva 🎵 y «comillas»" }), "comentario con acentos y emoji");
  const sheetSync = ok(g({ action: "sync", token: A }), "sync planilla");

  // ---------------------------------------------------------- 2. Migración (Migrar.gs → función)
  const db = await freshDb("frame_migration");
  const broadcasts = [];
  const deps = makeDeps(db, { broadcast: async (v) => broadcasts.push(v) });
  const runRequest = loadCore();
  const e = async (b) => JSON.parse(JSON.stringify(await runRequest(b, deps)));

  const sinUrl = createRuntime({ fetch: fakeFetch });
  assert.throws(() => sinUrl.run("migrarASupabase()"), /Primero pegá la URL/, "pide la URL antes de migrar"); pass++;
  const exported = sheets.exportTables();
  const imported = await e({ action: "importAll", tables: exported.tables });
  nextReply = imported;
  const fromScript = sheets.run("migrarASupabase()");
  check(requests.at(-1).url === FN && requests.at(-1).body.action === "importAll", "migrarASupabase() manda todo a la función");
  check(JSON.stringify(requests.at(-1).body.tables) === JSON.stringify(exported.tables), "manda exactamente lo exportado");
  check(fromScript.Videos === 25, "migrarASupabase() informa lo importado");
  sent = { reply: imported };
  const counts = ok(imported, "importación").imported;
  Object.keys(exported.counts).forEach((t) => check(counts[t] === exported.counts[t], `misma cantidad en ${t}: ${exported.counts[t]} → ${counts[t]}`));
  check(counts.Videos === 25 && counts.Comments === 1, "videos y comentarios importados");

  const again = await e({ action: "importAll", tables: exported.tables });
  check(!again.ok && /una vez/.test(again.error), "no se puede importar dos veces");

  // Las mismas contraseñas y sesiones siguen sirviendo
  const A2 = ok(await e({ action: "login", email: "leo@frame.ag", password: "secreta123" }), "login con la clave de siempre").token;
  ok(await e({ action: "sync", token: A }), "la sesión abierta en la planilla sigue andando");
  const supaSync = ok(await e({ action: "sync", token: A2 }), "sync supabase");
  const norm = (x) => JSON.stringify({ users: x.users, clients: x.clients, projects: x.projects, videos: x.videos, reviews: x.reviews, comments: x.comments, activity: x.activity, templates: x.templates });
  check(norm(supaSync) === norm(sheetSync), "Supabase devuelve exactamente los mismos datos que la planilla");
  const dSync = ok(await e({ action: "sync", token: D }), "sync editor");
  check(dSync.clients[0].notes === "" && dSync.projects[0].contracted === 0, "el editor sigue sin ver datos internos");

  // ---------------------------------------------------------- 3. Avisos en tiempo real
  const before = broadcasts.length;
  ok(await e({ action: "sync", token: A2 }), "sync");
  check(broadcasts.length === before, "leer no avisa a nadie");
  const v1 = ok(await e({ action: "addComment", token: D, id: vid, body: "Listo el primer corte" }), "comentario");
  check(broadcasts.length === before + 1 && broadcasts.at(-1) === v1.version, "guardar avisa a las pantallas abiertas con la versión nueva");

  // poll: sin cambios no carga casi nada; con cambios trae todo (aunque al principio solo cargó usuarios y sesiones)
  const p1 = ok(await e({ action: "poll", token: A2, version: v1.version }), "poll");
  check(p1.unchanged === true, "poll sin cambios");
  const p2 = ok(await e({ action: "poll", token: A2, version: "vieja" }), "poll con cambios");
  check(p2.videos && p2.videos.length === 25 && p2.comments.length === 2, "poll con cambios trae los datos completos");

  // ---------------------------------------------------------- 4. Cambios al mismo tiempo
  await Promise.all(Array.from({ length: 12 }, (_, i) => e({ action: "addComment", token: i % 2 ? A2 : D, id: vid, body: "simultáneo " + i })));
  const afterParallel = ok(await e({ action: "sync", token: A2 }), "sync");
  check(afterParallel.comments.filter((c) => c.body.startsWith("simultáneo")).length === 12, "12 comentarios a la vez: no se pierde ninguno");
  const ids = afterParallel.videos.map((v) => v.id);
  await Promise.all([
    e({ action: "bulkVideos", token: A2, ids: ids.slice(0, 10), op: "priority", value: "urgente" }),
    e({ action: "bulkVideos", token: A2, ids: ids.slice(0, 10), op: "due", value: "2027-01-15" }),
  ]);
  const afterBulk = ok(await e({ action: "sync", token: A2 }), "sync");
  const ten = afterBulk.videos.filter((v) => ids.slice(0, 10).includes(v.id));
  check(ten.every((v) => v.priority === "urgente" && v.due_date === "2027-01-15"), "dos cambios en lote simultáneos sobre los mismos videos: se guardan los dos");

  // ---------------------------------------------------------- 5. Tabla de historial grande
  const rows = Array.from({ length: 5000 }, (_, i) => ({
    id: "old-" + String(i).padStart(5, "0"), video_id: vid, actor_id: dani.id, action: "comment", from_status: "", to_status: "",
    meta: "{}", created_at: "2026-01-01T00:00:00.000Z",
  }));
  await deps.apply({ inserts: { activity: rows } });
  ok(await e({ action: "addComment", token: A2, id: vid, body: "el más nuevo" }), "comentario");
  const big = ok(await e({ action: "sync", token: A2 }), "sync con 5000 filas de historial");
  check(big.activity.length === 600, "manda las últimas 600 acciones");
  check(big.activity.at(-1).action === "comment" && !big.activity.at(-1).id.startsWith("old-"), "la última es la más reciente");
  ok(await e({ action: "bulkVideos", token: A2, ids: [vid], op: "delete" }), "borrar un video con 5000+ acciones");
  const left = Number((await db.query("select count(*) from activity where video_id = $1", [vid])).rows[0].count);
  check(left === 0, "al borrar el video se borra TODO su historial, también el que no se cargó");

  // ---------------------------------------------------------- 6. Copia de seguridad a la planilla
  const bad = await e({ action: "backupExport", key: "otra" });
  check(!bad.ok, "sin la clave correcta no hay copia");
  const noKey = await runRequest({ action: "backupExport", key: "" }, { ...deps, backupKey: "" });
  check(!noKey.ok, "si no se configuró BACKUP_KEY la copia está apagada");
  const backup = await runRequest({ action: "backupExport", key: KEY }, { ...deps, backupKey: KEY });
  check(backup.ok && backup.data.tables.Videos.length === 24 && !("seq" in backup.data.tables.Videos[0]), "la copia trae todo, sin columnas internas");
  const totalAct = Number((await db.query("select count(*) from activity")).rows[0].count);
  check(backup.data.tables.Activity.length === totalAct, "la copia trae TODO el historial, no solo lo reciente");
  nextReply = JSON.parse(JSON.stringify(backup));
  sheets.run("copiarDesdeSupabase()");
  check(requests.at(-1).body.action === "backupExport" && requests.at(-1).body.key === KEY, "copiarDesdeSupabase() pide la copia con la clave");
  // La planilla queda igual que Supabase y sirve de respaldo si hay que volver.
  const Ab = ok(g({ action: "login", email: "leo@frame.ag", password: "secreta123" }), "login en la planilla restaurada").token;
  const fromSheet = ok(g({ action: "sync", token: Ab }), "sync planilla restaurada");
  const fromSupa = ok(await e({ action: "sync", token: A2 }), "sync supabase");
  check(norm(fromSheet).replace(/"activity":\[.*\],"templates"/, "") === norm(fromSupa).replace(/"activity":\[.*\],"templates"/, ""), "la planilla quedó idéntica a Supabase");
  check(sheets.run("activarCopiaDiaria()") === undefined, "se puede programar la copia diaria");

  // ---------------------------------------------------------- 7. La base no se puede leer desde el navegador
  const grants = (await db.query(`select count(*) from information_schema.role_table_grants where grantee in ('anon','authenticated') and table_schema='public'`)).rows[0].count;
  check(Number(grants) === 0, "anon/authenticated no tienen ningún permiso sobre las tablas");
  const rls = (await db.query(`select count(*) from pg_tables where schemaname='public' and not rowsecurity`)).rows[0].count;
  check(Number(rls) === 0, "RLS activado en todas las tablas");
  const exec = (await db.query(`select has_function_privilege('anon', 'frame_apply(jsonb)', 'execute') as a`)).rows[0].a;
  check(exec === false, "anon no puede ejecutar frame_apply");
  const srv = (await db.query(`select bool_and(has_table_privilege('service_role', t, 'select')) as ok from unnest(array['users','sessions','clients','projects','videos','reviews','comments','activity','notifications','settings','kv']) t`)).rows[0].ok;
  check(srv === true, "el servidor (service_role) puede leer todas las tablas aunque no se den permisos automáticos");
  const srvExec = (await db.query(`select has_function_privilege('service_role', 'frame_apply(jsonb)', 'execute') as a`)).rows[0].a;
  check(srvExec === true, "el servidor puede ejecutar frame_apply");

  await db.end();
  console.log(`OK: ${pass} verificaciones de migración pasaron`);
})().catch((err) => { console.error(err); process.exit(1); });
