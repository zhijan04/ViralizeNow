// Arranque, navegación, layout y manejo de eventos.
import { isLive, startRealtime } from "./realtime.js";
import { S, saveOpenProjects, api, configured, go, mutate, parseHash, render, setData, setQuery, setRenderer, setToken, toast } from "./store.js";
import { esc, icon, needsComment, positionBetween, canMove, STATUS } from "./lib.js";
import { avatar } from "./ui.js";
import {
  boardPage, clientPage, clientsPage, dashboardPage, editorPage, editorsPage, myPage, notifItem, notificationsPage,
  reviewsPage, settingsPage, tplRow, bulkBar,
} from "./pages.js";
import { renderVideo } from "./video.js";
import { randomPassword, renderDialog } from "./dialogs.js";

const app = document.getElementById("app");
const POLL_MS = 5000; // chequeo liviano: si nada cambió, el servidor no lee los datos
const POLL_LIVE_MS = 60000; // con tiempo real activo, la consulta es solo un respaldo

// ---------------------------------------------------------------------------
// Render
// ---------------------------------------------------------------------------
function navItems() {
  const unreadReviews = S.data.videos.filter((v) => v.status === "falta_revisar" || v.status === "falta_aprobar").length;
  if (S.data.me.role === "admin") {
    return [
      ["/dashboard", "Dashboard", "dashboard"],
      ["/tablero", "Tablero", "board"],
      ["/revisiones", "Revisiones", "checks", unreadReviews],
      ["/clientes", "Clientes", "briefcase"],
      ["/editores", "Editores", "users"],
      ["/notificaciones", "Notificaciones", "bell"],
      ["/ajustes", "Ajustes", "settings"],
    ];
  }
  return [
    ["/mi-espacio", "Mi espacio", "user"],
    ["/tablero", "Mis videos", "board"],
    ["/clientes", "Clientes", "briefcase"],
    ["/notificaciones", "Notificaciones", "bell"],
    ["/ajustes", "Ajustes", "settings"],
  ];
}

function pageFor(path) {
  const admin = S.data.me.role === "admin";
  const [, a, b] = path.split("/");
  const adminOnly = ["dashboard", "revisiones", "editores"];
  if (!admin && adminOnly.includes(a)) return myPage();
  switch (a) {
    case "dashboard": return dashboardPage();
    case "tablero": return boardPage();
    case "revisiones": return reviewsPage();
    case "clientes": return b ? clientPage(b) : clientsPage();
    case "editores": return b ? editorPage(b) : editorsPage();
    case "mi-espacio": return myPage();
    case "notificaciones": return notificationsPage();
    case "ajustes": return settingsPage();
    default: return admin ? dashboardPage() : myPage();
  }
}

