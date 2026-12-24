"""항목 보기 · 만들기 · 고치기 · 옮기기 · 접기"""

from __future__ import annotations

import re
import threading
import time
from typing import Any

from flask import jsonify
from flask.typing import ResponseReturnValue

from . import live, store
from .config import PAGE, VIEW_CAP
from .store import NODE_COLS, Args, _node_json, _path, _where, db, slot
from .text import txt
from .web import app


def view(a: Args) -> ResponseReturnValue:
    """화면 하나를 그리는 데 필요한 것만 한 번에: (zoom 노드 + 경로) + 펼쳐진 노드들의 자식(너비 우선).
    노드가 아무리 많아도 응답 크기는 VIEW_CAP으로 제한돼요.
    parent=id|root, page=부모당 최대 자식 수, ensure=이 노드가 첫 화면 안에 들어오도록 page를 늘려요."""
    con = db()
    raw = a.get("parent", "root")
    parent = None if raw in ("root", "", "null") else int(raw)
    page = min(int(a.get("page", PAGE)), 5000)
    out: dict[str, Any] = {"node": None, "path": [], "nodes": [], "lists": {}}
    if parent is not None:
        r = con.execute(f"SELECT {NODE_COLS} FROM nodes n WHERE n.id=?", (parent,)).fetchone()
        if r is None:
            return jsonify(error=txt("server.nodes.no_item")), 404
        out["node"] = _node_json(r)
        out["path"] = _path(con, parent, {})[:-1]
    ensure = a.get("ensure", type=int)
    if ensure is not None:
        r = con.execute("SELECT parent_id, position FROM nodes WHERE id=?", (ensure,)).fetchone()
        if r is not None and r["parent_id"] == parent:
            w, a = _where(parent)
            idx = con.execute(f"SELECT COUNT(*) FROM nodes WHERE {w} AND position < ?", (*a, r["position"])).fetchone()[
                0
            ]
            if idx < 3000:
                page = max(page, idx + 30)
    budget, queue = VIEW_CAP, [parent]
    qi = 0
    while qi < len(queue) and budget > 0:
        pid = queue[qi]
        qi += 1
        w, a = _where(pid)
        w = w.replace("parent_id", "n.parent_id")
        lim = min(page if pid == parent else PAGE, budget)
        rows = con.execute(
            f"SELECT {NODE_COLS} FROM nodes n WHERE {w} ORDER BY n.position LIMIT ?", (*a, lim)
        ).fetchall()
        total = con.execute(f"SELECT COUNT(*) FROM nodes WHERE {_where(pid)[0]}", a).fetchone()[0]
        out["lists"]["root" if pid is None else str(pid)] = {"ids": [r["id"] for r in rows], "total": total}
        for r in rows:
            out["nodes"].append(_node_json(r))
            if r["hk"] and not r["collapsed"]:
                queue.append(r["id"])
        budget -= len(rows)
    return jsonify(out)


def children(a: Args) -> ResponseReturnValue:
    """부모 아래 자식을 offset부터 limit개 (더 보기 / 접힌 항목 펼치기)."""
    parent = None if a.get("parent", "root") in ("root", "") else int(a["parent"])
    offset, limit = int(a.get("offset", 0)), min(int(a.get("limit", PAGE)), 5000)
    w, a = _where(parent)
    w = w.replace("parent_id", "n.parent_id")
    rows = (
        db()
        .execute(f"SELECT {NODE_COLS} FROM nodes n WHERE {w} ORDER BY n.position LIMIT ? OFFSET ?", (*a, limit, offset))
        .fetchall()
    )
    total = db().execute(f"SELECT COUNT(*) FROM nodes WHERE {_where(parent)[0]}", a).fetchone()[0]
    return jsonify(nodes=[_node_json(r) for r in rows], total=total)


def subtree(a: Args) -> ResponseReturnValue:
    """root 아래 모든 하위 항목 (root 자신 제외). 플러그인이 '전체를 훑는' 명령을 쓸 때만 불러요."""
    raw = a.get("root", "root")
    root = None if raw in ("root", "", "null") else int(raw)
    limit = min(int(a.get("limit", 200000)), 1000000)
    w, a = _where(root)
    rows = (
        db()
        .execute(
            f"""WITH RECURSIVE sub(id) AS (
              SELECT id FROM nodes WHERE {w}
              UNION ALL SELECT n.id FROM nodes n JOIN sub ON n.parent_id = sub.id LIMIT ?)
            SELECT n.id, n.parent_id, n.position, n.content, n.collapsed,
                   EXISTS(SELECT 1 FROM nodes c WHERE c.parent_id = n.id) AS hk
            FROM nodes n JOIN sub ON sub.id = n.id""",
            (*a, limit + 1),
        )
        .fetchall()
    )
    truncated = len(rows) > limit
    return jsonify(nodes=[dict(r) for r in rows[:limit]], truncated=truncated)


