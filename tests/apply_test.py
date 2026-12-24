"""바꾸기 하나로 (/api/apply) · 되돌리기 (/api/apply/undo) · 조금씩 읽기 (/api/query) — 서버를 켜지 않고 Flask 시험 손님으로.
사용: python3 tests/apply_test.py"""
import os, sys, tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "src"))
os.environ["OUTLINER_DB"] = os.path.join(tempfile.mkdtemp(), "t.db")
import server  # noqa: E402,F401 — 주소 등록
from backend.store import init_db  # noqa: E402
from backend.web import app  # noqa: E402
from backend import journal  # noqa: E402

fails = []
def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else f"  {info}"))
    if not ok: fails.append(name)

init_db()
c = app.test_client()
post = lambda url, body: c.post(url, json=body).get_json()
post("/api/apply", {"ops": [{"id": n["id"], "delete": True} for n in post("/api/read", {"what": "query", "limit": 10000})["nodes"] if n["depth"] == 0]})  # 처음 안내 항목 지우기

def outline():
    """지금 트리 → ['a', ' b', …] (▸ 접힘)"""
    out = []
    def walk(p, d):
        for n in post("/api/read", {"what": "query", "root": p, "limit": 10000})["nodes"]:
            if n["depth"] == 0:
                out.append(" " * d + n["content"] + ("▸" if n["collapsed"] else "")); walk(n["id"], d + 1)
    walk(None, 0)
    return out

def build(lines):
    post("/api/apply", {"ops": [{"import": {"parent_id": None, "position": None, "items": [{"depth": len(l) - len(l.lstrip()), "text": l.strip()} for l in lines]}}]})
    return {n["content"]: n["id"] for n in post("/api/read", {"what": "query", "limit": 10000})["nodes"]}

def undo(r, redo=False):
    return post("/api/apply/undo", {"token": r["undo"], "redo": redo})

ID = build(["A", " a1", " a2", "  x", "B", " b1", "C"])
start = outline()
check("처음 모양", start == ["A", " a1", " a2", "  x", "B", " b1", "C"], start)

r = post("/api/apply", {"ops": [{"id": ID["a1"], "content": "a1!"}, {"id": ID["B"], "collapsed": 1}, {"id": ID["x"], "delete": True}, {"ids": [ID["C"]], "move": {"parent_id": ID["A"], "before_id": ID["a1"]}}]})
check("여러 가지를 한 번에", r.get("ok") and r["undo"] and outline() == ["A", " C", " a1!", " a2", "B▸", " b1"], (r, outline()))
check("⌘Z 한 번에 통째로", undo(r).get("ok") and outline() == start, outline())
check("다시 실행", undo(r, True).get("ok") and outline() == ["A", " C", " a1!", " a2", "B▸", " b1"], outline())
undo(r)

r = post("/api/apply", {"ops": [{"where": {"by": "re", "value": "^a2$"}, "do": "indent"}]})
check("where: 고르고 들여쓰기", r.get("picked") == 1 and r.get("count") == 1 and outline() == ["A", " a1", "  a2", "   x", "B", " b1", "C"], (r, outline()))
check("where도 되돌려요", undo(r).get("ok") and outline() == start, outline())

r = post("/api/apply", {"ops": [{"where": {"by": "re", "value": "^[ABC]$"}, "do": "delete"}]})
check("where: 지우기", r.get("count") == 3 and outline() == [], outline())
check("지운 하위까지 원래 id로 되살려요", undo(r).get("ok") and outline() == start and post("/api/read", {"what": "query", "by": "re", "value": "^x$"})["nodes"][0]["id"] == ID["x"], outline())

r = post("/api/apply", {"ops": [{"where": {"by": "depth", "value": "1"}, "do": "fold"}], "dry": True})
check("dry는 세기만", r.get("count") == 2 and r.get("undo") is None and outline() == start, r)

r = post("/api/apply", {"ops": [{"id": ID["a1"], "content": "zzz"}, {"id": ID["A"], "parent_id": ID["x"], "position": 0}]})
check("틀리면 하나도 안 바꿔요 (자기 하위로)", "error" in r and outline() == start, (r, outline()))
r = post("/api/apply", {"ops": [{"where": {"by": "nth", "value": "window.x"}, "do": "fold"}]})
check("고르기 식이 틀리면 오류", "error" in r)
check("모르는 표는 410", c.post("/api/apply/undo", json={"token": "nope"}).status_code == 410)

r = post("/api/apply", {"ops": [{"id": ID["B"], "parent_id": None, "position": 99}, {"id": ID["A"], "parent_id": None, "position": 100}]})
check("자리 숫자로 바로 (reorder 꼴)", outline()[:1] == ["C"] and undo(r).get("ok") and outline() == start, outline())

r = post("/api/apply", {"ops": [{"create": {"parent_id": ID["A"], "position": 1, "content": "new"}}, {"duplicate": ID["a2"]}, {"import": {"parent_id": None, "position": 0, "items": [{"depth": 0, "text": "I"}, {"depth": 1, "text": "i1"}]}}]})
made = r.get("made") or []
check("만들기 · 복제 · 넣기", len(made) == 3 and isinstance(made[0], int) and made[2]["count"] == 2 and outline() == ["I", " i1", "A", " a1", " new", " a2", "  x", " a2", "  x", "B", " b1", "C"], (r, outline()))
check("만든 것도 ⌘Z 한 번에 지워요", undo(r).get("ok") and outline() == start, outline())
check("다시 실행하면 같은 id로", undo(r, True).get("ok") and post("/api/read", {"what": "query", "by": "re", "value": "^new$"})["nodes"][0]["id"] == made[0], outline())
undo(r)
check("없는 부모면 오류", "error" in post("/api/apply", {"ops": [{"create": {"parent_id": 999999}}]}) and outline() == start)

