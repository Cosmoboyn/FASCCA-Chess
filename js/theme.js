// Оформление: цвет досок и акцентный цвет кнопок. Выбор запоминается в браузере.
import { loadState, saveState, html, $ } from "./common.js";

const KEY = "fascca.theme";

export const BOARDS = [
  { id: "wood", name: "Дерево", light: "#e8d9b5", dark: "#a77f57" },
  { id: "classic", name: "Классика", light: "#eeeed2", dark: "#769656" },
  { id: "ice", name: "Лёд", light: "#dfe6ea", dark: "#8aa1ae" },
  { id: "stone", name: "Камень", light: "#dadada", dark: "#7a7a7a" },
  { id: "night", name: "Ночь", light: "#5d6876", dark: "#2c323c" },
];

export const ACCENTS = [
  { id: "gold", name: "Золото", color: "#c9a227", light: "#e0bd52" },
  { id: "emerald", name: "Изумруд", color: "#3fb68b", light: "#65d1a6" },
  { id: "ocean", name: "Океан", color: "#4aa3df", light: "#7cc0ef" },
  { id: "ruby", name: "Рубин", color: "#d9534f", light: "#ea7b77" },
  { id: "lilac", name: "Сирень", color: "#a78bfa", light: "#c4b2fb" },
];

function current() {
  return loadState(KEY, { board: "wood", accent: "gold" });
}

export function applyTheme(t = current()) {
  const b = BOARDS.find((x) => x.id === t.board) || BOARDS[0];
  const a = ACCENTS.find((x) => x.id === t.accent) || ACCENTS[0];
  const root = document.documentElement.style;
  root.setProperty("--light-sq", b.light);
  root.setProperty("--dark-sq", b.dark);
  root.setProperty("--accent", a.color);
  root.setProperty("--accent-2", a.light);
}

export function initTheme() {
  applyTheme();
  const topbar = document.querySelector(".topbar");
  const btn = html(`<button class="btn small ghost theme-btn" type="button" aria-expanded="false" aria-controls="theme-panel">Оформление</button>`);
  const panel = html(`
    <div class="theme-panel" id="theme-panel" hidden>
      <div class="theme-row"><span class="label">Доска</span>
        <div class="swatches">${BOARDS.map((b) => `
          <button type="button" class="swatch" data-board="${b.id}" title="${b.name}" aria-label="${b.name}">
            <i style="background:${b.light}"></i><i style="background:${b.dark}"></i>
          </button>`).join("")}</div>
      </div>
      <div class="theme-row"><span class="label">Кнопки</span>
        <div class="swatches">${ACCENTS.map((a) => `
          <button type="button" class="swatch dot" data-accent="${a.id}" title="${a.name}" aria-label="${a.name}" style="background:${a.color}"></button>`).join("")}</div>
      </div>
    </div>`);
  topbar.append(btn, panel);

  const mark = () => {
    const t = current();
    panel.querySelectorAll("[data-board]").forEach((s) => s.classList.toggle("on", s.dataset.board === t.board));
    panel.querySelectorAll("[data-accent]").forEach((s) => s.classList.toggle("on", s.dataset.accent === t.accent));
  };
  btn.addEventListener("click", () => {
    panel.hidden = !panel.hidden;
    btn.setAttribute("aria-expanded", String(!panel.hidden));
    mark();
  });
  panel.addEventListener("click", (e) => {
    const s = e.target.closest("[data-board], [data-accent]");
    if (!s) return;
    const t = current();
    if (s.dataset.board) t.board = s.dataset.board;
    if (s.dataset.accent) t.accent = s.dataset.accent;
    saveState(KEY, t);
    applyTheme(t);
    mark();
  });
  document.addEventListener("click", (e) => {
    if (!panel.hidden && !panel.contains(e.target) && e.target !== btn) {
      panel.hidden = true;
      btn.setAttribute("aria-expanded", "false");
    }
  });
}
