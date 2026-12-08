// Páginas de la app.
import { S } from "./store.js";
import {
  BOARD_STATUSES, DONE, IN_REVIEW, MOVE_LABEL, OPEN_FOR_EDITOR, PLATFORM, PRIORITIES, PRIORITY, PRIORITY_ORDER,
  PROJECT_STATUSES, SOCIALS, STATUS, STATUSES, adminKpis, dueLabel, editorStats, esc, fmtDateTime, fmtDay, fmtHours,
  icon, isOverdue, monthlyByEditor, safeUrl, targetsFor, timeAgo, todayISO, weeklyProduction,
} from "./lib.js";
import {
  SERIES_COLORS, avatar, badge, btn, card, cardHead, empty, hbars, kpi, options, pageHeader, progress, statusBadge,
  userName, vbars, videoHref,
} from "./ui.js";
import { describeActivity } from "./video.js";

const isAdmin = () => S.data.me.role === "admin";
const firstName = () => (S.data.me.name || "").split(" ")[0];
const clientName = (id) => S.idx.clients[id]?.name || "";
const projectName = (id) => S.idx.projects[id]?.name || "";

// ---------------------------------------------------------------------------
// Dashboard del admin
// ---------------------------------------------------------------------------
export function dashboardPage() {
  const videos = S.data.videos;
  const k = adminKpis(videos);
  const editors = S.data.users.filter((u) => u.active && (u.role === "editor" || videos.some((v) => v.editor_id === u.id)));
  const overdue = videos.filter(isOverdue).sort((a, b) => a.due_date.localeCompare(b.due_date));
  const month = todayISO().slice(0, 7);
  const editedMonth = editors
    .map((e) => ({ label: e.name, value: videos.filter((v) => v.editor_id === e.id && (v.first_submitted_at || "").slice(0, 7) === month).length }))
    .sort((a, b) => b.value - a.value);
  const monthly = monthlyByEditor(videos, editors);
  const feed = [...S.data.activity].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 12);

  return `
    ${pageHeader(`Hola, ${firstName()}`, "Así viene la producción de la agencia.", btn("Nuevo video", 'data-act="dialog" data-kind="new-video"', "primary", "plus"))}
    <div class="kpis kpis-8">
      ${kpi("Pendientes", k.pendientes, { color: STATUS.pendiente_edicion.color, href: "#/tablero?estado=pendiente_edicion" })}
      ${kpi("En edición", k.enEdicion, { color: STATUS.en_edicion.color, href: "#/tablero?estado=en_edicion" })}
      ${kpi("Por revisar", k.porRevisar, { color: STATUS.falta_revisar.color, href: "#/revisiones" })}
      ${kpi("Por aprobar", k.porAprobar, { color: STATUS.falta_aprobar.color, href: "#/revisiones" })}
      ${kpi("Aprobados", k.aprobados, { color: STATUS.aprobado.color, href: "#/tablero?estado=aprobado" })}
      ${kpi("Entregados", k.entregados, { color: STATUS.entregado.color, href: "#/tablero?estado=entregado" })}
      ${kpi("Atrasados", k.atrasados, { color: "var(--danger)", href: "#/tablero?estado=atrasados", danger: true })}
      ${kpi("Terminados (semana)", k.terminadosSemana, { hint: "Aprobados desde el lunes", color: "var(--c2)" })}
    </div>
    <div class="grid-3">
      ${card(cardHead("Producción semanal", "Últimas 12 semanas") + `<div class="pad-b">${vbars(weeklyProduction(videos).map((r) => ({ label: r.label, values: [r.a, r.b] })), [{ name: "Entregados por editores", color: "var(--c1)" }, { name: "Aprobados", color: "var(--c2)" }])}</div>`, "span-2")}
      ${card(cardHead("Distribución por estado", "Videos en el tablero") + `<div class="pad-b">${hbars(BOARD_STATUSES.map((s) => ({ label: STATUS[s].short, value: videos.filter((v) => v.status === s).length, s })), { colorOf: (r) => STATUS[r.s].color })}</div>`)}
      ${card(cardHead("Videos editados por editor", "Este mes (primera entrega)") + `<div class="pad-b">${editors.length ? hbars(editedMonth) : empty("Todavía no hay editores")}</div>`)}
      ${card(cardHead("Rendimiento mensual por editor", "Videos entregados por mes, últimos 6 meses") + `<div class="pad-b">${editors.length ? vbars(monthly.map((m) => ({ label: m.label, values: editors.map((e) => m.values[e.id]) })), editors.map((e, i) => ({ name: e.name, color: SERIES_COLORS[i % SERIES_COLORS.length] }))) : empty("Todavía no hay editores")}</div>`, "span-2")}
    </div>
    <div class="grid-3">
      ${card(cardHead("Actividad reciente", "Lo último que pasó en la agencia") + activityList(feed), "span-2")}
      ${card(cardHead("Atrasados", "Vencidos y sin entregar", overdue.length ? `<a class="small link-text" href="#/tablero?estado=atrasados">Ver en tablero</a>` : "") + (overdue.length ? `<ul class="list">${overdue.slice(0, 10).map((v) => `<li><a href="${videoHref(v.id)}" class="list-row"><div class="grow min0"><p class="truncate"><b>${esc(v.title)}</b></p><p class="tiny muted">${esc(userName(v.editor_id))} · ${esc(clientName(v.client_id))}</p></div><div class="col end">${statusBadge(v.status)}<span class="tiny danger-text">${esc(dueLabel(v.due_date))}</span></div></a></li>`).join("")}</ul>` : empty("Nada atrasado", "Todos los videos están dentro de fecha.")))}
    </div>`;
}

