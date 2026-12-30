# Сборка data/openings.json из PGN-файлов.
# Сохраняет всё дерево: главную линию, варианты и комментарии.
# Запуск: python tools/build_openings.py <папка_с_PGN> data/openings.json data/pgn
import io, json, os, re, glob, sys
import chess.pgn

SRC, OUT_JSON, OUT_PGN_DIR = sys.argv[1], sys.argv[2], sys.argv[3]
os.makedirs(OUT_PGN_DIR, exist_ok=True)
CLEAN = re.compile(r"\[%(eval|emt|evp|cal|csl|clk)[^\]]*\]")

def clean(c):
    return re.sub(r"\s+", " ", CLEAN.sub("", c or "")).strip()

def tree(node, board):
    out = []
    for child in node.variations:
        san = board.san(child.move)
        b = board.copy()
        b.push(child.move)
        out.append({"s": san, "c": clean(" ".join(child.comments)), "n": tree(child, b)})
    return out

files = sorted(glob.glob(os.path.join(SRC, "*.pgn")))
result, total = [], 0
for idx, path in enumerate(files):
    raw = open(path, "rb").read()
    try:
        text = raw.decode("utf-8-sig")
    except UnicodeDecodeError:
        text = raw.decode("cp1251", errors="replace")
    slug = f"{idx+1:02d}"
    title = os.path.splitext(os.path.basename(path))[0]
    games = []
    stream = io.StringIO(text)
    while True:
        game = chess.pgn.read_game(stream)
        if game is None:
            break
        n = tree(game, game.board())
        if not n:
            continue
        h = game.headers
        games.append({
            "white": h.get("White", "?"), "black": h.get("Black", "?"),
            "result": h.get("Result", "*"), "eco": h.get("ECO", ""),
            "event": h.get("Event", ""), "date": h.get("Date", ""),
            "title": clean(" ".join(game.comments))[:200],
            "tree": n,
        })
    total += len(games)
    result.append({"id": slug, "title": title, "file": f"data/pgn/{slug}.pgn", "games": games})
    open(os.path.join(OUT_PGN_DIR, f"{slug}.pgn"), "w", encoding="utf-8").write(text)
    print(f"{title}: {len(games)} games")
json.dump({"collections": result}, open(OUT_JSON, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
print("TOTAL", total)
