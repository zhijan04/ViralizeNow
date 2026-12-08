// Ventanas modales de alta y edición.
import { S } from "./store.js";
import { MOVE_LABEL, PLATFORMS, PRIORITIES, PROJECT_STATUSES, SOCIALS, esc, icon } from "./lib.js";
import { avatar, field, options } from "./ui.js";

function shell(title, description, body, footer, size = "md") {
  return `<div class="overlay" data-act="dialog-close-bg">
    <div class="dialog dialog-${size}" role="dialog" aria-modal="true">
      <div class="dialog-head"><div><h2>${title}</h2>${description ? `<p>${description}</p>` : ""}</div><button class="btn btn-ghost btn-icon" data-act="dialog-close" aria-label="Cerrar">${icon("x", 16)}</button></div>
      ${body}${footer ? `<div class="dialog-foot">${footer}</div>` : ""}
    </div>
  </div>`;
}

const cancelBtn = `<button type="button" class="btn btn-ghost" data-act="dialog-close">Cancelar</button>`;

export function renderDialog() {
  const d = S.dialog;
  if (!d) return "";
  switch (d.kind) {
    case "new-video": return newVideo(d);
    case "client": return client(d);
    case "project": return project(d);
    case "client-editors": return clientEditors(d);
    case "user": return user(d);
    case "move-comment": return moveComment(d);
    default: return "";
  }
}

function newVideo(d) {
  const projects = S.data.projects.filter((p) => p.status !== "cerrado" && !S.idx.clients[p.client_id]?.archived_at);
  if (!projects.length) {
    return shell("Nuevo video", "", `<div class="dialog-body"><p class="small">Para crear videos primero necesitás un cliente con un proyecto. <a class="link-text" href="#/clientes" data-act="dialog-close">Ir a Clientes</a></p></div>`, cancelBtn);
  }
  const byClient = {};
  projects.forEach((p) => (byClient[p.client_id] = byClient[p.client_id] || []).push(p));
  const groups = Object.keys(byClient)
    .sort((a, b) => (S.idx.clients[a]?.name || "").localeCompare(S.idx.clients[b]?.name || ""))
    .map((cid) => `<optgroup label="${esc(S.idx.clients[cid]?.name || "")}">${byClient[cid].map((p) => `<option value="${p.id}" ${p.id === d.project ? "selected" : ""}>${esc(p.name)}</option>`).join("")}</optgroup>`)
    .join("");
  const editors = S.data.users.filter((u) => u.active).map((u) => ({ value: u.id, label: u.name + (u.role === "admin" ? " (admin)" : "") }));
  const body = `<form id="dlg-form" data-form="new-video" class="dialog-body grid2">
    ${field("Cliente y proyecto", `<select name="project_id" required><option value="" disabled ${d.project ? "" : "selected"}>Elegí un proyecto</option>${groups}</select>`, "", "span2")}
    ${field("Cantidad de videos", `<input type="number" name="count" min="1" max="300" value="1" data-live="count">`, "Se numeran solos dentro del proyecto.")}
    ${field("Título (opcional)", `<input name="title" placeholder="Si lo dejás vacío: Video 01, 02...">`, "Con varios: “Reel” → Reel 01, Reel 02...")}
    ${field("Editor asignado", `<select name="editor_id">${options(editors, "", "Sin asignar")}</select>`)}
    ${field("Prioridad", `<select name="priority">${options(PRIORITIES, "media")}</select>`)}
    ${field("Fecha de entrega (del primero)", `<input type="date" name="due_date">`)}
    ${field("Días entre entregas", `<input type="number" name="interval_days" min="0" max="31" value="2">`, "Solo si creás varios. 0 = todos el mismo día.")}
    ${field("Plataformas", `<div class="chips">${PLATFORMS.map((p) => `<label class="chip"><input type="checkbox" name="platforms" value="${p.value}" ${p.value === "instagram_reel" ? "checked" : ""}><span>${esc(p.label)}</span></label>`).join("")}</div>`, "", "span2")}
    ${field("Link del material original", `<input name="source_url" placeholder="https://drive.google.com/...">`, "", "span2")}
    ${field("Indicaciones para el editor", `<textarea name="brief" rows="3" placeholder="Estilo, duración, referencias, textos..."></textarea>`, "", "span2")}
  </form>`;
  return shell("Nuevo video", "Podés crear varios de una vez para un paquete mensual.", body, `${cancelBtn}<button class="btn btn-primary" type="submit" form="dlg-form">Crear</button>`, "lg");
}