function activityList(items) {
  if (!items.length) return empty("Todavía no hay actividad");
  return `<ul class="list">${items.map((a) => {
    const v = S.idx.videos[a.video_id];
    const name = a.actor_id ? userName(a.actor_id) : "Sistema";
    return `<li class="list-row">${avatar(name, 26)}<div class="grow min0"><p class="small"><b>${esc(name)}</b> <span class="muted">${esc(describeActivity(a))}</span></p>${v ? `<a class="tiny link-text truncate block" href="${videoHref(v.id)}">${esc(v.title)} · ${esc(clientName(v.client_id))}</a>` : ""}</div><span class="tiny muted nowrap">${timeAgo(a.created_at)}</span></li>`;
  }).join("")}</ul>`;
}

// ---------------------------------------------------------------------------
// Tablero
// ---------------------------------------------------------------------------
export function filteredVideos(q) {
  const today = todayISO();
  let list = S.data.videos;
  if (q.cliente) list = list.filter((v) => v.client_id === q.cliente);
  if (q.editor) list = list.filter((v) => (q.editor === "sin" ? !v.editor_id : v.editor_id === q.editor));
  if (q.prioridad) list = list.filter((v) => v.priority === q.prioridad);
  if (q.desde) list = list.filter((v) => v.due_date && v.due_date >= q.desde);
  if (q.hasta) list = list.filter((v) => v.due_date && v.due_date <= q.hasta);
  if (q.q) {
    const t = q.q.toLowerCase();
    list = list.filter((v) => v.title.toLowerCase().includes(t) || clientName(v.client_id).toLowerCase().includes(t));
  }
  if (q.estado === "atrasados") list = list.filter((v) => v.due_date && v.due_date < today && OPEN_FOR_EDITOR.includes(v.status));
  else if (q.estado) list = list.filter((v) => v.status === q.estado);
  return list;
}

export function boardPage() {
  const q = S.route.query;
  const list = filteredVideos(q);
  let statuses = BOARD_STATUSES;
  if (q.estado === "rechazado") statuses = ["rechazado"];
  else if (q.estado && q.estado !== "atrasados") statuses = [q.estado];
  const activeFilters = ["cliente", "editor", "prioridad", "estado", "desde", "hasta", "q"].some((k) => q[k]);
  const clients = S.data.clients.filter((c) => !c.archived_at).sort((a, b) => a.name.localeCompare(b.name));
  const editors = S.data.users.filter((u) => u.active);

  const filters = `<div class="filters">
    <div class="search">${icon("search", 14)}<input data-filter="q" value="${esc(q.q || "")}" placeholder="Buscar video o cliente..."></div>
    <select data-filter="cliente">${options(clients.map((c) => ({ value: c.id, label: c.name })), q.cliente, "Todos los clientes")}</select>
    ${isAdmin() ? `<select data-filter="editor">${options([{ value: "sin", label: "Sin asignar" }, ...editors.map((u) => ({ value: u.id, label: u.name }))], q.editor, "Todos los editores")}</select>` : ""}
    <select data-filter="estado">${options([{ value: "atrasados", label: "Solo atrasados" }, ...STATUSES], q.estado, "Todos los estados")}</select>
    <select data-filter="prioridad">${options(PRIORITIES, q.prioridad, "Toda prioridad")}</select>
    <span class="row gap-1 small muted">Entrega <input type="date" data-filter="desde" value="${esc(q.desde || "")}"> a <input type="date" data-filter="hasta" value="${esc(q.hasta || "")}"></span>
    ${activeFilters ? `<button class="linkish" data-act="clear-filters">${icon("x", 13)} Limpiar filtros</button>` : ""}
  </div>`;

  const columns = statuses.map((s) => {
    const cards = list.filter((v) => v.status === s).sort((a, b) => a.position - b.position);
    return `<section class="kcol" data-status="${s}">
      <header class="col-head"><i style="background:${STATUS[s].color}"></i><h2>${STATUS[s].label}</h2><span class="count">${cards.length}</span></header>
      <div class="col-body">${cards.map(videoCard).join("") || '<p class="col-empty">Sin videos</p>'}</div>
    </section>`;
  }).join("");

  return `
    ${pageHeader(isAdmin() ? "Tablero de producción" : "Mis videos", isAdmin() ? "Arrastrá las tarjetas para cambiar de estado. Tocá una para ver toda la información." : "Tus videos asignados. Tocá uno para trabajar en él y entregarlo.", isAdmin() ? btn("Nuevo video", 'data-act="dialog" data-kind="new-video"', "primary", "plus") : "")}
    ${filters}
    <div class="board">${columns}</div>`;
}

