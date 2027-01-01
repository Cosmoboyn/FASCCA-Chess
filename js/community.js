// Аккаунты, рейтинг, профили, поиск игроков и чат. Работает через Firebase (бесплатный тариф).
import { html, $ } from "./common.js";
import { FIREBASE_CONFIG } from "./firebase-config.js";
import { themePicker } from "./theme.js";

const VER = "11.0.2";
const G = `https://www.gstatic.com/firebasejs/${VER}`;
const NAME_RE = /^[A-Za-z0-9_]{3,20}$/;
export const START_RATING = 1200;
export const MAX_RATING = 3500;

// Звания по рейтингу: звание действует от своего порога до следующего
export const TITLES = [
  { code: "NTZ", min: 700 },
  { code: "SM", min: 900 },
  { code: "ACG", min: 1100 },
  { code: "AGP", min: 1500 },
  { code: "AEP", min: 1700 },
  { code: "CMP", min: 1900 },
  { code: "TM", min: 2100 },
  { code: "BPS", min: 2300 },
  { code: "BM", min: 2700 },
  { code: "FPS", min: 3000 },
  { code: "SPM", min: 3300 },
  { code: "BPOS", min: 3500 },
];
export const titleFor = (r) => {
  if (typeof r !== "number" || r < TITLES[0].min) return null;
  let code = null;
  for (const t of TITLES) if (r >= t.min) code = t.code;
  return code;
};
export const titleBadge = (r) => {
  const t = titleFor(r);
  return t ? `<span class="title-badge">${t}</span>` : "";
};
const K = 24; // сила изменения рейтинга за одну задачу
let cache = null;

export const isConfigured = () => !!FIREBASE_CONFIG?.apiKey;

// Ленивая загрузка Firebase: только когда нужна страница с аккаунтами, чатом или задачами
export async function firebase() {
  if (!isConfigured()) throw new Error("NOT_CONFIGURED");
  if (!cache) {
    const [appM, authM, fsM] = await Promise.all([
      import(`${G}/firebase-app.js`),
      import(`${G}/firebase-auth.js`),
      import(`${G}/firebase-firestore.js`),
    ]);
    const app = appM.initializeApp(FIREBASE_CONFIG);
    cache = { A: authM, F: fsM, auth: authM.getAuth(app), db: fsM.getFirestore(app) };
  }
  return cache;
}

// Логин превращаем в служебный e-mail: Firebase требует e-mail, но подтверждать его не нужно
const emailFor = (name) => `${name.toLowerCase()}@fascca-chess.com`;

export async function register(name, password) {
  if (!NAME_RE.test(name)) throw new Error("Видите имя, не нарушая правил");
  if (password.length < 6) throw new Error("Пароль не меньше 6 символов");
  const { A, F, auth, db } = await firebase();
  const cred = await A.createUserWithEmailAndPassword(auth, emailFor(name), password);
  try {
    await F.setDoc(F.doc(db, "usernames", name.toLowerCase()), { uid: cred.user.uid, name });
  } catch {
    await A.deleteUser(cred.user);
    throw new Error("Имя используемое другим пользователем");
  }
  await F.setDoc(F.doc(db, "users", cred.user.uid), {
    name, rating: START_RATING, fide: null, avatar: null, createdAt: F.serverTimestamp(),
  }).catch(() => {});
  await A.updateProfile(cred.user, { displayName: name });
  return cred.user;
}

export async function login(name, password) {
  const { A, auth } = await firebase();
  const cred = await A.signInWithEmailAndPassword(auth, emailFor(name), password);
  return cred.user;
}

export async function logout() {
  const { A, auth } = await firebase();
  await A.signOut(auth);
}

const AUTH_ERRORS = {
  "auth/invalid-credential": "Неверное имя или пароль",
  "auth/wrong-password": "У вас не верный пароль",
  "auth/user-not-found": "У вас не верное имя",
  "auth/too-many-requests": "Слишком много попыток, подождите 10-15 минут",
  "auth/network-request-failed": "У вас нет доступа к сети",
  "auth/email-already-in-use": "Почта уже используемая другим аккаунтом",
};
export const errorText = (err) => {
  if (err.message === "NOT_CONFIGURED") return "Аккаунты ещё не подключены, если вы это видите обратитесь к модераторам.";
  if (err.code === "permission-denied") return "Нет доступа к базе, если вы это видите обратитесь к модераторам.";
  console.error("FASCCA:", err);
  return AUTH_ERRORS[err.code] || err.message || err.code || `Неизвестная ошибка: ${String(err) || "-"}`;
};

