"""읽어 둔 트리(backend/pick.py TreeCache): 아무렇게나 고친 뒤에도 새로 읽은 것과 똑같아요 · 다시 읽지 않고 고쳐 써요 · 안 쓰면 돌려줘요.
사용: python3 tests/picktree_test.py   (스스로 빈 DB를 써요)"""
import os, random, sys, tempfile

os.environ["OUTLINER_DB"] = os.path.join(tempfile.mkdtemp(), "app.db")
sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "src"))
import server  # noqa: E402
from backend import live, pick, store  # noqa: E402

fails = []
def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else f" {info}"))
    if not ok: fails.append(name)

store.init_db(); app = server.app
cl = app.test_client()
post = lambda path, **d: cl.post(path, json=d).get_json()
apply = lambda *ops, **o: post("/api/apply", ops=list(ops), **o)

reads = []  # DB에서 통째로 읽은 횟수
real = pick._links
def counted(con, root):
    if sys._getframe(1).f_code.co_name == "_fresh": reads.append(root)
    return real(con, root)
pick._links = counted

def shape(t):
    return (t.order, t.depth, [t.text[i] for i in t.order], [t.parent[i] for i in t.order], sorted(t.collapsed),
            {p: k for p, k in t.kids.items() if k}, t.height, len(t.text), len(t.parent))

def same(root):
    with app.app_context():
        con = store.db()
        with pick.trees.use(root) as t: got = shape(t)
        want = shape(pick.Tree(root, real(con, root), pick._texts(con, root)))
    return got == want

rnd = random.Random(7)
top = apply({"create": {"parent_id": None, "content": "꼭대기"}})["made"][0]
out = apply({"create": {"parent_id": None, "content": "바깥"}})["made"][0]
apply({"import": {"parent_id": top, "items": [{"depth": rnd.choice([0, 1, 1, 2, 3]) if k else 0, "text": f"글 {k}"} for k in range(120)]}},
      {"import": {"parent_id": out, "items": [{"depth": k % 3, "text": f"밖 {k}"} for k in range(30)]}})
def every():
    with app.app_context(): return [r[0] for r in store.db().execute("SELECT id FROM nodes WHERE id NOT IN (?, ?)", (top, out))]

def one(tokens, root):
    a = every(); i, j = rnd.choice(a), rnd.choice(a + [top, out]); rec = rnd.random() < .6
    r = apply(rnd.choice([
        {"id": i, "content": f"고침 {rnd.random():.3f}"}, {"id": i, "collapsed": rnd.randint(0, 1)}, {"id": i, "delete": True} if len(a) > 90 else {"duplicate": i},
        {"ids": rnd.sample(a, 2), "move": {"parent_id": j}}, {"ids": [i], "move": {"parent_id": j}}, {"create": {"parent_id": j, "position": rnd.randint(0, 3), "content": "새"}},
        {"import": {"parent_id": j, "position": 0, "items": [{"depth": 0, "text": "가"}, {"depth": 1, "text": "나"}]}},
        {"fold": {"id": i, "dir": rnd.choice(["up", "down"])}}, {"collapse": {"id": j, "collapsed": rnd.randint(0, 1)}},
        *({"where": {"by": "nth", "value": f"n % {rnd.randint(3, 9)} == 0", "root": root}, "do": w} for w in ("fold", "unfold", "indent", "outdent")),
        {"where": {"by": "find", "value": "/글/", "root": root}, "do": "replace", "replace": {"find": "글", "to": "말"}},
    ]), record=rec) or {}
    if r.get("undo"): tokens.append(r["undo"])
    if tokens and rnd.random() < .25: post("/api/apply/undo", token=rnd.choice(tokens[-5:]), redo=rnd.random() < .3)

for root, name in ((None, "홈"), (top, "들어온 화면")):
    same(root); reads.clear(); bad = 0; tokens = []
    for _ in range(400):
        for _ in range(rnd.randint(1, 3)): one(tokens, root)
        bad += not same(root)
    check(f"{name}: 400번 고칠 때마다 새로 읽은 것과 같아요", bad == 0, bad)
    check(f"{name}: 통째로 다시 읽지 않아요", reads == [], len(reads))

same(None); reads.clear()
cl.put("/api/plugin-data/each/last", json={"value": 1}); same(None)
check("설정만 바뀌면 그대로 써요", reads == [])
live._bump("x"); same(None)
check("무엇이 바뀌었는지 모르면 다시 읽어요", len(reads) == 1, reads)
store._epoch += "x"; same(None)
check("DB를 통째로 바꾸면 다시 읽어요", len(reads) == 2, reads)
pick.trees.IDLE = .05; same(None)
import time; time.sleep(.4)
check("한동안 안 쓰면 메모리를 돌려줘요", pick.trees._tree is None)
print("\n" + ("모두 통과" if not fails else f"실패 {len(fails)}개: {fails}"))
sys.exit(1 if fails else 0)