export function videoCard(v) {
  const me = S.data.me;
  const overdue = isOverdue(v);
  const p = PRIORITY[v.priority] || PRIORITY.media;
  const targets = me.role === "admin" || v.editor_id === me.id ? targetsFor(me.role, v.status) : [];
  const plats = v.platforms || [];
  return `<article class="vcard ${overdue ? "overdue" : ""}" draggable="true" data-id="${v.id}" tabindex="0" data-open="${v.id}">
    <div class="row between">
      <p class="vcard-client truncate">${esc(clientName(v.client_id))}</p>
      ${targets.length ? `<details class="menu" data-stop><summary title="Mover a" aria-label="Mover a">${icon("more", 16)}</summary><div class="menu-list"><p class="menu-label">Mover a</p>${targets.map((t) => `<button data-act="card-move" data-id="${v.id}" data-to="${t}"><i style="background:${STATUS[t].color}"></i>${esc(MOVE_LABEL[`${v.status}>${t}`] || STATUS[t].label)}</button>`).join("")}</div></details>` : ""}
    </div>
    <p class="vcard-title">${esc(v.title)}</p>
    <p class="vcard-project truncate">${esc(projectName(v.project_id))}</p>
    <div class="vcard-tags">
      <span class="prio" style="--c:${p.color}">${p.label}</span>
      ${plats.slice(0, 2).map((x) => `<span class="tag">${esc(PLATFORM[x]?.short || x)}</span>`).join("")}${plats.length > 2 ? `<span class="tiny muted">+${plats.length - 2}</span>` : ""}
      ${v.revision_count ? `<span class="tag warn" title="Rondas de cambios">${icon("rotate", 10)} ${v.revision_count}</span>` : ""}
    </div>
    <div class="row between vcard-foot">
      <span class="${overdue ? "danger-text" : "muted"} tiny row gap-05">${icon(overdue ? "alert" : "calendar", 12)}${esc(dueLabel(v.due_date))}</span>
      <span class="row gap-05"><span class="tiny subtle">${esc(timeAgo(v.updated_at).replace("hace ", ""))}</span>${v.editor_id ? avatar(userName(v.editor_id), 20) : '<span class="avatar-empty" title="Sin asignar"></span>'}</span>
    </div>
  </article>`;
}

// ---------------------------------------------------------------------------
// Revisiones
// ---------------------------------------------------------------------------
export function reviewsPage() {
  const queues = [
    ["falta_revisar", "Chequeá que link, backup y formato estén en orden."],
    ["falta_aprobar", "Aprobación final: aprobar, pedir cambios o rechazar."],
  ];
  return `${pageHeader("Revisiones", "Los videos que necesitan tu atención, el más viejo primero.")}
  <div class="grid-2">${queues.map(([s, d]) => {
    const list = S.data.videos.filter((v) => v.status === s).sort((a, b) => (a.submitted_at || "").localeCompare(b.submitted_at || ""));
    return card(cardHead(`<span class="row gap-1"><i class="dot" style="background:${STATUS[s].color}"></i>${STATUS[s].label}<span class="count">${list.length}</span></span>`, d) +
      (list.length ? `<ul class="list">${list.map((v) => `<li class="list-row">${avatar(userName(v.editor_id), 28)}
        <a class="grow min0" href="${videoHref(v.id)}"><p class="truncate"><b>${esc(v.title)}</b></p><p class="tiny muted truncate">${esc(clientName(v.client_id))} · ${esc(userName(v.editor_id))} · entregó ${timeAgo(v.submitted_at)}${v.revision_count ? ` · ronda ${v.revision_count + 1}` : ""}</p></a>
        ${safeUrl(v.drive_url) ? `<a class="btn btn-ghost btn-icon" href="${esc(safeUrl(v.drive_url))}" target="_blank" rel="noopener" title="Abrir en Drive">${icon("folder", 15)}</a>` : ""}
        <a class="btn btn-outline btn-sm" href="${videoHref(v.id)}">Revisar</a></li>`).join("")}</ul>` : empty("Al día", "No hay videos en esta cola.")));
  }).join("")}</div>`;
}