// Текущий пользователь (для шапки)
export async function watchUser(cb) {
  if (!isConfigured()) { cb(null); return () => {}; }
  const { A, auth } = await firebase();
  return A.onAuthStateChanged(auth, cb);
}

// Текущий пользователь вместе с профилем (рейтинг, ФИДЕ, аватар) в реальном времени
export async function subscribeMe(cb) {
  if (!isConfigured()) { cb(null); return () => {}; }
  const { A, F, auth, db } = await firebase();
  let unsubDoc = () => {};
  const unsubAuth = A.onAuthStateChanged(auth, (u) => {
    unsubDoc();
    unsubDoc = () => {};
    if (!u) { cb(null); return; }
    unsubDoc = F.onSnapshot(
      F.doc(db, "users", u.uid),
      (s) => cb({ user: u, profile: s.data() || {} }),
      () => cb({ user: u, profile: {} })
    );
  });
  return () => { unsubDoc(); unsubAuth(); };
}

// ---------- рейтинг ----------

// Ожидаемый результат по формуле Эло
export const expected = (userR, puzzleR) => 1 / (1 + Math.pow(10, (puzzleR - userR) / 400));

// score: 1 — решил сразу, 0.5 — с ошибками, 0 — не решил / показано решение.
// Сложная задача: за решение дают много, за провал почти не снимают.
// Лёгкая задача: за решение дают мало, за провал снимают много.
export function ratingChange(userR, puzzleR, score) {
  let d = Math.round(K * (score - expected(userR, puzzleR)));
  if (score > 0 && d < 1) d = 1; // за успешное решение всегда хотя бы +1
  if (score === 0 && d > -1) d = -1;
  return d;
}

// Записывает результат задачи в профиль и историю. Возвращает изменение рейтинга или null для гостя.
export async function recordSolve({ pid, pr, score }) {
  const { F, auth, db } = await firebase();
  const uid = auth.currentUser?.uid;
  if (!uid) return null;
  const solvesCol = F.collection(db, "users", uid, "solves");
  // Повтор: та же задача, что решена непосредственно перед этой. Очки не начисляются.
  const last = await F.getDocs(F.query(solvesCol, F.orderBy("ts", "desc"), F.limit(1)));
  const repeat = !last.empty && last.docs[0].data().pid === pid;
  const userRef = F.doc(db, "users", uid);
  const solveRef = F.doc(solvesCol);
  return F.runTransaction(db, async (tx) => {
    const snap = await tx.get(userRef);
    const before = typeof snap.data()?.rating === "number" ? snap.data().rating : START_RATING;
    const wanted = repeat ? 0 : ratingChange(before, pr, score);
    const after = Math.min(MAX_RATING, before + wanted);
    const delta = after - before;
    if (!repeat) tx.set(userRef, { rating: after }, { merge: true });
    tx.set(solveRef, { pid, pr, score, delta, after, repeat, ts: F.serverTimestamp() });
    return { before, delta, after, repeat };
  });
}

// Поиск игроков по началу имени
export async function searchAccounts(text) {
  const { F, db } = await firebase();
  const q = text.trim().toLowerCase();
  const snap = await F.getDocs(F.query(
    F.collection(db, "usernames"),
    F.orderBy(F.documentId()),
    F.startAt(q),
    F.endAt(q + "\uf8ff"),
    F.limit(10)
  ));
  return snap.docs.map((d) => ({ key: d.id, name: d.data().name || d.id }));
}

// ---------- роли ----------
// Имя пользователя: displayName, а если его нет — логин из служебной почты
export const nameOf = (u) => u?.displayName || (u?.email || "").split("@")[0] || "";

export const ROLE_NAMES = { admin: "Админ", moderator: "Модератор" };
export const roleBadge = (role) =>
  ROLE_NAMES[role] ? `<span class="role-badge ${role}">${ROLE_NAMES[role]}</span>` : "";

