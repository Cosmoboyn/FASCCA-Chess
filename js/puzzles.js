// Раздел «Задачи»: тактика, фильтр по рейтингу и темам.
import { Chess } from "./vendor/chess.js";
import { html, createBoard, showFen, highlightSquares, loadState, saveState, sleep, $ } from "./common.js";
import { subscribeMe, recordSolve, isConfigured, titleBadge, ratingChange } from "./community.js";

const STATS_KEY = "fascca.puzzles.stats";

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
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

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

// Очки за задачу: 1 — решил сразу, 0.5 — с ошибками, 0 — показал решение
const scoreOf = (c) => (c.revealed ? 0 : c.mistakes === 0 ? 1 : 0.5);

// ---------- страница задач ----------

export async function renderPuzzles(view, parts = []) {
  const stats = loadState(STATS_KEY, { tried: 0, solved: 0 });
  const routeTheme = parts[0] === "t" && parts[1] ? decodeURIComponent(parts[1]) : null;
  const routeId = parts[0] && parts[0] !== "t" ? decodeURIComponent(parts[0]) : null;
  const st = {
    alive: true,
    db: null,
    matches: [],
    theme: routeTheme,
    min: 400,
    max: 3200,
    cur: null,   // текущая задача
    busy: false, // идёт ход соперника / показ решения
    me: null,    // рейтинг вошедшего пользователя
    lastPid: null, // номер предыдущей решённой задачи (для проверки повтора)
    log: [],     // решённые в этой сессии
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
            <div id="my-rating" class="rating-line"></div>
            <p id="turn-line" style="margin:12px 0 4px"></p>
            <p id="puzzle-meta" class="muted small" style="margin:0 0 10px"></p>
            <p id="status" class="status-line" role="status"></p>
            <div class="controls" style="margin-top:10px">
              <button class="btn small" id="hint" disabled>Подсказка</button>
              <button class="btn small" id="solution" disabled>Показать решение</button>
              <button class="btn small primary task-next" id="next" disabled>Следующая задача</button>
            </div>
            <div class="controls" style="margin-top:10px">
              <a class="btn small ghost" id="game-link" target="_blank" rel="noopener" hidden>Партия ↗</a>
            </div>
          </div>
        </div>
        <div class="puzzle-center">
          <div id="board-slot"></div>
          <div class="panel solve-panel">
            <h2>Решённые в этой сессии</h2>
            <div id="log" class="solve-list"><p class="muted small" style="margin:0">Пока ничего. Решённые задачи появятся здесь.</p></div>
          </div>
        </div>
        <div class="puzzle-side puzzle-filters">
          <div class="panel">
            <span class="label">Тема</span>
            <p id="theme-now" style="margin:4px 0 10px"></p>
            <div class="controls">
              <a class="btn small" href="#/themes">Выбрать тему</a>
            </div>
            <div class="field" style="margin-top:16px">
              <span class="label">Рейтинг задачи</span>
              <div class="row-gap">
                <input class="input" id="rmin" type="number" min="0" max="3500" step="50" value="${st.min}" aria-label="Рейтинг от">
                <span class="muted">—</span>
                <input class="input" id="rmax" type="number" min="0" max="3500" step="50" value="${st.max}" aria-label="Рейтинг до">
              </div>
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
    themeNow: $("#theme-now", view),
    myRating: $("#my-rating", view),
    next: $("#next", view),
    count: $("#match-count", view),
    turn: $("#turn-line", view),
    meta: $("#puzzle-meta", view),
    status: $("#status", view),
    hint: $("#hint", view),
    solution: $("#solution", view),
    gameLink: $("#game-link", view),
    log: $("#log", view),
  };

  function setStatus(text, cls = "") {
    el.status.textContent = text;
    el.status.className = "status-line " + cls;
  }

  function renderRating() {
    if (!isConfigured()) {
      el.myRating.innerHTML = `<span class="muted small">Рейтинг недоступен: аккаунты не подключены.</span>`;
    } else if (st.me === undefined) {
      el.myRating.innerHTML = `<span class="muted small">Рейтинг загружается…</span>`;
    } else if (st.me === null) {
      el.myRating.innerHTML = `<span class="muted small">Войдите, чтобы рейтинг сохранялся: <a href="#/account">Аккаунт</a></span>`;
    } else {
      el.myRating.innerHTML = `Ваш рейтинг: <b>${st.me.rating}</b> ${titleBadge(st.me.rating)}`;
    }
  }

  function bumpStats(field) {
    stats[field] += 1;
    saveState(STATS_KEY, stats);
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
    el.count.textContent = `Подходящих задач: ${st.matches.length.toLocaleString("ru-RU")}`;
  }

  function refreshTheme() {
    el.themeNow.innerHTML = st.theme ? `<b>${esc(themeName(st.theme))}</b>` : "Все темы";
  }

  // Фильтры меняют список, но текущую нерешённую задачу не заменяют
  function filtersChanged() {
    filterMatches();
    if (!st.cur || st.cur.done) nextPuzzle();
    else setStatus("Новые фильтры применятся к следующей задаче.");
  }

  function filterMatches() {
    const out = [];
    for (const p of st.db) {
      if (p.rating < st.min || p.rating > st.max) continue;
      if (st.theme && !p.themes.includes(" " + st.theme + " ")) continue;
      out.push(p);
    }
    st.matches = out;
    refreshCount();
  }

  const fmtDelta = (d) => (d > 0 ? `+${d}` : `${d}`);

  function renderLog() {
    el.log.innerHTML = st.log.slice(0, 60).map((r) => {
      const cls = r.score === 0 ? "bad" : r.score === 1 ? "ok" : "mid";
      const mark = r.score === 1 ? "✓" : r.score === 0 ? "✗" : "~";
      const delta = r.pending ? "…" : r.delta === null ? "—" : r.repeat ? "повтор, 0" : fmtDelta(r.delta);
      return `<div class="solve ${cls}">
        <span>${mark} Задача ${esc(r.id)}</span>
        <span class="muted small">рейтинг задачи ${esc(r.pr)}</span>
        <b>${delta}</b>
      </div>`;
    }).join("");
  }

  // Результат показываем сразу, а базу ждём в фоне
  async function finishSolved() {
    const c = st.cur;
    c.done = true;
    el.hint.disabled = true;
    el.solution.disabled = true;
    el.next.disabled = false;
    el.gameLink.hidden = !c.p.url;
    if (c.p.url) el.gameLink.href = c.p.url;
    if (!c.revealed && c.mistakes === 0) bumpStats("solved");

    const score = scoreOf(c);
    const repeatLocal = st.lastPid === c.p.id;
    st.lastPid = c.p.id;
    const entry = { id: c.p.id, pr: c.p.rating, score, delta: null, repeat: repeatLocal, pending: true };
    st.log.unshift(entry);

    const hasRating = !!st.me && typeof st.me.rating === "number";
    if (hasRating) {
      entry.delta = repeatLocal ? 0 : ratingChange(st.me.rating, c.p.rating, score);
      entry.pending = false;
      setStatus(`${c.revealed ? "Решение показано." : "Задача решена!"} Рейтинг ${fmtDelta(entry.delta)}…`, c.revealed ? "bad" : "ok");
      entry.pending = true;
    } else {
      setStatus(c.revealed ? "Решение показано." : "Задача решена! Войдите, чтобы рейтинг сохранялся.", c.revealed ? "bad" : "ok");
    }
    renderLog();

    let result = null;
    if (hasRating) {
      try {
        result = await recordSolve({ pid: c.p.id, pr: c.p.rating, score });
      } catch (err) {
        if (st.alive) setStatus("Рейтинг не сохранился: " + (err.message || err), "bad");
      }
    }
    if (!st.alive) return;

    if (result) {
      entry.pending = false;
      entry.delta = result.delta;
      entry.repeat = result.repeat;
      st.me = { ...st.me, rating: result.after };
      renderRating();
      if (c.revealed) {
        setStatus(`Решение показано. Рейтинг ${fmtDelta(result.delta)} (стало ${result.after}).`, "bad");
      } else if (result.repeat) {
        setStatus(`Задача повторилась подряд, очки не начисляются. Рейтинг: ${result.after}.`);
      } else {
        setStatus(`${c.mistakes === 0 ? "Задача решена!" : "Задача решена с ошибками."} Рейтинг ${fmtDelta(result.delta)} (стало ${result.after}).`, "ok");
      }
    } else if (hasRating) {
      entry.pending = false; // не сохранилось: оставляем расчётное значение
    }
    renderLog();
  }

  function startPuzzle(p) {
    const chess = new Chess(p.fen);
    const moves = p.moves.split(" ");
    const first = moves[0]; // соперник делает первый ход сам
    playUci(chess, first);
    const userColor = chess.turn();
    st.cur = { p, chess, moves, idx: 1, userColor, mistakes: 0, hints: 0, revealed: false, done: false };
    st.busy = false;
    board.orientation = userColor === "w" ? "white" : "black";
    showFen(board, chess.fen(), false);
    highlightSquares(board, [first.slice(0, 2), first.slice(2, 4)]);
    el.meta.textContent = `Номер ${p.id} · рейтинг задачи ${p.rating} · ходов в решении: ${Math.ceil((moves.length - 1) / 2)} · ${
      [...p.themes.trim().split(" ")].filter(Boolean).slice(0, 3).map(themeName).join(", ")
    }`;
    el.gameLink.hidden = true;
    el.hint.disabled = false;
    el.solution.disabled = false;
    el.next.disabled = true; // пока задача не решена, следующую открыть нельзя
    updateTurn();
    setStatus("Найдите лучший ход.");
    bumpStats("tried");
  }

  function nextPuzzle() {
    if (!st.matches.length) {
      setStatus("Нет задач под эти фильтры — расширьте диапазон рейтинга или выберите другую тему.", "bad");
      return;
    }
    startPuzzle(st.matches[Math.floor(Math.random() * st.matches.length)]);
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
    // Фигуру просто подняли и вернули на ту же клетку — это не ход, ошибкой не считаем
    if (source === target) {
      e.detail.setAction("snapback");
      return;
    }
    const expected = c.moves[c.idx];
    if (source === expected.slice(0, 2) && target === expected.slice(2, 4)) {
      playUci(c.chess, expected);
      c.idx++;
      highlightSquares(board, [source, target]);
      showFen(board, c.chess.fen(), true);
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

  // ----- загрузка -----

  const unsubMe = await subscribeMe((data) => {
    if (!st.alive) return;
    st.me = data ? { rating: typeof data.profile.rating === "number" ? data.profile.rating : 1200 } : null;
    renderRating();
  });

  renderRating();
  refreshTheme();

  try {
    st.db = await loadDb();
    if (!st.alive) return { cleanup() {} };
    el.info.textContent = `В базе ${st.db.length.toLocaleString("ru-RU")} задач`;
    filterMatches();
    if (routeId) {
      const found = st.db.find((p) => p.id === routeId) || st.db.find((p) => p.id.toLowerCase() === routeId.toLowerCase());
      if (found) startPuzzle(found);
      else { setStatus(`Задача с номером «${routeId}» не найдена.`, "bad"); }
    } else {
      nextPuzzle();
    }
  } catch (err) {
    el.info.textContent = "";
    setStatus(String(err.message || err), "bad");
  }

  return {
    cleanup() {
      st.alive = false;
      st.cur = null;
      unsubMe();
      board.remove();
    },
  };
}

// ---------- выбор темы (отдельная страница) ----------

export async function renderThemes(view) {
  view.append(html(`
    <section>
      <div class="page-title">
        <h1>Выбор темы</h1>
        <p id="cnt">Загружаем…</p>
      </div>
      <div id="list" class="theme-list"><div class="loading">Загружаем базу…</div></div>
    </section>`));
  const list = $("#list", view);
  try {
    const db = await loadDb();
    $("#cnt", view).textContent = `В базе ${db.length.toLocaleString("ru-RU")} задач`;
    list.innerHTML = `<a class="theme-link" href="#/puzzles"><span>Все темы</span><span class="muted">${db.length.toLocaleString("ru-RU")}</span></a>` +
      countThemes(db).map(([t, n]) => `
        <a class="theme-link" href="#/puzzles/t/${encodeURIComponent(t)}">
          <span>${esc(themeName(t))}</span><span class="muted">${n.toLocaleString("ru-RU")}</span>
        </a>`).join("");
  } catch (err) {
    list.innerHTML = `<div class="empty">${esc(err.message || err)}</div>`;
  }
  return { cleanup() {} };
}

// Для превью на главной: случайная задача в позиции после первого хода соперника
export async function randomPuzzlePreview() {
  const db = await loadDb();
  const p = db[Math.floor(Math.random() * db.length)];
  const chess = new Chess(p.fen);
  playUci(chess, p.moves.split(" ")[0]);
  return { fen: chess.fen(), orientation: chess.turn() === "w" ? "white" : "black" };
}

// Поиск задачи по номеру (без загрузки страницы задач)
export async function findPuzzle(id) {
  const db = await loadDb();
  return db.find((p) => p.id === id) || db.find((p) => p.id.toLowerCase() === id.toLowerCase()) || null;
}

export { loadDb as loadPuzzleDb, themeName };