// ---------------------------------------------------------------------------
// Clientes
// ---------------------------------------------------------------------------
export function clientSummary(c) {
  const videos = S.data.videos.filter((v) => v.client_id === c.id);
  const projects = S.data.projects.filter((p) => p.client_id === c.id);
  const editorIds = [...new Set([...(c.editor_ids || []), ...videos.map((v) => v.editor_id).filter(Boolean)])];
  return {
    contratados: projects.filter((p) => p.status !== "cerrado").reduce((a, p) => a + (p.contracted || 0), 0),
    producidos: videos.filter((v) => DONE.includes(v.status)).length,
    pendientes: videos.filter((v) => !DONE.includes(v.status) && v.status !== "rechazado").length,
    activos: projects.filter((p) => p.status === "activo").length,
    editorIds,
  };
}

export function clientsPage() {
  const archived = S.route.query.archivados === "1";
  const list = S.data.clients.filter((c) => Boolean(c.archived_at) === archived).sort((a, b) => a.name.localeCompare(b.name));
  const actions = isAdmin() ? `<a class="small muted" href="#/clientes${archived ? "" : "?archivados=1"}">${archived ? "Ver activos" : "Ver archivados"}</a>${btn("Nuevo cliente", 'data-act="dialog" data-kind="client"', "primary", "plus")}` : "";
  if (!list.length) {
    return pageHeader("Clientes", "", actions) + card(empty(archived ? "No hay clientes archivados" : "Todavía no hay clientes", isAdmin() && !archived ? "Creá el primero para empezar a cargar proyectos y videos." : ""));
  }
  return `${pageHeader("Clientes", isAdmin() ? "Cada cliente con sus proyectos, editores y avance." : "Los clientes con los que trabajás.", actions)}
  <div class="grid-cards">${list.map((c) => {
    const s = clientSummary(c);
    return `<a class="card client-card" href="#/clientes/${c.id}">
      <div class="row between"><div class="min0"><p class="truncate"><b>${esc(c.name)}</b></p><p class="tiny muted truncate">${esc(c.brand || "—")}</p></div>
      <div class="avatars">${s.editorIds.slice(0, 4).map((id) => avatar(userName(id), 24, "ring")).join("")}</div></div>
      <div class="stats3">${isAdmin() ? `<div><b>${s.contratados}</b><span>Contratados</span></div>` : ""}<div><b>${s.producidos}</b><span>Producidos</span></div><div><b>${s.pendientes}</b><span>Pendientes</span></div></div>
      ${progress(s.producidos, Math.max(s.contratados, s.producidos + s.pendientes))}
      <p class="tiny muted mt-1">${s.activos} ${s.activos === 1 ? "proyecto activo" : "proyectos activos"}</p>
    </a>`;
  }).join("")}</div>`;
}