def count_subtree(a: Args) -> ResponseReturnValue:
    """ids와 그 하위 항목을 모두 합친 개수 (삭제 확인 문구용)"""
    ids = [int(x) for x in a.get("ids", "").split(",") if x.strip().isdigit()]
    if not ids:
        return jsonify(count=0)
    ph = ",".join("?" * len(ids))
    n = (
        db()
        .execute(
            f"""WITH RECURSIVE sub(id) AS (SELECT id FROM nodes WHERE id IN ({ph})
              UNION ALL SELECT n.id FROM nodes n JOIN sub ON n.parent_id = sub.id)
            SELECT COUNT(*) FROM sub""",
            ids,
        )
        .fetchone()[0]
    )
    return jsonify(count=n)


TAG_ALL = re.compile(r"(?<![\w])[#@][^\W_][\w:-]*")  # 앱의 TAG_RE와 같은 규칙


# 태그 목록은 DB 전체를 훑어서 항목이 많으면 몇 초 걸려요. 여러 요청이 한꺼번에 훑으면 서로 밀려 수십 초가 되고
# 그동안 다른 저장(새 항목 등)도 늦어져요 → 한 번에 하나만 훑고, 기다린 요청은 그 결과를 같이 써요.
# 쓰기 번호(live._rev)·판(epoch)이 그대로면 다시 훑지 않아요 (바깥에서 DB를 고친 경우를 위해 60초가 지나도 다시)
_tags_lock = threading.Lock()
_tags_cache: dict[str, Any] = {"key": None, "at": 0.0, "tags": None}


def all_tags(a: Args) -> ResponseReturnValue:
    """DB 전체의 태그(#태그 · @사람)와 쓰인 항목 수 — 항목에서 # · @를 칠 때 뜨는 태그 목록용"""
    asked = (live._rev, store._epoch)
    with _tags_lock:
        c = _tags_cache
        if c["tags"] is None or c["key"] != asked or time.monotonic() - c["at"] > 60:
            key = (live._rev, store._epoch)  # 훑기 전 번호: 훑는 동안 바뀐 건 다음 요청이 다시 훑어요
            c.update(tags=_scan_tags(), key=key, at=time.monotonic())
        return jsonify(tags=c["tags"])


def _scan_tags() -> list[list[Any]]:
    counts: dict[Any, Any] = {}
    shown: dict[Any, Any] = {}
    for (c,) in db().execute("SELECT content FROM nodes WHERE content LIKE '%#%' OR content LIKE '%@%'"):
        for t in {m.group(0).rstrip(":") for m in TAG_ALL.finditer(c)}:
            k = t.lower()
            counts[k] = counts.get(k, 0) + 1
            shown.setdefault(k, t)
    return [[shown[k], n] for k, n in sorted(counts.items(), key=lambda x: (-x[1], x[0]))]


def sibling_index(a: Args) -> ResponseReturnValue:
    """형제들 중 몇 번째인지 (검색 결과를 화면에 펼쳐 보일 때 필요한 만큼만 불러오려고)"""
    nid = a.get("id", type=int)
    r = db().execute("SELECT parent_id, position FROM nodes WHERE id=?", (nid,)).fetchone()
    if r is None:
        return jsonify(error=txt("server.nodes.no_item")), 404
    w, a = _where(r["parent_id"])
    idx = db().execute(f"SELECT COUNT(*) FROM nodes WHERE {w} AND position < ?", (*a, r["position"])).fetchone()[0]
    return jsonify(parent_id=r["parent_id"], index=idx)


# ---- 노드 CRUD ----
def _reserve(con: Any, n: int) -> dict[str, int]:
    """새 항목 id를 미리 n개 예약해요 → { first, count }. 화면이 서버 응답을 기다리지 않고 바로 새 항목을 만들 수 있게 (커밋은 부른 쪽이)"""
    n = max(1, min(int(n or 50), 1000))
    row = con.execute("SELECT seq FROM sqlite_sequence WHERE name='nodes'").fetchone()
    seq = row[0] if row else 0
    if row:
        con.execute("UPDATE sqlite_sequence SET seq = seq + ? WHERE name='nodes'", (n,))
    else:
        con.execute("INSERT INTO sqlite_sequence(name, seq) VALUES ('nodes', ?)", (n,))
    return {"first": seq + 1, "count": n}


