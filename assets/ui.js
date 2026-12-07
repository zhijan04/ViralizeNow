// Piezas de interfaz reutilizables (devuelven HTML).
import { S } from "./store.js";
import { PRIORITY, STATUS, esc, hue, icon, initials } from "./lib.js";

export const userName = (id) => {
  const u = id ? S.idx.users[id] : null;
  return u ? u.name || u.email : id ? "Usuario" : "Sin asignar";
};

export function avatar(name, size = 24, extra = "") {
  return `<span class="avatar ${extra}" title="${esc(name)}" style="width:${size}px;height:${size}px;font-size:${Math.max(9, size * 0.4)}px;background:hsl(${hue(name)} 55% 52%)">${esc(initials(name))}</span>`;
}

export function statusBadge(status) {
  const s = STATUS[status];
  return `<span class="status" style="--c:${s.color}"><i></i>${esc(s.label)}</span>`;
}

export function priorityBadge(p) {
  const x = PRIORITY[p] || PRIORITY.media;
  return `<span class="prio" style="--c:${x.color}">${esc(x.label)}</span>`;
}

export function badge(text, cls = "") {
  return `<span class="badge ${cls}">${text}</span>`;
}

export function pageHeader(title, description = "", actions = "") {
  return `<div class="page-head"><div><h1>${esc(title)}</h1>${description ? `<p>${esc(description)}</p>` : ""}</div>${actions ? `<div class="page-actions">${actions}</div>` : ""}</div>`;
}

export function card(inner, cls = "") {
  return `<section class="card ${cls}">${inner}</section>`;
}

export function cardHead(title, description = "", action = "") {
  return `<div class="card-head"><div><h3>${title}</h3>${description ? `<p>${esc(description)}</p>` : ""}</div>${action}</div>`;
}

export function kpi(label, value, { color, href, danger, hint } = {}) {
  const inner = `<div class="kpi-label">${color ? `<i style="background:${color}"></i>` : ""}${esc(label)}</div><div class="kpi-value ${danger && Number(value) > 0 ? "danger" : ""}">${esc(value)}</div>${hint ? `<div class="kpi-hint">${esc(hint)}</div>` : ""}`;
  return href ? `<a class="kpi link" href="${href}">${inner}</a>` : `<div class="kpi">${inner}</div>`;
}

export function empty(title, description = "", action = "") {
  return `<div class="empty"><p class="empty-title">${esc(title)}</p>${description ? `<p class="empty-desc">${esc(description)}</p>` : ""}${action}</div>`;
}

export function progress(value, max) {
  const pct = max > 0 ? Math.min(100, Math.round((value / max) * 100)) : 0;
  return `<div class="progress"><div style="width:${pct}%"></div></div>`;
}

export function btn(label, attrs = "", variant = "primary", iconName = "") {
  return `<button type="button" class="btn btn-${variant}" ${attrs}>${iconName ? icon(iconName, 15) : ""}${label}</button>`;
}

export function options(list, selected, placeholder) {
  return (
    (placeholder !== undefined ? `<option value="">${esc(placeholder)}</option>` : "") +
    list.map((o) => `<option value="${esc(o.value)}" ${String(o.value) === String(selected ?? "") ? "selected" : ""}>${esc(o.label)}</option>`).join("")
  );
}

export function field(label, control, hint = "", cls = "") {
  return `<label class="field ${cls}"><span class="field-label">${esc(label)}</span>${control}${hint ? `<span class="field-hint">${hint}</span>` : ""}</label>`;
}

/** Link a la ficha del video sobre la página actual. */
export function videoHref(id) {
  const { path, query } = S.route;
  const qs = new URLSearchParams({ ...query, video: id }).toString();
  return `#${path}?${qs}`;
}

// ---------------------------------------------------------------------------
// Gráficos simples en HTML/SVG
// ---------------------------------------------------------------------------
export function hbars(rows, { colorOf } = {}) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  if (!rows.length) return empty("Sin datos todavía");
  return `<div class="hbars">${rows
    .map(
      (r) => `<div class="hbar"><span class="hbar-label" title="${esc(r.label)}">${esc(r.label)}</span><span class="hbar-track"><span class="hbar-fill" style="width:${(r.value / max) * 100}%;background:${colorOf ? colorOf(r) : "var(--primary)"}"></span></span><span class="hbar-value">${r.value}</span></div>`,
    )
    .join("")}</div>`;
}

/** Barras verticales agrupadas: rows = [{label, values:[n,...]}], series = [{name,color}] */
export function vbars(rows, series) {
  const max = Math.max(2, ...rows.flatMap((r) => r.values));
  const ticks = [max, Math.round(max / 2), 0];
  return `<div class="vchart">
    <div class="vchart-axis">${ticks.map((t) => `<span>${t}</span>`).join("")}</div>
    <div class="vchart-plot">${rows
      .map(
        (r) => `<div class="vgroup" title="${esc(r.label)}: ${r.values.map((v, i) => `${series[i].name} ${v}`).join(" · ")}">
          <div class="vgroup-bars">${r.values.map((v, i) => `<span style="height:${(v / max) * 100}%;background:${series[i].color}"></span>`).join("")}</div>
          <div class="vgroup-label">${esc(r.label)}</div>
        </div>`,
      )
      .join("")}</div>
  </div>
  <div class="legend">${series.map((s) => `<span><i style="background:${s.color}"></i>${esc(s.name)}</span>`).join("")}</div>`;
}

export const SERIES_COLORS = ["var(--c1)", "var(--c2)", "var(--c3)", "var(--c4)", "var(--c5)", "var(--c6)"];