export function clientPage(id) {
  const c = S.idx.clients[id];
  if (!c) return pageHeader("Cliente no encontrado") + `<a href="#/clientes" class="link-text">Volver a clientes</a>`;
  const s = clientSummary(c);
  const projects = S.data.projects.filter((p) => p.client_id === c.id).sort((a, b) => b.created_at.localeCompare(a.created_at));
  const socials = SOCIALS.filter((x) => c.socials && c.socials[x.key]).map((x) => {
    const val = c.socials[x.key];
    const href = /^https?:\/\//i.test(val) ? val : x.base + String(val).replace(/^@/, "");
    return `<a class="pill" href="${esc(safeUrl(href))}" target="_blank" rel="noopener">${esc(x.label)} ${icon("external", 11)}</a>`;
  }).join("");

  return `
    <a href="#/clientes" class="back">${icon("arrowLeft", 14)} Clientes</a>
    <div class="row between wrap gap-2 mt-1">
      <div><h1 class="h1">${esc(c.name)} ${c.archived_at ? badge("Archivado") : ""}</h1>${c.brand ? `<p class="muted">${esc(c.brand)}</p>` : ""}
        <div class="row wrap gap-1 mt-1">${socials}${safeUrl(c.drive_root_url) ? `<a class="pill primary" href="${esc(safeUrl(c.drive_root_url))}" target="_blank" rel="noopener">${icon("folder", 12)} Carpeta de Drive</a>` : ""}</div>
      </div>
      ${isAdmin() ? `<div class="row wrap gap-1">
        ${btn(c.archived_at ? "Restaurar" : "Archivar", `data-act="archive-client" data-id="${c.id}" data-archived="${c.archived_at ? "0" : "1"}"`, "ghost", "archive")}
        ${btn("Editores", `data-act="dialog" data-kind="client-editors" data-id="${c.id}"`, "secondary", "users")}
        ${btn("Editar", `data-act="dialog" data-kind="client" data-id="${c.id}"`, "secondary", "pencil")}
      </div>` : ""}
    </div>
    <div class="kpis kpis-5">
      ${isAdmin() ? kpi("Videos contratados", s.contratados) : ""}${kpi("Producidos", s.producidos)}${kpi("Pendientes", s.pendientes)}${kpi("Proyectos activos", s.activos)}
      <div class="kpi"><div class="kpi-label">Editores</div><div class="row wrap gap-05 mt-1">${s.editorIds.map((eid) => avatar(userName(eid), 26)).join("") || '<span class="muted">—</span>'}</div></div>
    </div>
    ${isAdmin() && c.notes ? card(`<div class="pad"><p class="tiny muted">Notas internas</p><p class="pre small">${esc(c.notes)}</p></div>`) : ""}
    <div class="row between mt-2"><h2 class="h2">Proyectos</h2>${isAdmin() ? btn("Nuevo proyecto", `data-act="dialog" data-kind="project" data-client="${c.id}"`, "secondary", "plus") : ""}</div>
    ${projects.length ? projects.map((p) => projectCard(p)).join("") : card(empty("Sin proyectos", "Un proyecto agrupa los videos de una campaña o de un paquete mensual."))}`;
}

function projectCard(p) {
  const vids = S.data.videos.filter((v) => v.project_id === p.id).sort((a, b) => (a.number || 0) - (b.number || 0));
  const produced = vids.filter((v) => DONE.includes(v.status)).length;
  const total = vids.filter((v) => v.status !== "rechazado").length;
  const open = S.ui.openProjects.has(p.id);
  return card(`
    <div class="project-head toggle ${open ? "open" : ""}" data-act="toggle-project" data-id="${p.id}" role="button" tabindex="0" aria-expanded="${open}">
      <span class="chev">${icon("chevronRight", 16)}</span>
      <div class="min0 grow"><p><b>${esc(p.name)}</b> ${badge(PROJECT_STATUSES.find((x) => x.value === p.status)?.label || p.status)}</p>
        <p class="tiny muted">${p.period_start || p.period_end ? `${fmtDay(p.period_start)} → ${fmtDay(p.period_end)} · ` : ""}${produced} de ${isAdmin() ? p.contracted || total : total} producidos · ${vids.length} ${vids.length === 1 ? "video" : "videos"}${!open && vids.some((v) => S.ui.sel.has(v.id)) ? ` · ${vids.filter((v) => S.ui.sel.has(v.id)).length} seleccionados` : ""}</p>
        <div class="w-60 mt-1">${progress(produced, Math.max(p.contracted || 0, total))}</div>
      </div>
      ${isAdmin() ? `<div class="row gap-1">${btn("Videos", `data-act="dialog" data-kind="new-video" data-project="${p.id}"`, "secondary", "plus")}<button class="btn btn-ghost btn-icon" data-act="dialog" data-kind="project" data-id="${p.id}" title="Editar proyecto">${icon("pencil", 14)}</button></div>` : ""}
    </div>
    ${!open ? "" : vids.length ? `${isAdmin() ? selectAllRow(vids) : ""}<ul class="list">${vids.map((v) => `<li class="${isAdmin() ? "sel-li" : ""} ${S.ui.sel.has(v.id) ? "is-sel" : ""}">${isAdmin() ? `<label class="sel-box" title="Seleccionar"><input type="checkbox" data-act="sel" data-id="${v.id}" ${S.ui.sel.has(v.id) ? "checked" : ""}></label>` : ""}<a class="list-row" href="${videoHref(v.id)}"><span class="grow truncate small">${esc(v.title)}</span><span class="hide-sm row gap-05 tiny muted">${v.editor_id ? avatar(userName(v.editor_id), 18) : ""}${esc(userName(v.editor_id))}</span><span class="hide-md tiny ${isOverdue(v) ? "danger-text" : "muted"} w-28 right">${esc(dueLabel(v.due_date))}</span>${statusBadge(v.status)}</a></li>`).join("")}</ul>` : '<p class="pad small muted">Sin videos todavía.</p>'}`);
}

