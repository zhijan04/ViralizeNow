// Ficha del video: datos, entrega del editor, revisión del admin, pestañas.
import { S } from "./store.js";
import {
  PLATFORM, PLATFORMS, PRIORITIES, STATUS, dueLabel, drivePath, esc, fmtDateTime, fmtDay, icon,
  isOverdue, safeUrl, timeAgo,
} from "./lib.js";
import { avatar, badge, btn, field, options, priorityBadge, statusBadge, userName } from "./ui.js";

const DRIVE_RE = /^https:\/\/(drive|docs)\.google\.com\//i;

export function draft(key, fallback) {
  return key in S.drafts ? S.drafts[key] : fallback ?? "";
}

export function renderVideo(id) {
  const v = S.idx.videos[id];
  if (!v) {
    return `<div class="pad center muted">No encontramos este video o no tenés acceso.</div>`;
  }
  const me = S.data.me;
  const isAdmin = me.role === "admin";
  const client = S.idx.clients[v.client_id];
  const project = S.idx.projects[v.project_id];
  const reviews = S.data.reviews.filter((r) => r.video_id === v.id).sort((a, b) => b.round - a.round);
  const comments = S.data.comments.filter((c) => c.video_id === v.id).sort((a, b) => a.created_at.localeCompare(b.created_at));
  const activity = S.data.activity.filter((a) => a.video_id === v.id).sort((a, b) => b.created_at.localeCompare(a.created_at));
  const overdue = isOverdue(v);
  const lastChanges = reviews.find((r) => r.decision === "cambios_solicitados");
  const changesRequested = v.status === "en_edicion" && v.revision_count > 0;
  const tab = S.ui.videoTab || (["falta_revisar", "falta_aprobar"].includes(v.status) ? "revisiones" : "comentarios");

  const head = `
    <div class="v-badges">
      ${statusBadge(v.status)} ${priorityBadge(v.priority)}
      ${overdue ? badge(`${icon("alert", 12)} Atrasado`, "danger") : ""}
      ${v.revision_count ? badge(`${v.revision_count} ${v.revision_count === 1 ? "revisión" : "revisiones"}`) : ""}
    </div>
    <div class="v-title-row">
      <div>
        <h2 class="v-title">${esc(v.title)}</h2>
        <p class="muted small">${esc(client?.name || "")} · ${esc(project?.name || "")}</p>
      </div>
      ${isAdmin ? `<div class="row gap-1">
        <button class="btn btn-ghost btn-icon" data-act="v-edit" title="Editar datos">${icon("pencil", 15)}</button>
        <button class="btn btn-ghost btn-icon danger-text" data-act="v-delete" title="Borrar video">${icon("trash", 15)}</button>
      </div>` : ""}
    </div>
    ${changesRequested && lastChanges?.feedback ? `<div class="callout warn"><b>Cambios pedidos</b><p>${esc(lastChanges.feedback)}</p><span class="tiny muted">${esc(userName(lastChanges.decided_by))} · ${timeAgo(lastChanges.decided_at)}</span></div>` : ""}
    ${v.brief ? `<div class="v-brief"><span class="tiny muted">Indicaciones</span><p>${esc(v.brief)}</p></div>` : ""}`;

  const main = S.ui.editVideo && isAdmin ? editForm(v) : reviewPanel(v) + deliveryPanel(v, client);

  const tabs = [
    ["comentarios", `Comentarios (${comments.length})`],
    ["checklist", "Checklist"],
    ["revisiones", `Revisiones (${reviews.length})`],
    ["historial", "Historial"],
  ];
  const tabBody =
    tab === "checklist" ? checklistTab(v)
    : tab === "revisiones" ? reviewsTab(reviews)
    : tab === "historial" ? historyTab(activity)
    : commentsTab(v, comments);

  const link = (url, ic) => {
    const u = safeUrl(url);
    return u ? `<a href="${esc(u)}" target="_blank" rel="noopener" class="ext">${icon(ic, 13)}<span>${esc(u.replace(/^https?:\/\//, ""))}</span></a>` : `<span class="muted">—</span>`;
  };

  const side = `
    <dl class="props">
      <div><dt>Editor asignado</dt><dd>${v.editor_id ? `<span class="row gap-1">${avatar(userName(v.editor_id), 20)}${esc(userName(v.editor_id))}</span>` : '<span class="muted">Sin asignar</span>'}</dd></div>
      <div><dt>Fecha límite</dt><dd class="${overdue ? "danger-text" : ""}">${v.due_date ? `${fmtDay(v.due_date, true)} · ${dueLabel(v.due_date)}` : "Sin fecha"}</dd></div>
      <div><dt>Asignado el</dt><dd>${fmtDateTime(v.assigned_at)}</dd></div>
      <div><dt>Plataformas</dt><dd>${(v.platforms || []).length ? v.platforms.map((p) => badge(esc(PLATFORM[p]?.label || p))).join(" ") : '<span class="muted">—</span>'}</dd></div>
      <div><dt>Material original</dt><dd>${link(v.source_url, "link")}</dd></div>
      <div><dt>Video editado</dt><dd>${link(v.edited_url, "external")}</dd></div>
      <div><dt>Google Drive</dt><dd>${link(v.drive_url, "folder")}</dd></div>
      ${v.editor_notes ? `<div><dt>Observaciones del editor</dt><dd class="pre">${esc(v.editor_notes)}</dd></div>` : ""}
      <div class="props-foot">
        <p>Empezó: ${fmtDateTime(v.started_at)}</p>
        <p>Primera entrega: ${fmtDateTime(v.first_submitted_at)}</p>
        <p>Aprobado: ${fmtDateTime(v.approved_at)}</p>
        <p>Entregado al cliente: ${fmtDateTime(v.delivered_at)}</p>
        <p>Última actualización: ${timeAgo(v.updated_at)}</p>
      </div>
    </dl>`;

  return `
    <div class="v-grid">
      <div class="v-main">
        <div class="pad">${head}</div>
        ${main}
        <div class="tabs">${tabs.map(([k, l]) => `<button class="tab ${k === tab ? "on" : ""}" data-act="v-tab" data-tab="${k}">${l}</button>`).join("")}</div>
        <div class="pad">${tabBody}</div>
      </div>
      <aside class="v-side">${side}</aside>
    </div>`;
}

