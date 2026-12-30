// Раздел «Игра с компьютером»: Stockfish 11 / 16 / 19 прямо в браузере (WebAssembly, в Web Worker).
import { Chess } from "./vendor/chess.js";
import { html, createBoard, showFen, highlightSquares, loadState, saveState, $ } from "./common.js";

const PREFS_KEY = "fascca.computer.prefs";
const START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

const ENGINES = [
  { id: "sf19", name: "Stockfish 19", src: "engines/sf19/stockfish-19-lite-single.js", hint: "самый сильный" },
  { id: "sf16", name: "Stockfish 16", src: "engines/sf16/stockfish-nnue-16-single.js", hint: "нейросетевая оценка, первая загрузка дольше" },
  { id: "sf11", name: "Stockfish 11", src: "engines/sf11/stockfish.js", hint: "классический, быстрый старт" },
];

// skill — «Skill Level» движка (0–20), movetime — сколько думает за ход, мс
const LEVELS = [
  { id: "easy", name: "Лёгкий", skill: 3, movetime: 300 },
  { id: "medium", name: "Средний", skill: 10, movetime: 800 },
  { id: "hard", name: "Сильный", skill: 16, movetime: 1500 },
  { id: "max", name: "Максимум", skill: 20, movetime: 3000 },
];

// Обёртка над UCI-движком в Web Worker
class Engine {
  constructor(src) {
    this.worker = new Worker(src);
    this.listeners = new Set();
    this.worker.onmessage = (e) => {
      const line = String(e.data);
      for (const fn of [...this.listeners]) fn(line);
    };
    this.worker.onerror = () => {
      for (const fn of [...this.listeners]) fn("__error__");
    };
  }

  send(cmd) {
    this.worker.postMessage(cmd);
  }

  waitFor(pattern, timeoutMs) {
    return new Promise((resolve, reject) => {
      let timer = null;
      const fn = (line) => {
        if (line === "__error__") {
          clearTimeout(timer);
          this.listeners.delete(fn);
          reject(new Error("Движок не запустился. Проверьте, что сайт открыт через http(s), а не file://"));
        } else if (pattern.test(line)) {
          clearTimeout(timer);
          this.listeners.delete(fn);
          resolve(line);
        }
      };
      if (timeoutMs) {
        timer = setTimeout(() => {
          this.listeners.delete(fn);
          reject(new Error("Движок не отвечает"));
        }, timeoutMs);
      }
      this.listeners.add(fn);
    });
  }

  async init() {
    this.send("uci");
    await this.waitFor(/^uciok/, 120000);
    this.send("isready");
    await this.waitFor(/^readyok/, 120000);
  }

  // Возвращает ход в UCI-формате, например "e2e4" или "e7e8q"
  async bestMove(fen, movetime, skill) {
    this.send(`setoption name Skill Level value ${skill}`);
    this.send(`position fen ${fen}`);
    this.send(`go movetime ${movetime}`);
    const line = await this.waitFor(/^bestmove/, movetime + 60000);
    const uci = line.split(" ")[1];
    return uci && uci !== "(none)" ? uci : null;
  }

  terminate() {
    try { this.worker.terminate(); } catch { /* уже остановлен */ }
    this.listeners.clear();
  }
}

function uciToMove(chess, uci) {
  const m = { from: uci.slice(0, 2), to: uci.slice(2, 4) };
  if (uci.length > 4) m.promotion = uci[4];
  return chess.move(m);
}

