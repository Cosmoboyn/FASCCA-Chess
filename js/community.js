// Аккаунты (имя и пароль) и чат. Работают через Firebase (бесплатный тариф).
import { html, $ } from "./common.js";
import { FIREBASE_CONFIG } from "./firebase-config.js";

const VER = "11.0.2";
const G = `https://www.gstatic.com/firebasejs/${VER}`;
const NAME_RE = /^[A-Za-z0-9_]{3,20}$/;
let cache = null;

export const isConfigured = () => !!FIREBASE_CONFIG;

// Ленивая загрузка Firebase: только когда открыта страница аккаунта или чата
export async function firebase() {
  if (!FIREBASE_CONFIG) throw new Error("NOT_CONFIGURED");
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
  if (!NAME_RE.test(name)) throw new Error("Имя: 3–20 латинских букв, цифр или _");
  if (password.length < 6) throw new Error("Пароль: не меньше 6 символов");
  const { A, F, auth, db } = await firebase();
  const cred = await A.createUserWithEmailAndPassword(auth, emailFor(name), password);
  try {
    await F.setDoc(F.doc(db, "usernames", name.toLowerCase()), { uid: cred.user.uid });
  } catch {
    await A.deleteUser(cred.user);
    throw new Error("Такое имя уже занято");
  }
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
  "auth/wrong-password": "Неверное имя или пароль",
  "auth/user-not-found": "Неверное имя или пароль",
  "auth/too-many-requests": "Слишком много попыток, попробуйте позже",
  "auth/network-request-failed": "Нет связи с сервером",
};
export const errorText = (err) => {
  if (err.message === "NOT_CONFIGURED") return "Аккаунты ещё не подключены: нужно настроить Firebase (см. README).";
  return AUTH_ERRORS[err.code] || err.message || String(err);
};

// Текущий пользователь в шапке
export async function watchUser(cb) {
  if (!FIREBASE_CONFIG) { cb(null); return () => {}; }
  const { A, auth } = await firebase();
  return A.onAuthStateChanged(auth, cb);
}

// ---------- страница аккаунта ----------
export async function renderAccount(view) {
  view.append(html(`
    <section style="max-width:420px">
      <div class="page-title"><h1>Аккаунт</h1></div>
      <div class="panel" id="box" style="display:grid; gap:14px"><div class="muted">Загрузка…</div></div>
    </section>`));
  const box = $("#box", view);
  let unsub = () => {};
  let alive = true;

  if (!isConfigured()) {
    box.innerHTML = `<p class="status-line bad">${errorText(new Error("NOT_CONFIGURED"))}</p>`;
    return { cleanup() {} };
  }

  const { A, auth } = await firebase();
  if (!alive) return { cleanup() {} };
  let mode = "login";

  function draw(user) {
    if (user) {
      box.innerHTML = `
        <p style="margin:0">Вы вошли как <b>${esc(user.displayName || "")}</b></p>
        <div class="controls"><button class="btn" id="out">Выйти</button>
        <a class="btn ghost" href="#/chat">Открыть чат</a></div>`;
      $("#out", box).addEventListener("click", () => logout());
      return;
    }
    box.innerHTML = `
      <div class="controls">
        <button class="btn small ${mode === "login" ? "primary" : ""}" data-mode="login">Вход</button>
        <button class="btn small ${mode === "register" ? "primary" : ""}" data-mode="register">Регистрация</button>
      </div>
      <form id="form" style="display:grid; gap:12px">
        <div class="field"><label for="name">Имя</label>
          <input class="input" id="name" autocomplete="username" required placeholder="латиница, цифры, _"></div>
        <div class="field"><label for="pass">Пароль</label>
          <input class="input" id="pass" type="password" autocomplete="${mode === "login" ? "current-password" : "new-password"}" required minlength="6"></div>
        <button class="btn primary" type="submit">${mode === "login" ? "Войти" : "Зарегистрироваться"}</button>
        <p id="msg" class="status-line" role="status"></p>
      </form>`;
    box.querySelectorAll("[data-mode]").forEach((b) => b.addEventListener("click", () => { mode = b.dataset.mode; draw(null); }));
    $("#form", box).addEventListener("submit", async (e) => {
      e.preventDefault();
      const name = $("#name", box).value.trim();
      const pass = $("#pass", box).value;
      const msg = $("#msg", box);
      msg.textContent = "…";
      msg.className = "status-line";
      try {
        if (mode === "login") await login(name, pass);
        else await register(name, pass);
      } catch (err) {
        msg.textContent = errorText(err);
        msg.className = "status-line bad";
      }
    });
  }

  unsub = A.onAuthStateChanged(auth, (u) => alive && draw(u));
  return {
    cleanup() {
      alive = false;
      unsub();
    },
  };
}

// ---------- чат ----------
export async function renderChat(view) {
  view.append(html(`
    <section style="max-width:720px">
      <div class="page-title"><h1>Чат</h1><p id="who" class="muted small"></p></div>
      <div class="panel" style="display:grid; gap:12px">
        <div id="list" style="display:grid; gap:8px; max-height:60vh; overflow:auto; padding-right:4px"><div class="muted">Загрузка…</div></div>
        <form id="send" style="display:flex; gap:8px">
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

  if (!isConfigured()) {
    list.innerHTML = `<div class="muted">Чат ещё не подключён.</div>`;
    hint.textContent = errorText(new Error("NOT_CONFIGURED"));
    hint.className = "status-line bad";
    return { cleanup() {} };
  }

  const { A, F, auth, db } = await firebase();
  let alive = true;
  let user = null;

  const q = F.query(F.collection(db, "messages"), F.orderBy("createdAt", "desc"), F.limit(100));
  const unsubMsgs = F.onSnapshot(q, (snap) => {
    if (!alive) return;
    const rows = snap.docs.map((d) => d.data()).reverse();
    list.innerHTML = rows.length
      ? rows.map((m) => `<div><b>${esc(m.name || "?")}</b> <span class="muted small">${time(m.createdAt)}</span><div>${esc(m.text)}</div></div>`).join("")
      : `<div class="muted">Сообщений пока нет</div>`;
    list.scrollTop = list.scrollHeight;
  }, () => {
    hint.textContent = "Не удалось загрузить сообщения.";
    hint.className = "status-line bad";
  });

  function state() {
    input.disabled = !user;
    go.disabled = !user;
    who.textContent = user ? `Вы пишете как ${user.displayName}` : "Писать могут только зарегистрированные";
    hint.textContent = user ? "" : "Чтобы писать, войдите или зарегистрируйтесь на странице «Аккаунт».";
    hint.className = "status-line";
  }

  const unsubAuth = A.onAuthStateChanged(auth, (u) => { user = u; state(); });

  $("#send", view).addEventListener("submit", async (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!user || !text) return;
    go.disabled = true;
    try {
      await F.addDoc(F.collection(db, "messages"), {
        text,
        uid: user.uid,
        name: user.displayName || "",
        createdAt: F.serverTimestamp(),
      });
      input.value = "";
    } catch (err) {
      hint.textContent = errorText(err);
      hint.className = "status-line bad";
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