// ---------------------------------------------------------------------------
function askBox(placeholder, label, danger) {
  return `<div class="ask">
    <textarea id="ask-comment" data-draft="ask:${S.route.query.video}" placeholder="${esc(placeholder)}" rows="3">${esc(draft(`ask:${S.route.query.video}`))}</textarea>
    <div class="row end gap-1">
      ${btn("Cancelar", 'data-act="v-ask-cancel"', "ghost")}
      ${btn(esc(label), 'data-act="v-ask-confirm"', danger ? "danger" : "primary")}
    </div>
  </div>`;
}

function reviewPanel(v) {
  if (S.data.me.role !== "admin") return "";
  const ask = S.ui.ask;
  const s = v.status;
  const driveLink = safeUrl(v.drive_url)
    ? `<a class="ext mt-1" href="${esc(safeUrl(v.drive_url))}" target="_blank" rel="noopener">${icon("folder", 14)}<span>Abrir el video en Drive</span></a>`
    : "";
  let inner = "";
  if (s === "falta_revisar" || s === "falta_aprobar") {
    inner = `
      <b>${s === "falta_revisar" ? "Revisión: ¿está todo en orden?" : "Aprobación final"}</b>
      <p class="small muted">${s === "falta_revisar" ? "Chequeá link, backup y formato. Si está bien, pasa a aprobación." : "Aprobá el video, pedí cambios o rechazalo."}</p>
      ${driveLink}
      <div class="row wrap gap-1 mt-2">
        ${s === "falta_revisar" ? btn("Todo en orden", 'data-act="v-move" data-to="falta_aprobar"', "primary", "check") : btn("Aprobar video", 'data-act="v-move" data-to="aprobado"', "primary", "thumb")}
        ${btn("Pedir cambios", 'data-act="v-move" data-to="en_edicion"', "secondary", "rotate")}
        ${btn("Rechazar", 'data-act="v-move" data-to="rechazado"', "ghost danger-text", "x")}
      </div>`;
  } else if (s === "aprobado") {
    inner = `<div class="row between wrap gap-2"><div><b>Aprobado</b><p class="small muted">Cuando lo publiques o se lo mandes al cliente, marcalo como entregado.</p></div>
      <div class="row gap-1">${btn("Deshacer aprobación", 'data-act="v-move" data-to="falta_aprobar"', "ghost")}${btn("Marcar como entregado", 'data-act="v-move" data-to="entregado"', "primary", "send")}</div></div>`;
  } else if (s === "entregado") {
    inner = `<div class="row between gap-2"><p class="small muted">Video entregado al cliente.</p>${btn("Deshacer entrega", 'data-act="v-move" data-to="aprobado"', "ghost")}</div>`;
  } else if (s === "rechazado") {
    inner = `<div class="row between gap-2"><p class="small muted">Video rechazado. Se gestiona por fuera del sistema.</p>${btn("Reabrir video", 'data-act="v-move" data-to="pendiente_edicion"', "secondary")}</div>`;
  } else if (s === "en_edicion" && !v.revision_count) {
    return `<div class="pad-x row end"><button class="linkish" data-act="v-move" data-to="pendiente_edicion">Volver a "Pendiente de edición"</button></div>`;
  } else {
    return "";
  }
  const askHtml = ask ? askBox(ask.to === "rechazado" ? "Motivo del rechazo (el video sale del tablero)" : "Qué hay que cambiar. Sé específico: minuto, texto, música...", ask.to === "rechazado" ? "Rechazar video" : "Pedir cambios", ask.to === "rechazado") : "";
  return `<div class="panel accent">${inner}${askHtml}</div>`;
}

