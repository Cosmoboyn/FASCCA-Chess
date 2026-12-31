// Раздел «Новая партия»: свободная доска, варианты, оценка Stockfish и цветные стрелки.
import { Chess } from "./vendor/chess.js";
import { html, createBoard, showFen, highlightSquares, createEvalBar, $ } from "./common.js";
import { Engine } from "./engine.js";

const ENGINE_SRC = "engines/sf19/stockfish-19-lite-single.js";
const FILES = "abcdefgh";
const COLORS = { green: "#5fb37a", red: "#d86b5b", blue: "#4aa3df", yellow: "#d8c25a" };

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmt = (cp) => (cp / 100 >= 0 ? "+" : "") + (cp / 100).toFixed(2);

function newTree() {
  const root = { id: 0, san: null, uci: null, fen: new Chess().fen(), parent: null, children: [] };
  return { root, nodes: new Map([[0, root]]), nextId: 1 };
}

export async function renderNewGame(view) {
  view.append(html(`
    <section class="newgame">
      <div class="page-title">
        <h1>Новая партия</h1>
        <p>Ходите за обе стороны, создавайте варианты, оценивайте позицию движком</p>
      </div>
      <div class="two-col">
        <div class="stack">
          <div class="board-row">
            <div id="evalslot"></div>
            <div class="board-wrap" id="wrap">
              <div id="board-slot"></div>
              <svg class="arrows" id="arrows" viewBox="0 0 8 8" preserveAspectRatio="none"></svg>
            </div>
          </div>
          <div class="controls arrow-palette">
            <span class="label">Стрелки (правая кнопка мыши):</span>
            ${Object.entries(COLORS).map(([k, c]) => `<button type="button" class="swatch dot" data-color="${k}" style="background:${c}" aria-label="${k}"></button>`).join("")}
            <button class="btn small ghost" id="clear-arrows" type="button">Убрать стрелки</button>
          </div>
        </div>
        <div class="stack">
          <div class="panel stack">
            <div class="controls">
              <button class="btn small" id="start" type="button" title="В начало">⏮</button>
              <button class="btn small" id="back" type="button" title="Назад">◀</button>
              <button class="btn small" id="forward" type="button" title="Вперёд">▶</button>
              <button class="btn small" id="flip" type="button">Перевернуть</button>
            </div>
            <div class="controls">
              <button class="btn small" id="delete" type="button">Удалить ход</button>
              <button class="btn small ghost" id="reset" type="button">Новая партия</button>
            </div>
            <p id="turn" class="muted small" style="margin:0"></p>
            <p id="eval-text" class="status-line" style="margin:0"></p>
          </div>
          <div class="panel"><div id="tree" class="tree"></div></div>
        </div>
      </div>
    </section>`));

  const board = createBoard($("#board-slot", view), { draggable: true });
  const bar = createEvalBar($("#evalslot", view));
  const wrap = $("#wrap", view);
  const svg = $("#arrows", view);
  const treeEl = $("#tree", view);
  const turnEl = $("#turn", view);
  const evalEl = $("#eval-text", view);
  const btn = (id) => $(`#${id}`, view);

  const st = { ...newTree(), cur: null, orientation: "white", arrows: [], color: "green", alive: true, evalTok: 0, queue: Promise.resolve(), engine: null, drag: null };
  st.cur = st.root;

  // ----- дерево ходов -----

  function addChild(parent, move, fen) {
    const [, turn, , , , fullmove] = parent.fen.split(" ");
    const node = {
      id: st.nextId++,
      san: move.san,
      uci: move.from + move.to + (move.promotion || ""),
      fen,
      parent,
      children: [],
      white: turn === "w",
      num: Number(fullmove),
    };
    parent.children.push(node);
    st.nodes.set(node.id, node);
    return node;
  }

  function removeNode(node) {
    node.parent.children = node.parent.children.filter((c) => c !== node);
    const drop = (n) => { st.nodes.delete(n.id); n.children.forEach(drop); };
    drop(node);
  }

  function moveSpan(node, forceNum) {
    const label = node.white ? `${node.num}. ${node.san}` : forceNum ? `${node.num}… ${node.san}` : node.san;
    return `<button type="button" class="mv${node === st.cur ? " current" : ""}" data-id="${node.id}">${esc(label)}</button>`;
  }

  // Основной ход — продолжением строки, варианты — в скобках
  function renderFrom(node) {
    if (!node.children.length) return "";
    const [main, ...alts] = node.children;
    let out = " " + moveSpan(main, false) + renderFrom(main);
    for (const alt of alts) {
      out += ` <span class="var">(${moveSpan(alt, true)}${renderFrom(alt)})</span>`;
    }
    return out;
  }

  function render() {
    const side = st.cur.fen.split(" ")[1] === "w" ? "Белые" : "Чёрные";
    turnEl.textContent = `Ход: ${side}`;
    treeEl.innerHTML = renderFrom(st.root) || `<span class="muted small">Сделайте первый ход на доске.</span>`;
    treeEl.querySelector(".current")?.scrollIntoView({ block: "nearest" });
    btn("back").disabled = !st.cur.parent;
    btn("forward").disabled = !st.cur.children.length;
    btn("delete").disabled = !st.cur.parent;
  }

  function goTo(node) {
    st.cur = node;
    showFen(board, node.fen, true);
    highlightSquares(board, node.uci ? [node.uci.slice(0, 2), node.uci.slice(2, 4)] : []);
    render();
    requestEval();
  }

  // ----- оценка движком (по очереди, устаревшие позиции пропускаем) -----

  function requestEval() {
    const tok = ++st.evalTok;
    const fen = st.cur.fen;
    evalEl.textContent = "Оценка: считаем…";
    st.queue = st.queue.then(async () => {
      if (!st.alive || tok !== st.evalTok) return;
      try {
        if (!st.engine) {
          st.engine = new Engine(ENGINE_SRC);
          await st.engine.init();
        }
        const r = await st.engine.evaluate(fen, 12);
        if (!st.alive || tok !== st.evalTok) return;
        bar.set(r);
        evalEl.textContent = r.mate !== null ? `Мат в ${Math.abs(r.mate)}` : `Оценка: ${fmt(r.cp)}`;
      } catch (err) {
        if (st.engine) { st.engine.terminate(); st.engine = null; }
        if (st.alive && tok === st.evalTok) evalEl.textContent = "Оценка недоступна: " + (err.message || err);
      }
    });
  }

  // ----- ходы на доске (любой стороной) -----

  board.addEventListener("drop", (e) => {
    const { source, target } = e.detail;
    if (source === target) { e.detail.setAction("snapback"); return; }
    const chess = new Chess(st.cur.fen);
    const piece = chess.get(source);
    const promotion = piece?.type === "p" && /[18]/.test(target[1]) ? "q" : undefined;
    let move = null;
    try { move = chess.move({ from: source, to: target, promotion }); } catch { move = null; }
    if (!move) { e.detail.setAction("snapback"); return; }
    const uci = move.from + move.to + (move.promotion || "");
    const existing = st.cur.children.find((c) => c.uci === uci);
    goTo(existing || addChild(st.cur, move, chess.fen()));
  });

  // ----- кнопки и клавиши -----

  const back = () => { if (st.cur.parent) goTo(st.cur.parent); };
  const forward = () => { if (st.cur.children[0]) goTo(st.cur.children[0]); };

  btn("start").addEventListener("click", () => goTo(st.root));
  btn("back").addEventListener("click", back);
  btn("forward").addEventListener("click", forward);
  btn("flip").addEventListener("click", () => {
    st.orientation = st.orientation === "white" ? "black" : "white";
    board.orientation = st.orientation;
    drawArrows();
  });
  btn("delete").addEventListener("click", () => {
    const node = st.cur;
    if (!node.parent) return;
    if (node.children.length && !confirm("Удалить этот ход и все варианты после него?")) return;
    const parent = node.parent;
    removeNode(node);
    goTo(parent);
  });
  btn("reset").addEventListener("click", () => {
    Object.assign(st, newTree());
    st.cur = st.root;
    goTo(st.root);
  });

  treeEl.addEventListener("click", (e) => {
    const b = e.target.closest("[data-id]");
    if (b) goTo(st.nodes.get(Number(b.dataset.id)));
  });

  const onKey = (e) => {
    if (e.target.closest?.("input, textarea")) return;
    if (e.key === "ArrowLeft") back();
    else if (e.key === "ArrowRight") forward();
  };
  document.addEventListener("keydown", onKey);

  // ----- стрелки (правая кнопка мыши) -----

  // Центр клетки в координатах viewBox 0..8, с учётом переворота доски
  const center = (sq) => {
    const f = FILES.indexOf(sq[0]);
    const r = Number(sq[1]) - 1;
    const white = st.orientation === "white";
    return [white ? f + 0.5 : 7 - f + 0.5, white ? 7 - r + 0.5 : r + 0.5];
  };

  function drawArrows() {
    svg.innerHTML = st.arrows.map((a) => {
      const [x1, y1] = center(a.from);
      const [x2, y2] = center(a.to);
      const dx = x2 - x1;
      const dy = y2 - y1;
      const len = Math.hypot(dx, dy) || 1;
      const ux = dx / len;
      const uy = dy / len;
      const px = -uy;
      const py = ux;
      const bx = x2 - ux * 0.38;
      const by = y2 - uy * 0.38;
      const c = COLORS[a.color];
      return `<line x1="${x1}" y1="${y1}" x2="${bx}" y2="${by}" stroke="${c}" stroke-width="0.16" stroke-linecap="round" opacity="0.85"></line>
        <polygon points="${x2},${y2} ${bx + px * 0.24},${by + py * 0.24} ${bx - px * 0.24},${by - py * 0.24}" fill="${c}" opacity="0.85"></polygon>`;
    }).join("");
  }

  const squareAt = (ev) => {
    const r = board.getBoundingClientRect();
    const x = (ev.clientX - r.left) / r.width;
    const y = (ev.clientY - r.top) / r.height;
    if (x < 0 || y < 0 || x >= 1 || y >= 1) return null;
    const col = Math.floor(x * 8);
    const row = Math.floor(y * 8);
    const white = st.orientation === "white";
    const file = white ? col : 7 - col;
    const rank = white ? 7 - row : row;
    return FILES[file] + (rank + 1);
  };

  wrap.addEventListener("contextmenu", (e) => e.preventDefault());
  wrap.addEventListener("pointerdown", (e) => {
    if (e.button === 2) st.drag = squareAt(e);
  });
  wrap.addEventListener("pointerup", (e) => {
    if (e.button !== 2 || !st.drag) return;
    const from = st.drag;
    st.drag = null;
    const to = squareAt(e);
    if (!to) return;
    if (to === from) {
      st.arrows = []; // щелчок на той же клетке — убрать все стрелки
    } else {
      const i = st.arrows.findIndex((a) => a.from === from && a.to === to && a.color === st.color);
      if (i >= 0) st.arrows.splice(i, 1);
      else st.arrows.push({ from, to, color: st.color });
    }
    drawArrows();
  });

  const swatches = [...view.querySelectorAll("[data-color]")];
  const markColor = () => swatches.forEach((s) => s.classList.toggle("on", s.dataset.color === st.color));
  swatches.forEach((s) => s.addEventListener("click", () => { st.color = s.dataset.color; markColor(); }));
  markColor();
  btn("clear-arrows").addEventListener("click", () => { st.arrows = []; drawArrows(); });

  goTo(st.root);

  return {
    cleanup() {
      st.alive = false;
      document.removeEventListener("keydown", onKey);
      try { st.engine?.terminate(); } catch { /* уже остановлен */ }
      board.remove();
    },
  };
}
