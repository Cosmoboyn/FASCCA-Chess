// Раздел «Задачи»: тактика из базы Lichess (CC0), фильтр по рейтингу и темам.
import { Chess } from "./vendor/chess.js";
import { html, createBoard, showFen, highlightSquares, loadState, saveState, sleep, $ } from "./common.js";

const STATS_KEY = "fascca.puzzles.stats";
const PRESET_TOPS = 28; // сколько тем показывать как кнопки

const THEME_RU = {
  mate: "Мат", mateIn1: "Мат в 1", mateIn2: "Мат в 2", mateIn3: "Мат в 3", mateIn4: "Мат в 4", mateIn5: "Мат в 5",
  backRankMate: "Мат на 1-й горизонтали", smotheredMate: "Удушающий мат", doubleCheck: "Двойной шах",
  short: "Короткая", long: "Длинная", veryLong: "Очень длинная", oneMove: "Один ход",
  endgame: "Эндшпиль", middlegame: "Миттельшпиль", opening: "Дебют",
  rookEndgame: "Ладейный эндшпиль", pawnEndgame: "Пешечный эндшпиль", bishopEndgame: "Слоновый эндшпиль",
  knightEndgame: "Коневой эндшпиль", queenEndgame: "Ферзевой эндшпиль", queenRookEndgame: "Ферзь и ладья",
  fork: "Вилка", pin: "Связка", skewer: "Рентген", discoveredAttack: "Вскрытое нападение",
  discoveredCheck: "Вскрытый шах", deflection: "Перегрузка", attraction: "Притяжение",
  sacrifice: "Жертва", clearance: "Расчистка", interference: "Перекрытие", xRayAttack: "Рентгеновская атака",
  hangingPiece: "Незащищённая фигура", trappedPiece: "Запертая фигура", zugzwang: "Цугцванг",
  promotion: "Превращение", advancedPawn: "Продвинутая пешка", enPassant: "Взятие на проходе",
  crushing: "Разгром", advantage: "Преимущество", equality: "Равенство",
  kingsideAttack: "Атака на королевском фланге", queensideAttack: "Атака на ферзевом фланге",
  exposedKing: "Открытый король", defensiveMove: "Защитный ход", quietMove: "Тихий ход",
  capturingDefender: "Взятие защитника", master: "Партия мастеров", masterVsMaster: "Мастер против мастера",
  superGM: "Партия сильнейших",
};
const themeName = (t) => THEME_RU[t] || t;

// ---------- база задач ----------

let dbPromise = null;

function parseCsv(text) {
  const lines = text.split("\n");
  const out = [];
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i].replace(/\r$/, "");
    if (!line) continue;
    const f = line.split(",");
    if (f.length < 10) continue;
    const rating = parseInt(f[3], 10);
    if (Number.isNaN(rating)) continue; // пара битых строк в исходнике — пропускаем
    out.push({
      id: f[0],
      fen: f[1],
      moves: f[2],
      rating,
      themes: " " + (f[7] || "").trim() + " ",
      url: f[8] || "",
    });
  }
  return out;
}

function loadDb() {
  if (!dbPromise) {
    dbPromise = (async () => {
      const res = await fetch("data/puzzles.csv.gz");
      if (!res.ok) throw new Error("Не найден файл data/puzzles.csv.gz");
      if (!("DecompressionStream" in window)) {
        throw new Error("Этот браузер не умеет распаковывать файлы. Откройте сайт в современном браузере.");
      }
      const text = await new Response(res.body.pipeThrough(new DecompressionStream("gzip"))).text();
      return parseCsv(text);
    })();
    dbPromise.catch(() => { dbPromise = null; });
  }
  return dbPromise;
}

function countThemes(list) {
  const counts = new Map();
  for (const p of list) {
    for (const t of p.themes.trim().split(" ")) {
      if (t) counts.set(t, (counts.get(t) || 0) + 1);
    }
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]);
}

// ---------- ходы ----------

