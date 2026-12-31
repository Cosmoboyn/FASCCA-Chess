// Раздел «Видео»: список из data/videos.json. Ролики Rutube (или YouTube) встраиваются через iframe.
import { html, $ } from "./common.js";

let listPromise = null;
export function loadVideos() {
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

// Принимает 11-символьный ID YouTube, ссылку YouTube или ссылку/ID Rutube
export function embedUrl(v) {
  if (v.rutube) return `https://rutube.ru/play/embed/${encodeURIComponent(v.rutube)}`;
  const s = String(v.youtube || v.url || v.id || "").trim();
  const m = s.match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([\w-]{11})/) || s.match(/^([\w-]{11})$/);
  return m ? `https://www.youtube-nocookie.com/embed/${m[1]}` : null;
}

export async function renderVideos(view) {
  view.append(html(`
    <section>
      <div class="page-title">
        <h1>Видео</h1>
        <p>Разборы дебютов, тактики и эндшпиля на русском</p>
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

  const valid = items.map((v) => ({ ...v, src: embedUrl(v) })).filter((v) => v.src);
  if (!valid.length) {
    content.innerHTML = `<div class="empty">Видео пока не добавлены.</div>`;
    return { cleanup() {} };
  }

  content.innerHTML = `<div class="videos">${valid
    .map(
      (v) => `
      <article class="video-card">
        <div class="ratio">
          <iframe src="${esc(v.src)}" title="${esc(v.title)}" loading="lazy"
            allow="autoplay; clipboard-write; encrypted-media; picture-in-picture" allowfullscreen></iframe>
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
