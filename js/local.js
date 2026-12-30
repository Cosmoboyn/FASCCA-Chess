// Раздел «Игра на двоих»: два игрока за одним устройством, ходы по очереди.
import { Chess } from "./vendor/chess.js";
import { html, createBoard, showFen, highlightSquares, $ } from "./common.js";

export async function renderLocal(view) {
  view.append(html(`
    <section>
      <div class="page-title">
        <h1>Игра на двоих</h1>
        <p>Оба игрока за одним устройством</p>
      </div>
      <div class="two-col">
        <div id="board-slot"></div>
        <div class="panel" style="display:grid; gap:14px">
          <p id="turn" style="margin:0"></p>
          <p id="status" class="status-line" role="status"></p>
          <div class="controls">
            <button class="btn primary" id="new">Новая партия</button>
            <button class="btn" id="undo">Отменить ход</button>
            <button class="btn" id="flip">Перевернуть доску</button>
          </div>
          <div id="moves" class="move-list"></div>
        </div>
      </div>
    </section>`));

  const board = createBoard($("#board-slot", view), { draggable: true });
  const el = {
    turn: $("#turn", view),
    status: $("#status", view),
    undo: $("#undo", view),
    moves: $("#moves", view),
  };
  const chess = new Chess();
  let alive = true;

  function over() {
    if (chess.isCheckmate()) return chess.turn() === "w" ? "Мат. Победили чёрные." : "Мат. Победили белые.";
    if (chess.isStalemate()) return "Пат. Ничья.";
    if (chess.isDraw()) return "Ничья.";
    return null;
  }

  function render(animate = true) {
    if (!alive) return;
    showFen(board, chess.fen(), animate);
    const side = chess.turn() === "w" ? "Ход белых" : "Ход чёрных";
    el.turn.innerHTML = `<span class="turn-dot ${chess.turn()}"></span>${side}`;

    const end = over();
    board.draggablePieces = !end;
    el.status.textContent = end || (chess.inCheck() ? "Шах!" : "");
    el.status.className = "status-line " + (end ? "ok" : "bad");

    el.undo.disabled = chess.history().length === 0;

    const hist = chess.history();
    const rows = [];
    for (let i = 0; i < hist.length; i += 2) {
      rows.push(`<span class="num">${i / 2 + 1}.</span><span>${hist[i]}</span><span>${hist[i + 1] ?? ""}</span>`);
    }
    el.moves.innerHTML = rows.length ? rows.join("") : `<span class="muted small" style="grid-column:1/-1">Ходов пока нет</span>`;
    el.moves.scrollTop = el.moves.scrollHeight;
  }

  board.addEventListener("drop", (e) => {
    const { source, target } = e.detail;
    const legal = chess.moves({ verbose: true }).find((m) => m.from === source && m.to === target);
    if (!legal || over()) {
      e.detail.setAction("snapback");
      return;
    }
    // превращение пешки — всегда в ферзя
    chess.move({ from: source, to: target, promotion: legal.promotion ? "q" : undefined });
    highlightSquares(board, [source, target]);
    render(false);
  });

  $("#new", view).addEventListener("click", () => {
    chess.reset();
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

  render(false);

  return {
    cleanup() {
      alive = false;
      board.remove();
    },
  };
}