function playUci(chess, uci) {
  const move = { from: uci.slice(0, 2), to: uci.slice(2, 4) };
  if (uci.length > 4) move.promotion = uci[4];
  return chess.move(move);
}

// ---------- страница ----------

export async function renderPuzzles(view) {
  const stats = loadState(STATS_KEY, { tried: 0, solved: 0 });
  const st = {
    alive: true,
    db: null,
    matches: [],
    themes: new Set(),
    min: 400,
    max: 3200,
    cur: null,   // текущая задача
    busy: false, // идёт ход соперника / показ решения
  };

  view.append(html(`
    <section>
      <div class="page-title">
        <h1>Задачи</h1>
        <p id="db-info">Загружаем базу…</p>
      </div>
      <div class="puzzle-layout">
        <div class="puzzle-side puzzle-task">
          <div class="panel">
            <div class="stat-row">
              <div class="stat"><b id="st-tried">${stats.tried}</b><span>задач начато</span></div>
              <div class="stat"><b id="st-solved">${stats.solved}</b><span>решено без ошибок</span></div>
            </div>
            <p id="turn-line" style="margin:16px 0 4px"></p>
            <p id="puzzle-meta" class="muted small" style="margin:0 0 10px"></p>
            <p id="status" class="status-line" role="status"></p>
            <div class="controls" style="margin-top:10px">
              <button class="btn small" id="hint" disabled>Подсказка</button>
              <button class="btn small" id="solution" disabled>Показать решение</button>
              <button class="btn small primary task-next" id="next" disabled>Следующая задача</button>
              <a class="btn small ghost" id="lichess" target="_blank" rel="noopener" hidden>Партия на lichess ↗</a>
            </div>
          </div>
        </div>
        <div id="board-slot"></div>
        <div class="puzzle-side puzzle-filters">
          <div class="panel">
            <div class="field">
              <span class="label">Рейтинг задачи</span>
              <div style="display:flex; gap:8px; align-items:center">
                <input class="input" id="rmin" type="number" min="0" max="3500" step="50" value="${st.min}" aria-label="Рейтинг от">
                <span class="muted">—</span>
                <input class="input" id="rmax" type="number" min="0" max="3500" step="50" value="${st.max}" aria-label="Рейтинг до">
              </div>
            </div>
            <div class="field" style="margin-top:14px">
              <span class="label">Темы (нужны все выбранные)</span>
              <div class="chips" id="theme-chips"></div>
            </div>
            <div class="controls" style="margin-top:16px">
              <button class="btn ghost" id="reset">Сбросить фильтры</button>
            </div>
            <p class="muted small" id="match-count" style="margin:12px 0 0"></p>
          </div>

        </div>
      </div>
    </section>`));

  const board = createBoard($("#board-slot", view), { draggable: true });
  const el = {
    info: $("#db-info", view),
    rmin: $("#rmin", view),
    rmax: $("#rmax", view),
    chips: $("#theme-chips", view),
    next: $("#next", view),
    reset: $("#reset", view),
    count: $("#match-count", view),
    turn: $("#turn-line", view),
    meta: $("#puzzle-meta", view),
    status: $("#status", view),
    hint: $("#hint", view),
    solution: $("#solution", view),
    lichess: $("#lichess", view),
    tried: $("#st-tried", view),
    solved: $("#st-solved", view),
  };

  function setStatus(text, cls = "") {
    el.status.textContent = text;
    el.status.className = "status-line " + cls;
  }

  function bumpStats(field) {
    stats[field] += 1;
    saveState(STATS_KEY, stats);
    el.tried.textContent = stats.tried;
    el.solved.textContent = stats.solved;
  }

  function updateTurn() {
    const c = st.cur;
    if (!c) { el.turn.textContent = ""; return; }
    const side = c.chess.turn() === "w" ? "Белые" : "Чёрные";
    const dot = c.chess.turn() === "w" ? "w" : "b";
    const who = c.userColor === c.chess.turn() ? "ваш ход" : "ход соперника";
    el.turn.innerHTML = `<span class="turn-dot ${dot}"></span>${side} — ${who}`;
  }

  function refreshCount() {
    const n = st.matches.length;
    el.count.textContent = `Подходящих задач: ${n.toLocaleString("ru-RU")}`;
  }

  // Фильтры меняют список, но текущую нерешённую задачу не заменяют
  function filtersChanged() {
    filterMatches();
    if (!st.cur || st.cur.done) nextPuzzle();
    else setStatus("Новые фильтры применятся к следующей задаче.");
  }

  function filterMatches() {
    const out = [];
    const themes = [...st.themes];
    for (const p of st.db) {
      if (p.rating < st.min || p.rating > st.max) continue;
      let ok = true;
      for (const t of themes) {
        if (!p.themes.includes(" " + t + " ")) { ok = false; break; }
      }
      if (ok) out.push(p);
    }
    st.matches = out;
    refreshCount();
  }

  function applyUserMoveSync() {
    showFen(board, st.cur.chess.fen(), true);
  }

  function finishSolved() {
    const c = st.cur;
    c.done = true;
    el.hint.disabled = true;
    el.solution.disabled = true;
    el.next.disabled = false;
    if (c.mistakes === 0 && !c.revealed) bumpStats("solved");
    setStatus(c.revealed ? "Решение показано." : "Задача решена! ✓", c.revealed ? "" : "ok");
    el.next.textContent = "Следующая задача";
  }

  function autoOpponentMove() {
    const c = st.cur;
    if (!st.alive || !c || st.cur !== c) return;
    const uci = c.moves[c.idx];
    playUci(c.chess, uci);
    c.idx++;
    highlightSquares(board, [uci.slice(0, 2), uci.slice(2, 4)]);
    showFen(board, c.chess.fen(), true);
    st.busy = false;
    updateTurn();
    setStatus("Ваш ход.");
  }

  function startPuzzle(p) {
    const chess = new Chess(p.fen);
    const moves = p.moves.split(" ");
    const first = moves[0]; // соперник делает первый ход сам
    playUci(chess, first);
    const userColor = chess.turn();
    st.cur = {
      p, chess, moves, idx: 1, userColor,
      mistakes: 0, hints: 0, revealed: false, done: false,
    };
    st.busy = false;
    board.orientation = userColor === "w" ? "white" : "black";
    showFen(board, chess.fen(), false);
    highlightSquares(board, [first.slice(0, 2), first.slice(2, 4)]);
    el.meta.textContent = `Рейтинг ${p.rating} · ходов в решении: ${Math.ceil((moves.length - 1) / 2)} · ${
      [...p.themes.trim().split(" ")].slice(0, 4).map(themeName).join(", ")
    }`;
    el.lichess.hidden = !p.url;
    if (p.url) el.lichess.href = p.url;
    el.hint.disabled = false;
    el.solution.disabled = false;
    el.next.disabled = true; // пока задача не решена, следующую открыть нельзя
    updateTurn();
    setStatus("Найдите лучший ход.");
    bumpStats("tried");
  }

  function nextPuzzle() {
    if (!st.matches.length) {
      setStatus("Нет задач под эти фильтры — расширьте диапазон или уберите тему.", "bad");
      return;
    }
    const p = st.matches[Math.floor(Math.random() * st.matches.length)];
    startPuzzle(p);
  }

  // ----- доска: перетаскивание -----

  board.addEventListener("drag-start", (e) => {
    const c = st.cur;
    if (!c || c.done || st.busy || c.chess.turn() !== c.userColor) {
      e.preventDefault();
      return;
    }
    if (e.detail.piece[0] !== c.userColor) e.preventDefault();
  });

  board.addEventListener("drop", (e) => {
    const c = st.cur;
    const { source, target } = e.detail;
    if (!c || c.done || st.busy) {
      e.detail.setAction("snapback");
      return;
    }
    const expected = c.moves[c.idx];
    if (source === expected.slice(0, 2) && target === expected.slice(2, 4)) {
      playUci(c.chess, expected);
      c.idx++;
      highlightSquares(board, [source, target]);
      applyUserMoveSync();
      if (c.idx >= c.moves.length) {
        finishSolved();
        return;
      }
      st.busy = true;
      updateTurn();
      setStatus("Верно! Ход соперника…", "ok");
      setTimeout(autoOpponentMove, 380);
    } else {
      e.detail.setAction("snapback");
      c.mistakes++;
      setStatus("Не то. Попробуйте другой ход.", "bad");
    }
  });

  // ----- кнопки -----

  el.hint.addEventListener("click", () => {
    const c = st.cur;
    if (!c || c.done || st.busy) return;
    const exp = c.moves[c.idx];
    c.hints++;
    if (c.hints === 1) {
      highlightSquares(board, [exp.slice(0, 2)]);
      setStatus("Подсказка: ходите фигурой с выделенной клетки.");
    } else {
      highlightSquares(board, [exp.slice(0, 2), exp.slice(2, 4)]);
      setStatus(`Подсказка: ход на ${exp.slice(2, 4)}.`);
    }
  });

  el.solution.addEventListener("click", async () => {
    const c = st.cur;
    if (!c || c.done || st.busy) return;
    c.revealed = true;
    st.busy = true;
    el.hint.disabled = true;
    el.solution.disabled = true;
    while (c.idx < c.moves.length && st.alive && st.cur === c) {
      const uci = c.moves[c.idx];
      playUci(c.chess, uci);
      c.idx++;
      highlightSquares(board, [uci.slice(0, 2), uci.slice(2, 4)]);
      showFen(board, c.chess.fen(), true);
      await sleep(700);
    }
    if (!st.alive || st.cur !== c) return;
    st.busy = false;
    finishSolved();
  });

  el.next.addEventListener("click", () => {
    if (st.cur && !st.cur.done) return;
    nextPuzzle();
  });

  el.rmin.addEventListener("change", () => {
    st.min = Number(el.rmin.value) || 0;
    filtersChanged();
  });
  el.rmax.addEventListener("change", () => {
    st.max = Number(el.rmax.value) || 3500;
    filtersChanged();
  });

  el.reset.addEventListener("click", () => {
    st.min = 400; st.max = 3200;
    el.rmin.value = st.min; el.rmax.value = st.max;
    st.themes.clear();
    el.chips.querySelectorAll(".chip").forEach((c) => c.setAttribute("aria-pressed", "false"));
    filtersChanged();
  });

  // ----- загрузка -----

  try {
    st.db = await loadDb();
    if (!st.alive) return;
    el.info.textContent = `В базе ${st.db.length.toLocaleString("ru-RU")} задач из Lichess`;
    const tops = countThemes(st.db).slice(0, PRESET_TOPS);
    for (const [t] of tops) {
      const b = html(`<button class="chip" type="button" aria-pressed="false" data-theme="${t}">${themeName(t)}</button>`);
      b.addEventListener("click", () => {
        const on = !st.themes.has(t);
        on ? st.themes.add(t) : st.themes.delete(t);
        b.setAttribute("aria-pressed", String(on));
        filtersChanged();
      });
      el.chips.append(b);
    }
    filterMatches();
    nextPuzzle();
  } catch (err) {
    el.info.textContent = "";
    setStatus(String(err.message || err), "bad");
  }

  return {
    cleanup() {
      st.alive = false;
      st.cur = null;
      board.remove();
    },
  };
}

// Для превью на главной: случайная задача в позиции после первого хода соперника
export async function randomPuzzlePreview() {
  const db = await loadDb();
  const p = db[Math.floor(Math.random() * db.length)];
  const chess = new Chess(p.fen);
  playUci(chess, p.moves.split(" ")[0]);
  return { fen: chess.fen(), orientation: chess.turn() === "w" ? "white" : "black" };
}
