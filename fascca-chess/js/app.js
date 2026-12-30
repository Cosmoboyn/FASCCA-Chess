// Маршрутизация по хешу и главное меню.
import { $, html, createBoard, showFen } from "./common.js";
import { renderPuzzles } from "./puzzles.js";
import { renderComputer } from "./computer.js";
import { renderOpenings } from "./openings.js";
import { renderVideos } from "./videos.js";

const view = $("#view");
let current = { cleanup: null };

const ROUTES = {
  puzzles: renderPuzzles,
  computer: renderComputer,
  openings: renderOpenings,
  videos: renderVideos,
};

const ICONS = {
  puzzles: `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l2.2 4.5 5 .7-3.6 3.5.9 5-4.5-2.4-4.5 2.4.9-5L4.8 8.2l5-.7z"/></svg>`,
  computer: `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/></svg>`,
  openings: `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5a2 2 0 0 1 2-2h12v16H6a2 2 0 0 0-2 2z"/><path d="M4 19V5M9 7h6M9 11h6"/></svg>`,
  videos: `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M10 9.5v5l4.5-2.5z"/></svg>`,
};

function renderMenu() {
  const wrap = html(`
    <section>
      <div class="hero">
        <div>
          <h1>Шахматы <span>FASCCA</span></h1>
          <p>Задачи для тренировки, партия с компьютером, видео и база дебютов — всё в одном месте.</p>
        </div>
        <div id="hero-board"></div>
      </div>
      <div class="tiles">
        <a class="tile" href="#/puzzles">${ICONS.puzzles}<h2>Задачи</h2><p>Тактика из базы Lichess: фильтр по теме и сложности.</p><span class="go">Открыть →</span></a>
        <a class="tile" href="#/computer">${ICONS.computer}<h2>Игра с компьютером</h2><p>Stockfish 11, 16 или 19. Выберите уровень и цвет.</p><span class="go">Играть →</span></a>
        <a class="tile" href="#/openings">${ICONS.openings}<h2>Дебюты</h2><p>Партии из подготовки: смотрите ходы, комментарии и идеи.</p><span class="go">Смотреть →</span></a>
        <a class="tile" href="#/videos">${ICONS.videos}<h2>Видео</h2><p>Разборы и лекции, которые подготовил тренер.</p><span class="go">Смотреть →</span></a>
      </div>
    </section>`);
  view.append(wrap);
  const board = createBoard($("#hero-board", wrap), { orientation: "white", draggable: false });
  showFen(board, "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", false);
  return { cleanup() { board.remove(); } };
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

window.addEventListener("hashchange", route);
route();