function layout() {
  const me = S.data.me;
  const path = S.route.path;
  const items = navItems();
  const isActive = (href) => path === href || path.startsWith(href + "/");
  const unread = S.data.notifications.filter((n) => !n.read_at).length;
  const notifs = [...S.data.notifications].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 15);
  const videoId = S.route.query.video;
  const theme = document.documentElement.dataset.theme;

  return `
  <div class="shell">
    <aside class="sidebar">
      <div class="brand"><span class="logo">${icon("spark", 16)}</span><div><b>Frame Ops</b><span>Frame Ag</span></div></div>
      <nav>${items.map(([href, label, ic, badge]) => `<a href="#${href}" class="${isActive(href) ? "on" : ""}">${icon(ic, 16)}<span>${label}</span>${badge ? `<em>${badge}</em>` : ""}</a>`).join("")}</nav>
    </aside>
    <div class="main">
      <header class="topbar">
        <span class="mobile-brand"><b>Frame Ops</b></span>
        <span class="grow"></span>
        <button class="icon-btn" data-act="sync" title="Actualizar">${icon("refresh", 17)}</button>
        <div class="pop-wrap">
          <button class="icon-btn" data-act="toggle-notifs" title="Notificaciones">${icon("bell", 18)}${unread ? `<span class="bubble">${unread > 9 ? "9+" : unread}</span>` : ""}</button>
          ${S.ui.notifOpen ? `<div class="popover">
            <div class="row between pad-x pad-y border-b"><b class="small">Notificaciones</b>${unread ? `<button class="linkish" data-act="read-all">Marcar todo como leído</button>` : ""}</div>
            <ul class="list scroll">${notifs.map(notifItem).join("") || '<li class="pad small muted center">No tenés notificaciones.</li>'}</ul>
            <a href="#/notificaciones" class="pop-foot" data-act="close-pop">Ver todas</a>
          </div>` : ""}
        </div>
        <div class="pop-wrap">
          <button class="user-btn" data-act="toggle-menu">${avatar(me.name, 26)}<span class="hide-sm">${esc(me.name)}</span></button>
          ${S.ui.menuOpen ? `<div class="popover menu-pop">
            <div class="pad-x pad-y border-b"><b class="small block">${esc(me.name)}</b><span class="tiny muted block">${esc(me.email)}</span><span class="tiny muted upper">${me.role === "admin" ? "Administrador" : "Editor"}</span></div>
            <button data-act="theme" data-theme="${theme === "dark" ? "light" : "dark"}">${icon(theme === "dark" ? "sun" : "moon", 15)} ${theme === "dark" ? "Modo claro" : "Modo oscuro"}</button>
            <button data-act="logout" class="danger-text">${icon("logout", 15)} Cerrar sesión</button>
          </div>` : ""}
        </div>
      </header>
      <main class="content">${pageFor(path)}</main>
    </div>
    <nav class="bottom-nav">${items.filter(([h]) => h !== "/notificaciones").slice(0, 5).map(([href, label, ic, badge]) => `<a href="#${href}" class="${isActive(href) ? "on" : ""}">${icon(ic, 20)}<span>${label}</span>${badge ? "<i></i>" : ""}</a>`).join("")}</nav>
  </div>
  ${videoId ? `<div class="overlay" data-act="close-video-bg"><div class="dialog dialog-xl" role="dialog" aria-modal="true">
    <div class="dialog-head"><h2>Ficha del video</h2><button class="btn btn-ghost btn-icon" data-act="close-video" aria-label="Cerrar">${icon("x", 16)}</button></div>
    <div class="dialog-scroll">${renderVideo(videoId)}</div></div></div>` : ""}
  ${bulkBar()}
  ${renderDialog()}`;
}

function authScreen(kind, message = "") {
  const setup = kind === "setup";
  return `<div class="auth">
    <div class="auth-box">
      <div class="auth-brand"><span class="logo lg">${icon("spark", 20)}</span><h1>Frame Ops</h1><p>Producción de contenido de Frame Ag</p></div>
      ${message ? `<p class="callout danger">${esc(message)}</p>` : ""}
      <form class="card pad stack" data-form="${setup ? "setup" : "login"}">
        ${setup ? `<p class="small"><b>Primera vez:</b> creá tu usuario de administrador.</p>
          <label class="field"><span class="field-label">Tu nombre</span><input name="name" required autofocus></label>` : ""}
        <label class="field"><span class="field-label">Email</span><input type="email" name="email" required autocomplete="email" ${setup ? "" : "autofocus"}></label>
        <label class="field"><span class="field-label">Contraseña</span><input type="password" name="password" required minlength="${setup ? 8 : 1}" autocomplete="${setup ? "new-password" : "current-password"}"></label>
        <button class="btn btn-primary btn-lg w-full" type="submit">${setup ? "Crear administrador" : "Entrar"}</button>
        ${setup ? "" : '<p class="tiny muted center">¿No tenés usuario? Pedíselo al administrador de la agencia.</p>'}
      </form>
    </div>
  </div>`;
}

function configScreen() {
  return `<div class="auth"><div class="auth-box"><div class="auth-brand"><span class="logo lg">${icon("spark", 20)}</span><h1>Frame Ops</h1></div>
    <div class="card pad stack small">
      <p><b>Falta conectar el servidor.</b></p>
      <p>Abrí el archivo <code>config.js</code> del repositorio y pegá la URL de tu función de Supabase (o la de tu Apps Script).</p>
      <p class="muted">Los pasos completos están en el README.</p>
    </div></div></div>`;
}