function deliveryPanel(v, client) {
  const me = S.data.me;
  const isOwner = v.editor_id === me.id;
  if (!isOwner && me.role !== "admin") return "";

  if (v.status === "pendiente_edicion") {
    if (!v.editor_id) return `<div class="panel"><p class="small muted">Asigná un editor para que pueda empezar.</p></div>`;
    return `<div class="panel"><div class="row between wrap gap-2">
      <div><b>${isOwner ? "¿Arrancás con este video?" : "El video todavía no empezó"}</b><p class="small muted">Al empezar pasa a "En edición" y se registra la hora de inicio.</p></div>
      ${btn("Empezar edición", 'data-act="v-move" data-to="en_edicion"', "primary", "play")}
    </div></div>`;
  }
  if (["falta_revisar", "falta_aprobar"].includes(v.status)) {
    if (me.role === "admin") return "";
    return `<div class="panel"><b class="ok-text">${icon("check", 15)} Entregado. Está esperando la revisión del admin.</b><p class="small muted">Si piden cambios te llega una notificación y el video vuelve a "En edición".</p></div>`;
  }
  if (v.status !== "en_edicion") return "";

  const backup = (v.checklist || []).filter((i) => i.kind === "backup");
  const drive = draft(`drive:${v.id}`, v.drive_url);
  const edited = draft(`edited:${v.id}`, v.edited_url);
  const notes = draft(`notes:${v.id}`, v.editor_notes);
  const dirty = drive.trim() !== (v.drive_url || "") || edited.trim() !== (v.edited_url || "") || notes.trim() !== (v.editor_notes || "");
  const driveSaved = Boolean(v.drive_url);
  const driveValid = !drive.trim() || DRIVE_RE.test(drive.trim());
  const backupDone = backup.filter((i) => i.required).every((i) => i.done);
  const canDeliver = driveSaved && backupDone && !dirty;

  const step = (n, title, done, body) => `<li class="step"><span class="step-n ${done ? "done" : ""}">${done ? icon("check", 13) : n}</span><div class="grow"><p class="step-title">${title}</p>${body}</div></li>`;

  return `<div class="panel">
    <b>Entrega del video</b>
    <p class="small muted">Completá los tres pasos. El botón de entrega se habilita cuando están listos.</p>
    <ol class="steps">
      ${step(1, "Links y observaciones", driveSaved && !dirty, `
        <div class="grid2">
          ${field("Link de Google Drive (obligatorio)", `<input id="w-drive" data-draft="drive:${v.id}" value="${esc(drive)}" placeholder="https://drive.google.com/drive/folders/..." inputmode="url">`, driveValid ? "" : '<span class="danger-text">Tiene que empezar con https://drive.google.com/</span>', "span2")}
          ${field("Link del video editado (opcional)", `<input id="w-edited" data-draft="edited:${v.id}" value="${esc(edited)}" placeholder="Frame.io, Vimeo, YouTube oculto..." inputmode="url">`, "", "span2")}
          ${field("Observaciones sobre la edición", `<textarea id="w-notes" data-draft="notes:${v.id}" rows="3" placeholder="Qué hiciste, qué tener en cuenta al revisar...">${esc(notes)}</textarea>`, "", "span2")}
        </div>
        <div class="row end mt-1">${btn("Guardar", `data-act="v-save-work" ${dirty ? "" : "disabled"}`, "secondary")}</div>`)}
      ${step(2, "Backup en Google Drive", backupDone, `
        <div class="pathbox"><span class="tiny muted">Subí el video terminado a esta carpeta:</span><code>${icon("folder", 13)} ${esc(drivePath(client?.name))}</code></div>
        ${backup.map((i) => `<button class="check-row ${i.done ? "done" : ""} ${driveSaved ? "" : "dim"}" data-act="v-toggle" data-item="${i.id}" data-done="${i.done ? "0" : "1"}">
            <span class="box">${i.done ? icon("check", 12) : ""}</span><span>Confirmo: ${esc(i.label)}${i.required ? ' <span class="danger-text">*</span>' : ""}</span>
          </button>`).join("") || '<p class="small muted">No hay ítems de backup configurados.</p>'}
        ${!driveSaved ? '<p class="tiny muted mt-1">Primero guardá el link de Drive.</p>' : ""}`)}
      ${step(3, "Entregar", false, `
        <button class="btn btn-primary btn-lg w-full" data-act="v-deliver" ${canDeliver ? "" : "disabled"}>${icon("send", 15)} ENTREGAR VIDEO PARA REVISIÓN</button>
        ${!canDeliver ? `<p class="tiny muted center mt-1">${[!driveSaved ? "Falta guardar el link de Drive." : "", dirty ? "Tenés cambios sin guardar." : "", !backupDone ? "Falta confirmar el backup." : ""].filter(Boolean).join(" ")}</p>` : ""}`)}
    </ol>
  </div>`;
}

