// Раздел «Дебюты»: партии из PGN-сборников (главная линия, с комментариями).
import { Chess } from "./vendor/chess.js";
import { html, createBoard, showFen, highlightSquares, $ } from "./common.js";

let dbPromise = null;
function loadDb() {
  if (!dbPromise) {
    dbPromise = fetch("data/openings.json")
      .then((r) => {
        if (!r.ok) throw new Error("не найден data/openings.json");
        return r.json();
      })
      .then((j) => j.collections);
    dbPromise.catch(() => { dbPromise = null; });
  }
  return dbPromise;
}

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// Заранее раскладываем партию на позиции: fens[i] — позиция после i полуходов
function buildLine(game) {
  const c = new Chess();
  const fens = [c.fen()];
  const from = [];
  const to = [];
  for (const m of game.moves) {
    let mv = null;
    try { mv = c.move(m.san); } catch { mv = null; }
    if (!mv) break;
    fens.push(c.fen());
    from.push(mv.from);
    to.push(mv.to);
  }
  return { fens, from, to, count: fens.length - 1 };
}

export async function renderOpenings(view, parts) {
  const [colId, gameIdx] = parts;
  let alive = true;
  let teardown = () => {};

  const wrap = html(`
    <section>
      <div class="page-title">
        <div>
          <p class="small" style="margin:0 0 4px"><a href="#/openings" id="crumb">← Дебюты</a></p>
          <h1 id="title">Дебюты</h1>
        </div>
        <p id="sub"></p>
      </div>
      <div id="content"><div class="loading">Загружаем базу…</div></div>
    </section>`);
  view.append(wrap);
  const content = $("#content", wrap);
  const titleEl = $("#title", wrap);
  const subEl = $("#sub", wrap);

  let collections;
  try {
    collections = await loadDb();
  } catch (err) {
    content.innerHTML = `<div class="empty">Не удалось загрузить базу: ${esc(err.message)}</div>`;
    return { cleanup() {} };
  }
  if (!alive) return { cleanup() {} };

  // ----- список сборников -----
  function showCollections() {
    titleEl.textContent = "Дебюты";
    $("#crumb", wrap).hidden = true;
    const total = collections.reduce((n, c) => n + c.games.length, 0);
    subEl.textContent = `${collections.length} сборников · ${total} партий`;
    content.innerHTML = `
      <div style="margin-bottom:16px"><input class="input" id="q" type="search" placeholder="Поиск по названию…" aria-label="Поиск"></div>
      <div class="grid-cards" id="cards"></div>`;
    const cards = $("#cards", content);
    const draw = (q) => {
      const s = q.trim().toLowerCase();
      cards.innerHTML = collections
        .filter((c) => !s || c.title.toLowerCase().includes(s))
        .map((c) => `
          <a class="list-item" href="#/openings/${c.id}" style="flex-direction:column; align-items:flex-start">
            <b>${esc(c.title)}</b>
            <span class="meta">${c.games.length} ${plural(c.games.length, ["партия", "партии", "партий"])}</span>
          </a>`)
        .join("") || `<div class="empty">Ничего не найдено</div>`;
    };
    draw("");
    $("#q", content).addEventListener("input", (e) => draw(e.target.value));
  }

  // ----- партии сборника -----
  function showCollection(col) {
    titleEl.textContent = col.title;
    $("#crumb", wrap).hidden = false;
    subEl.innerHTML = `<a class="btn small ghost" href="${esc(col.file)}" download>Скачать PGN</a>`;
    content.innerHTML = `<div class="list" id="games"></div>`;
    $("#games", content).innerHTML = col.games.map((g, i) => `
      <a class="list-item" href="#/openings/${col.id}/${i}">
        <div>
          <b>${esc(g.white)} — ${esc(g.black)}</b>
          <div class="meta">${g.eco ? esc(g.eco) + " · " : ""}${esc(g.event && g.event !== "?" ? g.event : "")} ${g.date && g.date !== "?" ? esc(g.date) : ""}</div>
        </div>
        <span class="badge">${esc(g.result)} · ${Math.ceil(g.moves.length / 2)} х.</span>
      </a>`).join("");
  }

  // ----- просмотр одной партии -----
  function showGame(col, idx) {
    const game = col.games[idx];
    if (!game) {
      content.innerHTML = `<div class="empty">Партия не найдена. <a href="#/openings/${col.id}">К списку</a></div>`;
      return;
    }
    titleEl.textContent = `${game.white} — ${game.black}`;
    $("#crumb", wrap).hidden = false;
    $("#crumb", wrap).textContent = `← ${col.title}`;
    $("#crumb", wrap).href = `#/openings/${col.id}`;
    subEl.textContent = `${game.result}${game.eco ? " · " + game.eco : ""}`;

    const line = buildLine(game);
    let ply = 0;
    let orientation = "white";

    content.innerHTML = `
      <div class="two-col">
        <div id="board-slot"></div>
        <div class="panel" style="display:grid; gap:12px">
          <div class="controls">
            <button class="btn small" id="first" title="В начало">⏮</button>
            <button class="btn small" id="prev" title="Назад (←)">◀</button>
            <button class="btn small" id="next" title="Вперёд (→)">▶</button>
            <button class="btn small" id="last" title="В конец">⏭</button>
            <button class="btn small ghost" id="flip" title="Перевернуть доску">⟳ доска</button>
          </div>
          <p class="comment" id="comment"></p>
          <div class="move-list" id="moves"></div>
        </div>
      </div>`;

    const board = createBoard($("#board-slot", content), { orientation: "white" });
    const moveBox = $("#moves", content);
    const commentEl = $("#comment", content);

    // список ходов
    let rows = "";
    for (let i = 0; i < line.count; i += 2) {
      const w = i + 1;
      const b = i + 2;
      rows += `<span class="num">${i / 2 + 1}.</span>
        <button data-ply="${w}">${esc(game.moves[i].san)}</button>
        ${b <= line.count ? `<button data-ply="${b}">${esc(game.moves[i + 1].san)}</button>` : "<span></span>"}`;
    }
    moveBox.innerHTML = rows || `<span class="muted small">В партии нет ходов</span>`;

    function render() {
      showFen(board, line.fens[ply], true);
      if (ply > 0) highlightSquares(board, [line.from[ply - 1], line.to[ply - 1]]);
      else highlightSquares(board, []);
      moveBox.querySelectorAll("button").forEach((b) =>
        b.classList.toggle("current", Number(b.dataset.ply) === ply)
      );
      const current = moveBox.querySelector(".current");
      current?.scrollIntoView({ block: "nearest" });
      const note = ply > 0 ? game.moves[ply - 1].c : "";
      const startText = game.title || "Начало партии";
      commentEl.textContent = ply === 0 ? startText : note;
      $("#first", content).disabled = ply === 0;
      $("#prev", content).disabled = ply === 0;
      $("#next", content).disabled = ply === line.count;
      $("#last", content).disabled = ply === line.count;
    }

    const go = (p) => {
      ply = Math.max(0, Math.min(line.count, p));
      render();
    };

    moveBox.addEventListener("click", (e) => {
      const b = e.target.closest("button[data-ply]");
      if (b) go(Number(b.dataset.ply));
    });
    $("#first", content).addEventListener("click", () => go(0));
    $("#prev", content).addEventListener("click", () => go(ply - 1));
    $("#next", content).addEventListener("click", () => go(ply + 1));
    $("#last", content).addEventListener("click", () => go(line.count));
    $("#flip", content).addEventListener("click", () => {
      orientation = orientation === "white" ? "black" : "white";
      board.orientation = orientation;
    });

    const onKey = (e) => {
      if (e.target.closest("input, textarea, select")) return;
      if (e.key === "ArrowLeft") go(ply - 1);
      if (e.key === "ArrowRight") go(ply + 1);
    };
    document.addEventListener("keydown", onKey);
    teardown = () => {
      document.removeEventListener("keydown", onKey);
      board.remove();
    };

    go(0);
  }

  // ----- маршрут -----
  const col = colId ? collections.find((c) => c.id === colId) : null;
  if (!colId) {
    showCollections();
  } else if (!col) {
    content.innerHTML = `<div class="empty">Сборник не найден. <a href="#/openings">Ко всем дебютам</a></div>`;
  } else if (gameIdx === undefined) {
    showCollection(col);
  } else {
    showGame(col, Number(gameIdx));
  }

  return {
    cleanup() {
      alive = false;
      teardown();
    },
  };
}

function plural(n, forms) {
  const m = n % 100;
  if (m >= 11 && m <= 14) return forms[2];
  const r = n % 10;
  if (r === 1) return forms[0];
  if (r >= 2 && r <= 4) return forms[1];
  return forms[2];
}