function draw() {
  S.route = parseHash();
  const scrollY = window.scrollY;
  const focusId = document.activeElement?.id;
  const boardScroll = document.querySelector(".board")?.scrollLeft;
  const dialogScroll = document.querySelector(".dialog-scroll")?.scrollTop;

  if (!configured()) {
    app.innerHTML = configScreen();
  } else if (!S.token || !S.data) {
    app.innerHTML = authScreen(S.needsSetup ? "setup" : "login", S.authMessage);
  } else {
    if (S.route.path === "/login" || S.route.path === "/") {
      go(S.data.me.role === "admin" ? "/dashboard" : "/mi-espacio");
      return;
    }
    // Quitar de la selección los videos que ya no existen.
    S.ui.sel.forEach((id) => { if (!S.idx.videos[id]) S.ui.sel.delete(id); });
    const kept = snapshotForms();
    app.innerHTML = layout();
    restoreForms(kept);
    document.querySelectorAll('input[data-partial="1"]').forEach((i) => (i.indeterminate = true));
  }
  window.scrollTo(0, scrollY);
  const board = document.querySelector(".board");
  if (board && boardScroll) board.scrollLeft = boardScroll;
  const ds = document.querySelector(".dialog-scroll");
  if (ds && dialogScroll) ds.scrollTop = dialogScroll;
  if (focusId) document.getElementById(focusId)?.focus();
  document.body.classList.toggle("modal-open", Boolean(S.route.query.video || S.dialog));
}
setRenderer(draw);

/** Los formularios que el usuario está completando no pierden lo escrito cuando llegan datos nuevos. */
function formKey(f) {
  return `${f.dataset.form}|${f.dataset.id || ""}`;
}
function snapshotForms() {
  const out = [];
  document.querySelectorAll("form[data-form][data-touched]").forEach((f) => {
    const fields = [...f.elements].filter((el) => el.name).map((el) => ({
      name: el.name, value: el.value, checked: el.checked, type: el.type,
    }));
    out.push({ key: formKey(f), fields });
  });
  return out;
}
function restoreForms(kept) {
  kept.forEach(({ key, fields }) => {
    const f = [...document.querySelectorAll("form[data-form]")].find((x) => formKey(x) === key);
    if (!f) return;
    f.dataset.touched = "1";
    fields.forEach((d) => {
      const els = [...f.elements].filter((el) => el.name === d.name);
      if (d.type === "checkbox" || d.type === "radio") {
        const el = els.find((x) => x.value === d.value);
        if (el) el.checked = d.checked;
      } else if (els[0] && els[0].type !== "password") {
        els[0].value = d.value;
      }
    });
  });
}

// ---------------------------------------------------------------------------
// Datos
// ---------------------------------------------------------------------------
let polling = false;
let pollAgain = false;
async function sync(background = false) {
  // Si llega un aviso mientras ya se está consultando, se vuelve a consultar al terminar.
  if (background && polling) { pollAgain = true; return; }
  if (background) polling = true;
  try {
    const before = S.mutations;
    const data = background && S.version ? await api("poll", { version: S.version }) : await api("sync");
    if (data.unchanged) return;
    // Si mientras tanto guardaste algo, esta respuesta puede ser vieja: se descarta.
    if (background && S.mutations !== before) return;
    const prev = S.seenNotifs;
    setData(data);
    const ids = new Set(data.notifications.map((n) => n.id));
    if (prev) {
      data.notifications
        .filter((n) => !prev.has(n.id) && !n.read_at)
        .forEach((n) => toast(n.title + (n.body ? ` · ${n.body}` : ""), "info", n.video_id ? { label: "Ver", onClick: () => openVideo(n.video_id) } : null));
    }
    S.seenNotifs = ids;
    render(!background);
  } catch (e) {
    if (!background) toast(e.message, "error");
  } finally {
    if (background) {
      polling = false;
      if (pollAgain) { pollAgain = false; setTimeout(() => sync(true), 0); }
    }
  }
}

function openVideo(id) {
  S.ui.videoTab = null;
  S.ui.editVideo = false;
  S.ui.ask = null;
  const path = S.route.path.startsWith("/") && S.data ? S.route.path : "/tablero";
  go(path, { ...S.route.query, video: id });
}

function closeVideo() {
  const q = { ...S.route.query };
  delete q.video;
  S.ui.ask = null;
  S.ui.editVideo = false;
  go(S.route.path, q);
}

