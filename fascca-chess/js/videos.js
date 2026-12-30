// Раздел «Видео»: список из data/videos.json, ролики YouTube встраиваются через iframe.
import { html, $ } from "./common.js";

let listPromise = null;
function loadVideos() {
  if (!listPromise) {
    listPromise = fetch("data/videos.json", { cache: "no-cache" })
      .then((r) => {
        if (!r.ok) throw new Error("не найден data/videos.json");
        return r.json();
      })
      .then((arr) => (Array.isArray(arr) ? arr : []));
    listPromise.catch(() => { listPromise = null; });
  }
  return listPromise;
}

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// Принимает и 11-символьный ID, и обычную ссылку youtube.com / youtu.be
export function youtubeId(value) {
  const s = String(value || "").trim();
  if (/^[\w-]{11}$/.test(s)) return s;
  const m = s.match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([\w-]{11})/);
  return m ? m[1] : null;
}

export async function renderVideos(view) {
  view.append(html(`
    <section>
      <div class="page-title">
        <h1>Видео</h1>
        <p id="sub">Разборы и лекции</p>
      </div>
      <div id="content"><div class="loading">Загружаем список…</div></div>
    </section>`));
  const content = $("#content", view);

  let items;
  try {
    items = await loadVideos();
  } catch (err) {
    content.innerHTML = `<div class="empty">Не удалось загрузить список видео: ${esc(err.message)}</div>`;
    return { cleanup() {} };
  }

  const valid = items
    .map((v) => ({ ...v, id: youtubeId(v.youtube || v.url || v.id) }))
    .filter((v) => v.id);

  if (!valid.length) {
    content.innerHTML = `
      <div class="empty">
        Видео пока не добавлены.<br>
        <span class="small">Тренер может добавить ссылки YouTube в файл <code>data/videos.json</code>.</span>
      </div>`;
    return { cleanup() {} };
  }

  content.innerHTML = `<div class="videos">${valid
    .map(
      (v) => `
      <article class="video-card">
        <div class="ratio">
          <iframe src="https://www.youtube-nocookie.com/embed/${esc(v.id)}" title="${esc(v.title)}"
            loading="lazy" referrerpolicy="strict-origin-when-cross-origin"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
            allowfullscreen></iframe>
        </div>
        <div class="body">
          <h3>${esc(v.title || "Видео")}</h3>
          ${v.note ? `<p>${esc(v.note)}</p>` : ""}
        </div>
      </article>`
    )
    .join("")}</div>`;

  return { cleanup() {} };
}