function editForm(v) {
  const projects = S.data.projects
    .filter((p) => p.status !== "cerrado" || p.id === v.project_id)
    .map((p) => ({ value: p.id, label: `${S.idx.clients[p.client_id]?.name || ""} · ${p.name}` }));
  const editors = S.data.users.filter((u) => u.active).map((u) => ({ value: u.id, label: u.name + (u.role === "admin" ? " (admin)" : "") }));
  return `<form class="panel grid2" data-form="edit-video" data-id="${v.id}">
    ${field("Título", `<input name="title" required value="${esc(v.title)}">`, "", "span2")}
    ${field("Proyecto", `<select name="project_id">${options(projects, v.project_id)}</select>`)}
    ${field("Editor", `<select name="editor_id">${options(editors, v.editor_id, "Sin asignar")}</select>`)}
    ${field("Fecha límite", `<input type="date" name="due_date" value="${esc(v.due_date)}">`)}
    ${field("Prioridad", `<select name="priority">${options(PRIORITIES, v.priority)}</select>`)}
    ${field("Plataformas", `<div class="chips">${PLATFORMS.map((p) => `<label class="chip"><input type="checkbox" name="platforms" value="${p.value}" ${(v.platforms || []).includes(p.value) ? "checked" : ""}><span>${esc(p.label)}</span></label>`).join("")}</div>`, "", "span2")}
    ${field("Link del material original", `<input name="source_url" value="${esc(v.source_url)}" placeholder="https://...">`, "", "span2")}
    ${field("Indicaciones para el editor", `<textarea name="brief" rows="3">${esc(v.brief)}</textarea>`, "", "span2")}
    <div class="row end gap-1 span2">${btn("Cancelar", 'data-act="v-edit-cancel"', "ghost")}<button class="btn btn-primary" type="submit">Guardar cambios</button></div>
  </form>`;
}

