// Поиск: игроки, номер задачи, дебюты и партии, видео.
import { html, $ } from "./common.js";
import { findPuzzle, themeName } from "./puzzles.js";
import { loadVideos } from "./videos.js";
import { loadOpeningsDb } from "./openings.js";
import { searchAccounts, isConfigured, errorText } from "./community.js";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export async function renderSearch(view, parts = []) {
  const initial = parts[0] ? decodeURIComponent(parts[0]) : "";
  view.append(html(`
    <section>
      <div class="page-title"><h1>Поиск</h1></div>
      <form id="sform" class="search-form">
        <input class="input" id="q" type="search" autocomplete="off" value="${esc(initial)}"
          placeholder="Игрок, номер задачи, дебют или видео">
      </form>
      <p class="muted small">Номер задачи показан на странице задачи под заголовком, например <code>00sHx</code>.</p>
      <div id="results" class="search-results"></div>
    </section>`));
  const input = $("#q", view);
  const results = $("#results", view);
  let alive = true;
  let timer = null;
  let seq = 0;

  const section = (title, body) => `<h2 class="search-h">${title}</h2>${body}`;

  async function run() {
    const q = input.value.trim();
    const my = ++seq;
    if (!q) { results.innerHTML = ""; return; }
    results.innerHTML = `<div class="loading">Ищем…</div>`;
    const lower = q.toLowerCase();
    const parts = [];

    // Задача по номеру
    if (/^[A-Za-z0-9]{3,8}$/.test(q)) {
      try {
        const p = await findPuzzle(q);
        if (!alive || my !== seq) return;
        if (p) {
          const themes = p.themes.trim().split(" ").filter(Boolean).slice(0, 3).map(themeName).join(", ");
          parts.push(section("Задача", `<a class="list-item" href="#/puzzles/${encodeURIComponent(p.id)}">
            <span><b>Задача ${esc(p.id)}</b> <span class="meta">${esc(themes)}</span></span>
            <span class="meta">рейтинг ${p.rating}</span></a>`));
        }
      } catch { /* база задач не загрузилась — пропускаем */ }
    }

    // Игроки
    if (isConfigured() && /^[A-Za-z0-9_]{2,20}$/.test(q)) {
      try {
        const people = await searchAccounts(q);
        if (!alive || my !== seq) return;
        if (people.length) {
          parts.push(section("Игроки", `<div class="list">${people.map((u) => `
            <a class="list-item" href="#/account/${encodeURIComponent(u.key)}"><b>${esc(u.name)}</b><span class="meta">профиль</span></a>`).join("")}</div>`));
        }
      } catch (err) {
        parts.push(section("Игроки", `<p class="status-line bad">${esc(errorText(err))}</p>`));
      }
    }

    // Дебюты и партии
    try {
      const cols = await loadOpeningsDb();
      if (!alive || my !== seq) return;
      const hits = [];
      for (const c of cols) {
        c.games.forEach((g, idx) => {
          const hay = [g.title, g.white, g.black, g.event, g.eco, c.title].join(" ").toLowerCase();
          if (hay.includes(lower)) hits.push({ col: c, g, idx });
        });
      }
      if (hits.length) {
        const shown = hits.slice(0, 25);
        parts.push(section(`Дебюты и партии <span class="muted small">(${hits.length})</span>`, `<div class="list">${shown.map(({ col, g, idx }) => `
          <a class="list-item" href="#/openings/${encodeURIComponent(col.id)}/${idx}">
            <span><b>${esc(g.white || "?")} — ${esc(g.black || "?")}</b> <span class="meta">${esc(g.eco || "")}${g.result ? " · " + esc(g.result) : ""}</span></span>
            <span class="meta">${esc(col.title)}</span></a>`).join("")}</div>`));
      }
    } catch { /* пропускаем */ }

    // Видео
    try {
      const videos = await loadVideos();
      if (!alive || my !== seq) return;
      const vids = videos.filter((v) => `${v.title || ""} ${v.note || ""}`.toLowerCase().includes(lower));
      if (vids.length) {
        parts.push(section("Видео", `<div class="list">${vids.map((v) => `
          <a class="list-item" href="#/videos"><b>${esc(v.title)}</b><span class="meta">${esc(v.note || "")}</span></a>`).join("")}</div>`));
      }
    } catch { /* пропускаем */ }

    if (!alive || my !== seq) return;
    results.innerHTML = parts.length ? parts.join("") : `<div class="empty">Ничего не нашли по запросу «${esc(q)}».</div>`;
  }

  $("#sform", view).addEventListener("submit", (e) => { e.preventDefault(); clearTimeout(timer); run(); });
  input.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(run, 350); });
  if (initial) run();

  return {
    cleanup() {
      alive = false;
      clearTimeout(timer);
    },
  };
}
