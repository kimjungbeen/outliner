"""바뀐 항목 기록(backend/changelog.py): 기록으로 바뀐 것만 보고 맞춰도, 전체를 비교한 것과 결과가 똑같아요 · 기록이 끊기면(통째로 바꿈) 전체 비교로.
사용: python3 tests/changelog_test.py   (스스로 빈 DB를 써요)"""
import gzip, io, json, os, random, shutil, sqlite3, sys, tempfile
from pathlib import Path

HOME = Path(tempfile.mkdtemp())
os.environ["OUTLINER_DB"] = str(HOME / "app.db")
sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "src"))
import server  # noqa: E402
from backend import remote, store  # noqa: E402

fails = []
def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else f" {info}"))
    if not ok: fails.append(name)

store.init_db(); cl = server.app.test_client(); rnd = random.Random(11)
LIVE, STATE = HOME / "app.db", HOME / "app-remote" / "t"
def api(path, **d):
    r = cl.post("/api/remote/t" + path, json=d); assert r.status_code == 200, r.get_json(); return r.get_json()
def con(p=LIVE):
    c = sqlite3.connect(p, timeout=10); c.execute("PRAGMA foreign_keys = ON"); return c
def rows(p, times=False):
    c = con(p)
    try: return c.execute(f"SELECT id, parent_id, position, content, collapsed{', updated_at' if times else ''} FROM nodes ORDER BY id").fetchall()
    finally: c.close()
def lines(gz): return sorted(gzip.decompress(gz).decode().splitlines()[1:])

def scribble(p, k, tag):
    """p의 항목을 아무렇게나 k번 고쳐요 (글 · 접힘 · 새 항목 · 옮기기 · 지우기)"""
    c = con(p)
    for _ in range(k):
        ids = [r[0] for r in c.execute("SELECT id FROM nodes")]
        i, x = rnd.choice(ids), rnd.random()
        if x < .35: c.execute("UPDATE nodes SET content=? WHERE id=?", (f"{tag} {rnd.randint(0, 9)}", i))
        elif x < .45: c.execute("UPDATE nodes SET collapsed=1-collapsed WHERE id=?", (i,))
        elif x < .7: c.execute("INSERT INTO nodes(parent_id, position, content) VALUES (?,?,?)", (rnd.choice([*ids, None]), rnd.randint(0, 5), f"{tag} 새"))
        elif x < .85:
            up, q = rnd.choice([*ids, None]), None
            q = up
            while q is not None and q != i: q = c.execute("SELECT parent_id FROM nodes WHERE id=?", (q,)).fetchone()[0]
            if q is None: c.execute("UPDATE nodes SET parent_id=?, position=? WHERE id=?", (up, rnd.randint(0, 5), i))
        elif len(ids) > 25: c.execute("DELETE FROM nodes WHERE id=?", (i,))
    if rnd.random() < .5: c.execute("INSERT OR REPLACE INTO plugin_data(plugin, key, value) VALUES ('p', ?, ?)", (f"{tag}{rnd.randint(0, 2)}", str(rnd.random())))
    c.commit(); c.close()

def pushed(gz):
    """다른 기기가 맞춘 판에서 고쳐 올린 변경분"""
    other = HOME / "other.db"; shutil.copyfile(STATE / "base.db", other); scribble(other, rnd.randint(1, 8), "저쪽"); remote._write_delta(STATE / "base.db", other, gz)
    return gz.read_bytes()

def both_ways(step):
    """같은 자리에서 step을 기록 없이(전체 비교) · 기록으로 한 번씩 → 두 결과. 끝나면 기록으로 한 쪽이 남아요"""
    keep = HOME / "keep"; shutil.rmtree(keep, True); keep.mkdir()
    c = con(); c.execute("PRAGMA wal_checkpoint(TRUNCATE)"); c.close()
    shutil.copyfile(LIVE, keep / "app.db"); shutil.copytree(STATE, keep / "t")
    c = con(); c.execute("DELETE FROM remote_seen"); c.commit(); c.close()
    full = step()
    for x in HOME.glob("app.db-*"): x.unlink()
    shutil.copyfile(keep / "app.db", LIVE); shutil.rmtree(STATE); shutil.copytree(keep / "t", STATE)
    return full, step()

