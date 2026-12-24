"""바꾸기 하나로 — 플러그인이 항목을 바꾸는 길은 모두 여기(api.nodes.apply)로 와요.

ops를 차례대로 하고, 바꾸기 전 모습을 journal에 남겨서 ⌘Z 한 번에 통째로 되돌려요 (다시 실행도).
  { id, content?, collapsed? }                         글 · 접힘 고치기
  { id, delete: true }                                 하위까지 지우기
  { ids | id, move: { parent_id, before_id? | after_id? } }  옮기기 (자리를 비워 끼워 넣어요 · 없으면 맨 끝)
  { id, parent_id, position }                          그 자리 숫자로 바로 (형제 자리를 모두 계산해서 보낼 때)
  { create: { parent_id, position?(몇 번째 · 없으면 맨 끝), content?, collapsed? } }   새 항목 → made에 새 id
  { duplicate: id }                                    하위까지 복제해 바로 다음 형제로 → made에 새 id
  { import: { parent_id, position?, items: [{ depth, text, collapsed? }] } }   여러 항목 넣기 → made에 { tops, last, count }
  { fold: { id, dir: down | up, root? } }              ⌘↓ · ⌘↑ 한 단계 → made에 { action, collapsed, ids, depth? }
  { collapse: { id, collapsed, limit? } }              하위를 모두 접기 · 펼치기 → made에 { count, truncated }
  { reserve: n }                                       새 id n개 미리 받기 (바꾸지 않아요) → made에 { first, count }
  { where: { by, value, root? }, do: fold · unfold · indent · outdent · delete · show | replace, replace?: { find, to, regex?, icase? } }
                                                       서버에서 고르고 고른 항목마다 (백만 개도 브라우저로 불러오지 않아요)
→ { ok, count(바꾼 수), made(만든 것 — 만드는 op마다 차례로), changed(실제로 바뀌었나), undo(되돌리기 표 | null — 안 바뀌었거나 너무 크면 없어요), picked?, total?(where가 있으면) } · 틀리면 { error } (하나도 안 바꿔요)
dry: true면 바꾸지 않고 count · picked만. 접기 · 펼치기만 하면(where fold · unfold, fold, collapse, { id, collapsed }) 기록하지 않아요 (undo: null). record: false면 되돌리기 기록을 남기지 않아요 (글 입력 저장처럼 앱이 따로 되돌릴 때). where가 여럿이면 모두 이 요청 전 모습에서 골라요.
"""

from __future__ import annotations

import sqlite3
from typing import Any

from flask import jsonify, request
from flask.typing import ResponseReturnValue

from . import live
from .journal import Change, kids_ids, subtree_ids
from .nodes import _collapse_plan, _create, _duplicate, _fold_plan, _import, _reserve
from .pick import picked_ids, plan_of, root_of, trees
from .store import _move, db
from .text import txt
from .web import app


class Bad(Exception):
    pass


def _check_place(con: sqlite3.Connection, items: list[tuple[Any, int, int]]) -> None:
    """자기 하위로 들어가는 자리 바꾸기면 Bad"""
    for parent, _pos, nid in items:
        p, guard = parent, 0
        while p is not None and guard < 10000:
            if p == nid:
                raise Bad(txt("server.apply.into_self"))
            r = con.execute("SELECT parent_id FROM nodes WHERE id=?", (p,)).fetchone()
            p, guard = (r[0] if r else None), guard + 1


def _steps(ops: list[dict[str, Any]], root: int | None, info: dict[str, Any]) -> list[tuple[str, Any]]:
    """ops → 차례대로 할 일 묶음 [(set | place | move | delete, …)] (이어진 같은 꼴은 한 묶음)"""
    steps: list[tuple[str, Any]] = []

    def add(kind: str, item: Any) -> None:
        if kind != "move" and steps and steps[-1][0] == kind:
            steps[-1][1].append(item)
        else:
            steps.append((kind, item if kind == "move" else [item]))

    for op in ops:
        if not isinstance(op, dict):
            raise Bad(txt("server.apply.bad_op"))
        if "where" in op:
            w = op["where"] or {}
            with trees.use(root_of(w["root"]) if "root" in w else root) as t:
                try:
                    ids, _ = picked_ids(t, w.get("by") or "re", w.get("value", ""), w.get("only"))
                    plan = plan_of(t, op.get("do") or "", ids, op.get("replace"))
                except ValueError as e:
                    raise Bad(str(e)) from e
                info["total"] = len(t.order)
            info["picked"] = info.get("picked", 0) + len(ids)
            info["count"] += plan["count"]
            for i, c in plan["collapse"]:
                add("set", (i, {"collapsed": c}))
            for i, text in plan.get("set", []):
                add("set", (i, {"content": text}))
            if plan["move"]:
                steps.append(("place", list(plan["move"])))
                steps[-1][1].append(None)  # 고르기 계획은 하위로 들어가는 일이 없어요 — 검사 건너뛰기 표시
            if plan["delete"]:
                steps.append(("delete", list(plan["delete"])))
            continue
        info["count"] += 1
        if any(k in op for k in MAKE):
            steps.append(("make", op))
        elif op.get("delete"):
            add("delete", int(op["id"]))
        elif "move" in op:
            m = op["move"] or {}
            ids = [int(i) for i in (op.get("ids") or [op["id"]])]
            add("move", {**m, "ids": ids})
        else:
            fields = {k: op[k] for k in ("content", "collapsed") if k in op}
            if fields:
                add("set", (int(op["id"]), fields))
            if "parent_id" in op:
                add("place", (op["parent_id"], int(op.get("position") or 0), int(op["id"])))
    return steps


