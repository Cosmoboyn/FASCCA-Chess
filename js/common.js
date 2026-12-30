// Общие помощники: DOM, хранилище, доска.

export const $ = (sel, root = document) => root.querySelector(sel);

export function html(markup) {
  const t = document.createElement("template");
  t.innerHTML = markup.trim();
  return t.content.firstElementChild;
}

// localStorage может быть недоступен (приватный режим, заблокированные данные сайта)
export function loadState(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

export function saveState(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* нет доступа к хранилищу — просто не сохраняем */
  }
}

// Создаёт доску <chess-board>. Возвращает элемент.
export function createBoard(container, { orientation = "white", draggable = false } = {}) {
  const board = document.createElement("chess-board");
  board.className = "board";
  board.orientation = orientation;
  board.draggablePieces = draggable;
  container.appendChild(board);
  return board;
}

// Показывает позицию по FEN (chessboard-element понимает часть FEN с фигурами).
export function showFen(board, fen, animate = true) {
  board.setPosition(fen.split(" ")[0], animate);
}

// Подсветка клеток. Метод внутренний у chessboard-element, поэтому обёрнут в try.
export function highlightSquares(board, squares) {
  try {
    board._highlightedSquares.clear();
    for (const sq of squares) board._highlightSquare(sq);
    board.requestUpdate("_highlightedSquares");
  } catch {
    /* если внутренний API изменится — подсветки просто не будет */
  }
}

export const PIECE_NAMES_RU = { p: "пешка", n: "конь", b: "слон", r: "ладья", q: "ферзь", k: "король" };

export function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}