// ---------- страница аккаунта ----------

export async function renderAccount(view, parts = []) {
  const wanted = parts[0] ? decodeURIComponent(parts[0]).toLowerCase() : null;
  view.append(html(`<section class="acc" id="box"><div class="loading">Загружаем ваш аккаунт…</div></section>`));
  const box = $("#box", view);

  if (!isConfigured()) {
    box.innerHTML = `<div class="empty">${errorText(new Error("NOT_CONFIGURED"))}</div>`;
    return { cleanup() {} };
  }

  const { A, F, auth, db } = await firebase();
  let alive = true;
  let mode = "login";

  const drawAuth = () => {
    box.innerHTML = `
      <div class="page-title"><h1>Вход</h1></div>
      <div class="panel auth-box">
        <div class="controls">
          <button class="btn small ${mode === "login" ? "primary" : ""}" data-mode="login">Войти</button>
          <button class="btn small ${mode === "register" ? "primary" : ""}" data-mode="register">Регистрация</button>
        </div>
        <form id="form" class="stack">
          <div class="field"><label for="name">Логин</label>
            <input class="input" id="name" autocomplete="username" required placeholder="Введите имя не нарушая правил"></div>
          <div class="field"><label for="pass">Пароль</label>
            <input class="input" id="pass" type="password" required minlength="6"
              autocomplete="${mode === "login" ? "current-password" : "new-password"}"></div>
          <button class="btn primary" type="submit">${mode === "login" ? "Войти" : "Зарегистрироваться"}</button>
          <p id="msg" class="status-line" role="status"></p>
        </form>
      </div>`;
    box.querySelectorAll("[data-mode]").forEach((b) => b.addEventListener("click", () => { mode = b.dataset.mode; drawAuth(); }));
    $("#form", box).addEventListener("submit", async (e) => {
      e.preventDefault();
      const msg = $("#msg", box);
      msg.textContent = "…";
      msg.className = "status-line";
      try {
        const name = $("#name", box).value.trim();
        const pass = $("#pass", box).value;
        if (mode === "login") await login(name, pass);
        else await register(name, pass);
      } catch (err) {
        msg.textContent = errorText(err);
        msg.className = "status-line bad";
      }
    });
  };

  const drawProfile = async (me, targetKey) => {
    // Свой аккаунт открываем сразу по данным входа, без поиска по имени
    const isSelf = !!me && nameOf(me).toLowerCase() === targetKey;
    let uid;
    let nameFallback;
    if (isSelf) {
      uid = me.uid;
      nameFallback = nameOf(me);
    } else {
      const nameSnap = await F.getDoc(F.doc(db, "usernames", targetKey));
      if (!alive) return;
      if (!nameSnap.exists()) {
        box.innerHTML = `<div class="empty">Игрок «${esc(targetKey)}» не найден. <a href="#/search">Поиск игроков</a></div>`;
        return;
      }
      uid = nameSnap.data().uid;
      nameFallback = nameSnap.data().name || targetKey;
    }
    const isOwner = !!me && me.uid === uid;
    const solvesCol = F.collection(db, "users", uid, "solves");
    const since = F.Timestamp.fromDate(new Date(Date.now() - 2 * 24 * 3600 * 1000));
    // Все запросы идут одновременно, а не по очереди
    const [profileSnap, allSnap, recentSnap, meSnap] = await Promise.all([
      F.getDoc(F.doc(db, "users", uid)),
      F.getDocs(F.query(solvesCol, F.orderBy("ts", "asc"), F.limitToLast(100))),
      F.getDocs(F.query(solvesCol, F.where("ts", ">=", since), F.orderBy("ts", "desc"))),
      me ? F.getDoc(F.doc(db, "users", me.uid)) : Promise.resolve(null),
    ]);
    if (!alive) return;
    const profile = profileSnap.data() || {};
    const viewerRole = meSnap?.data()?.role || null;
    const solves = allSnap.docs.map((d) => d.data());
    const recent = recentSnap.docs.map((d) => d.data());

    const name = profile.name || nameFallback || targetKey;
    const rating = typeof profile.rating === "number" ? profile.rating : START_RATING;
    const clean = solves.filter((s) => s.score === 1).length;

    box.innerHTML = `
      <div class="acc-head">
        <div class="avatar">${profile.avatar ? `<img src="${esc(profile.avatar)}" alt="">` : esc(name.slice(0, 1).toUpperCase())}</div>
        <div class="acc-id">
          <h1>${esc(name)}${roleBadge(profile.role)}${titleBadge(rating)}</h1>
          <div class="acc-rating"><b>${rating}</b> <span class="muted">рейтинг</span> ${titleBadge(rating)}</div>
          ${profile.fide ? `<div class="muted small">Рейтинг ФИДЕ: ${esc(profile.fide)}</div>` : ""}
          <div class="muted small">Решено задач: ${solves.length} · без ошибок: ${clean}</div>
        </div>
        <div class="acc-actions">
          ${isOwner ? `<button class="btn small" id="logout" type="button">Выйти</button>` : ""}
          <a class="btn small ghost" href="#/chat">Чат</a>
        </div>
      </div>

      <div class="panel">
        <h2>График рейтинга</h2>
        ${ratingChart(solves.map((s) => s.after))}
      </div>

      <div class="panel">
        <h2>За последние 2 дня</h2>
        ${recent.length ? `<div class="solve-list">${recent.map(solveRow).join("")}</div>` : `<p class="muted">За последние два дня задач не решали.</p>`}
      </div>

      ${isOwner || viewerRole === "admin" ? `
      <div class="panel stack" id="edit">
        <h2>Профиль</h2>
        <form id="fide-form" class="stack">
          <div class="field"><label for="fide">Рейтинг ФИДЕ (необязательно)</label>
            <div class="row-gap">
              <input class="input" id="fide" type="number" min="0" max="3500" value="${profile.fide ?? ""}" placeholder="например, 1500">
              <button class="btn small" type="submit">Сохранить</button>
            </div>
          </div>
          <p id="fide-msg" class="status-line" role="status"></p>
        </form>
        <div class="field">
          <label for="avatar">Аватарка</label>
          <div class="row-gap">
            <input class="input" id="avatar" type="file" accept="image/*">
          </div>
          <p id="avatar-msg" class="status-line" role="status"></p>
        </div>
      </div>
      <div class="panel stack">
        <h2>Оформление</h2>
        <div id="theme-slot"></div>
      </div>` : ""}`;

    if (isOwner || viewerRole === "admin") {
      $("#logout", box)?.addEventListener("click", () => logout());
      $("#theme-slot", box).append(themePicker());
      $("#fide-form", box).addEventListener("submit", async (e) => {
        e.preventDefault();
        const raw = $("#fide", box).value.trim();
        const value = raw === "" ? null : Math.min(3500, Math.max(0, Math.round(Number(raw))));
        const msg = $("#fide-msg", box);
        try {
          await F.setDoc(F.doc(db, "users", uid), { fide: value }, { merge: true });
          msg.textContent = "Сохранено";
          msg.className = "status-line ok";
        } catch (err) {
          msg.textContent = errorText(err);
          msg.className = "status-line bad";
        }
      });
      $("#avatar", box).addEventListener("change", async (e) => {
        const file = e.target.files?.[0];
        const msg = $("#avatar-msg", box);
        if (!file) return;
        try {
          const dataUrl = await resizeImage(file, 128);
          await F.setDoc(F.doc(db, "users", uid), { avatar: dataUrl }, { merge: true });
          msg.textContent = "Аватарка сохранена";
          msg.className = "status-line ok";
          drawProfile(me, targetKey);
        } catch (err) {
          msg.textContent = "Не удалось загрузить картинку: " + (err.message || err);
          msg.className = "status-line bad";
        }
      });
    }
  };

  const unsub = A.onAuthStateChanged(auth, async (me) => {
    if (!alive) return;
    const target = wanted || (me ? nameOf(me).toLowerCase() : null);
    if (!target) { drawAuth(); return; }
    // Пока данные грузятся, не оставляем форму входа на экране
    box.innerHTML = `<div class="loading">Загружаем профиль…</div>`;
    const timeout = new Promise((_, reject) =>
      setTimeout(() => reject(new Error("База данных не ответила за 15 секунд. если вы это видите обратитесь модераторам.")), 15000)
    );
    try {
      await Promise.race([drawProfile(me, target), timeout]);
    } catch (err) {
      console.error("FASCCA account:", err);
      if (alive) box.innerHTML = `<div class="empty">${esc(err.message || errorText(err))}</div>`;
    }
  });

  return {
    cleanup() {
      alive = false;
      unsub();
    },
  };
}