def _create(con: Any, parent: int | None, index: int | None, content: str = "", collapsed: int = 0, nid: int | None = None) -> int:
    """parent의 index번째(None = 맨 끝)에 새 항목 → 새 id (커밋은 부른 쪽이)"""
    pos = slot(parent, index)
    return con.execute(
        "INSERT INTO nodes(id, parent_id, position, content, collapsed) VALUES (?,?,?,?,?)",
        (nid, parent, pos, content, int(bool(collapsed))),
    ).lastrowid


def sibling(a: Args) -> ResponseReturnValue:
    """id의 이전(dir=-1)/다음(dir=1) 형제 id. 없으면 id=null"""
    nid, d = a.get("id", type=int), a.get("dir", 1, type=int)
    con = db()
    r = con.execute("SELECT parent_id, position FROM nodes WHERE id=?", (nid,)).fetchone()
    if r is None:
        return jsonify(error=txt("server.nodes.no_item")), 404
    w, a = _where(r["parent_id"])
    op, order = ("<", "DESC") if d < 0 else (">", "ASC")
    s = con.execute(
        f"SELECT id FROM nodes WHERE {w} AND position {op} ? ORDER BY position {order} LIMIT 1", (*a, r["position"])
    ).fetchone()
    return jsonify(id=s["id"] if s else None)


def _duplicate(con: Any, nid: int) -> int | None:
    """nid를 하위까지 복제해 바로 다음 형제로 → 새 id | None(없는 항목) (커밋은 부른 쪽이)"""
    r = con.execute("SELECT parent_id, position FROM nodes WHERE id=?", (nid,)).fetchone()
    if r is None:
        return None
    rows = con.execute(
        """WITH RECURSIVE sub(id) AS (SELECT ?1 UNION ALL SELECT n.id FROM nodes n JOIN sub ON n.parent_id = sub.id)
           SELECT n.id, n.parent_id, n.position, n.content, n.collapsed FROM nodes n
           JOIN sub ON sub.id = n.id ORDER BY n.position""",
        (nid,),
    ).fetchall()
    kids: dict[Any, list[Any]] = {}
    for x in rows:
        kids.setdefault(x["parent_id"], []).append(x)
    idx = con.execute(
        f"SELECT COUNT(*) FROM nodes WHERE {_where(r['parent_id'])[0]} AND position < ?",
        (*_where(r["parent_id"])[1], r["position"]),
    ).fetchone()[0]
    pos = slot(r["parent_id"], idx + 1)
    new_root, stack = None, [(x, r["parent_id"], pos) for x in rows if x["id"] == nid]
    while stack:
        x, parent, p = stack.pop()
        new = con.execute(
            "INSERT INTO nodes(parent_id, position, content, collapsed) VALUES (?,?,?,?)",
            (parent, p, x["content"], x["collapsed"]),
        ).lastrowid
        if new_root is None:
            new_root = new
        stack.extend((c, new, i) for i, c in reversed(list(enumerate(kids.get(x["id"], [])))))
    return new_root


def _import(con: Any, parent: int | None, position: int | None, items: list[dict[str, Any]]) -> dict[str, Any]:
    """items를 parent의 position번째(None = 맨 끝)부터 → { last, count, tops } (커밋은 부른 쪽이)"""
    top = sum(1 for it in items if it["depth"] == 0)
    pos = slot(parent, position, max(top, 1))
    top_count, last = 0, None
    tops: list[Any] = []
    stack: list[list[Any]] = []  # stack: [노드 id, 다음 자식 위치]
    for it in items:
        depth = min(it["depth"], len(stack))  # 단계를 건너뛸 수 없어요
        del stack[depth:]
        if depth == 0:
            p_id, at = parent, pos + top_count
            top_count += 1
        else:
            p_id, at = stack[-1][0], stack[-1][1]
            stack[-1][1] += 1
        last = con.execute(
            "INSERT INTO nodes(parent_id, position, content, collapsed) VALUES (?,?,?,?)",
            (p_id, at, it["text"], int(bool(it.get("collapsed")))),
        ).lastrowid
        stack.append([last, 0])
        if depth == 0:
            tops.append(last)
    return {"last": last, "count": len(items), "tops": tops}


