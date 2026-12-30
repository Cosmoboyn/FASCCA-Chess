// Раздел «Анализ»: вставьте партию в PGN (или загрузите файл) — Stockfish оценит каждый ход.
import { Chess } from "./vendor/chess.js";
import { html, createBoard, showFen, highlightSquares, createEvalBar, $ } from "./common.js";
import { Engine } from "./engine.js";

const ENGINE_SRC = "engines/sf19/stockfish-19-lite-single.js";
const MATE_CP = 10000;

// Метки по потере оценки (в сантипешках, с точки зрения того, кто сделал ход)
function markFor(loss) {
  if (loss >= 300) return { text: "??", cls: "blunder", name: "грубая ошибка" };
  if (loss >= 150) return { text: "?", cls: "mistake", name: "ошибка" };
  if (loss >= 60) return { text: "?!", cls: "inacc", name: "неточность" };
  return null;
}

const fmt = (cp) => (cp / 100 >= 0 ? "+" : "") + (cp / 100).toFixed(2);

export async function renderAnalysis(view) {
  view.append(html(`
    <section>
      <div class="page-title">
        <h1>Анализ партии</h1>
        <p>Вставьте партию в формате PGN или загрузите файл</p>
      </div>
      <div id="input-area">
        <div class="panel analysis-input" style="display:grid; gap:12px; max-width:760px">
          <textarea class="input" id="pgn" rows="10" placeholder="[Event &quot;…&quot;]&#10;1. e4 e5 2. Nf3 …" aria-label="PGN"></textarea>
          <div class="controls">
            <label class="btn small ghost" style="cursor:pointer">Загрузить .pgn<input type="file" id="file" accept=".pgn,text/plain" hidden></label>
            <select class="input" id="depth" style="width:auto">
              <option value="8">быстро (глубина 8)</option>
              <option value="12" selected>обычно (глубина 12)</option>
              <option value="16">точно (глубина 16)</option>
            </select>
            <button class="btn primary" id="run">Анализировать</button>
          </div>
          <p id="input-status" class="status-line" role="status"></p>
        </div>
      </div>
      <div id="result" hidden></div>
    </section>`));

  const $pgn = $("#pgn", view);
  const $file = $("#file", view);
  const $run = $("#run", view);
  const $depth = $("#depth", view);
  const $status = $("#input-status", view);
  const $result = $("#result", view);

  let alive = true;
  let engine = null;
  let board = null;
  let bar = null;

  $file.addEventListener("change", async () => {
    const f = $file.files[0];
    if (!f) return;
    const raw = new Uint8Array(await f.arrayBuffer());
    let text;
    try { text = new TextDecoder("utf-8", { fatal: true }).decode(raw); }
    catch { text = new TextDecoder("windows-1251").decode(raw); }
    $pgn.value = text;
  });

  $run.addEventListener("click", () => runAnalysis());

  async function runAnalysis() {
    const text = $pgn.value.trim();
    if (!text) { $status.textContent = "Вставьте партию или загрузите файл."; $status.className = "status-line bad"; return; }

    // разбор PGN
    let game;
    try {
      game = new Chess();
      game.loadPgn(text);
    } catch (err) {
      $status.textContent = "Не удалось прочитать PGN. Проверьте формат (ходы в нотации SAN, без вариантов в скобках).";
      $status.className = "status-line bad";
      return;
    }
    const moves = game.history({ verbose: true });
    if (!moves.length) { $status.textContent = "В тексте нет ходов."; $status.className = "status-line bad"; return; }
    const headers = game.getHeaders();
    const positions = [moves[0].before, ...moves.map((m) => m.after)];
    const depth = Number($depth.value);

    $run.disabled = true;
    $status.className = "status-line";
    try {
      if (!engine) {
        $status.textContent = "Загружаем Stockfish…";
        engine = new Engine(ENGINE_SRC);
        await engine.init();
      }
      const vals = []; // оценка каждой позиции с точки зрения белых, в сантипешках
      for (let i = 0; i < positions.length; i++) {
        if (!alive) return;
        $status.textContent = `Анализ: позиция ${i + 1} из ${positions.length}…`;
        const r = await engine.evaluate(positions[i], depth);
        vals.push(r.mate !== null ? (r.mate > 0 ? MATE_CP : -MATE_CP) : r.cp);
      }
      $status.textContent = "";
      showResult({ moves, positions, vals, headers });
    } catch (err) {
      $status.textContent = err.message || String(err);
      $status.className = "status-line bad";
    } finally {
      $run.disabled = false;
    }
  }

  function showResult({ moves, positions, vals, headers }) {
    // потери и метки
    const marks = moves.map((m, i) => {
      const before = vals[i];
      const after = vals[i + 1];
      const loss = m.color === "w" ? before - after : after - before;
      return markFor(loss);
    });
    const summary = { w: { blunder: 0, mistake: 0, inacc: 0 }, b: { blunder: 0, mistake: 0, inacc: 0 } };
    marks.forEach((mk, i) => { if (mk) summary[moves[i].color][mk.cls]++; });

    $("#input-area", view).hidden = true;
    $result.hidden = false;
    const hasPlayers = headers.White && headers.Black && headers.White !== "?" && headers.Black !== "?";
    const title = hasPlayers
      ? `${headers.White} — ${headers.Black}${headers.Result && headers.Result !== "*" ? " · " + headers.Result : ""}`
      : "Партия";
    $result.innerHTML = `
      <div class="page-title">
        <h2 style="margin:0">${escapeHtml(title)}</h2>
        <button class="btn small ghost" id="back">Новый анализ</button>
      </div>
      <div class="two-col">
        <div class="board-row"><div class="bar-slot"></div><div id="board-slot"></div></div>
        <div class="panel" style="display:grid; gap:12px">
          <svg id="graph" viewBox="0 0 600 120" preserveAspectRatio="none" class="graph" role="img" aria-label="График оценки"></svg>
          <div class="summary small">
            Белые: <b>${summary.w.blunder}</b> грубых, <b>${summary.w.mistake}</b> ошибок, <b>${summary.w.inacc}</b> неточностей.
            Чёрные: <b>${summary.b.blunder}</b> грубых, <b>${summary.b.mistake}</b> ошибок, <b>${summary.b.inacc}</b> неточностей.
          </div>
          <div class="controls">
            <button class="btn small" id="first">⏮</button>
            <button class="btn small" id="prev">◀</button>
            <button class="btn small" id="next">▶</button>
            <button class="btn small" id="last">⏭</button>
            <button class="btn small ghost" id="flip">⟳ доска</button>
          </div>
          <div class="move-list" id="moves" style="max-height:300px"></div>
        </div>
      </div>`;

    board = createBoard($("#board-slot", $result), { orientation: "white" });
    bar = createEvalBar($(".bar-slot", $result));

    // список ходов
    let rows = "";
    for (let i = 0; i < moves.length; i += 2) {
      const cell = (k) => {
        if (k >= moves.length) return "<span></span>";
        const mk = marks[k];
        const ev = fmt(vals[k + 1]);
        return `<button type="button" class="mv-a" data-pos="${k + 1}">${moves[k].san}${mk ? `<span class="mk ${mk.cls}">${mk.text}</span>` : ""}<span class="ev">${ev}</span></button>`;
      };
      rows += `<span class="num">${i / 2 + 1}.</span>${cell(i)}${cell(i + 1)}`;
    }
    const movesEl = $("#moves", $result);
    movesEl.innerHTML = rows;

    // график
    const svg = $("#graph", $result);
    const n = vals.length;
    const xy = vals.map((v, i) => {
      const c = Math.max(-500, Math.min(500, v));
      return [n > 1 ? (i / (n - 1)) * 600 : 0, 60 - (c / 500) * 55];
    });
    svg.innerHTML = `
      <line x1="0" y1="60" x2="600" y2="60" stroke="#3a4048" stroke-width="1"/>
      <polyline points="${xy.map((p) => p.join(",")).join(" ")}" fill="none" stroke="#e9e7e2" stroke-width="2" vector-effect="non-scaling-stroke"/>
      <rect id="cursor" x="0" y="0" width="2" height="120" fill="var(--accent)" />`;

    let pos = 0;
    const go = (p) => {
      pos = Math.max(0, Math.min(positions.length - 1, p));
      showFen(board, positions[pos], true);
      highlightSquares(board, pos > 0 ? [moves[pos - 1].from, moves[pos - 1].to] : []);
      bar.set({ cp: vals[pos] });
      movesEl.querySelectorAll(".mv-a").forEach((b) => b.classList.toggle("current", Number(b.dataset.pos) === pos));
      movesEl.querySelector(".mv-a.current")?.scrollIntoView({ block: "nearest" });
      const x = n > 1 ? (pos / (n - 1)) * 600 : 0;
      const cursor = svg.querySelector("#cursor");
      cursor.setAttribute("x", String(Math.max(0, Math.min(598, x))));
      $("#first", $result).disabled = pos === 0;
      $("#prev", $result).disabled = pos === 0;
      $("#next", $result).disabled = pos === positions.length - 1;
      $("#last", $result).disabled = pos === positions.length - 1;
    };

    movesEl.addEventListener("click", (e) => {
      const b = e.target.closest(".mv-a");
      if (b) go(Number(b.dataset.pos));
    });
    svg.addEventListener("click", (e) => {
      const rect = svg.getBoundingClientRect();
      const x = ((e.clientX - rect.left) / rect.width) * (positions.length - 1);
      go(Math.round(x));
    });
    $("#first", $result).addEventListener("click", () => go(0));
    $("#prev", $result).addEventListener("click", () => go(pos - 1));
    $("#next", $result).addEventListener("click", () => go(pos + 1));
    $("#last", $result).addEventListener("click", () => go(positions.length - 1));
    $("#flip", $result).addEventListener("click", () => {
      board.orientation = board.orientation === "white" ? "black" : "white";
    });
    $("#back", $result).addEventListener("click", () => {
      board.remove();
      bar.remove();
      $result.hidden = true;
      $result.innerHTML = "";
      $("#input-area", view).hidden = false;
    });

    onKey = (e) => {
      if (e.target.closest("input, textarea, select")) return;
      if (e.key === "ArrowLeft") go(pos - 1);
      if (e.key === "ArrowRight") go(pos + 1);
    };
    document.addEventListener("keydown", onKey);
    go(positions.length - 1);
  }

  let onKey = null;

  return {
    cleanup() {
      alive = false;
      if (onKey) document.removeEventListener("keydown", onKey);
      engine?.terminate();
      board?.remove();
      bar?.remove();
    },
  };
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