function solveRow(s) {
  const when = s.ts?.toDate ? s.ts.toDate().toLocaleString("ru-RU", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "";
  const ok = s.score === 1;
  const cls = s.score === 0 ? "bad" : s.score === 1 ? "ok" : "mid";
  const sign = s.delta > 0 ? `+${s.delta}` : `${s.delta}`;
  return `<div class="solve ${cls}">
    <a href="#/puzzles/${esc(s.pid)}">Задача ${esc(s.pid)}</a>
    <span class="muted small">Рейтинг ${esc(s.pr)}</span>
    <span class="muted small">${when}</span>
    <b>${ok ? "✓" : s.score === 0 ? "✗" : "~"} ${sign}</b>
  </div>`;
}

// График рейтинга: линия по решённым задачам, начиная со стартового рейтинга
function ratingChart(points) {
  if (!points.length) return `<p class="muted">Рейтинг появится после первой задачи.</p>`;
  const vals = [START_RATING, ...points];
  const W = 640, H = 200, P = 34;
  const min = Math.min(...vals) - 25;
  const max = Math.max(...vals) + 25;
  const x = (i) => P + (i / Math.max(1, vals.length - 1)) * (W - 2 * P);
  const y = (v) => H - P - ((v - min) / Math.max(1, max - min)) * (H - 2 * P);
  const path = vals.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  const last = vals[vals.length - 1];
  return `
    <svg viewBox="0 0 ${W} ${H}" class="rating-chart" role="img" aria-label="График рейтинга">
      <line x1="${P}" y1="${H - P}" x2="${W - P}" y2="${H - P}" class="axis"></line>
      <line x1="${P}" y1="${P}" x2="${P}" y2="${H - P}" class="axis"></line>
      <text x="${P - 6}" y="${y(max - 25) + 4}" text-anchor="end" class="chart-label">${Math.round(max - 25)}</text>
      <text x="${P - 6}" y="${y(min + 25) + 4}" text-anchor="end" class="chart-label">${Math.round(min + 25)}</text>
      <path d="${path}" fill="none" stroke="var(--accent)" stroke-width="2.5" stroke-linejoin="round"></path>
      <circle cx="${x(vals.length - 1).toFixed(1)}" cy="${y(last).toFixed(1)}" r="4" fill="var(--accent-2)"></circle>
      <text x="${(x(vals.length - 1) - 8).toFixed(1)}" y="${(y(last) - 10).toFixed(1)}" text-anchor="end" class="chart-last">${last}</text>
    </svg>`;
}

// Уменьшаем картинку до квадрата для аватарки; хранится прямо в профиле
async function resizeImage(file, size) {
  if (!file.type.startsWith("image/")) throw new Error("выберите картинку");
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    const sx = (img.naturalWidth - side) / 2;
    const sy = (img.naturalHeight - side) / 2;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    canvas.getContext("2d").drawImage(img, sx, sy, side, side, 0, 0, size, size);
    return canvas.toDataURL("image/jpeg", 0.85);
  } finally {
    URL.revokeObjectURL(url);
  }
}

