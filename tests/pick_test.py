"""서버의 고르기 · 고른 항목마다 하기 (backend/pick.py) — 서버 없이 계산만. 사용: python3 tests/pick_test.py
고르는 규칙은 plugins/_pick.js(tests/pick.test.mjs)와 같아요."""
import os, sys, tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "src"))
os.environ.setdefault("OUTLINER_DB", os.path.join(tempfile.mkdtemp(), "t.db"))
from backend.pick import Tree, _pick, _plan, _target  # noqa: E402

fails = []
def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else f"  {info}"))
    if not ok: fails.append(name)

def tree(lines, folded=()):
    """['a', ' b', …](앞 빈칸 = 단계) → Tree (id = 글)"""
    kids, stack = {}, []
    for l in lines:
        d = len(l) - len(l.lstrip()); nid = l.strip()
        del stack[d:]; p = stack[-1] if stack else None
        kids.setdefault(p, []).append(nid); stack.append(nid)
    return Tree(None, [(p, i) for p, ks in kids.items() for i in ks], [(i, i, i in folded) for ks in kids.values() for i in ks])

def picked(t, by, v):
    return [n for n, h in zip(t.order, _pick(t, by, v)) if h]

def after(t, plan):
    """plan을 적용한 트리 → 줄 (▸ 접힘)"""
    par = dict(t.parent); kids = {p: list(v) for p, v in t.kids.items()}; fold = set(t.collapsed); gone = set(plan["delete"])
    for i, c in plan["collapse"]: (fold.add if c else fold.discard)(i)
    pos = {}
    for p, k, i in plan["move"]: par[i] = p; pos[i] = k
    allids = list(t.order)
    for p in [None, *allids]:
        kids[p] = sorted([x for x in allids if par[x] == p], key=lambda x: pos.get(x, (t.kids.get(par[x]) or []).index(x) if x in (t.kids.get(par[x]) or []) else 0))
    out = []
    def walk(p, d):
        for c in kids.get(p, []):
            if c in gone: continue
            out.append(" " * d + c + ("▸" if c in fold else "")); walk(c, d + 1)
    walk(None, 0)
    return out

doc = tree(["# A", " a1", " a2", "  x", "# B", " b1"])
check("정규식", picked(doc, "re", "^#") == ["# A", "# B"])
check("/정규식/i · 빈 글자만 맞으면 안 맞음", picked(doc, "re", "/^A1/i") == ["a1"] and picked(doc, "re", "z*") == [])
check("find(바꾸기의 찾을 글): ^ · $처럼 자리만 맞아도 모두 · 글은 그대로 찾기", picked(doc, "find", "/$/") == picked(doc, "find", "/^/") == picked(doc, "re", "/./") and picked(doc, "find", "/^A1/i") == ["a1"])
check("순서 줄임", picked(doc, "nth", "first") == ["# A"] and picked(doc, "nth", "-1") == ["b1"] and picked(doc, "nth", "-2~-1") == ["# B", "b1"])
check("순서 2n · 1,3", picked(doc, "nth", "2n") == ["a1", "x", "b1"] and picked(doc, "nth", "1,3") == ["# A", "a2"])
check("순서 식 (= 하나도)", picked(doc, "nth", "n%2=0") == ["a1", "x", "b1"])
check("단계", picked(doc, "depth", "2") == ["a1", "a2", "b1"] and picked(doc, "depth", "2+") == ["a1", "a2", "x", "b1"] and picked(doc, "depth", "last") == ["x"])
check("단계 leaf · kids > 0 · h == 1", picked(doc, "depth", "leaf") == ["a1", "x", "b1"] and picked(doc, "depth", "kids > 0") == ["# A", "a2", "# B"] and picked(doc, "depth", "h == 1") == ["a2", "# B"])
check("식: && · text.startsWith · length", picked(doc, "depth", "d == 1 && text.startsWith('# A')") == ["# A"] and picked(doc, "nth", "text.length > 2") == ["# A", "# B"])
for bad in ["window.alert(1)", "n.constructor", "__import__('os')", "(1)[0]"]:
    try:
        _target("nth", bad); check(f"막아요: {bad}", False)
    except ValueError:
        check(f"막아요: {bad}", True)

flat = tree(["p1", "p2", "p3", "p4"])
p = _plan(flat, "indent", ["p2", "p3"])
check("들여쓰기: 이어진 묶음은 앞 형제 밑으로 함께", p["count"] == 2 and after(flat, p) == ["p1", " p2", " p3", "p4"], after(flat, p))
p = _plan(flat, "indent", ["p1"])
check("들여쓰기: 맨 앞은 그대로", p["count"] == 0)
p = _plan(flat, "indent", ["p2", "p4"])
check("들여쓰기: 떨어진 것은 따로", after(flat, p) == ["p1", " p2", "p3", " p4"], after(flat, p))
nested = tree(["h1", " a", " b", " c", "h2"])
p = _plan(nested, "outdent", ["b"])
check("내어쓰기: 부모 바로 뒤로 (뒤 형제는 그대로)", after(nested, p) == ["h1", " a", " c", "b", "h2"], after(nested, p))
check("내어쓰기: 맨 위는 그대로", _plan(nested, "outdent", ["h1"])["count"] == 0)
check("하위는 부모와 함께 (따로 세지 않아요)", _plan(nested, "outdent", ["a", "h1"])["count"] == 0)
f = tree(["h1", " x", "h2"], folded={"h1"})
p = _plan(f, "indent", ["h2"])
check("접힌 앞 형제로 들여쓰면 펼쳐요", after(f, p) == ["h1", " x", " h2"], after(f, p))
check("접기: 하위 있고 안 접힌 것만", _plan(f, "fold", ["h1", "x", "h2"])["count"] == 0 and _plan(nested, "fold", ["h1", "a"])["collapse"] == [("h1", 1)])
check("지우기: 맨 위만", _plan(nested, "delete", ["h1", "a", "h2"])["delete"] == ["h1", "h2"])

print(f"\n{'OK' if not fails else 'FAIL'}: {len(fails)} fail")
sys.exit(1 if fails else 0)
