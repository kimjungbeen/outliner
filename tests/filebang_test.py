"""예전 첨부 표시 [이름](/files/…)에 느낌표를 한 번만 붙여요 (보기가 그대로 남게). 사용: python3 tests/filebang_test.py"""
import os, sqlite3, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "src"))
from backend.store import SCHEMA, _migrate_file_bang  # noqa: E402

con = sqlite3.connect(":memory:"); con.executescript(SCHEMA)
H = "/files/" + "a" * 24
rows = {"plain": f"앞 [문서]({H}.pdf) 뒤", "bang": f"![그림]({H}.png)", "web": "[웹](https://a.com)", "two": f"[a]({H}.mp4) [b]({H}.zip)"}
ids = {k: con.execute("INSERT INTO nodes(content) VALUES (?)", (v,)).lastrowid for k, v in rows.items()}
_migrate_file_bang(con)
get = lambda k: con.execute("SELECT content FROM nodes WHERE id=?", (ids[k],)).fetchone()[0]
fails = []
for name, ok in [
    ("느낌표 없는 첨부에 붙임", get("plain") == f"앞 ![문서]({H}.pdf) 뒤"),
    ("이미 있으면 그대로", get("bang") == rows["bang"]),
    ("바깥 링크는 그대로", get("web") == rows["web"]),
    ("여러 개 모두", get("two") == f"![a]({H}.mp4) ![b]({H}.zip)"),
]:
    print(("PASS " if ok else "FAIL ") + name); fails += [] if ok else [name]
con.execute("UPDATE nodes SET content=? WHERE id=?", (f"[새 링크]({H}.pdf)", ids["plain"]))
_migrate_file_bang(con)
ok = get("plain") == f"[새 링크]({H}.pdf)"
print(("PASS " if ok else "FAIL ") + "한 번만 (그 뒤 느낌표 없는 링크는 링크로)"); fails += [] if ok else ["once"]
print("FAIL" if fails else "PASS", "filebang_test"); sys.exit(1 if fails else 0)