function checklistTab(v) {
  const me = S.data.me;
  const isAdmin = me.role === "admin";
  const editable = isAdmin || (v.editor_id === me.id && ["pendiente_edicion", "en_edicion"].includes(v.status));
  const item = (i) => `<li class="cl-item">
    <button class="box ${i.done ? "on" : ""}" ${editable ? "" : "disabled"} data-act="v-toggle" data-item="${i.id}" data-done="${i.done ? "0" : "1"}">${i.done ? icon("check", 12) : ""}</button>
    <div class="grow"><p class="${i.done ? "strike muted" : ""}">${esc(i.label)}${i.required ? ' <span class="danger-text">*</span>' : ""}</p>
    ${i.done && i.done_at ? `<p class="tiny muted">${esc(userName(i.done_by))} · ${timeAgo(i.done_at)}</p>` : ""}</div>
    ${isAdmin && i.kind === "produccion" ? `<button class="btn btn-ghost btn-icon" data-act="v-del-item" data-item="${i.id}" title="Borrar ítem">${icon("trash", 13)}</button>` : ""}
  </li>`;
  const prod = (v.checklist || []).filter((i) => i.kind === "produccion");
  const back = (v.checklist || []).filter((i) => i.kind === "backup");
  return `
    <p class="tiny muted mb-1">Producción</p>
    <ul class="cl">${prod.map(item).join("") || '<li class="muted small">Sin ítems.</li>'}</ul>
    ${isAdmin ? `<div class="row gap-1 mt-1"><input id="ci-label" placeholder="Agregar ítem a este video" class="grow"> ${btn("Agregar", 'data-act="v-add-item"', "secondary", "plus")}</div>` : ""}
    <p class="tiny muted mb-1 mt-3">Backup (obligatorio para entregar)</p>
    <ul class="cl">${back.map(item).join("") || '<li class="muted small">Sin ítems.</li>'}</ul>`;
}

function commentsTab(v, comments) {
  const key = `comment:${v.id}`;
  return `
    ${comments.length ? `<ul class="comments">${comments.map((c) => `<li>${avatar(userName(c.author_id), 28)}<div><p class="tiny"><b>${esc(userName(c.author_id))}</b> <span class="muted">${timeAgo(c.created_at)}</span></p><p class="pre">${esc(c.body)}</p></div></li>`).join("")}</ul>` : '<p class="small muted">Todavía no hay comentarios.</p>'}
    <div class="mt-2">
      <textarea id="c-body" data-draft="${key}" rows="3" placeholder="Escribí un comentario...">${esc(draft(key))}</textarea>
      <div class="row between mt-1"><span class="tiny muted">Ctrl + Enter para enviar</span>${btn("Comentar", 'data-act="v-comment"', "primary", "send")}</div>
    </div>`;
}

