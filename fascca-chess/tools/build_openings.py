import io, json, os, re, glob, sys
import chess, chess.pgn

SRC = sys.argv[1]
OUT_JSON = sys.argv[2]
OUT_PGN_DIR = sys.argv[3]
os.makedirs(OUT_PGN_DIR, exist_ok=True)

CLEAN = re.compile(r"\[%(eval|emt|evp|cal|csl|clk)[^\]]*\]")

def clean_comment(c):
    c = CLEAN.sub("", c or "")
    c = re.sub(r"\s+", " ", c).strip()
    return c

files = sorted(glob.glob(os.path.join(SRC, "*.pgn")))
result = []
total = 0
for idx, path in enumerate(files):
    raw = open(path, "rb").read()
    try:
        text = raw.decode("utf-8-sig")
    except UnicodeDecodeError:
        text = raw.decode("cp1251", errors="replace")  # три файла сохранены в Windows-1251
        print("  (cp1251):", os.path.basename(path))
    title = os.path.splitext(os.path.basename(path))[0]
    slug = f"{idx+1:02d}"
    games = []
    stream = io.StringIO(text)
    while True:
        game = chess.pgn.read_game(stream)
        if game is None:
            break
        moves = []
        node = game
        b = game.board()
        while node.variations:
            nxt = node.variations[0]
            san = b.san(nxt.move)
            b.push(nxt.move)
            moves.append({"san": san, "c": clean_comment(" ".join(nxt.comments))})
            node = nxt
        if not moves:
            continue
        h = game.headers
        games.append({
            "white": h.get("White", "?"),
            "black": h.get("Black", "?"),
            "result": h.get("Result", "*"),
            "eco": h.get("ECO", ""),
            "event": h.get("Event", ""),
            "date": h.get("Date", ""),
            "title": clean_comment(" ".join(game.comments))[:200],
            "moves": moves,
        })
    total += len(games)
    result.append({"id": slug, "title": title, "file": f"data/pgn/{slug}.pgn", "games": games})
    with open(os.path.join(OUT_PGN_DIR, f"{slug}.pgn"), "w", encoding="utf-8") as out:
        out.write(text)
    print(f"{title}: {len(games)} games")

with open(OUT_JSON, "w", encoding="utf-8") as f:
    json.dump({"collections": result}, f, ensure_ascii=False, separators=(",", ":"))
print("TOTAL games:", total, "collections:", len(result))