used = {"log": 0, "full": 0}  # 정말 기록으로 봤는지
real = remote._write_delta
def spy(a, b, out, limit=None, only=None):
    used["full" if only is None else "log"] += 1; return real(a, b, out, limit, only)

c = con(); c.executemany("INSERT INTO nodes(parent_id, position, content) VALUES (NULL,?,?)", [(k, f"글 {k}") for k in range(30)]); c.commit(); c.close()
check("맞춘 적 없으면 아무것도 적지 않아요", con().execute("SELECT COUNT(*) FROM remote_log").fetchone()[0] == 0)
t = api("/snapshot")["token"]; ver = 0; api("/commit", token=t, id="0")
bad, kinds = [], {"올리기": 0, "받기": 0, "합치기": 0}
for turn in range(60):
    kind = rnd.choice(list(kinds)); kinds[kind] += 1; ver += 1
    theirs = pushed(HOME / "d.gz") if kind != "올리기" else None
    if kind != "받기": scribble(LIVE, rnd.randint(1, 8), "여기")
    def step():
        out = []
        if theirs is None:
            r = api("/changes"); out.append((r["count"], lines(cl.get(f"/api/remote/t/pending/{r['token']}").data)))
            scribble_late = con(); scribble_late.execute("UPDATE nodes SET content='올리는 사이에' WHERE id=(SELECT MIN(id) FROM nodes)"); scribble_late.commit(); scribble_late.close()
            api("/commit", token=r["token"], id=str(ver))
            again = api("/changes"); out.append(again["count"]); api("/commit", token=again["token"], id=f"{ver}b")  # 올리는 사이에 고친 것은 다음에
        else:
            r = cl.post("/api/remote/t/build", data={"changes": (io.BytesIO(theirs), "0.gz")}, content_type="multipart/form-data").get_json()
            if kind == "합치기":
                r = api("/merge", token=r["token"]); out.append({k: v for k, v in r.items() if k not in ("token", "size")})
            api("/commit", token=r["token"], id=str(ver), apply=True)
        return [*out, rows(LIVE), rows(STATE / "base.db")]
    remote._write_delta = spy
    n = used["log"]; full, quick = both_ways(step); remote._write_delta = real
    if full != quick or quick[-1] != quick[-2] or used["log"] == n: bad.append((turn, kind))
check(f"기록으로 맞춰도 전체 비교와 똑같고, 맞춘 판 = 이 DB ({kinds})", not bad and min(kinds.values()) > 8, bad[:5])
check("맞추고 나면 기록이 비어요", con().execute("SELECT COUNT(*) FROM remote_log l WHERE n <= (SELECT MIN(n) FROM remote_seen)").fetchone()[0] == 0)

# 올릴 것을 만든 뒤 보관함을 통째로 바꾸면(가져오기) 기록이 끊겨요 → 다음에는 전체를 비교해서 빠짐없이
scribble(LIVE, 3, "여기"); r = api("/changes")
other = HOME / "whole.db"; shutil.copyfile(STATE / "base.db", other); scribble(other, 20, "가져온")
imp = cl.post("/api/import/db", data={"file": (io.BytesIO(other.read_bytes()), "a.db"), "mode": "replace"}, content_type="multipart/form-data")
api("/commit", token=r["token"], id="x1"); r = api("/changes"); api("/commit", token=r["token"], id="x2")
check("통째로 바꾼 뒤에도 바뀐 것을 빠짐없이 올려요", imp.status_code == 200 and r["count"] > 0 and rows(LIVE) == rows(STATE / "base.db"), (imp.status_code, imp.data[:200]))
print("\n" + ("모두 통과" if not fails else f"실패 {len(fails)}개: {fails}"))
shutil.rmtree(HOME, True); sys.exit(1 if fails else 0)
