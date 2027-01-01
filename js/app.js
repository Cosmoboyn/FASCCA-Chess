// Маршрутизация по хешу и главный экран.
import { $, html, createBoard, showFen } from "./common.js";
import { renderPuzzles, renderThemes, randomPuzzlePreview } from "./puzzles.js";
import { renderSearch } from "./search.js";
import { renderNewGame } from "./newgame.js";
import { renderComputer } from "./computer.js";
import { renderOpenings, randomOpeningPreview } from "./openings.js";
import { renderVideos } from "./videos.js";
import { renderLocal } from "./local.js";
import { initTheme } from "./theme.js";
import { renderAnalysis } from "./analysis.js";
import { renderAccount, renderChat, renderReportsPage, watchUser, subscribeMe, isConfigured, nameOf } from "./community.js";

const view = $("#view");
let current = { cleanup() {} };

const ROUTES = {
  puzzles: renderPuzzles,
  themes: renderThemes,
  search: renderSearch,
  newgame: renderNewGame,
  reports: renderReportsPage,
  computer: renderComputer,
  openings: renderOpenings,
  videos: renderVideos,
  local: renderLocal,
  analysis: renderAnalysis,
  account: renderAccount,
  chat: renderChat,
};

// Главный экран: слева вертикальное название, в центре два больших выбора,
// справа превью задачи и дебюта на 10-м ходу.
function renderMenu() {
  const wrap = html(`
    <section class="home">
      <div class="home-main">
        <a class="big-btn" href="#/computer"><span class="big-title">Играть с ботом</span><span class="big-sub">Stockfish 11 и 19</span></a>
        <a class="big-btn" href="#/local"><span class="big-title">Игра на двоих</span><span class="big-sub">за одним устройством</span></a>
      </div>
      <div class="home-side">
        <a class="preview" href="#/puzzles">
          <div class="preview-slot" id="pv-puzzle"></div>
          <span class="preview-label">Задачи</span>
        </a>
        <a class="preview" href="#/openings">
          <div class="preview-slot" id="pv-opening"></div>
          <span class="preview-label">Дебюты</span>
        </a>
      </div>
      <nav class="menu-grid" aria-label="Разделы">
        <a class="menu-btn" href="#/puzzles">Задачи</a>
        <a class="menu-btn" href="#/openings">Дебюты</a>
        <a class="menu-btn" href="#/analysis">Анализ</a>
        <a class="menu-btn" href="#/videos">Видео</a>
        <a class="menu-btn" href="#/chat">Чат</a>
        <a class="menu-btn" href="#/newgame">Новая партия</a>
        <a class="menu-btn" href="#/search">Поиск</a>
        <a class="menu-btn" href="#/account">Аккаунт</a>
      </nav>
    </section>`);
  view.append(wrap);

  const boards = [];
  let alive = true;

  const mount = (slotId, load) => {
    const slot = $(slotId, wrap);
    load()
      .then(({ fen, orientation }) => {
        if (!alive) return;
        const board = createBoard(slot, { orientation, draggable: false });
        board.classList.add("preview-board");
        showFen(board, fen, false);
        boards.push(board);
      })
      .catch(() => {
        slot.innerHTML = `<div class="preview-empty">Нет данных</div>`;
      });
  };
  mount("#pv-puzzle", randomPuzzlePreview);
  mount("#pv-opening", () => randomOpeningPreview(10));

  return {
    cleanup() {
      alive = false;
      boards.forEach((b) => b.remove());
    },
  };
}

function setActiveNav(name) {
  document.querySelectorAll("[data-nav]").forEach((a) => {
    a.classList.toggle("active", a.dataset.nav === name);
  });
}

async function route() {
  try { current.cleanup?.(); } catch { /* ignore */ }
  view.replaceChildren();

  const parts = location.hash.replace(/^#\/?/, "").split("/").filter(Boolean);
  const section = parts[0] || "";
  setActiveNav(section);

  if (!section) {
    current = renderMenu();
  } else if (ROUTES[section]) {
    current = (await ROUTES[section](view, parts.slice(1))) || { cleanup() {} };
  } else {
    view.append(html(`<div class="empty">Такой страницы нет. <a href="#/">На главную</a></div>`));
    current = { cleanup() {} };
  }
  window.scrollTo(0, 0);
}

initTheme();

// Справа в шапке: «Вход» или имя пользователя. Ведёт на страницу аккаунта.
function initAccountLink() {
  const topbar = document.querySelector(".topbar");
  const link = html(`<a class="acct-link" href="#/account" data-nav="account">Вход</a>`);
  topbar.append(link);
  if (!isConfigured()) return;
  watchUser((u) => {
    link.textContent = u ? nameOf(u) || "Аккаунт" : "Вход";
  }).catch(() => {});

  // Вкладка «Жалобы» видна только модераторам и админам
  const reportsLink = html(`<a href="#/reports" data-nav="reports" hidden>Жалобы</a>`);
  document.querySelector(".nav").append(reportsLink);
  subscribeMe((data) => {
    reportsLink.hidden = !(data && ["admin", "moderator"].includes(data.profile.role));
  }).catch(() => {});
}
initAccountLink();

window.addEventListener("hashchange", route);
route();
