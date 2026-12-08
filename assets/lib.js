// Utilidades puras: constantes, formato, métricas e íconos.

export const STATUSES = [
  { value: "pendiente_edicion", label: "Pendiente de edición", short: "Pendiente", color: "var(--st-pendiente)" },
  { value: "en_edicion", label: "En edición", short: "En edición", color: "var(--st-edicion)" },
  { value: "falta_revisar", label: "Falta por revisar", short: "Por revisar", color: "var(--st-revisar)" },
  { value: "falta_aprobar", label: "Falta por aprobar", short: "Por aprobar", color: "var(--st-aprobar)" },
  { value: "aprobado", label: "Aprobado", short: "Aprobado", color: "var(--st-aprobado)" },
  { value: "entregado", label: "Entregado", short: "Entregado", color: "var(--st-entregado)" },
  { value: "rechazado", label: "Rechazado", short: "Rechazado", color: "var(--st-rechazado)" },
];
export const STATUS = Object.fromEntries(STATUSES.map((s) => [s.value, s]));
export const BOARD_STATUSES = STATUSES.slice(0, 6).map((s) => s.value);
export const OPEN_FOR_EDITOR = ["pendiente_edicion", "en_edicion"];
export const DONE = ["aprobado", "entregado"];
export const IN_REVIEW = ["falta_revisar", "falta_aprobar"];

export const PRIORITIES = [
  { value: "baja", label: "Baja", color: "var(--pr-baja)" },
  { value: "media", label: "Media", color: "var(--pr-media)" },
  { value: "alta", label: "Alta", color: "var(--pr-alta)" },
  { value: "urgente", label: "Urgente", color: "var(--pr-urgente)" },
];
export const PRIORITY = Object.fromEntries(PRIORITIES.map((p) => [p.value, p]));
export const PRIORITY_ORDER = { urgente: 0, alta: 1, media: 2, baja: 3 };

export const PLATFORMS = [
  { value: "instagram_reel", label: "Instagram Reel", short: "IG Reel" },
  { value: "instagram_story", label: "Instagram Story", short: "IG Story" },
  { value: "tiktok", label: "TikTok", short: "TikTok" },
  { value: "youtube_shorts", label: "YouTube Shorts", short: "Shorts" },
  { value: "youtube", label: "YouTube", short: "YouTube" },
  { value: "facebook", label: "Facebook", short: "Facebook" },
  { value: "linkedin", label: "LinkedIn", short: "LinkedIn" },
  { value: "otro", label: "Otra", short: "Otra" },
];
export const PLATFORM = Object.fromEntries(PLATFORMS.map((p) => [p.value, p]));

export const PROJECT_STATUSES = [
  { value: "activo", label: "Activo" },
  { value: "pausado", label: "Pausado" },
  { value: "cerrado", label: "Cerrado" },
];

export const SOCIALS = [
  { key: "instagram", label: "Instagram", base: "https://instagram.com/" },
  { key: "tiktok", label: "TikTok", base: "https://tiktok.com/@" },
  { key: "youtube", label: "YouTube", base: "https://youtube.com/@" },
  { key: "facebook", label: "Facebook", base: "https://facebook.com/" },
  { key: "linkedin", label: "LinkedIn", base: "https://linkedin.com/company/" },
  { key: "web", label: "Web", base: "https://" },
];

// Espejo de las reglas del servidor (Code.gs). El servidor es el que decide.
const EDITOR_MOVES = ["pendiente_edicion>en_edicion", "en_edicion>falta_revisar"];
const ADMIN_MOVES = [
  "falta_revisar>falta_aprobar", "falta_revisar>en_edicion", "falta_revisar>rechazado",
  "falta_aprobar>aprobado", "falta_aprobar>en_edicion", "falta_aprobar>rechazado",
  "aprobado>entregado",
  "en_edicion>pendiente_edicion", "aprobado>falta_aprobar", "entregado>aprobado", "rechazado>pendiente_edicion",
];
export function canMove(role, from, to) {
  const k = `${from}>${to}`;
  return EDITOR_MOVES.includes(k) || (role === "admin" && ADMIN_MOVES.includes(k));
}
export function targetsFor(role, from) {
  return STATUSES.map((s) => s.value).filter((to) => to !== from && canMove(role, from, to));
}
export function needsComment(from, to) {
  return to === "rechazado" || (to === "en_edicion" && (from === "falta_revisar" || from === "falta_aprobar"));
}
export const MOVE_LABEL = {
  "pendiente_edicion>en_edicion": "Empezar edición",
  "en_edicion>falta_revisar": "Entregar para revisión",
  "falta_revisar>falta_aprobar": "Todo en orden",
  "falta_revisar>en_edicion": "Pedir cambios",
  "falta_revisar>rechazado": "Rechazar",
  "falta_aprobar>aprobado": "Aprobar video",
  "falta_aprobar>en_edicion": "Pedir cambios",
  "falta_aprobar>rechazado": "Rechazar video",
  "aprobado>entregado": "Marcar como entregado",
  "en_edicion>pendiente_edicion": "Volver a pendiente",
  "aprobado>falta_aprobar": "Deshacer aprobación",
  "entregado>aprobado": "Deshacer entrega",
  "rechazado>pendiente_edicion": "Reabrir video",
};