export async function renderComputer(view) {
  const prefs = loadState(PREFS_KEY, { engine: "sf19", level: "medium", color: "w" });

  view.append(html(`
    <section>
      <div class="page-title">
        <h1>Игра с компьютером</h1>
        <p>Движок работает прямо в вашем браузере</p>
      </div>
      <div class="two-col">
        <div id="board-slot"></div>
        <div class="panel" style="display:grid; gap:14px">
          <div class="field">
            <label for="engine">Движок</label>
            <select id="engine" class="input">
              ${ENGINES.map((e) => `<option value="${e.id}">${e.name} — ${e.hint}</option>`).join("")}
            </select>
          </div>
          <div class="field">
            <label for="level">Уровень силы</label>
            <select id="level" class="input">
              ${LEVELS.map((l) => `<option value="${l.id}">${l.name}</option>`).join("")}
            </select>
          </div>
          <div class="field">
            <label for="color">Вы играете</label>
            <select id="color" class="input">
              <option value="w">белыми</option>
              <option value="b">чёрными</option>
            </select>
          </div>
          <div class="controls">
            <button class="btn primary" id="new">Новая партия</button>
            <button class="btn" id="undo">Отменить ход</button>
            <button class="btn" id="hint">Подсказка</button>
          </div>
          <p id="status" class="status-line" role="status"></p>
          <p id="hint-text" class="muted small" style="margin:0"></p>
          <div id="moves" class="move-list" aria-label="Ходы партии"></div>
        </div>
      </div>
    </section>`));

  const board = createBoard($("#board-slot", view), { draggable: false });
  const el = {
    engine: $("#engine", view),
    level: $("#level", view),
    color: $("#color", view),
    new: $("#new", view),
    undo: $("#undo", view),
    hint: $("#hint", view),
    status: $("#status", view),
    hintText: $("#hint-text", view),
    moves: $("#moves", view),
  };

  el.engine.value = prefs.engine;
  el.level.value = prefs.level;
  el.color.value = prefs.color;

  const st = {
    alive: true,
    chess: new Chess(),
    userColor: prefs.color,
    engine: null,
    engineId: null,
    thinking: false,
    gen: 0, // номер партии: устаревшие ответы движка игнорируются
  };

  const levelOf = () => LEVELS.find((l) => l.id === el.level.value) || LEVELS[1];
  const engineOf = () => ENGINES.find((e) => e.id === el.engine.value) || ENGINES[0];

  function setStatus(text, cls = "") {
    el.status.textContent = text;
    el.status.className = "status-line " + cls;
  }

  function over() {
    const c = st.chess;
    if (c.isCheckmate()) return c.turn() === "w" ? "Мат. Победили чёрные." : "Мат. Победили белые.";
    if (c.isStalemate()) return "Пат. Ничья.";
    if (c.isDraw()) return "Ничья.";
    return null;
  }

  function renderMoves() {
    const hist = st.chess.history();
    const rows = [];
    for (let i = 0; i < hist.length; i += 2) {
      rows.push(
        `<span class="num">${i / 2 + 1}.</span><span>${hist[i]}</span><span>${hist[i + 1] ?? ""}</span>`
      );
    }
    el.moves.innerHTML = rows.length ? rows.join("") : `<span class="muted small" style="grid-column:1/-1">Ходов пока нет</span>`;
    el.moves.scrollTop = el.moves.scrollHeight;
  }

  function refreshBoard(animate = true) {
    showFen(board, st.chess.fen(), animate);
    const isUserTurn = st.chess.turn() === st.userColor && !over() && !st.thinking;
    board.draggablePieces = isUserTurn;
    el.undo.disabled = st.thinking || st.chess.history().length === 0;
    el.hint.disabled = st.thinking || !isUserTurn;
    renderMoves();
  }

  function showStatus() {
    const end = over();
    if (end) return setStatus(end, "ok");
    const inCheck = st.chess.inCheck();
    if (st.thinking) return setStatus("Компьютер думает…");
    if (st.chess.turn() === st.userColor) return setStatus(inCheck ? "Шах! Ваш ход." : "Ваш ход.");
    setStatus("Ход компьютера.");
  }

  async function ensureEngine() {
    const eng = engineOf();
    if (st.engine && st.engineId === eng.id) return st.engine;
    st.engine?.terminate();
    st.engine = null;
    st.engineId = null;
    setStatus(`Загружаем ${eng.name}…`);
    const e = new Engine(eng.src);
    await e.init();
    if (!st.alive) { e.terminate(); return null; }
    st.engine = e;
    st.engineId = eng.id;
    return e;
  }

  // Ход компьютера: спрашиваем движок и применяем ход
  async function playComputerMove() {
    const gen = st.gen;
    st.thinking = true;
    refreshBoard(false);
    showStatus();
    try {
      const e = await ensureEngine();
      if (!e || gen !== st.gen || !st.alive) return;
      const lvl = levelOf();
      const uci = await e.bestMove(st.chess.fen(), lvl.movetime, lvl.skill);
      if (gen !== st.gen || !st.alive) return;
      if (uci) {
        const mv = uciToMove(st.chess, uci);
        if (mv) highlightSquares(board, [mv.from, mv.to]);
      }
    } catch (err) {
      if (gen === st.gen) setStatus(err.message || String(err), "bad");
    } finally {
      if (gen === st.gen && st.alive) {
        st.thinking = false;
        refreshBoard(true);
        showStatus();
      }
    }
  }

  function newGame() {
    st.gen++;
    st.thinking = false;
    st.chess.reset();
    st.userColor = el.color.value;
    board.orientation = st.userColor === "w" ? "white" : "black";
    el.hintText.textContent = "";
    highlightSquares(board, []);
    showFen(board, START_FEN, false);
    refreshBoard(false);
    showStatus();
    if (st.chess.turn() !== st.userColor) playComputerMove();
  }

  // Ход человека: перетаскивание
  board.addEventListener("drop", (e) => {
    const { source, target } = e.detail;
    if (st.thinking || over() || st.chess.turn() !== st.userColor) {
      e.detail.setAction("snapback");
      return;
    }
    const legal = st.chess.moves({ verbose: true }).find((m) => m.from === source && m.to === target);
    if (!legal) {
      e.detail.setAction("snapback");
      return;
    }
    // Превращение пешки — всегда в ферзя (для простоты)
    st.chess.move({ from: source, to: target, promotion: legal.promotion ? "q" : undefined });
    el.hintText.textContent = "";
    highlightSquares(board, [source, target]);
    refreshBoard(false);
    showStatus();
    if (!over()) playComputerMove();
  });

  el.new.addEventListener("click", () => {
    saveState(PREFS_KEY, { engine: el.engine.value, level: el.level.value, color: el.color.value });
    newGame();
  });

  el.engine.addEventListener("change", () => {
    saveState(PREFS_KEY, { engine: el.engine.value, level: el.level.value, color: el.color.value });
    newGame();
  });

  el.level.addEventListener("change", () => {
    saveState(PREFS_KEY, { engine: el.engine.value, level: el.level.value, color: el.color.value });
  });

  el.color.addEventListener("change", () => {
    saveState(PREFS_KEY, { engine: el.engine.value, level: el.level.value, color: el.color.value });
    newGame();
  });

  el.undo.addEventListener("click", () => {
    if (st.thinking) return;
    st.gen++;
    // отменяем ход компьютера и свой — возвращаемся на ход пользователя
    st.chess.undo();
    if (st.chess.turn() !== st.userColor) st.chess.undo();
    highlightSquares(board, []);
    el.hintText.textContent = "";
    refreshBoard(true);
    showStatus();
  });

  el.hint.addEventListener("click", async () => {
    if (st.thinking || over() || st.chess.turn() !== st.userColor) return;
    const gen = st.gen;
    st.thinking = true;
    refreshBoard(false);
    el.hintText.textContent = "Ищем лучший ход…";
    try {
      const e = await ensureEngine();
      if (!e || gen !== st.gen) return;
      const uci = await e.bestMove(st.chess.fen(), 1000, 20);
      if (gen !== st.gen || !st.alive) return;
      if (uci) {
        const probe = new Chess(st.chess.fen());
        const mv = uciToMove(probe, uci);
        highlightSquares(board, [uci.slice(0, 2), uci.slice(2, 4)]);
        el.hintText.textContent = mv ? `Лучший ход: ${mv.san}` : "";
      }
    } catch (err) {
      if (gen === st.gen) el.hintText.textContent = err.message || String(err);
    } finally {
      if (gen === st.gen && st.alive) {
        st.thinking = false;
        refreshBoard(false);
        showStatus();
      }
    }
  });

  newGame();

  return {
    cleanup() {
      st.alive = false;
      st.gen++;
      st.engine?.terminate();
      st.engine = null;
      board.remove();
    },
  };
}