# ---- 명령 사용 횟수 (통합 창의 명령 목록을 자주 쓴 순으로 보여주려고) ----
def _fold_plan(con: Any, d: dict[str, Any]) -> dict[str, Any]:
    """⌘↓ / ⌘↑ 한 번에 한 단계씩.
    down: 접혀 있으면 펼쳐요. 펼쳐져 있으면 지금 보이는 하위 중 가장 얕은 단계의 접힌 항목들을 모두 펼쳐요 (누를 때마다
    한 단계 더 깊이).
    up:   하위가 하나라도 펼쳐져 있으면 하위를 모두 접어 직계 자녀만 보이게, 이미 그렇다면 자기 자신을 접어요.
    root=1 이면 id는 지금 들어와 있는 항목(제목)이라 자신은 늘 펼쳐진 것으로 봐요.
    → { action: expand | collapse | none, collapsed, ids(바꿀 것), depth? } — 바꾸지는 않아요 (apply가)"""
    nid, down, root = d.get("id"), d.get("dir") == "down", bool(d.get("root"))
    w, a = _where(nid)
    if nid is not None:
        me = con.execute(
            "SELECT collapsed, EXISTS(SELECT 1 FROM nodes c WHERE c.parent_id = nodes.id) AS hk FROM nodes WHERE id=?",
            (nid,),
        ).fetchone()
        if me is None:
            raise LookupError(txt("server.nodes.no_item"))
        if not me["hk"]:
            return {"action": "none", "ids": []}
        if not root and me["collapsed"]:
            if not down:
                return {"action": "none", "ids": []}
            return {"action": "expand", "collapsed": 0, "ids": [nid]}
    hk = "EXISTS(SELECT 1 FROM nodes c WHERE c.parent_id = n.id)"
    if down:
        # 펼쳐진 항목을 따라 내려가며 '보이는' 하위만 훑어요
        rows = con.execute(
            f"""WITH RECURSIVE t(id, d, col) AS (
              SELECT n.id, 1, n.collapsed FROM nodes n WHERE n.{w}
              UNION ALL SELECT n.id, t.d + 1, n.collapsed FROM nodes n JOIN t ON n.parent_id = t.id WHERE t.col = 0)
            SELECT t.id, t.d FROM t JOIN nodes n ON n.id = t.id WHERE t.col = 1 AND {hk} ORDER BY t.d""",
            a,
        ).fetchall()
        if not rows:
            return {"action": "none", "ids": []}
        depth = rows[0]["d"]
        ids = [r["id"] for r in rows if r["d"] == depth][:3000]
        return {"action": "expand", "collapsed": 0, "ids": ids, "depth": depth}
    open_kids = con.execute(f"SELECT 1 FROM nodes n WHERE n.{w} AND n.collapsed = 0 AND {hk} LIMIT 1", a).fetchone()
    if open_kids:
        ids = [
            r[0]
            for r in con.execute(
                f"""WITH RECURSIVE t(id) AS (SELECT n.id FROM nodes n WHERE n.{w}
              UNION ALL SELECT n.id FROM nodes n JOIN t ON n.parent_id = t.id)
            SELECT t.id FROM t JOIN nodes n ON n.id = t.id WHERE n.collapsed = 0 AND {hk}""",
                a,
            )
        ]
        return {"action": "collapse", "collapsed": 1, "ids": ids}
    if nid is None or root:
        return {"action": "none", "ids": []}
    return {"action": "collapse", "collapsed": 1, "ids": [nid]}


def _collapse_plan(con: Any, d: dict[str, Any]) -> dict[str, Any]:
    """id 아래(자기 자신 포함) 자식이 있는 항목을 모두 접거나 펼칠 계획 → { collapsed, ids, truncated }.
    펼치기는 위쪽(얕은) 단계부터 limit개까지만."""
    collapsed = 1 if d.get("collapsed") else 0
    limit = int(d.get("limit") or 2000) if not collapsed else 10**9
    ids = [
        r[0]
        for r in con.execute(
            """WITH RECURSIVE t(id, d) AS (SELECT id, 0 FROM nodes WHERE id=? UNION ALL
             SELECT n.id, t.d + 1 FROM nodes n JOIN t ON n.parent_id = t.id)
           SELECT id FROM t WHERE EXISTS (SELECT 1 FROM nodes c WHERE c.parent_id = t.id)
           ORDER BY d LIMIT ?""",
            (d["id"], limit + 1),
        )
    ]
    truncated = len(ids) > limit
    return {"collapsed": collapsed, "ids": ids[:limit], "truncated": truncated}
