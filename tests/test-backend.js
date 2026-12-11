const assert = require("assert");
// Corre las mismas pruebas contra Apps Script simulado (por defecto) o contra la
// versión de Supabase con una base Postgres real: BACKEND=supabase node tests/test-backend.js
const BACKEND = process.env.BACKEND || "sheets";

(async () => {
const rt = BACKEND === "supabase" ? await require("./edge-sim").createEdgeRuntime()
  : BACKEND === "http" ? await require("./edge-sim").createHttpRuntime(process.env.FUNCTION_URL, process.env.DB || "frame_http")
  : require("./gas-sim").createRuntime();
let pass = 0;
const ok = (res, msg) => {
  if (!res.ok) throw new Error(`${msg}: ${res.error}`);
  pass++;
  return res.data;
};
const err = (res, expected, msg) => {
  assert.ok(!res.ok, `${msg}: se esperaba error`);
  assert.ok(res.error.includes(expected), `${msg}: error "${res.error}" no contiene "${expected}"`);
  pass++;
};

assert.strictEqual(ok(await rt.call({ action: "status" }), "status").needsSetup, true);
const adminToken = ok(await rt.call({ action: "setupAdmin", name: "Leo", email: "Leo@frame.ag", password: "secreta123" }), "setup").token;
err(await rt.call({ action: "setupAdmin", name: "X", email: "x@x.com", password: "secreta123" }), "ya tiene usuarios", "segundo setup");
err(await rt.call({ action: "login", email: "leo@frame.ag", password: "mal" }), "incorrectos", "login mal");
const A = ok(await rt.call({ action: "login", email: "leo@frame.ag", password: "secreta123" }), "login").token;
err(await rt.call({ action: "sync", token: "nope" }), "SESION_VENCIDA", "token inválido");

let s = ok(await rt.call({ action: "createUser", token: A, name: "Ana", email: "ana@frame.ag", password: "anaana123", role: "editor" }), "crear ana");
s = ok(await rt.call({ action: "createUser", token: A, name: "Beto", email: "beto@frame.ag", password: "betobeto1", role: "editor" }), "crear beto");
const ana = s.users.find((u) => u.email === "ana@frame.ag");
const beto = s.users.find((u) => u.email === "beto@frame.ag");
assert.ok(!("hash" in ana) && !("salt" in ana), "no se exponen hashes");

s = ok(await rt.call({ action: "saveClient", token: A, name: "Empresa ABC", brand: "ABC", socials: { instagram: "@abc", tiktok: "" }, notes: "secreto" }), "cliente");
const clientId = s.saved_id;
s = ok(await rt.call({ action: "saveClient", token: A, name: "Otro" }), "cliente 2");
const client2 = s.saved_id;
s = ok(await rt.call({ action: "saveProject", token: A, client_id: clientId, name: "Mensual IG", contracted: 4 }), "proyecto");
const projectId = s.projects.find((p) => p.client_id === clientId).id;
s = ok(await rt.call({ action: "saveProject", token: A, client_id: client2, name: "Otro proy", contracted: 1 }), "proyecto 2");
const project2 = s.projects.find((p) => p.client_id === client2).id;

s = ok(await rt.call({ action: "createVideos", token: A, project_id: projectId, count: 3, editor_id: ana.id, due_date: "2030-01-10", interval_days: 2, platforms: ["tiktok", "bogus"] }), "crear 3");
s = ok(await rt.call({ action: "createVideos", token: A, project_id: project2, count: 1, editor_id: beto.id, due_date: "2020-01-01" }), "crear de beto (atrasado)");
assert.deepStrictEqual(s.videos.filter((v) => v.project_id === projectId).map((v) => v.title), ["Video 01", "Video 02", "Video 03"]);
assert.deepStrictEqual(s.videos.filter((v) => v.project_id === projectId).map((v) => v.due_date), ["2030-01-10", "2030-01-12", "2030-01-14"]);
assert.deepStrictEqual(s.videos[0].platforms, ["tiktok"]);
assert.strictEqual(s.videos[0].checklist.length, 5);
const vid = s.videos[0].id;
const betoVid = s.videos.find((v) => v.editor_id === beto.id).id;

// Editor Ana
const E = ok(await rt.call({ action: "login", email: "ana@frame.ag", password: "anaana123" }), "login ana").token;
let es = ok(await rt.call({ action: "sync", token: E }), "sync ana");
assert.strictEqual(es.videos.length, 3, "ana ve solo sus 3 videos");
assert.strictEqual(es.clients.length, 1, "ana ve solo su cliente");
assert.strictEqual(es.clients[0].notes, "", "editor no ve notas internas");
assert.ok(es.notifications.some((n) => n.type === "video_asignado"), "ana notificada");
err(await rt.call({ action: "transition", token: E, id: betoVid, to: "en_edicion" }), "no tenés acceso", "ana toca video ajeno");
err(await rt.call({ action: "updateVideo", token: E, id: vid, title: "hack", priority: "baja" }), "administrador", "ana edita datos");
err(await rt.call({ action: "createVideos", token: E, project_id: projectId }), "administrador", "ana crea video");
ok(await rt.call({ action: "transition", token: E, id: vid, to: "en_edicion" }), "empezar");
err(await rt.call({ action: "transition", token: E, id: vid, to: "falta_revisar" }), "link de Google Drive", "entregar sin drive");
err(await rt.call({ action: "updateWork", token: E, id: vid, drive_url: "https://dropbox.com/x" }), "drive.google.com", "drive inválido");
es = ok(await rt.call({ action: "updateWork", token: E, id: vid, drive_url: "https://drive.google.com/drive/folders/abc", edited_url: "", editor_notes: "Listo" }), "guardar drive");
err(await rt.call({ action: "transition", token: E, id: vid, to: "falta_revisar" }), "backup", "entregar sin backup");
const backupItem = es.videos.find((v) => v.id === vid).checklist.find((i) => i.kind === "backup");
ok(await rt.call({ action: "toggleChecklist", token: E, id: vid, item_id: backupItem.id, done: true }), "backup ok");
ok(await rt.call({ action: "transition", token: E, id: vid, to: "falta_revisar" }), "entregar");
err(await rt.call({ action: "transition", token: E, id: vid, to: "falta_aprobar" }), "administrador", "ana aprueba");
err(await rt.call({ action: "updateWork", token: E, id: vid, drive_url: "https://drive.google.com/x" }), "ya fue entregado", "editar entregado");
ok(await rt.call({ action: "addComment", token: E, id: vid, body: "Le agregué música" }), "comentar");
err(await rt.call({ action: "addComment", token: E, id: betoVid, body: "x" }), "no tenés acceso", "comentar ajeno");

// Admin revisa: pide cambios en revisión
s = ok(await rt.call({ action: "sync", token: A }), "sync admin");
assert.ok(s.notifications.some((n) => n.type === "entregado_revision"), "admin notificado de entrega");
assert.ok(s.notifications.some((n) => n.type === "nuevo_comentario"), "admin notificado de comentario");
assert.ok(s.notifications.some((n) => n.type === "video_atrasado"), "atrasado detectado");
err(await rt.call({ action: "transition", token: A, id: vid, to: "en_edicion" }), "qué cambios", "cambios sin comentario");
s = ok(await rt.call({ action: "transition", token: A, id: vid, to: "en_edicion", comment: "Cambiá la música" }), "pedir cambios");
let v = s.videos.find((x) => x.id === vid);
assert.strictEqual(v.revision_count, 1);
assert.strictEqual(v.checklist.find((i) => i.kind === "backup").done, false, "backup reiniciado");

// Ana reentrega
es = ok(await rt.call({ action: "sync", token: E }), "sync ana 2");
assert.ok(es.notifications.some((n) => n.type === "cambios_solicitados"));
ok(await rt.call({ action: "toggleChecklist", token: E, id: vid, item_id: backupItem.id, done: true }), "backup 2");
ok(await rt.call({ action: "transition", token: E, id: vid, to: "falta_revisar" }), "reentregar");

// Admin: en orden → aprueba → entrega
ok(await rt.call({ action: "transition", token: A, id: vid, to: "falta_aprobar" }), "en orden");
ok(await rt.call({ action: "transition", token: A, id: vid, to: "aprobado" }), "aprobar");
s = ok(await rt.call({ action: "transition", token: A, id: vid, to: "entregado" }), "entregado");
const reviews = s.reviews.filter((r) => r.video_id === vid).sort((a, b) => a.round - b.round);
assert.deepStrictEqual(reviews.map((r) => [r.round, r.decision, r.decision_stage, !!r.checked_at]), [
  [1, "cambios_solicitados", "revision", false],
  [2, "aprobado", "aprobacion", true],
]);
const acts = s.activity.filter((a) => a.video_id === vid).map((a) => a.action + (a.to_status ? ":" + a.to_status : ""));
assert.ok(acts.includes("status_changed:entregado") && acts.includes("comment") && acts.includes("checklist"));

// Rechazo
const vid2 = s.videos.filter((x) => x.project_id === projectId)[1].id;
ok(await rt.call({ action: "transition", token: E, id: vid2, to: "en_edicion" }), "v2 empieza");
err(await rt.call({ action: "transition", token: A, id: vid2, to: "aprobado" }), "No se puede pasar", "salto inválido");
// Reasignar y cambiar fecha notifica
s = ok(await rt.call({ action: "updateVideo", token: A, id: vid2, title: "Reel lanzamiento", priority: "urgente", editor_id: ana.id, due_date: "2030-02-01", platforms: [], project_id: projectId, source_url: "" }), "editar video");
es = ok(await rt.call({ action: "sync", token: E }), "sync ana 3");
assert.ok(es.notifications.some((n) => n.type === "fecha_cambiada"));

// Usuarios
err(await rt.call({ action: "updateUser", token: A, id: s.me.id, name: "Leo", role: "editor", active: true }), "a vos mismo", "auto-degradarse");
ok(await rt.call({ action: "updateUser", token: A, id: beto.id, name: "Beto", role: "editor", active: false }), "desactivar beto");
err(await rt.call({ action: "login", email: "beto@frame.ag", password: "betobeto1" }), "desactivado", "login desactivado");
err(await rt.call({ action: "changePassword", token: E, current: "mal", password: "nuevaclave1" }), "actual", "cambiar pass mal");
ok(await rt.call({ action: "changePassword", token: E, current: "anaana123", password: "nuevaclave1" }), "cambiar pass");
ok(await rt.call({ action: "login", email: "ana@frame.ag", password: "nuevaclave1" }), "login nueva pass");
ok(await rt.call({ action: "markRead", token: E, all: true }), "marcar leídas");
es = ok(await rt.call({ action: "sync", token: E }), "sync final");
assert.ok(es.notifications.every((n) => n.read_at));
err(await rt.call({ action: "deleteProject", token: A, id: projectId }), "tiene videos", "borrar proyecto con videos");
ok(await rt.call({ action: "deleteVideo", token: A, id: vid2 }), "borrar video");

// --- Acciones en lote ---
s = ok(await rt.call({ action: "createVideos", token: A, project_id: project2, count: 12, editor_id: ana.id }), "crear 12 para lote");
const bulk = s.videos.filter((x) => x.project_id === project2 && x.editor_id === ana.id).map((x) => x.id);
assert.strictEqual(bulk.length, 12);
const Etmp = ok(await rt.call({ action: "login", email: "ana@frame.ag", password: "nuevaclave1" }), "login").token;
err(await rt.call({ action: "bulkVideos", token: Etmp, ids: bulk, op: "delete" }), "administrador", "editor no puede usar lote");
s = ok(await rt.call({ action: "bulkVideos", token: A, ids: bulk.slice(0, 4), op: "priority", value: "urgente" }), "lote prioridad");
assert.ok(bulk.slice(0, 4).every((id) => s.videos.find((x) => x.id === id).priority === "urgente"));
s = ok(await rt.call({ action: "bulkVideos", token: A, ids: bulk.slice(0, 4), op: "due", value: "2031-05-05" }), "lote fecha");
assert.ok(bulk.slice(0, 4).every((id) => s.videos.find((x) => x.id === id).due_date === "2031-05-05"));
s = ok(await rt.call({ action: "bulkVideos", token: A, ids: bulk.slice(0, 4), op: "status", value: "aprobado" }), "lote estado forzado");
assert.ok(bulk.slice(0, 4).every((id) => { const x = s.videos.find((y) => y.id === id); return x.status === "aprobado" && x.approved_at; }));
s = ok(await rt.call({ action: "bulkVideos", token: A, ids: bulk.slice(0, 2), op: "editor", value: "" }), "lote quitar editor");
assert.ok(bulk.slice(0, 2).every((id) => !s.videos.find((x) => x.id === id).editor_id));
err(await rt.call({ action: "bulkVideos", token: A, ids: bulk, op: "status", value: "inventado" }), "estado", "estado inválido");
const before = s.videos.length;
const keepId = s.videos.find((x) => !bulk.includes(x.id)).id;
s = ok(await rt.call({ action: "bulkVideos", token: A, ids: bulk, op: "delete" }), "lote borrar 12");
assert.strictEqual(s.videos.length, before - 12);
assert.ok(s.videos.some((x) => x.id === keepId), "los demás videos siguen");
assert.ok(!s.activity.some((a) => bulk.includes(a.video_id)), "se borra su historial");
assert.ok(s.activity.length > 0, "el resto del historial queda");
pass += 8;

// --- Muchos videos de una vez ---
const rowsBefore = await rt.count("Videos");
s = ok(await rt.call({ action: "createVideos", token: A, project_id: project2, count: 150, title: "Reel", editor_id: ana.id, due_date: "2031-01-01", interval_days: 1 }), "crear 150");
const big = s.videos.filter((x) => x.title.startsWith("Reel "));
assert.strictEqual(big.length, 150);
assert.ok(big.some((x) => x.title === "Reel 001") && big.some((x) => x.title === "Reel 150"), "numeración con 3 dígitos");
assert.strictEqual(await rt.count("Videos"), rowsBefore + 150, "las 150 filas quedan en la planilla");
err(await rt.call({ action: "createVideos", token: A, project_id: project2, count: 301 }), "entre 1 y 300", "tope de 300");
s = ok(await rt.call({ action: "bulkVideos", token: A, ids: big.map((x) => x.id), op: "delete" }), "borrar los 150");
assert.ok(!s.videos.some((x) => x.title.startsWith("Reel ")));
pass += 5;

// --- Consulta liviana de cambios ---
let full = ok(await rt.call({ action: "sync", token: A }), "sync con versión");
assert.ok(full.version, "sync trae versión");
let pl = ok(await rt.call({ action: "poll", token: A, version: full.version }), "poll sin cambios");
assert.strictEqual(pl.unchanged, true);
assert.ok(!pl.videos, "sin cambios no manda datos");
const m = ok(await rt.call({ action: "createVideos", token: A, project_id: project2, count: 1 }), "cambio");
assert.ok(m.version && m.version !== full.version, "la mutación sube la versión");
pl = ok(await rt.call({ action: "poll", token: A, version: full.version }), "poll con cambios");
assert.ok(pl.videos && pl.version === m.version, "con cambios manda todo");
err(await rt.call({ action: "poll", token: "inventado", version: full.version }), "SESION_VENCIDA", "poll exige sesión");
pass += 5;

// --- Seguridad: lo que un editor NO debe recibir ---
ok(await rt.call({ action: "updateProfile", token: A, name: "Leo", whatsapp: "+5493541000000", telegram: "999" }), "admin carga su WhatsApp");
const leak = ok(await rt.call({ action: "sync", token: ok(await rt.call({ action: "login", email: "ana@frame.ag", password: "nuevaclave1" }), "login").token }), "sync editora");
const raw = JSON.stringify(leak);
assert.ok(!raw.includes("leo@frame.ag"), "el editor no recibe el email del admin");
assert.ok(!raw.includes("+5493541000000"), "el editor no recibe el WhatsApp del admin");
assert.ok(!raw.includes("beto@frame.ag"), "el editor no recibe emails de otros editores");
assert.ok(!/"(hash|salt)"/.test(raw), "nunca viajan hashes ni sal");
assert.ok(!raw.includes("secreto"), "el editor no recibe notas internas del cliente");
assert.ok(leak.projects.every((p) => p.contracted === 0), "el editor no ve videos contratados");
assert.ok(leak.users.find((u) => u.id === leak.me.id).email === "ana@frame.ag", "cada uno sí ve su propio email");
pass += 7;
// Fuerza bruta: 5 intentos fallidos bloquean 15 minutos
for (let i = 0; i < 5; i++) await rt.call({ action: "login", email: "leo@frame.ag", password: "mal" + i });
err(await rt.call({ action: "login", email: "leo@frame.ag", password: "secreta123" }), "Demasiados intentos", "bloqueo tras 5 fallos");
// Errores internos no exponen detalles
const internal = await rt.call({ action: "transition", token: A, id: { toString() { throw new Error("detalle interno /secreto"); } } });
assert.ok(!internal.ok && !JSON.stringify(internal).includes("detalle interno"), "los errores internos no muestran detalles");
pass++;

console.log(`OK: ${pass} verificaciones pasaron`);
console.log(`[${BACKEND}] Filas en Videos:`, await rt.count("Videos"), "| Actividad:", await rt.count("Activity"));
if (rt.close) await rt.close();
})().catch((e) => { console.error(e); process.exit(1); });