// ---------- чат (отдельная страница) ----------
export async function renderChat(view) {
  view.append(html(`
    <section class="chat">
      <div class="page-title"><h1>Чат</h1><p id="who"></p></div>
      <div class="panel chat-box">
        <div id="list" class="chat-list"><div class="loading">Загружаем сообщения…</div></div>
        <form id="send" class="chat-form">
          <input class="input" id="text" maxlength="300" placeholder="Сообщение" autocomplete="off" disabled>
          <button class="btn primary" id="go" type="submit" disabled>Отправить</button>
        </form>
        <p id="hint" class="status-line" role="status"></p>
      </div>
    </section>`));
  const list = $("#list", view);
  const input = $("#text", view);
  const go = $("#go", view);
  const hint = $("#hint", view);
  const who = $("#who", view);

  const setHint = (text, cls = "bad") => { hint.textContent = text; hint.className = "status-line " + cls; };

  if (!isConfigured()) {
    list.innerHTML = `<div class="muted">Чат ещё не подключён, если вы это видите то обратитесь модераторам</div>`;
    setHint(errorText(new Error("NOT_CONFIGURED")));
    return { cleanup() {} };
  }

  let fb;
  try {
    fb = await firebase();
  } catch (err) {
    list.innerHTML = `<div class="muted">Чат недоступен, в разных случаях</div>`;
    setHint(errorText(err));
    return { cleanup() {} };
  }
  const { A, F, auth, db } = fb;
  let alive = true;
  let user = null;
  let myRole = null;
  let lastRows = [];
  const roleCache = new Map();
  const roleFor = (uid) => {
    if (!roleCache.has(uid)) {
      roleCache.set(uid, F.getDoc(F.doc(db, "users", uid)).then((s) => s.data()?.role || null).catch(() => null));
    }
    return roleCache.get(uid);
  };
  const canModerate = () => myRole === "admin" || myRole === "moderator";

  async function paint() {
    const uids = [...new Set(lastRows.map((r) => r.uid).filter(Boolean))];
    const pairs = await Promise.all(uids.map(async (u) => [u, await roleFor(u)]));
    if (!alive) return;
    const roles = Object.fromEntries(pairs);
    list.innerHTML = lastRows.length
      ? lastRows.map((m) => `
          <div class="msg">
            <div class="msg-head">
              <a href="#/account/${esc(String(m.name || "").toLowerCase())}"><b>${esc(m.name || "?")}</b></a>
              ${roleBadge(roles[m.uid])}
              <span class="muted small">${time(m.createdAt)}</span>
              <span class="msg-actions">
                ${user && m.uid !== user.uid ? `<button class="link-btn" type="button" data-report="${esc(m.id)}">Пожаловаться</button>` : ""}
                ${canModerate() ? `<button class="link-btn danger" type="button" data-del="${esc(m.id)}">Удалить</button>` : ""}
              </span>
            </div>
            <div>${esc(m.text)}</div>
          </div>`).join("")
      : `<div class="muted">Сообщений пока нет</div>`;
    list.scrollTop = list.scrollHeight;
  }

  const q = F.query(F.collection(db, "messages"), F.orderBy("createdAt", "desc"), F.limit(100));
  const unsubMsgs = F.onSnapshot(
    q,
    (snap) => {
      if (!alive) return;
      lastRows = snap.docs.map((d) => ({ id: d.id, ...d.data() })).reverse();
      paint();
    },
    (err) => {
      list.innerHTML = `<div class="muted">Сообщения не загрузились.</div>`;
      setHint(errorText(err));
    }
  );

  list.addEventListener("click", async (e) => {
    const del = e.target.closest("[data-del]");
    const rep = e.target.closest("[data-report]");
    try {
      if (del && confirm("Удалить сообщение?")) {
        await F.deleteDoc(F.doc(db, "messages", del.dataset.del));
      }
      if (rep && user) {
        const reason = prompt("Причина жалобы (коротко):");
        if (!reason || !reason.trim()) return;
        const m = lastRows.find((r) => r.id === rep.dataset.report);
        await F.addDoc(F.collection(db, "reports"), {
          msgId: rep.dataset.report,
          text: m?.text || "",
          author: m?.name || "",
          authorUid: m?.uid || "",
          fromName: nameOf(user),
          from: user.uid,
          reason: reason.trim().slice(0, 300),
          ts: F.serverTimestamp(),
        });
        setHint("Жалоба отправлена, её увидят модераторы", "ok");
      }
    } catch (err) {
      setHint(errorText(err));
    }
  });

  const state = () => {
    input.disabled = !user;
    go.disabled = !user;
    who.textContent = user
      ? `Вы пишете как ${nameOf(user)}${myRole ? ` · ${ROLE_NAMES[myRole]}` : ""}`
      : "Писать могут только зарегистрированные";
    setHint(user ? "" : "Чтобы писать, войдите или зарегистрируйтесь на странице «Аккаунт».", "");
  };

  const unsubAuth = A.onAuthStateChanged(auth, async (u) => {
    user = u;
    myRole = null;
    if (u) {
      try {
        myRole = (await F.getDoc(F.doc(db, "users", u.uid))).data()?.role || null;
      } catch {
        myRole = null;
      }
    }
    if (!alive) return;
    state();
    paint();
  });

  $("#send", view).addEventListener("submit", async (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!user || !text) return;
    go.disabled = true;
    try {
      await F.addDoc(F.collection(db, "messages"), {
        text,
        uid: user.uid,
        name: nameOf(user),
        createdAt: F.serverTimestamp(),
      });
      input.value = "";
      setHint("", "");
    } catch (err) {
      setHint(errorText(err));
    } finally {
      go.disabled = !user;
    }
  });

  return {
    cleanup() {
      alive = false;
      unsubMsgs();
      unsubAuth();
    },
  };
}