function selectAllRow(vids) {
  const n = vids.filter((v) => S.ui.sel.has(v.id)).length;
  const all = n === vids.length;
  return `<div class="sel-all"><label class="sel-box"><input type="checkbox" data-act="sel-all" data-ids="${vids.map((v) => v.id).join(",")}" ${all ? "checked" : ""} ${n && !all ? 'data-partial="1"' : ""}></label><span class="tiny muted">${n ? `${n} de ${vids.length} seleccionados` : "Seleccionar todos"}</span></div>`;
}

/** Barra de acciones en lote (solo admin, cuando hay videos marcados). */
export function bulkBar() {
  const n = S.ui.sel.size;
  if (!n || !isAdmin()) return "";
  const editors = S.data.users.filter((u) => u.active && u.role === "editor").map((u) => ({ value: u.id, label: u.name }));
  return `<div class="bulk-bar" role="toolbar" aria-label="Acciones en lote">
    <b class="small">${n} ${n === 1 ? "video" : "videos"}</b>
    <select data-bulk="editor"><option value="__">Asignar editor…</option><option value="">Sin asignar</option>${options(editors)}</select>
    <select data-bulk="status"><option value="">Cambiar estado…</option>${options(STATUSES.map((x) => ({ value: x.value, label: x.label })))}</select>
    <select data-bulk="priority"><option value="">Prioridad…</option>${options(PRIORITIES.map((x) => ({ value: x.value, label: x.label })))}</select>
    <label class="bulk-date" title="Fecha límite">${icon("calendar", 14)}<input type="date" data-bulk="due"></label>
    <button type="button" class="btn btn-ghost danger-text" data-act="bulk-delete">${icon("trash", 14)} Eliminar</button>
    <button type="button" class="btn btn-ghost btn-icon" data-act="bulk-clear" title="Deseleccionar">${icon("x", 15)}</button>
  </div>`;
}

// ---------------------------------------------------------------------------
// Editores y "mi espacio"
// ---------------------------------------------------------------------------
export function editorsPage() {
  const users = [...S.data.users].sort((a, b) => Number(b.active) - Number(a.active) || (a.role === b.role ? a.name.localeCompare(b.name) : a.role === "admin" ? -1 : 1));
  const rows = users.map((u) => {
    const st = editorStats(S.data.videos.filter((v) => v.editor_id === u.id));
    return `<tr class="${u.active ? "" : "dim"}">
      <td><a href="#/editores/${u.id}" class="row gap-1">${avatar(u.name, 30)}<span class="min0"><b>${esc(u.name)}</b> ${u.role === "admin" ? badge("Admin") : ""} ${u.active ? "" : badge("Desactivado")} ${u.id === S.data.me.id ? badge("Vos") : ""}<br><span class="tiny muted">${esc(u.email)}</span></span></a></td>
      <td>${st.pendientes + st.enEdicion + st.conCambios}</td><td>${st.semana}</td><td>${st.mes}</td><td>${fmtHours(st.horas)}</td>
      <td>${st.pctATiempo === null ? "—" : st.pctATiempo + "%"}</td><td class="${st.atrasados ? "danger-text" : ""}">${st.atrasados}</td>
      <td>${st.revisiones === null ? "—" : st.revisiones.toFixed(1).replace(".", ",")}</td>
      <td class="right"><button class="btn btn-ghost btn-icon" data-act="dialog" data-kind="user" data-id="${u.id}" title="Editar usuario">${icon("pencil", 14)}</button></td>
    </tr>`;
  }).join("");
  return `${pageHeader("Editores y usuarios", "Rendimiento de cada uno y gestión de accesos.", btn("Nuevo usuario", 'data-act="dialog" data-kind="user"', "primary", "plus"))}
  ${card(`<div class="table-wrap"><table class="table"><thead><tr><th>Usuario</th><th>Abiertos</th><th>Esta semana</th><th>Este mes</th><th>Tiempo prom.</th><th>A tiempo</th><th>Atrasados</th><th>Rev./video</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>`)}`;
}

