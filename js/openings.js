// Раздел «Дебюты»: партии из PGN-сборников (главная линия, с комментариями).
import { Chess } from "./vendor/chess.js";
import { html, createBoard, showFen, highlightSquares, createEvalBar, $ } from "./common.js";
import { Engine } from "./engine.js";

const ENGINE_SRC = "engines/sf19/stockfish-19-lite-single.js";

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
        <span class="badge">${esc(g.result)} · ${Math.ceil(mainLine(g.tree).length / 2)} х.</span>
      </a>`).join("");
  }

  // ----- просмотр одной партии (дерево вариантов) -----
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

    content.innerHTML = `
      <div class="two-col">
        <div class="board-row">
          <div class="bar-slot"></div>
          <div id="board-slot"></div>
        </div>
        <div class="panel" style="display:grid; gap:12px">
          <div class="controls">
            <button class="btn small" id="first" title="В начало">⏮</button>
            <button class="btn small" id="prev" title="Назад (←)">◀</button>
            <button class="btn small" id="next" title="Вперёд (→)">▶</button>
            <button class="btn small" id="last" title="В конец основной линии">⏭</button>
            <button class="btn small ghost" id="flip" title="Перевернуть доску">⟳ доска</button>
          </div>
          <div class="controls">
            <button class="btn small primary" id="analyze">Оценить ходы (Stockfish)</button>
            <span class="small muted" id="analyze-status"></span>
          </div>
          <p class="comment" id="comment"></p>
          <div class="move-list tree-wrap" id="tree" style="display:block; max-height:340px; overflow:auto"></div>
        </div>
      </div>`;

    const board = createBoard($("#board-slot", content), { orientation: "white" });
    const bar = createEvalBar($(".bar-slot", content));
    const treeEl = $("#tree", content);
    const commentEl = $("#comment", content);
    const analyzeBtn = $("#analyze", content);
    const analyzeStatus = $("#analyze-status", content);

    // ----- строим узлы: у каждого есть позиция после хода -----
    let counter = 0;
    const root = { id: counter++, san: null, c: game.title || "", fen: null, children: [], parent: null, ply: 0 };
    const byId = new Map([[root.id, root]]);
    const chessFor = (fen) => new Chess(fen);
    const build = (parent, items, fenBefore) => {
      for (const item of items) {
        const c = chessFor(fenBefore);
        let mv = null;
        try { mv = c.move(item.s); } catch { mv = null; }
        if (!mv) continue;
        const node = { id: counter++, san: mv.san, c: item.c || "", fen: c.fen(), from: mv.from, to: mv.to, children: [], parent, ply: parent.ply + 1 };
        parent.children.push(node);
        byId.set(node.id, node);
        build(node, item.n || [], node.fen);
      }
    };
    const startFen = new Chess().fen();
    root.fen = startFen;
    build(root, game.tree, startFen);

    const evals = new Map(); // id -> { cp, mate }
    let current = root;
    let engine = null;
    let analyzing = false;
    let alive = true;

    // путь от корня до текущей позиции — для подсветки и для «основной линии»
    const pathTo = (node) => {
      const out = [];
      for (let n = node; n; n = n.parent) out.unshift(n);
      return out;
    };

    // ----- отрисовка дерева: основная линия, варианты в скобках -----
    const moveHtml = (node, forceNumber) => {
      const n = Math.ceil(node.ply / 2);
      const isWhite = node.ply % 2 === 1;
      const num = isWhite ? `${n}.` : forceNumber ? `${n}…` : "";
      const ev = evals.get(node.id);
      const evText = ev ? (ev.mate !== null ? `M${Math.abs(ev.mate)}` : (ev.cp / 100 >= 0 ? "+" : "") + (ev.cp / 100).toFixed(2)) : "";
      return `${num ? `<span class="num">${num}</span>` : ""}<button class="mv${node === current ? " current" : ""}" data-id="${node.id}">${esc(node.san)}${evText ? `<span class="ev">${evText}</span>` : ""}</button>`;
    };

    const renderSeq = (nodes, afterVariation) => {
      if (!nodes.length) return "";
      const main = nodes[0];
      let out = moveHtml(main, afterVariation);
      for (const alt of nodes.slice(1)) {
        out += ` <span class="var">(${moveHtml(alt, true)}${renderSeq(alt.children, true)})</span>`;
      }
      out += renderSeq(main.children, false);
      return out;
    };

    function renderTree() {
      const body = renderSeq(root.children, false);
      treeEl.innerHTML = `<div class="tree">${body || '<span class="muted small">В партии нет ходов</span>'}</div>`;
      const cur = treeEl.querySelector(".mv.current");
      cur?.scrollIntoView({ block: "nearest" });
    }

    // ----- состояние -----
    function render(animate = true) {
      showFen(board, current.fen, animate);
      if (current.from) highlightSquares(board, [current.from, current.to]);
      else highlightSquares(board, []);
      const ev = evals.get(current.id);
      if (ev) bar.set(ev);
      else bar.set({ cp: 0 });
      commentEl.textContent = current === root ? (game.title || "Начало партии") : (current.c || "");
      $("#first", content).disabled = current === root;
      $("#prev", content).disabled = current === root;
      const hasNext = current.children.length > 0;
      $("#next", content).disabled = !hasNext;
      $("#last", content).disabled = !hasNext;
      renderTree();
    }

    const go = (node) => {
      current = node;
      render(true);
    };

    treeEl.addEventListener("click", (e) => {
      const b = e.target.closest("button.mv");
      if (b) go(byId.get(Number(b.dataset.id)));
    });
    $("#first", content).addEventListener("click", () => go(root));
    $("#prev", content).addEventListener("click", () => current.parent && go(current.parent));
    $("#next", content).addEventListener("click", () => current.children[0] && go(current.children[0]));
    $("#last", content).addEventListener("click", () => {
      let n = current;
      while (n.children.length) n = n.children[0];
      go(n);
    });
    $("#flip", content).addEventListener("click", () => {
      board.orientation = board.orientation === "white" ? "black" : "white";
    });

    // ----- анализ Stockfish: оцениваем основную линию от текущей позиции -----
    analyzeBtn.addEventListener("click", async () => {
      if (analyzing) return;
      analyzing = true;
      analyzeBtn.disabled = true;
      try {
        if (!engine) {
          analyzeStatus.textContent = "Загружаем Stockfish…";
          engine = new Engine(ENGINE_SRC);
          await engine.init();
        }
        // список позиций: текущая и дальше по основной линии
        const line = [];
        for (let n = current; n; n = n.children[0]) line.push(n);
        for (let i = 0; i < line.length; i++) {
          if (!alive) return;
          analyzeStatus.textContent = `Оцениваем ${i + 1} из ${line.length}…`;
          const r = await engine.evaluate(line[i].fen, 10);
          evals.set(line[i].id, r);
          if (line[i] === current) bar.set(r);
          renderTree();
        }
        analyzeStatus.textContent = "Готово.";
      } catch (err) {
        analyzeStatus.textContent = err.message || String(err);
      } finally {
        analyzing = false;
        analyzeBtn.disabled = false;
      }
    });

    const onKey = (e) => {
      if (e.target.closest("input, textarea, select")) return;
      if (e.key === "ArrowLeft" && current.parent) go(current.parent);
      if (e.key === "ArrowRight" && current.children[0]) go(current.children[0]);
    };
    document.addEventListener("keydown", onKey);
    teardown = () => {
      alive = false;
      document.removeEventListener("keydown", onKey);
      engine?.terminate();
      board.remove();
      bar.remove();
    };

    go(root);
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

// Основная линия — первый вариант на каждом шаге
function mainLine(items) {
  const out = [];
  let list = items || [];
  while (list.length) {
    out.push(list[0]);
    list = list[0].n || [];
  }
  return out;
}

function plural(n, forms) {
  const m = n % 100;
  if (m >= 11 && m <= 14) return forms[2];
  const r = n % 10;
  if (r === 1) return forms[0];
  if (r >= 2 && r <= 4) return forms[1];
  return forms[2];
}

// Для превью на главной: случайная партия из базы, позиция после N ходов (по умолчанию 10)
export async function randomOpeningPreview(moves = 10) {
  const cols = await loadDb();
  const games = cols.flatMap((c) => c.games).filter((g) => mainLine(g.tree).length >= moves * 2);
  const game = games[Math.floor(Math.random() * games.length)];
  const c = new Chess();
  for (const m of mainLine(game.tree).slice(0, moves * 2)) {
    try { c.move(m.s); } catch { break; }
  }
  return { fen: c.fen(), orientation: "white" };
}

// Для поиска по дебютам
export const loadOpeningsDb = loadDb;