async function moveVideo(id, to, position, comment) {
  const v = S.idx.videos[id];
  if (!v) return;
  const me = S.data.me;
  if (!canMove(me.role, v.status, to)) {
    toast(`No se puede pasar de “${STATUS[v.status].label}” a “${STATUS[to].label}”` + (me.role === "editor" ? ". Ese paso lo hace el admin." : "."), "error");
    return render(true);
  }
  if (to === "falta_revisar" && !comment) {
    toast("Completá la entrega desde la ficha: link de Drive y backup.", "info");
    openVideo(id);
    return;
  }
  if (needsComment(v.status, to) && !comment) {
    S.dialog = { kind: "move-comment", id, to, position };
    return render(true);
  }
  // Optimista: se mueve ya y se corrige si el servidor dice que no.
  const prev = { status: v.status, position: v.position };
  v.status = to;
  if (position !== undefined) v.position = position;
  render(true);
  const res = await mutate("transition", { id, to, comment, position }, `${v.title} → ${STATUS[to].label}`);
  if (!res) {
    Object.assign(v, prev);
    render(true);
  }
}

// ---------------------------------------------------------------------------
// Eventos: clicks
// ---------------------------------------------------------------------------
document.addEventListener("click", async (e) => {
  const t = e.target;

  // Cerrar popovers al hacer click afuera.
  if ((S.ui.notifOpen || S.ui.menuOpen) && !t.closest(".pop-wrap")) {
    S.ui.notifOpen = S.ui.menuOpen = false;
    render(true);
  }
  // Menús <details>: cerrar los demás.
  document.querySelectorAll("details.menu[open]").forEach((d) => { if (!d.contains(t)) d.open = false; });

  const el = t.closest("[data-act]");
  const card = t.closest("[data-open]");
  if (!el && card && !t.closest("[data-stop]")) {
    openVideo(card.dataset.open);
    return;
  }
  if (!el) return;
  const act = el.dataset.act;
  const vid = S.route.query.video;

  switch (act) {
    case "sync": return sync();
    case "toggle-notifs": S.ui.notifOpen = !S.ui.notifOpen; S.ui.menuOpen = false; return render(true);
    case "toggle-menu": S.ui.menuOpen = !S.ui.menuOpen; S.ui.notifOpen = false; return render(true);
    case "close-pop": S.ui.notifOpen = false; return;
    case "theme": {
      const th = el.dataset.theme;
      document.documentElement.dataset.theme = th;
      localStorage.setItem("frameops.theme", th);
      S.ui.menuOpen = false;
      return render(true);
    }
    case "logout":
      try { await api("logout"); } catch { /* da igual */ }
      setToken("");
      S.data = null;
      S.ui.menuOpen = false;
      go("/login");
      return render(true);
    case "open-notif": {
      const n = S.data.notifications.find((x) => x.id === el.dataset.id);
      S.ui.notifOpen = false;
      if (n && !n.read_at) {
        n.read_at = new Date().toISOString();
        api("markRead", { id: n.id }).catch(() => {});
      }
      if (n?.video_id) openVideo(n.video_id);
      else render(true);
      return;
    }
    case "read-all":
      S.data.notifications.forEach((n) => (n.read_at = n.read_at || new Date().toISOString()));
      render(true);
      api("markRead", { all: true }).catch((err) => toast(err.message, "error"));
      return;
    case "clear-filters": return go(S.route.path);
    case "close-video": return closeVideo();
    case "close-video-bg": return; // clic afuera no cierra la ficha: solo la X o Escape
    case "toggle-project": {
      if (window.getSelection()?.toString()) return; // estaba seleccionando texto
      const id = el.dataset.id;
      if (S.ui.openProjects.has(id)) S.ui.openProjects.delete(id); else S.ui.openProjects.add(id);
      saveOpenProjects();
      return render(true);
    }
    case "sel":
      if (el.checked) S.ui.sel.add(el.dataset.id); else S.ui.sel.delete(el.dataset.id);
      return render(true);
    case "sel-all": {
      const ids = el.dataset.ids.split(",");
      if (el.checked) ids.forEach((id) => S.ui.sel.add(id)); else ids.forEach((id) => S.ui.sel.delete(id));
      return render(true);
    }
    case "bulk-clear": S.ui.sel.clear(); return render(true);
    case "bulk-delete": {
      const ids = [...S.ui.sel];
      if (!confirm(`¿Eliminar ${ids.length} ${ids.length === 1 ? "video" : "videos"}? Se pierde su historial. No se puede deshacer.`)) return;
      el.disabled = true;
      if (await mutate("bulkVideos", { ids, op: "delete" }, `${ids.length} ${ids.length === 1 ? "video eliminado" : "videos eliminados"}`)) { S.ui.sel.clear(); render(true); }
      return;
    }
    case "dialog": {
      const d = { kind: el.dataset.kind, id: el.dataset.id, client: el.dataset.client, project: el.dataset.project };
      if (d.kind === "user" && !d.id) d.password = randomPassword();
      S.dialog = d;
      return render(true);
    }
    case "dialog-close": S.dialog = null; render(true); if (S.pendingRender) render(); return;
    case "dialog-close-bg": return; // clic afuera no cierra: solo la X o Escape
    case "copy":
      navigator.clipboard?.writeText(el.dataset.text).then(() => toast("Copiado", "ok"));
      return;
    case "card-move":
      el.closest("details")?.removeAttribute("open");
      return moveVideo(el.dataset.id, el.dataset.to);
    case "archive-client": {
      const archived = el.dataset.archived === "1";
      if (archived && !confirm("¿Archivar este cliente? Deja de aparecer en listas y filtros. Sus videos se conservan.")) return;
      return mutate("archiveClient", { id: el.dataset.id, archived }, archived ? "Cliente archivado" : "Cliente restaurado");
    }
    case "delete-project":
      if (!confirm("¿Borrar este proyecto?")) return;
      if (await mutate("deleteProject", { id: el.dataset.id }, "Proyecto borrado")) { S.dialog = null; render(true); }
      return;
    case "tpl-add": {
      const ul = el.closest("form").querySelector(".tpl-list");
      ul.insertAdjacentHTML("beforeend", tplRow({ label: "", kind: "produccion", required: false }, ul.children.length));
      ul.lastElementChild.querySelector("input").focus();
      return;
    }
    case "tpl-del": el.closest("li").remove(); return;

    // --- Ficha del video ---
    case "v-tab": S.ui.videoTab = el.dataset.tab; return render(true);
    case "v-edit": S.ui.editVideo = true; return render(true);
    case "v-edit-cancel": S.ui.editVideo = false; return render(true);
    case "v-delete": {
      const v = S.idx.videos[vid];
      if (!confirm(`¿Borrar "${v?.title}"? Se pierde su historial. No se puede deshacer.`)) return;
      if (await mutate("deleteVideo", { id: vid }, "Video borrado")) closeVideo();
      return;
    }
    case "v-move": {
      const v = S.idx.videos[vid];
      const to = el.dataset.to;
      if (needsComment(v.status, to)) {
        S.ui.ask = { to };
        render(true);
        document.getElementById("ask-comment")?.focus();
        return;
      }
      el.disabled = true;
      return mutate("transition", { id: vid, to }, "Estado actualizado");
    }
    case "v-ask-cancel": S.ui.ask = null; return render(true);
    case "v-ask-confirm": {
      const comment = document.getElementById("ask-comment").value.trim();
      if (!comment) return toast("Escribí un comentario", "error");
      el.disabled = true;
      if (await mutate("transition", { id: vid, to: S.ui.ask.to, comment }, "Estado actualizado")) {
        delete S.drafts[`ask:${vid}`];
        S.ui.ask = null;
        render(true);
      }
      return;
    }
    case "v-save-work": {
      el.disabled = true;
      const payload = {
        id: vid,
        drive_url: document.getElementById("w-drive").value,
        edited_url: document.getElementById("w-edited").value,
        editor_notes: document.getElementById("w-notes").value,
      };
      if (await mutate("updateWork", payload, "Datos guardados")) {
        ["drive", "edited", "notes"].forEach((k) => delete S.drafts[`${k}:${vid}`]);
        render(true);
      }
      return;
    }
    case "v-toggle":
      el.disabled = true;
      return mutate("toggleChecklist", { id: vid, item_id: el.dataset.item, done: el.dataset.done === "1" });
    case "v-deliver":
      el.disabled = true;
      el.textContent = "Entregando...";
      return mutate("transition", { id: vid, to: "falta_revisar" }, "Video entregado. Ya le avisamos al admin.");
    case "v-comment": return sendComment(el);
    case "v-add-item": {
      const label = document.getElementById("ci-label").value.trim();
      if (!label) return;
      return mutate("addChecklistItem", { id: vid, label });
    }
    case "v-del-item": return mutate("removeChecklistItem", { id: vid, item_id: el.dataset.item });
  }
});