export function editorPage(id) {
  const u = S.idx.users[id];
  if (!u) return pageHeader("Usuario no encontrado");
  return `<a href="#/editores" class="back">${icon("arrowLeft", 14)} Editores</a>
    <div class="row gap-2 mt-1 mb-2">${avatar(u.name, 48)}<div class="grow"><h1 class="h1">${esc(u.name)} ${u.role === "admin" ? badge("Admin") : ""} ${u.active ? "" : badge("Desactivado")}</h1><p class="muted small">${esc(u.email)}</p></div>
    <button class="btn btn-secondary" data-act="dialog" data-kind="user" data-id="${u.id}">${icon("pencil", 14)} Editar</button></div>
    ${workspace(S.data.videos.filter((v) => v.editor_id === u.id), false)}`;
}

export function myPage() {
  return pageHeader(`Hola, ${firstName()}`, "Esto es lo que tenés para hoy.") + workspace(S.data.videos.filter((v) => v.editor_id === S.data.me.id), true);
}

function workspace(videos, self) {
  const st = editorStats(videos);
  const todo = videos.filter((v) => OPEN_FOR_EDITOR.includes(v.status)).sort((a, b) => {
    const ca = a.status === "en_edicion" && a.revision_count ? 0 : 1;
    const cb = b.status === "en_edicion" && b.revision_count ? 0 : 1;
    if (ca !== cb) return ca - cb;
    const d = (a.due_date || "9999").localeCompare(b.due_date || "9999");
    return d || PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority];
  });
  const review = videos.filter((v) => IN_REVIEW.includes(v.status));
  const row = (v) => {
    const changes = v.status === "en_edicion" && v.revision_count > 0;
    return `<li><a class="list-row" href="${videoHref(v.id)}"><div class="grow min0"><p class="truncate">${changes ? `<span class="warn-text">${icon("rotate", 13)}</span> ` : ""}<b>${esc(v.title)}</b></p><p class="tiny muted truncate">${esc(clientName(v.client_id))} · ${esc(projectName(v.project_id))}</p></div>
      <div class="col end">${changes ? '<span class="tiny warn-text"><b>Cambios pedidos</b></span>' : statusBadge(v.status)}<span class="tiny ${isOverdue(v) ? "danger-text" : "muted"}">${esc(dueLabel(v.due_date))}</span></div></a></li>`;
  };
  return `
    <div class="kpis kpis-6">
      ${kpi("Pendientes", st.pendientes, { color: STATUS.pendiente_edicion.color })}
      ${kpi("En edición", st.enEdicion, { color: STATUS.en_edicion.color })}
      ${kpi("Con cambios pedidos", st.conCambios, { color: "var(--warning)" })}
      ${kpi("En revisión", st.enRevision, { color: STATUS.falta_revisar.color })}
      ${kpi("Completados", st.completados, { color: STATUS.aprobado.color })}
      ${kpi("Atrasados", st.atrasados, { color: "var(--danger)", danger: true })}
    </div>
    <div class="grid-3">
      ${card(cardHead(self ? "Para hacer" : "Trabajo abierto", "Primero los cambios pedidos, después por fecha de entrega") + (todo.length ? `<ul class="list">${todo.map(row).join("")}</ul>` : empty(self ? "No tenés videos pendientes" : "Sin videos abiertos", "Cuando te asignen uno, aparece acá y te llega una notificación.")), "span-2")}
      ${card(cardHead("Productividad", self ? "Tus números" : "Números del editor") + `<dl class="metrics">
        ${[["Editados esta semana", st.semana], ["Editados este mes", st.mes], ["Tiempo promedio de edición", fmtHours(st.horas)], ["Entregados a tiempo", st.pctATiempo === null ? "—" : `${st.pctATiempo}% (${st.aTiempo})`], ["Entregados tarde", st.tarde], ["Revisiones por video", st.revisiones === null ? "—" : st.revisiones.toFixed(1).replace(".", ",")]].map(([l, v]) => `<div><dt>${l}</dt><dd>${v}</dd></div>`).join("")}
      </dl>`)}
    </div>
    ${card(cardHead("En revisión", "Entregados, esperando al admin") + (review.length ? `<ul class="list">${review.map(row).join("")}</ul>` : empty("Nada en revisión")))}`;
}

