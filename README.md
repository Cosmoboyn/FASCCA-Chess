# FASCCA Chess

Сайт для подготовки команды: задачи (база Lichess), игра с компьютером (Stockfish 11 / 19), видео и база дебютов.
Работает целиком в браузере, сервер не нужен.

## Структура

```
index.html              главная страница
css/style.css           оформление
js/                     логика разделов (app.js — маршрутизация и меню)
js/vendor/              chess.js и chessboard-element (библиотеки, не трогать)
js/community.js         аккаунты и чат (Firebase)
js/analysis.js          анализ партии
firestore.rules         правила безопасности для чата и имён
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
- `engines/sf19/` — Stockfish 19 lite (~1,8 МБ), самый сильный из трёх

Уровень силы в игре задаётся параметром Skill Level и временем на ход (см. `js/computer.js`, массив `LEVELS`).

## Обновление задач и дебютов

- Задачи: заменить `data/puzzles.csv.gz` (gzip от CSV с колонками Lichess).
- Дебюты: положить PGN-файлы в одну папку и запустить `python tools/build_openings.py <папка_с_PGN> data/openings.json data/pgn` (нужен пакет `chess`: `pip install chess`).

## Лицензии

- Задачи: база Lichess, CC0.
- Stockfish: GPL-3.0.
- chess.js: BSD-2-Clause. chessboard-element: BSD-2-Clause.

## Аккаунты и чат (Firebase)

Аккаунты (имя и пароль) и чат работают через Firebase. На бесплатном тарифе (Spark) сервис не засыпает и не перезапускается, для команды хватит с запасом.

1. Зайдите на console.firebase.google.com и нажмите Add project. Название например `fascca-chess`, Google Analytics можно выключить.
2. Слева Build → Authentication → Get started → вкладка Sign-in method → Email/Password → Enable → Save.
3. Build → Firestore Database → Create database → выберите Start in production mode, регион например europe-west.
4. Firestore → вкладка Rules: удалите всё, вставьте содержимое файла `firestore.rules` из папки проекта, нажмите Publish.
5. Значок шестерёнки (Project settings) → Your apps → значок `</>` (Web) → зарегистрируйте приложение, скопируйте объект `firebaseConfig`.
6. Откройте `js/firebase-config.js` и замените `null` на скопированный объект:
   `export const FIREBASE_CONFIG = { apiKey: "...", authDomain: "...", projectId: "...", appId: "..." };`
7. Загрузите обновлённый файл на GitHub.

Заметки:
- Логин превращается в служебную почту вида `имя@fascca-chess.com`, которую никто не подтверждает. Поэтому восстановление пароля по почте не работает: если пароль забыт, его нужно сменить через Firebase console (Authentication → Users).
- Читать чат может любой, писать — только залогиненные. Правила в `firestore.rules` это проверяют.
- Конфигурацию Firebase можно публиковать, это не секрет. Безопасность держится на правилах Firestore.