async function sendComment(el) {
  const vid = S.route.query.video;
  const body = document.getElementById("c-body").value.trim();
  if (!body) return;
  if (el) el.disabled = true;
  if (await mutate("addComment", { id: vid, body })) {
    delete S.drafts[`comment:${vid}`];
    render(true);
  }
}

// ---------------------------------------------------------------------------
// Formularios
// ---------------------------------------------------------------------------
document.addEventListener("submit", async (e) => {
  const form = e.target.closest("form[data-form]");
  if (!form) return;
  e.preventDefault();
  const fd = new FormData(form);
  const get = (k) => String(fd.get(k) ?? "").trim();
  const submit = document.querySelector(`button[form="${form.id}"]`) || form.querySelector('button[type="submit"]');
  if (submit) submit.disabled = true;
  const done = () => { if (submit) submit.disabled = false; };
  const kind = form.dataset.form;

  try {
    switch (kind) {
      case "login":
      case "setup": {
        const payload = { email: get("email"), password: String(fd.get("password")), name: get("name") };
        const data = await api(kind === "setup" ? "setupAdmin" : "login", payload);
        setToken(data.token);
        S.needsSetup = false;
        S.authMessage = "";
        await sync();
        go(S.data?.me.role === "admin" ? "/dashboard" : "/mi-espacio");
        return;
      }
      case "new-video": {
        const payload = {
          project_id: get("project_id"), count: Number(get("count") || 1), title: get("title"), editor_id: get("editor_id"),
          priority: get("priority"), due_date: get("due_date"), interval_days: Number(get("interval_days") || 0),
          platforms: fd.getAll("platforms"), source_url: get("source_url"), brief: get("brief"),
        };
        if (await mutate("createVideos", payload, payload.count > 1 ? `${payload.count} videos creados` : "Video creado")) { S.dialog = null; render(true); }
        return done();
      }
      case "client": {
        const socials = {};
        for (const [k, v] of fd.entries()) if (k.startsWith("social_")) socials[k.slice(7)] = String(v);
        const payload = { id: form.dataset.id || undefined, name: get("name"), brand: get("brand"), drive_root_url: get("drive_root_url"), notes: get("notes"), socials };
        const res = await mutate("saveClient", payload, form.dataset.id ? "Cliente actualizado" : "Cliente creado");
        if (res) {
          S.dialog = null;
          if (!form.dataset.id && res.saved_id) go(`/clientes/${res.saved_id}`);
          else render(true);
        }
        return done();
      }
      case "project": {
        const payload = {
          id: form.dataset.id || undefined, client_id: form.dataset.client, name: get("name"), description: get("description"),
          period_start: get("period_start"), period_end: get("period_end"), contracted: Number(get("contracted") || 0), status: get("status"),
        };
        if (await mutate("saveProject", payload, form.dataset.id ? "Proyecto actualizado" : "Proyecto creado")) { S.dialog = null; render(true); }
        return done();
      }
      case "client-editors":
        if (await mutate("setClientEditors", { id: form.dataset.id, editor_ids: fd.getAll("editor_ids") }, "Editores actualizados")) { S.dialog = null; render(true); }
        return done();
      case "user": {
        if (form.dataset.id) {
          const payload = { id: form.dataset.id, name: get("name"), role: get("role"), active: get("active") === "1", password: String(fd.get("password") || "") };
          if (await mutate("updateUser", payload, "Usuario actualizado")) { S.dialog = null; render(true); }
        } else {
          const payload = { name: get("name"), email: get("email"), password: String(fd.get("password")), role: get("role") };
          if (await mutate("createUser", payload)) { S.dialog = { kind: "user", created: { email: payload.email, password: payload.password } }; render(true); }
        }
        return done();
      }
      case "move-comment": {
        const d = S.dialog;
        const comment = get("comment");
        S.dialog = null;
        await moveVideo(d.id, d.to, d.position, comment);
        return;
      }
      case "edit-video": {
        const payload = {
          id: form.dataset.id, title: get("title"), project_id: get("project_id"), editor_id: get("editor_id"), due_date: get("due_date"),
          priority: get("priority"), platforms: fd.getAll("platforms"), source_url: get("source_url"), brief: get("brief"),
        };
        if (await mutate("updateVideo", payload, "Video actualizado")) { S.ui.editVideo = false; render(true); }
        return done();
      }
      case "profile":
        await mutate("updateProfile", { name: get("name"), whatsapp: get("whatsapp"), telegram: get("telegram") }, "Perfil guardado");
        return done();
      case "password": {
        if (fd.get("password") !== fd.get("confirm")) { toast("Las contraseñas nuevas no coinciden", "error"); return done(); }
        if (await mutate("changePassword", { current: String(fd.get("current")), password: String(fd.get("password")) }, "Contraseña actualizada")) form.reset();
        return done();
      }
      case "templates": {
        const templates = [...form.querySelectorAll(".tpl-row")].map((li) => ({
          label: li.querySelector('[name="label"]').value.trim(),
          kind: li.querySelector('[name="kind"]').value,
          required: li.querySelector('[name="required"]').checked,
        })).filter((x) => x.label);
        await mutate("saveTemplates", { templates }, "Checklist guardado. Se aplica a los videos nuevos.");
        return done();
      }
    }
  } catch (err) {
    if (kind === "login" || kind === "setup") {
      S.authMessage = err.message;
      render(true);
    } else toast(err.message, "error");
    done();
  }
});