// ---------------------------------------------------------------------------
// Notificaciones y ajustes
// ---------------------------------------------------------------------------
export function notificationsPage() {
  const onlyUnread = S.route.query.ver === "sin-leer";
  const all = [...S.data.notifications].sort((a, b) => b.created_at.localeCompare(a.created_at));
  const unread = all.filter((n) => !n.read_at).length;
  const list = onlyUnread ? all.filter((n) => !n.read_at) : all;
  return `${pageHeader("Notificaciones", "Entregas, cambios pedidos, asignaciones y comentarios.")}
  ${card(`<div class="row between pad-x pad-y border-b">
      <div class="seg"><a class="${onlyUnread ? "" : "on"}" href="#/notificaciones">Todas</a><a class="${onlyUnread ? "on" : ""}" href="#/notificaciones?ver=sin-leer">Sin leer (${unread})</a></div>
      ${unread ? btn("Marcar todo como leído", 'data-act="read-all"', "ghost", "checks") : ""}
    </div>
    ${list.length ? `<ul class="list">${list.map(notifItem).join("")}</ul>` : empty("No hay notificaciones")}`)}`;
}

export function notifItem(n) {
  return `<li><button class="notif ${n.read_at ? "" : "unread"}" data-act="open-notif" data-id="${n.id}">
    <span class="notif-dot"></span><span class="grow min0"><span class="block small"><b>${esc(n.title)}</b></span>${n.body ? `<span class="block small muted">${esc(n.body)}</span>` : ""}<span class="block tiny subtle">${timeAgo(n.created_at)}</span></span>
  </button></li>`;
}

export function settingsPage() {
  const me = S.data.me;
  const templates = S.data.templates || [];
  return `<div class="narrow">${pageHeader("Ajustes")}
    ${card(cardHead("Tu perfil", "El WhatsApp y Telegram quedan listos para recibir avisos cuando se active esa integración.") + `<form class="pad grid2" data-form="profile">
      <label class="field"><span class="field-label">Nombre y apellido</span><input name="name" required value="${esc(me.name)}"></label>
      <label class="field"><span class="field-label">Email</span><input value="${esc(me.email)}" disabled></label>
      <label class="field"><span class="field-label">WhatsApp</span><input name="whatsapp" value="${esc(me.whatsapp)}" placeholder="+5493541123456" inputmode="tel"></label>
      <label class="field"><span class="field-label">Telegram (chat ID)</span><input name="telegram" value="${esc(me.telegram)}"></label>
      <div class="row end span2"><button class="btn btn-primary" type="submit">Guardar</button></div></form>`)}
    ${card(cardHead("Contraseña") + `<form class="pad grid2" data-form="password">
      <label class="field span2"><span class="field-label">Contraseña actual</span><input type="password" name="current" required autocomplete="current-password"></label>
      <label class="field"><span class="field-label">Nueva contraseña</span><input type="password" name="password" minlength="8" required autocomplete="new-password"></label>
      <label class="field"><span class="field-label">Repetila</span><input type="password" name="confirm" minlength="8" required autocomplete="new-password"></label>
      <div class="row end span2"><button class="btn btn-secondary" type="submit">Cambiar contraseña</button></div></form>`)}
    ${me.role === "admin" ? card(cardHead("Checklist de cada video", "Estos ítems se copian a cada video nuevo. Los de backup obligatorios bloquean la entrega hasta que el editor los confirme.") + `<form class="pad" data-form="templates">
      <ul class="tpl-list">${templates.map((t, i) => tplRow(t, i)).join("")}</ul>
      <div class="row gap-1 mt-1"><button class="btn btn-ghost" type="button" data-act="tpl-add">${icon("plus", 14)} Agregar ítem</button><span class="grow"></span><button class="btn btn-primary" type="submit">Guardar checklist</button></div>
    </form>`) : ""}
    <p class="tiny muted center mt-2">Frame Ops · los datos viven en tu Google Sheet</p>
  </div>`;
}

export function tplRow(t, i) {
  return `<li class="tpl-row" data-i="${i}">
    <input name="label" value="${esc(t.label)}" placeholder="Ítem" class="grow">
    <select name="kind">${options([{ value: "produccion", label: "Producción" }, { value: "backup", label: "Backup" }], t.kind)}</select>
    <label class="row gap-05 small muted"><input type="checkbox" name="required" ${t.required ? "checked" : ""}> Obligatorio</label>
    <button type="button" class="btn btn-ghost btn-icon" data-act="tpl-del" title="Quitar">${icon("trash", 13)}</button>
  </li>`;
}

export { fmtDateTime };