function client(d) {
  const c = d.id ? S.idx.clients[d.id] : null;
  const body = `<form id="dlg-form" data-form="client" data-id="${c ? c.id : ""}" class="dialog-body grid2">
    ${field("Nombre del cliente", `<input name="name" required value="${esc(c?.name)}" placeholder="Empresa ABC">`)}
    ${field("Marca o negocio", `<input name="brand" value="${esc(c?.brand)}">`)}
    ${field("Carpeta raíz en Google Drive", `<input name="drive_root_url" value="${esc(c?.drive_root_url)}" placeholder="https://drive.google.com/drive/folders/...">`, "Donde se arman las carpetas MES / DÍA / VIDEOS EDITADOS.", "span2")}
    ${SOCIALS.map((s) => field(s.label, `<input name="social_${s.key}" value="${esc(c?.socials?.[s.key])}" placeholder="${s.key === "web" ? "https://..." : "@usuario o link"}">`)).join("")}
    ${field("Notas internas (solo las ve el admin)", `<textarea name="notes" rows="3" placeholder="Tono de marca, contactos, preferencias...">${esc(c?.notes)}</textarea>`, "", "span2")}
  </form>`;
  return shell(c ? "Editar cliente" : "Nuevo cliente", "", body, `${cancelBtn}<button class="btn btn-primary" type="submit" form="dlg-form">${c ? "Guardar" : "Crear cliente"}</button>`, "lg");
}

function project(d) {
  const p = d.id ? S.idx.projects[d.id] : null;
  const clientId = p ? p.client_id : d.client;
  const body = `<form id="dlg-form" data-form="project" data-id="${p ? p.id : ""}" data-client="${clientId}" class="dialog-body grid2">
    ${field("Nombre", `<input name="name" required value="${esc(p?.name)}" placeholder="Contenido mensual IG · Enero">`, "", "span2")}
    ${field("Desde", `<input type="date" name="period_start" value="${esc(p?.period_start)}">`)}
    ${field("Hasta", `<input type="date" name="period_end" value="${esc(p?.period_end)}">`)}
    ${field("Videos contratados", `<input type="number" name="contracted" min="0" value="${p ? p.contracted : 0}">`)}
    ${field("Estado", `<select name="status">${options(PROJECT_STATUSES, p?.status || "activo")}</select>`)}
    ${field("Descripción", `<textarea name="description" rows="3">${esc(p?.description)}</textarea>`, "", "span2")}
  </form>`;
  const footer = `${p ? `<button type="button" class="btn btn-ghost danger-text mr-auto" data-act="delete-project" data-id="${p.id}">Borrar</button>` : ""}${cancelBtn}<button class="btn btn-primary" type="submit" form="dlg-form">${p ? "Guardar" : "Crear proyecto"}</button>`;
  return shell(p ? "Editar proyecto" : "Nuevo proyecto", "Una campaña o un paquete mensual del cliente.", body, footer);
}

function clientEditors(d) {
  const c = S.idx.clients[d.id];
  const assigned = c?.editor_ids || [];
  const users = S.data.users.filter((u) => u.active);
  const body = `<form id="dlg-form" data-form="client-editors" data-id="${d.id}" class="dialog-body">
    ${users.map((u) => `<label class="pick"><input type="checkbox" name="editor_ids" value="${u.id}" ${assigned.includes(u.id) ? "checked" : ""}>${avatar(u.name, 26)}<span class="grow">${esc(u.name)}</span></label>`).join("") || '<p class="small muted">Todavía no hay editores. Crealos en Editores.</p>'}
  </form>`;
  return shell("Editores del cliente", "Los editores asignados pueden ver este cliente y sus proyectos.", body, `${cancelBtn}<button class="btn btn-primary" type="submit" form="dlg-form">Guardar</button>`, "sm");
}

function user(d) {
  if (d.created) {
    const text = `Frame Ops\n${location.origin}${location.pathname}\nEmail: ${d.created.email}\nContraseña: ${d.created.password}`;
    return shell("Usuario creado", "", `<div class="dialog-body"><p class="small">Listo. Pasale estos datos al editor (por ejemplo, por WhatsApp):</p><pre class="creds">${esc(text)}</pre></div>`,
      `<button class="btn btn-secondary" data-act="copy" data-text="${esc(text)}">Copiar</button><button class="btn btn-primary" data-act="dialog-close">Listo</button>`);
  }
  const u = d.id ? S.idx.users[d.id] : null;
  const pwd = d.password || "";
  const body = u
    ? `<form id="dlg-form" data-form="user" data-id="${u.id}" class="dialog-body">
        ${field("Nombre y apellido", `<input name="name" required value="${esc(u.name)}">`)}
        ${field("Rol", `<select name="role">${options([{ value: "editor", label: "Editor: ve y trabaja solo sus videos" }, { value: "admin", label: "Administrador: acceso completo" }], u.role)}</select>`)}
        ${field("Estado", `<select name="active">${options([{ value: "1", label: "Activo" }, { value: "0", label: "Desactivado: no puede entrar" }], u.active ? "1" : "0")}</select>`)}
        ${field("Nueva contraseña (opcional)", `<input name="password" minlength="8" autocomplete="new-password">`, "Dejala vacía para no cambiarla.")}
      </form>`
    : `<form id="dlg-form" data-form="user" data-id="" class="dialog-body">
        ${field("Nombre y apellido", `<input name="name" required>`)}
        ${field("Email", `<input type="email" name="email" required>`)}
        ${field("Contraseña temporal", `<input name="password" required minlength="8" value="${esc(pwd)}">`, "Mínimo 8 caracteres. Ya te generamos una.")}
        ${field("Rol", `<select name="role">${options([{ value: "editor", label: "Editor: ve y trabaja solo sus videos" }, { value: "admin", label: "Administrador: acceso completo" }], "editor")}</select>`)}
      </form>`;
  return shell(u ? "Editar usuario" : "Nuevo usuario", u ? esc(u.email) : "Se crea con una contraseña temporal que puede cambiar en Ajustes.", body, `${cancelBtn}<button class="btn btn-primary" type="submit" form="dlg-form">${u ? "Guardar" : "Crear usuario"}</button>`);
}

function moveComment(d) {
  const v = S.idx.videos[d.id];
  const label = MOVE_LABEL[`${v?.status}>${d.to}`] || "Cambiar estado";
  const body = `<form id="dlg-form" data-form="move-comment" class="dialog-body">
    <textarea name="comment" rows="4" required autofocus placeholder="${d.to === "rechazado" ? "Motivo del rechazo" : "Qué hay que cambiar. Sé específico."}"></textarea>
  </form>`;
  return shell(esc(label), esc(v?.title || ""), body, `${cancelBtn}<button class="btn ${d.to === "rechazado" ? "btn-danger" : "btn-primary"}" type="submit" form="dlg-form">Confirmar</button>`, "sm");
}

export function randomPassword() {
  const chars = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const arr = new Uint32Array(12);
  crypto.getRandomValues(arr);
  return Array.from(arr, (n) => chars[n % chars.length]).join("");
}