// ---------------------------------------------------------------------------
// Escritura: borradores y filtros
// ---------------------------------------------------------------------------
let searchTimer;
document.addEventListener("input", (e) => {
  const t = e.target;
  t.closest?.("form[data-form]")?.setAttribute("data-touched", "1");
  if (t.dataset.draft) {
    S.drafts[t.dataset.draft] = t.value;
    // Actualiza botones de la entrega sin perder el foco.
    if (/^(drive|edited|notes):/.test(t.dataset.draft)) refreshDeliveryButtons();
  }
  if (t.dataset.filter === "q") {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => setQuery({ q: t.value, video: "" }), 300);
  }
});

function refreshDeliveryButtons() {
  const v = S.idx.videos[S.route.query.video];
  if (!v) return;
  const saveBtn = document.querySelector('[data-act="v-save-work"]');
  const deliver = document.querySelector('[data-act="v-deliver"]');
  const dirty = ["drive", "edited", "notes"].some((k) => {
    const key = `${k}:${v.id}`;
    const orig = { drive: v.drive_url, edited: v.edited_url, notes: v.editor_notes }[k] || "";
    return key in S.drafts && S.drafts[key].trim() !== orig;
  });
  if (saveBtn) saveBtn.disabled = !dirty;
  if (deliver && dirty) deliver.disabled = true;
}

