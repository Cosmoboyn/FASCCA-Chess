// Общая обёртка над Stockfish (UCI в Web Worker): ходы, анализ, оценка.
export class Engine {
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
          reject(new Error("Движок не запустился. Откройте сайт через http(s), а не file://"));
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

  // Лучший ход в UCI-формате (например "e2e4") или null
  async bestMove(fen, movetime, skill) {
    this.send(`setoption name Skill Level value ${skill}`);
    this.send(`position fen ${fen}`);
    this.send(`go movetime ${movetime}`);
    const line = await this.waitFor(/^bestmove/, movetime + 60000);
    const uci = line.split(" ")[1];
    return uci && uci !== "(none)" ? uci : null;
  }

  // Оценка позиции в сантипешках с точки зрения белых.
  // Возвращает { cp, mate } — mate в ходах (отрицательный, если мат чёрным), иначе null.
  async evaluate(fen, depth = 12) {
    const turnWhite = fen.split(" ")[1] === "w";
    this.send("setoption name Skill Level value 20");
    this.send(`position fen ${fen}`);
    this.send(`go depth ${depth}`);
    let last = null;
    const done = new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.listeners.delete(fn);
        reject(new Error("Движок не отвечает"));
      }, 60000);
      const fn = (line) => {
        if (line.startsWith("info") && / score (cp|mate) /.test(line)) {
          const m = line.match(/score (cp|mate) (-?\d+)/);
          if (m) last = { type: m[1], value: Number(m[2]) };
        }
        if (line.startsWith("bestmove")) {
          clearTimeout(timer);
          this.listeners.delete(fn);
          resolve(last);
        }
      };
      this.listeners.add(fn);
    });
    const r = await done;
    if (!r) return { cp: 0, mate: null };
    const sign = turnWhite ? 1 : -1; // score в UCI — с точки зрения того, кто ходит
    if (r.type === "mate") return { cp: 0, mate: r.value * sign };
    return { cp: r.value * sign, mate: null };
  }

  terminate() {
    try { this.worker.terminate(); } catch { /* уже остановлен */ }
    this.listeners.clear();
  }
}
