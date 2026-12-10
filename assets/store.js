// Estado global, conexión con el backend y avisos en pantalla.
import { esc } from "./lib.js";

const TOKEN_KEY = "frameops.token";
const OPEN_KEY = "frameops.openProjects";

function loadOpenProjects() {
  try { return new Set(JSON.parse(localStorage.getItem(OPEN_KEY) || "[]")); } catch { return new Set(); }
}
export function saveOpenProjects() {
  try { localStorage.setItem(OPEN_KEY, JSON.stringify([...S.ui.openProjects])); } catch { /* sin almacenamiento */ }
}

export const S = {
  token: localStorage.getItem(TOKEN_KEY) || "",
  data: null, // respuesta de "sync": todo lo que el usuario puede ver
  idx: { users: {}, clients: {}, projects: {}, videos: {} },
  route: { path: "/", params: {}, query: {} },
  dialog: null, // { kind, ...params }
  ui: { videoTab: null, editVideo: false, ask: null, notifOpen: false, menuOpen: false, sel: new Set(), openProjects: loadOpenProjects() },
  drafts: {}, // textos a medio escribir que sobreviven a un re-render
  dragging: false,
  pointerDown: false,
  mutations: 0,
  pendingRender: false,
  seenNotifs: null,
  needsSetup: false,
};

export function apiUrl() {
  return (window.FRAME_OPS_CONFIG && window.FRAME_OPS_CONFIG.apiUrl) || "";
}

export function configured() {
  const u = apiUrl();
  return /^https?:\/\//.test(u);
}

export function setToken(token) {
  S.token = token || "";
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

export function setData(data) {
  if (!data || !data.videos) return;
  S.data = data;
  if (data.version) S.version = data.version;
  const by = (list) => Object.fromEntries(list.map((x) => [x.id, x]));
  S.idx = { users: by(data.users), clients: by(data.clients), projects: by(data.projects), videos: by(data.videos) };
}

/** Llama a una acción del Apps Script. Devuelve data o lanza Error con el mensaje. */
export async function api(action, payload = {}) {
  let res;
  try {
    // text/plain evita el preflight CORS que Apps Script no soporta.
    res = await fetch(apiUrl(), {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ action, token: S.token, ...payload }),
      redirect: "follow",
    });
  } catch {
    throw new Error("No hay conexión con el servidor. Revisá tu internet.");
  }
  let body;
  try {
    body = await res.json();
  } catch {
    throw new Error("El servidor respondió algo inesperado. Revisá la URL en config.js.");
  }
  if (!body.ok) {
    if (body.error === "SESION_VENCIDA") {
      setToken("");
      S.data = null;
      location.hash = "#/login";
      render(true);
      throw new Error("Tu sesión venció. Volvé a entrar.");
    }
    throw new Error(body.error || "Error desconocido");
  }
  return body.data;
}

/** Acción que modifica datos: actualiza el estado con la respuesta y re-renderiza. */
// Indicador «Guardando…» mientras el servidor procesa un cambio.
let saving = 0;
function setSaving(delta) {
  saving = Math.max(0, saving + delta);
  let pill = document.getElementById("saving-pill");
  if (!pill) {
    pill = document.createElement("div");
    pill.id = "saving-pill";
    pill.setAttribute("role", "status");
    pill.innerHTML = '<span class="spin"></span>Guardando…';
    document.body.appendChild(pill);
  }
  pill.classList.toggle("on", saving > 0);
}

export async function mutate(action, payload, success) {
  S.mutations++;
  setSaving(1);
  try {
    const data = await api(action, payload);
    if (data && data.videos) setData(data);
    if (success) toast(success, "ok");
    render(true);
    return data ?? true;
  } catch (e) {
    toast(e.message, "error");
    return null;
  } finally {
    S.mutations++;
    setSaving(-1);
  }
}

// ---------------------------------------------------------------------------
// Render (lo define app.js)
// ---------------------------------------------------------------------------
let renderer = () => {};
export function setRenderer(fn) {
  renderer = fn;
}

function typing() {
  const el = document.activeElement;
  return el && ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName);
}

/** force=false (sincronización de fondo): no interrumpe si estás escribiendo o arrastrando. */
export function render(force = false) {
  if (!force && (S.dragging || S.pointerDown || typing() || S.dialog)) {
    S.pendingRender = true;
    return;
  }
  S.pendingRender = false;
  renderer();
}

// ---------------------------------------------------------------------------
// Toasts
// ---------------------------------------------------------------------------
export function toast(message, type = "info", action) {
  const box = document.getElementById("toasts");
  if (!box) return;
  const el = document.createElement("div");
  el.className = `toast toast-${type}`;
  el.innerHTML = `<span>${esc(message)}</span>${action ? `<button class="toast-btn">${esc(action.label)}</button>` : ""}`;
  if (action) el.querySelector("button").addEventListener("click", () => { action.onClick(); el.remove(); });
  box.appendChild(el);
  setTimeout(() => el.classList.add("out"), 4200);
  setTimeout(() => el.remove(), 4600);
}

// ---------------------------------------------------------------------------
// Navegación por hash: #/tablero?video=ID&cliente=ID
// ---------------------------------------------------------------------------
export function parseHash() {
  const raw = location.hash.replace(/^#/, "") || "/";
  const [path, qs] = raw.split("?");
  const query = Object.fromEntries(new URLSearchParams(qs || ""));
  return { path: path || "/", query };
}

export function go(path, query = {}) {
  const qs = new URLSearchParams(Object.entries(query).filter(([, v]) => v !== "" && v !== undefined && v !== null)).toString();
  location.hash = "#" + path + (qs ? "?" + qs : "");
}

export function setQuery(patch) {
  const { path, query } = parseHash();
  go(path, { ...query, ...patch });
}