document.addEventListener("change", async (e) => {
  const t = e.target;
  if (t.dataset.bulk) {
    const op = t.dataset.bulk;
    const value = t.value;
    if ((op === "editor" && value === "__") || (op !== "editor" && op !== "due" && !value)) return;
    const ids = [...S.ui.sel];
    const n = `${ids.length} ${ids.length === 1 ? "video" : "videos"}`;
    if (op === "status" && !confirm(`¿Pasar ${n} a “${STATUS[value].label}”? El cambio es directo: no pide link de Drive, backup ni comentario.`)) return render(true);
    t.disabled = true;
    const msg = { editor: "Editor asignado", status: "Estado actualizado", priority: "Prioridad actualizada", due: "Fecha actualizada" }[op];
    await mutate("bulkVideos", { ids, op, value }, `${msg} en ${n}`);
    return;
  }
  if (t.dataset.filter && t.dataset.filter !== "q") setQuery({ [t.dataset.filter]: t.value, video: "" });
});

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    if (S.dialog) { S.dialog = null; return render(true); }
    if (S.route.query.video) return closeVideo();
    if (S.ui.notifOpen || S.ui.menuOpen) { S.ui.notifOpen = S.ui.menuOpen = false; return render(true); }
  }
  if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && e.target.id === "c-body") sendComment();
  if (e.key === "Enter" && e.target.matches(".vcard")) openVideo(e.target.dataset.open);
  if ((e.key === "Enter" || e.key === " ") && e.target.matches(".project-head.toggle")) { e.preventDefault(); e.target.click(); }
});