r = post("/api/apply", {"ops": [{"fold": {"id": ID["A"], "dir": "up"}}]})
check("fold: ⌘↑ (접기는 기록하지 않아요)", r["made"][0]["action"] == "collapse" and outline()[2] == " a2▸" and r["undo"] is None and r["changed"], (r, outline()))
r = post("/api/apply", {"ops": [{"collapse": {"id": ID["A"], "collapsed": 0}}]})
check("collapse: 하위 모두 펼치기", outline() == start and r["undo"] is None, (r, outline()))
r = post("/api/apply", {"ops": [{"where": {"by": "depth", "value": "1"}, "do": "fold"}, {"id": ID["B"], "collapsed": 1}]})
check("where fold · { id, collapsed }도 기록 없이", r["count"] == 3 and r["undo"] is None and outline()[0] == "A▸" and outline()[4] == "B▸", (r, outline()))
post("/api/apply", {"ops": [{"where": {"by": "depth", "value": "0+"}, "do": "unfold"}]})
check("where unfold로 원래대로", outline() == start, outline())
r = post("/api/apply", {"ops": [{"id": ID["B"], "collapsed": 1, "content": "B!"}]})
check("글과 함께 바꾸면 기록해요", r["undo"] and undo(r).get("ok") and outline() == start, (r, outline()))
r = post("/api/apply", {"ops": [{"id": ID["a1"], "content": "typed"}], "record": False})
check("record: false면 기록 없이", r["undo"] is None and r["changed"] and outline()[1] == " typed", r)
post("/api/apply", {"ops": [{"id": ID["a1"], "content": "a1"}], "record": False})
r = post("/api/apply", {"ops": [{"reserve": 5}]})
nid = r["made"][0]["first"]
r2 = post("/api/apply", {"ops": [{"create": {"id": nid, "parent_id": None, "content": "R"}}]})
check("reserve · 받아 둔 id로 만들기", r2["made"] == [nid] and outline()[-1] == "R" and undo(r2).get("ok") and outline() == start, (r, r2))
check("read: 모르는 what은 오류", "error" in post("/api/read", {"what": "nope"}))
v = c.get(f"/api/read?what=view&parent={ID['A']}").get_json()
check("read: 주소 뒤 값으로도 (view)", v["node"]["content"] == "A" and [n["content"] for n in v["nodes"]][:2] == ["a1", "a2"], v)

q1 = post("/api/read", {"what": "query", "limit": 3}); q2 = post("/api/read", {"what": "query", "limit": 3, "after": q1["next"]}); q3 = post("/api/read", {"what": "query", "limit": 3, "after": q2["next"]})
check("query: 조금씩 이어 받기", [n["content"] for n in q1["nodes"] + q2["nodes"] + q3["nodes"]] == ["A", "a1", "a2", "x", "B", "b1", "C"] and q3["next"] is None, (q1, q2, q3))
q = post("/api/read", {"what": "query", "by": "depth", "value": "leaf"})
check("query: 고른 것만 · kids · depth", [(n["content"], n["depth"], n["kids"]) for n in q["nodes"]] == [("a1", 1, 0), ("x", 2, 0), ("b1", 1, 0), ("C", 0, 0)] and q["picked"] == 4 and q["total"] == 7, q)

r = post("/api/read", {"what": "pick", "by": "depth", "value": "1", "act": "fold"})
check("pick은 세기만 하고 바꾸지 않아요", r.get("count") == 2 and outline() == start, r)

r = post("/api/apply", {"ops": [{"where": {"by": "re", "value": "/^a/"}, "do": "replace", "replace": {"find": "a", "to": "Z"}}]})
check("replace: 고른 항목마다 찾아 바꾸기 · ⌘Z", r["count"] == 2 and outline()[1:3] == [" Z1", " Z2"] and r["undo"] and undo(r).get("ok") and outline() == start, (r, outline()))
r = post("/api/apply", {"ops": [{"where": {"by": "depth", "value": "1"}, "do": "replace", "replace": {"find": "^(.)$", "to": "#$1 $&$$", "regex": True}}]})
check("replace: 정규식 $1 · $& · $$", outline()[0] == "#A A$" and outline()[4] == "#B B$" and r["count"] == 3 and undo(r).get("ok"), (r, outline()))
r = post("/api/read", {"what": "pick", "by": "re", "value": "/b/i", "act": "replace", "replace": {"find": "B", "to": "q", "icase": True}})
check("replace: pick으로 바뀔 수만 (icase)", r.get("count") == 2 and outline() == start, r)
r = post("/api/apply", {"ops": [{"where": {"by": "re", "value": "A"}, "do": "replace", "replace": {"find": ""}}]})
check("replace: 찾을 글이 없으면 오류", "error" in r and outline() == start, r)
r = post("/api/apply", {"ops": [{"where": {"by": "re", "value": "x"}, "do": "replace", "replace": {"find": "x", "to": "$1"}}]})
check("replace: 글자 그대로면 $도 그대로", outline()[3] == "  $1" and undo(r).get("ok"), outline())

old = journal.CAP; journal.CAP = 1
r = post("/api/apply", {"ops": [{"where": {"by": "re", "value": "^b1$"}, "do": "outdent"}, {"id": ID["a1"], "content": "big"}]})
check("너무 크면 바꾸되 기록하지 않아요", r.get("ok") and r["undo"] is None and r["changed"] and "big" in outline()[1], (r, outline()))
journal.CAP = old

print("\n" + ("모두 통과" if not fails else f"실패 {len(fails)}개: {fails}"))
sys.exit(1 if fails else 0)
