// Раздел «Игра на двоих»: два игрока за одним устройством.
import { Chess } from "./vendor/chess.js";
import { html, createBoard, showFen, highlightSquares, $ } from "./common.js";

const GLYPH = {
  w: { q: "♕", r: "♖", b: "♗", n: "♘" },
  b: { q: "♛", r: "♜", b: "♝", n: "♞" },
};
const PIECE_NAME = { q: "Ферзь", r: "Ладья", b: "Слон", n: "Конь" };

export async function renderLocal(view) {
  view.append(html(`
    <section>
      <div class="page-title">
        <h1>Игра на двоих</h1>
        <p>Оба игрока за одним устройством</p>
      </div>
      <div class="two-col">
        <div class="board-wrap">
          <div id="board-slot"></div>
          <div class="promo" id="promo" hidden></div>
        </div>
        <div class="panel" style="display:grid; gap:14px">
          <p id="turn" style="margin:0"></p>
          <p id="status" class="status-line" role="status"></p>
          <div class="controls">
            <button class="btn primary" id="new">Новая партия</button>
            <button class="btn" id="undo">Отменить ход</button>
            <button class="btn" id="flip">Перевернуть доску</button>
          </div>
          <div class="controls">
            <button class="btn" id="draw">Ничья</button>
            <button class="btn" id="resign">Сдаться</button>
            <button class="btn ghost" id="copy">Скопировать ходы</button>
          </div>
          <div id="moves" class="move-list"></div>
        </div>
      </div>
    </section>`));

  const board = createBoard($("#board-slot", view), { draggable: true });
  const promo = $("#promo", view);
  const el = {
    turn: $("#turn", view),
    status: $("#status", view),
    undo: $("#undo", view),
    draw: $("#draw", view),
    resign: $("#resign", view),
    copy: $("#copy", view),
    moves: $("#moves", view),
  };
  const chess = new Chess();
  let alive = true;
  let result = null; // текст итога: мат, сдача, ничья по соглашению
  let pending = null; // ход, ожидающий выбора фигуры

  function over() {
    if (result) return result;
    if (chess.isCheckmate()) return chess.turn() === "w" ? "Мат. Победили чёрные." : "Мат. Победили белые.";
    if (chess.isStalemate()) return "Пат. Ничья.";
    if (chess.isDraw()) return "Ничья.";
    return null;
  }

  function render(animate = true) {
    if (!alive) return;
    showFen(board, chess.fen(), animate);
    const end = over();
    const side = chess.turn() === "w" ? "Ход белых" : "Ход чёрных";
    el.turn.innerHTML = end ? "" : `<span class="turn-dot ${chess.turn()}"></span>${side}`;
    board.draggablePieces = !end;
    el.status.textContent = end || (chess.inCheck() ? "Шах!" : "");
    el.status.className = "status-line " + (end ? "ok" : "bad");
    el.undo.disabled = chess.history().length === 0 || !!result;
    el.draw.disabled = !!end;
    el.resign.disabled = !!end;

    const hist = chess.history();
    const rows = [];
    for (let i = 0; i < hist.length; i += 2) {
      rows.push(`<span class="num">${i / 2 + 1}.</span><span>${hist[i]}</span><span>${hist[i + 1] ?? ""}</span>`);
    }
    el.moves.innerHTML = rows.length ? rows.join("") : `<span class="muted small" style="grid-column:1/-1">Ходов пока нет</span>`;
    el.moves.scrollTop = el.moves.scrollHeight;
  }

  function finishMove(source, target, piece) {
    chess.move({ from: source, to: target, promotion: piece });
    highlightSquares(board, [source, target]);
    render(false);
  }

  // Выбор фигуры при превращении пешки
  function askPromotion(source, target) {
    const color = chess.turn();
    pending = { source, target };
    promo.innerHTML = `
      <p class="small muted" style="margin:0 0 8px">Превращение пешки:</p>
      <div class="promo-row">${["q", "r", "b", "n"].map((p) =>
        `<button type="button" class="promo-btn" data-piece="${p}" title="${PIECE_NAME[p]}" aria-label="${PIECE_NAME[p]}">${GLYPH[color][p]}</button>`
      ).join("")}</div>`;
    promo.hidden = false;
  }

  promo.addEventListener("click", (e) => {
    const b = e.target.closest("[data-piece]");
    if (!b || !pending) return;
    const { source, target } = pending;
    pending = null;
    promo.hidden = true;
    finishMove(source, target, b.dataset.piece);
  });

  board.addEventListener("drop", (e) => {
    const { source, target } = e.detail;
    if (pending || over()) {
      e.detail.setAction("snapback");
      return;
    }
    const legal = chess.moves({ verbose: true }).find((m) => m.from === source && m.to === target);
    if (!legal) {
      e.detail.setAction("snapback");
      return;
    }
    if (legal.promotion) {
      e.detail.setAction("snapback");
      askPromotion(source, target);
      return;
    }
    finishMove(source, target, undefined);
  });

  $("#new", view).addEventListener("click", () => {
    chess.reset();
    result = null;
    pending = null;
    promo.hidden = true;
    highlightSquares(board, []);
    render(false);
  });

  el.undo.addEventListener("click", () => {
    chess.undo();
    highlightSquares(board, []);
    render(true);
  });

  $("#flip", view).addEventListener("click", () => {
    board.orientation = board.orientation === "white" ? "black" : "white";
  });

  el.resign.addEventListener("click", () => {
    if (over()) return;
    const winner = chess.turn() === "w" ? "Чёрные" : "Белые";
    result = `${chess.turn() === "w" ? "Белые" : "Чёрные"} сдались. Победили ${winner.toLowerCase()}.`;
    render(false);
  });

  el.draw.addEventListener("click", () => {
    if (over()) return;
    if (confirm("Согласиться на ничью?")) {
      result = "Ничья по соглашению.";
      render(false);
    }
  });

  el.copy.addEventListener("click", async () => {
    const text = chess.history().map((m, i) => (i % 2 === 0 ? `${i / 2 + 1}. ` : "") + m).join(" ");
    try {
      await navigator.clipboard.writeText(text || "—");
      el.copy.textContent = "Скопировано";
      setTimeout(() => { if (alive) el.copy.textContent = "Скопировать ходы"; }, 1500);
    } catch {
      el.copy.textContent = text || "Ходов нет";
    }
  });

  render(false);

  return {
    cleanup() {
      alive = false;
      board.remove();
    },
  };
}