// ---------------------------------------------------------------------------
// Texto seguro
// ---------------------------------------------------------------------------
export function esc(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Solo links http(s): evita javascript: en href. */
export function safeUrl(url) {
  const s = String(url ?? "").trim();
  return /^https?:\/\//i.test(s) ? s : "";
}

// ---------------------------------------------------------------------------
// Fechas (la agencia está en Córdoba)
// ---------------------------------------------------------------------------
export const TZ = "America/Argentina/Cordoba";
const dayFmt = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" });
export const localDay = (iso) => (iso ? dayFmt.format(new Date(iso)) : "");
export const todayISO = () => dayFmt.format(new Date());

const MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const DAYS = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];

function parseDay(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12));
}
export function addDays(iso, n) {
  const d = parseDay(iso);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export function diffDays(a, b) {
  return Math.round((parseDay(a) - parseDay(b)) / 864e5);
}
export function fmtDay(iso, withWeekday = false) {
  if (!iso) return "—";
  const d = parseDay(iso.slice(0, 10));
  const base = `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
  return withWeekday ? `${DAYS[d.getUTCDay()]} ${base}` : base;
}
export function fmtDateTime(iso) {
  if (!iso) return "—";
  return new Intl.DateTimeFormat("es-AR", { timeZone: TZ, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
}
export function timeAgo(iso) {
  if (!iso) return "—";
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "recién";
  if (s < 3600) return `hace ${Math.floor(s / 60)} min`;
  if (s < 86400) return `hace ${Math.floor(s / 3600)} h`;
  const d = Math.floor(s / 86400);
  return d === 1 ? "hace 1 día" : d < 30 ? `hace ${d} días` : fmtDay(localDay(iso));
}
export function isOverdue(v) {
  return Boolean(v.due_date && OPEN_FOR_EDITOR.includes(v.status) && v.due_date < todayISO());
}
export function dueLabel(due) {
  if (!due) return "Sin fecha";
  const d = diffDays(due, todayISO());
  if (d === 0) return "Vence hoy";
  if (d === 1) return "Vence mañana";
  if (d === -1) return "Venció ayer";
  if (d < 0) return `Venció hace ${-d} días`;
  if (d < 7) return `Vence en ${d} días`;
  return fmtDay(due);
}
export function weekStart(iso = todayISO()) {
  const d = parseDay(iso);
  const dow = (d.getUTCDay() + 6) % 7; // lunes = 0
  return addDays(iso, -dow);
}
export const monthStart = (iso = todayISO()) => iso.slice(0, 8) + "01";
export function addMonths(iso, n) {
  const [y, m] = iso.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 10);
}
export const monthLabel = (iso) => MONTHS[Number(iso.slice(5, 7)) - 1];

export function drivePath(clientName) {
  const now = new Date();
  const parts = new Intl.DateTimeFormat("es-AR", { timeZone: TZ, month: "long", day: "2-digit" }).formatToParts(now);
  const month = parts.find((p) => p.type === "month").value.toUpperCase();
  const day = parts.find((p) => p.type === "day").value;
  const mm = todayISO().slice(5, 7);
  return `${String(clientName || "CLIENTE").toUpperCase()} / ${mm} - ${month} / ${day} / VIDEOS EDITADOS`;
}

export function positionBetween(before, after) {
  if (before === undefined && after === undefined) return Date.now() / 1000;
  if (before === undefined) return after - 1;
  if (after === undefined) return before + 1;
  return (before + after) / 2;
}

export function initials(name) {
  return String(name || "?").split(/[\s@.]+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join("");
}
export function hue(name) {
  let h = 0;
  for (const ch of String(name)) h = (h * 31 + ch.charCodeAt(0)) | 0;
  return Math.abs(h) % 360;
}

// ---------------------------------------------------------------------------
// Métricas
// ---------------------------------------------------------------------------
const between = (day, from, to) => Boolean(day && day >= from && (!to || day < to));

export function adminKpis(videos) {
  const count = (s) => videos.filter((v) => v.status === s).length;
  const week = weekStart();
  return {
    pendientes: count("pendiente_edicion"),
    enEdicion: count("en_edicion"),
    porRevisar: count("falta_revisar"),
    porAprobar: count("falta_aprobar"),
    aprobados: count("aprobado"),
    entregados: count("entregado"),
    atrasados: videos.filter(isOverdue).length,
    terminadosSemana: videos.filter((v) => between(localDay(v.approved_at), week)).length,
  };
}

export function weeklyProduction(videos, weeks = 12) {
  const current = weekStart();
  return Array.from({ length: weeks }, (_, i) => {
    const from = addDays(current, -7 * (weeks - 1 - i));
    const to = addDays(from, 7);
    return {
      label: fmtDay(from),
      a: videos.filter((v) => between(localDay(v.first_submitted_at), from, to)).length,
      b: videos.filter((v) => between(localDay(v.approved_at), from, to)).length,
    };
  });
}

export function monthlyByEditor(videos, editors, months = 6) {
  const current = monthStart();
  return Array.from({ length: months }, (_, i) => {
    const from = addMonths(current, -(months - 1 - i));
    const to = addMonths(from, 1);
    const values = {};
    editors.forEach((e) => {
      values[e.id] = videos.filter((v) => v.editor_id === e.id && between(localDay(v.first_submitted_at), from, to)).length;
    });
    return { label: monthLabel(from), values };
  });
}

export function editorStats(videos) {
  const week = weekStart();
  const month = monthStart();
  const submitted = videos.filter((v) => v.first_submitted_at);
  const timed = submitted.filter((v) => v.started_at);
  const avg = timed.length
    ? timed.reduce((a, v) => a + (new Date(v.first_submitted_at) - new Date(v.started_at)) / 36e5, 0) / timed.length
    : null;
  const withDue = submitted.filter((v) => v.due_date);
  const onTime = withDue.filter((v) => localDay(v.first_submitted_at) <= v.due_date).length;
  return {
    pendientes: videos.filter((v) => v.status === "pendiente_edicion").length,
    enEdicion: videos.filter((v) => v.status === "en_edicion" && !v.revision_count).length,
    conCambios: videos.filter((v) => v.status === "en_edicion" && v.revision_count > 0).length,
    enRevision: videos.filter((v) => IN_REVIEW.includes(v.status)).length,
    completados: videos.filter((v) => DONE.includes(v.status)).length,
    atrasados: videos.filter(isOverdue).length,
    semana: submitted.filter((v) => between(localDay(v.first_submitted_at), week)).length,
    mes: submitted.filter((v) => between(localDay(v.first_submitted_at), month)).length,
    horas: avg,
    aTiempo: onTime,
    tarde: withDue.length - onTime,
    pctATiempo: withDue.length ? Math.round((onTime / withDue.length) * 100) : null,
    revisiones: submitted.length ? submitted.reduce((a, v) => a + (v.revision_count || 0), 0) / submitted.length : null,
  };
}

export function fmtHours(h) {
  if (h === null || h === undefined) return "—";
  if (h < 1) return `${Math.round(h * 60)} min`;
  if (h < 48) return `${h.toFixed(1).replace(".", ",")} h`;
  return `${(h / 24).toFixed(1).replace(".", ",")} días`;
}

// ---------------------------------------------------------------------------
// Íconos (trazos al estilo Lucide)
// ---------------------------------------------------------------------------
const P = {
  dashboard: '<rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/>',
  board: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 3v18M15 3v18"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  checks: '<path d="M18 6 7 17l-5-5"/><path d="m22 10-7.5 7.5L13 16"/>',
  briefcase: '<rect x="2" y="7" width="20" height="14" rx="2"/><path d="M16 7V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
  settings: '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  more: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
  calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
  alert: '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4M12 17h.01"/>',
  rotate: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>',
  folder: '<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
  external: '<path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
  send: '<path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/>',
  play: '<polygon points="6 3 20 12 6 21 6 3"/>',
  thumb: '<path d="M7 10v12M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88Z"/>',
  trash: '<path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
  pencil: '<path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/>',
  search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/>',
  moon: '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>',
  spark: '<path d="M12 3l2.2 6.8L21 12l-6.8 2.2L12 21l-2.2-6.8L3 12l6.8-2.2Z"/>',
  archive: '<rect x="2" y="3" width="20" height="5" rx="1"/><path d="M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8M10 12h4"/>',
  chevronRight: '<path d="m9 18 6-6-6-6"/>',
  arrowLeft: '<path d="m12 19-7-7 7-7M19 12H5"/>',
  refresh: '<path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16"/><path d="M16 16h5v5"/>',
};
export function icon(name, size = 16, cls = "") {
  return `<svg class="ic ${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[name] || ""}</svg>`;
}
