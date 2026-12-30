# FASCCA Chess

Сайт для подготовки команды: задачи (база Lichess), игра с компьютером (Stockfish 11 / 16 / 19), видео и база дебютов.
Работает целиком в браузере, сервер не нужен.

## Структура

```
index.html              главная страница
css/style.css           оформление
js/                     логика разделов (app.js — маршрутизация и меню)
js/vendor/              chess.js и chessboard-element (библиотеки, не трогать)
data/puzzles.csv.gz     задачи Lichess (CSV, сжат gzip, ~250 тыс.)
data/openings.json      база дебютов (создаётся из PGN)
data/pgn/               исходные PGN-сборники (их можно скачать на сайте)
data/videos.json        список видео (см. ниже)
engines/                движки Stockfish
```

## Как открыть на своём компьютере

Нельзя открывать `index.html` двойным кликом (file://): движки и база не загрузятся.
Нужен локальный сервер, например из папки проекта:

    python -m http.server 8000

и открыть в браузере http://localhost:8000

## Как выложить на GitHub Pages

1. Создайте репозиторий на GitHub (например `fascca-chess`), можно приватный (Pages для приватных репозиториев требует платного плана, для публичного — бесплатно).
2. Загрузите всё содержимое этой папки в репозиторий. Файлы больше 25 МБ через веб-интерфейс GitHub не загрузятся — используйте `git push` или GitHub Desktop.
3. Settings → Pages → Source: `Deploy from a branch`, Branch: `main`, folder `/ (root)`.
4. Через минуту сайт будет по адресу `https://<ваш-логин>.github.io/fascca-chess/`.

Файл `.nojekyll` уже в папке — он нужен, чтобы GitHub не обрабатывал файлы движков.

## Видео

Откройте `data/videos.json` и добавьте ролики YouTube:

```json
[
  { "title": "Разбор партии: Сицилианская защита", "youtube": "https://www.youtube.com/watch?v=XXXXXXXXXXX", "note": "Пояснение (необязательно)" }
]
```

Можно вставлять и полную ссылку, и только ID из 11 символов. Видео должны быть открыты для встраивания.

## Движки

- `engines/sf11/` — Stockfish 11 (классический, ~1,4 МБ)
- `engines/sf16/` — Stockfish 16 (нейросетевая оценка). Нужен файл сети `engines/sf16/nn-5af11540bbfe.nnue` (~40 МБ). В архиве его нет из-за размера. Получить: `npm pack stockfish@16.0.0`, распаковать архив и взять `package/src/nn-5af11540bbfe.nnue`.
- `engines/sf19/` — Stockfish 19 lite (~1,8 МБ), самый сильный из трёх

Уровень силы в игре задаётся параметром Skill Level и временем на ход (см. `js/computer.js`, массив `LEVELS`).

## Обновление задач и дебютов

- Задачи: заменить `data/puzzles.csv.gz` (gzip от CSV с колонками Lichess).
- Дебюты: положить PGN-файлы в одну папку и запустить `python tools/build_openings.py <папка_с_PGN> data/openings.json data/pgn` (нужен пакет `chess`: `pip install chess`).

## Лицензии

- Задачи: база Lichess, CC0.
- Stockfish: GPL-3.0.
- chess.js: BSD-2-Clause. chessboard-element: BSD-2-Clause.