function time(ts) {
  if (!ts || !ts.toDate) return "";
  return ts.toDate().toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" });
}

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

// ---------- страница «Жалобы» (только модераторы и админы) ----------
export async function renderReportsPage(view) {
  view.append(html(`
    <section class="reports-page">
      <div class="page-title"><h1>Жалобы</h1><p id="cnt"></p></div>
      <div id="rbox"><div class="loading">Загружаем…</div></div>
    </section>`));
  const box = $("#rbox", view);
  if (!isConfigured()) {
    box.innerHTML = `<div class="empty">${errorText(new Error("NOT_CONFIGURED"))}</div>`;
    return { cleanup() {} };
  }
  const { A, F, auth, db } = await firebase();
  let alive = true;
  let unsubReports = null;
  const stop = () => { if (unsubReports) { unsubReports(); unsubReports = null; } };

  const unsubAuth = A.onAuthStateChanged(auth, async (u) => {
    stop();
    if (!alive) return;
    if (!u) { box.innerHTML = `<div class="empty">Войдите в аккаунт модератора.</div>`; return; }
    let role = null;
    try { role = (await F.getDoc(F.doc(db, "users", u.uid))).data()?.role || null; } catch { role = null; }
    if (!alive) return;
    if (role !== "admin" && role !== "moderator") {
      box.innerHTML = `<div class="empty">Этот раздел только для модераторов.</div>`;
      return;
    }
    unsubReports = F.onSnapshot(
      F.query(F.collection(db, "reports"), F.orderBy("ts", "desc"), F.limit(100)),
      (snap) => {
        if (!alive) return;
        const rows = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        $("#cnt", view).textContent = `Открытых жалоб: ${rows.length}`;
        box.innerHTML = rows.length ? `<div class="reports">${rows.map((r) => `
          <div class="report">
            <div class="report-meta">
              <span><b>${esc(r.fromName || "?")}</b> пожаловался на <b>${esc(r.author || "?")}</b></span>
              <span class="muted small">${r.ts?.toDate ? r.ts.toDate().toLocaleString("ru-RU", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : ""}</span>
            </div>
            <div><span class="muted small">Причина:</span> ${esc(r.reason || "не указана")}</div>
            <div class="report-text">«${esc(r.text || "сообщение уже удалено")}»</div>
            <div class="controls">
              ${r.msgId ? `<button class="btn small danger" type="button" data-rdel="${esc(r.msgId)}" data-rid="${esc(r.id)}">Удалить сообщение</button>` : ""}
              <button class="btn small ghost" type="button" data-rid="${esc(r.id)}">Закрыть жалобу</button>
            </div>
          </div>`).join("")}</div>` : `<div class="empty">Жалоб нет</div>`;
      },
      (err) => { box.innerHTML = `<div class="empty">${esc(errorText(err))}</div>`; }
    );
  });

  box.addEventListener("click", async (e) => {
    const b = e.target.closest("button[data-rid]");
    if (!b) return;
    try {
      if (b.dataset.rdel) await F.deleteDoc(F.doc(db, "messages", b.dataset.rdel));
      await F.deleteDoc(F.doc(db, "reports", b.dataset.rid));
    } catch (err) {
      box.insertAdjacentHTML("afterbegin", `<p class="status-line bad">${esc(errorText(err))}</p>`);
    }
  });

  return {
    cleanup() {
      alive = false;
      stop();
      unsubAuth();
    },
  };
}