// Mientras el botón del mouse está apretado no se redibuja nada: si no, el clic en
// «Guardar» se perdía porque el botón se reemplazaba entre apretar y soltar.
document.addEventListener("pointerdown", () => { S.pointerDown = true; }, true);
const releasePointer = () => {
  if (!S.pointerDown) return;
  S.pointerDown = false;
  setTimeout(() => { if (S.pendingRender) render(); }, 50);
};
document.addEventListener("pointerup", releasePointer, true);
document.addEventListener("pointercancel", releasePointer, true);
window.addEventListener("blur", releasePointer);

document.addEventListener("focusout", () => {
  setTimeout(() => { if (S.pendingRender) render(); }, 0);
});

// ---------------------------------------------------------------------------
// Arrastrar y soltar en el tablero
// ---------------------------------------------------------------------------
let dragId = null;
document.addEventListener("dragstart", (e) => {
  const card = e.target.closest?.(".vcard");
  if (!card) return;
  dragId = card.dataset.id;
  S.dragging = true;
  e.dataTransfer.effectAllowed = "move";
  e.dataTransfer.setData("text/plain", dragId);
  requestAnimationFrame(() => card.classList.add("dragging"));
  const v = S.idx.videos[dragId];
  document.querySelectorAll(".kcol").forEach((col) => {
    const s = col.dataset.status;
    if (s !== v.status && !canMove(S.data.me.role, v.status, s)) col.classList.add("blocked");
  });
});

document.addEventListener("dragover", (e) => {
  const col = e.target.closest?.(".kcol");
  if (!col || !dragId || col.classList.contains("blocked")) return;
  e.preventDefault();
  document.querySelectorAll(".kcol.over").forEach((c) => c !== col && c.classList.remove("over"));
  col.classList.add("over");
});

document.addEventListener("drop", (e) => {
  const col = e.target.closest?.(".kcol");
  if (!col || !dragId) return;
  e.preventDefault();
  const to = col.dataset.status;
  const cards = [...col.querySelectorAll(".vcard")].filter((c) => c.dataset.id !== dragId);
  const after = cards.findIndex((c) => e.clientY < c.getBoundingClientRect().top + c.offsetHeight / 2);
  const idx = after === -1 ? cards.length : after;
  const pos = (i) => S.idx.videos[cards[i]?.dataset.id]?.position;
  const position = positionBetween(pos(idx - 1), pos(idx));
  const id = dragId;
  endDrag();
  const v = S.idx.videos[id];
  if (to === v.status) {
    v.position = position;
    render(true);
    api("setPosition", { id, position }).catch((err) => toast(err.message, "error"));
  } else {
    moveVideo(id, to, position);
  }
});

function endDrag() {
  dragId = null;
  S.dragging = false;
  document.querySelectorAll(".kcol").forEach((c) => c.classList.remove("over", "blocked"));
  document.querySelectorAll(".vcard.dragging").forEach((c) => c.classList.remove("dragging"));
}
document.addEventListener("dragend", () => {
  endDrag();
  if (S.pendingRender) render();
});

// ---------------------------------------------------------------------------
// Arranque
// ---------------------------------------------------------------------------
window.addEventListener("hashchange", () => {
  const prevVideo = S.route.query.video;
  S.route = parseHash();
  if (S.route.query.video !== prevVideo) {
    S.ui.videoTab = null;
    S.ui.editVideo = false;
    S.ui.ask = null;
  }
  S.ui.notifOpen = S.ui.menuOpen = false;
  render(true);
});

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && S.data) sync(true);
});

async function boot() {
  const theme = localStorage.getItem("frameops.theme") || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
  document.documentElement.dataset.theme = theme;
  if (!configured()) return render(true);
  app.innerHTML = `<div class="auth"><p class="muted small">Cargando…</p></div>`;
  if (S.token) {
    await sync();
    if (S.data) return;
  }
  try {
    const st = await api("status");
    S.needsSetup = st.needsSetup;
  } catch (e) {
    S.authMessage = e.message;
  }
  render(true);
}

let lastPoll = 0;
function pollNow() {
  if (document.visibilityState !== "visible" || !S.data || !S.token) return;
  lastPoll = Date.now();
  sync(true);
}
setInterval(() => {
  if (Date.now() - lastPoll >= (isLive() ? POLL_LIVE_MS : POLL_MS)) pollNow();
}, 1000);
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") pollNow(); });
startRealtime(pollNow);

boot();