function reviewsTab(reviews) {
  if (!reviews.length) return '<p class="small muted">Sin entregas todavía. Cada vez que el editor entrega, se abre una ronda acá.</p>';
  const decision = (r) => {
    if (!r.decision) return `<span class="tiny muted">${r.checked_at ? "Esperando aprobación" : "Esperando revisión"}</span>`;
    const m = { aprobado: ["Aprobado", "ok-text"], cambios_solicitados: ["Cambios pedidos", "warn-text"], rechazado: ["Rechazado", "danger-text"] }[r.decision];
    return `<span class="tiny ${m[1]}"><b>${m[0]}</b></span>`;
  };
  return reviews.map((r) => `<div class="review">
    <div class="row between"><b>Ronda ${r.round}</b>${decision(r)}</div>
    <p class="tiny muted">Entregó ${esc(userName(r.submitted_by))} · ${fmtDateTime(r.submitted_at)}</p>
    ${safeUrl(r.drive_url) ? `<a class="tiny link-text" href="${esc(safeUrl(r.drive_url))}" target="_blank" rel="noopener">${esc(r.drive_url)}</a>` : ""}
    ${r.editor_notes ? `<p class="small muted pre mt-1">“${esc(r.editor_notes)}”</p>` : ""}
    ${r.checked_at ? `<p class="tiny muted mt-1">Revisado en orden por ${esc(userName(r.checked_by))} · ${fmtDateTime(r.checked_at)}</p>` : ""}
    ${r.decided_at ? `<div class="review-decision"><p class="tiny muted">${{ aprobado: "Aprobado", cambios_solicitados: "Cambios pedidos", rechazado: "Rechazado" }[r.decision]} por ${esc(userName(r.decided_by))} · ${fmtDateTime(r.decided_at)}${r.decision_stage ? ` · en ${r.decision_stage === "revision" ? "revisión" : "aprobación"}` : ""}</p>${r.feedback ? `<p class="small pre">${esc(r.feedback)}</p>` : ""}</div>` : ""}
  </div>`).join("");
}

export function describeActivity(a) {
  const m = a.meta || {};
  switch (a.action) {
    case "created": return "creó el video";
    case "status_changed": return `movió de “${STATUS[a.from_status]?.label || "—"}” a “${STATUS[a.to_status]?.label || "—"}”`;
    case "assigned": return m.editor_id ? `asignó el video a ${userName(m.editor_id)}` : "quitó el editor asignado";
    case "due_date_changed": return m.to ? `cambió la entrega al ${fmtDay(m.to)}` : "quitó la fecha de entrega";
    case "priority_changed": return `cambió la prioridad a ${m.to}`;
    case "links_updated": return `actualizó ${[m.drive_url !== undefined && "el link de Drive", m.edited_url !== undefined && "el link del video editado", m.source_url !== undefined && "el material original"].filter(Boolean).join(", ") || "los links"}`;
    case "checklist": return `${m.done ? "marcó" : "desmarcó"} “${m.label}”`;
    case "comment": return `comentó: “${m.excerpt}”`;
    default: return a.action;
  }
}

function historyTab(activity) {
  if (!activity.length) return '<p class="small muted">Sin actividad.</p>';
  return `<ol class="timeline">${activity.map((a) => `<li style="--c:${STATUS[a.to_status]?.color || "var(--border-strong)"}">
    <p class="small"><b>${esc(a.actor_id ? userName(a.actor_id) : "Sistema")}</b> <span class="muted">${esc(describeActivity(a))}</span></p>
    ${a.meta?.comment ? `<p class="tl-comment pre">${esc(a.meta.comment)}</p>` : ""}
    <p class="tiny muted">${fmtDateTime(a.created_at)}</p>
  </li>`).join("")}</ol>`;
}