MAKE = ("create", "duplicate", "import", "fold", "collapse", "reserve")
FOLDS = ("fold", "unfold")


def fold_only(ops: list[dict[str, Any]]) -> bool:
    """접기 · 펼치기만 하는 ops — 되돌리기 기록을 남기지 않아요 (앱의 접기처럼 · 기록을 쓰는 시간도 아껴요)"""
    def one(op: Any) -> bool:
        if not isinstance(op, dict):
            return False
        if "where" in op:
            return op.get("do") in FOLDS
        if "fold" in op or "collapse" in op:
            return True
        return "collapsed" in op and set(op) <= {"id", "collapsed"}
    return bool(ops) and all(one(op) for op in ops)


def _run(con: sqlite3.Connection, ch: Change, steps: list[tuple[str, Any]], made: list[Any]) -> None:
    for kind, items in steps:
        if kind == "set":
            ch.touch(i for i, _ in items)
            for col in ("content", "collapsed"):
                rows = [(int(f[col]) if col == "collapsed" else f[col], i) for i, f in items if col in f]
                con.executemany(f"UPDATE nodes SET {col}=?, updated_at=CURRENT_TIMESTAMP WHERE id=?", rows)
        elif kind == "place":
            planned = items and items[-1] is None
            items = [x for x in items if x is not None]
            if not planned:
                _check_place(con, items)
            ch.touch(i for _p, _k, i in items)
            con.executemany("UPDATE nodes SET parent_id=?, position=? WHERE id=?", items)
        elif kind == "move":
            ch.touch(items["ids"])
            ch.touch(kids_ids(con, items.get("parent_id")))  # 끼워 넣을 자리 뒤 형제들의 자리가 밀려요
            err = _move(con, items)
            if err:
                raise Bad(err)
        elif kind == "delete":
            ch.touch(subtree_ids(con, items))
            con.executemany("DELETE FROM nodes WHERE id=?", [(i,) for i in items])
        elif kind == "make":
            made.append(_make(con, ch, items))


def _make(con: sqlite3.Connection, ch: Change, op: dict[str, Any]) -> Any:
    """MAKE 하나 → 새 id | { … } (새로 생긴 항목은 '전에 없음'으로 적어요)"""
    if "reserve" in op:
        return _reserve(con, int(op["reserve"] or 50))
    if "fold" in op or "collapse" in op:
        try:
            plan = _fold_plan(con, op["fold"]) if "fold" in op else _collapse_plan(con, op["collapse"])
        except LookupError as e:
            raise Bad(str(e)) from e
        ids = plan["ids"]
        ch.touch(ids)
        con.executemany("UPDATE nodes SET collapsed=? WHERE id=? AND collapsed<>?", [(plan["collapsed"], i, plan["collapsed"]) for i in ids])
        if "fold" in op:
            return plan
        return {"count": len(ids), "truncated": plan["truncated"]}
    if "duplicate" in op:
        r = con.execute("SELECT parent_id FROM nodes WHERE id=?", (int(op["duplicate"]),)).fetchone()
        if r is None:
            raise Bad(txt("server.apply.no_item"))
        ch.touch(kids_ids(con, r[0]))  # 뒤 형제들의 자리가 밀려요
        new = _duplicate(con, int(op["duplicate"]))
        ch.created(subtree_ids(con, [new]))
        return new
    d = op.get("create") or op.get("import") or {}
    parent = d.get("parent_id")
    if parent is not None and not con.execute("SELECT 1 FROM nodes WHERE id=?", (parent,)).fetchone():
        raise Bad(txt("server.apply.no_parent"))
    ch.touch(kids_ids(con, parent))
    if "create" in op:
        new = _create(con, parent, d.get("position"), d.get("content") or "", d.get("collapsed") or 0, nid=d.get("id"))
        ch.created([new])
        return new
    out = _import(con, parent, d.get("position"), d.get("items") or [])
    ch.created(subtree_ids(con, out["tops"]))
    return out


@app.post("/api/apply")
def apply_ops() -> ResponseReturnValue:
    d = request.get_json() or {}
    ops = d.get("ops") or []
    info: dict[str, Any] = {"count": 0}
    try:
        steps = _steps(ops, root_of(d.get("root")), info)
    except (Bad, KeyError, TypeError) as e:
        return jsonify(error=str(e) if isinstance(e, Bad) else txt("server.apply.bad_ops", e=e)), 400
    if d.get("dry") or not steps:
        return jsonify(ok=True, undo=None, changed=False, **info)
    con = db()
    ch, made = Change(con, record=d.get("record", True) is not False and not fold_only(ops)), []  # type: Change, list[Any]
    try:
        _run(con, ch, steps, made)
    except (Bad, sqlite3.IntegrityError, KeyError, TypeError, ValueError) as e:
        con.rollback()
        return jsonify(error=str(e) if isinstance(e, (Bad, sqlite3.IntegrityError)) else txt("server.apply.bad_ops", e=e)), 400
    token, after = ch.finish()
    con.commit()
    if after or ch.big or ch.off:
        live._bump(request.headers.get("X-Client-Id"), ids=ch.ids)  # 다른 창도 다시 그리게
    return jsonify(ok=True, undo=token, changed=bool(after) or ch.big or ch.off, made=made, **info)
