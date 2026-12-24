"""바꾸기 기록 — /api/apply(api.nodes.apply)가 항목을 바꾸기 전 · 뒤 모습을 남겨 두어서 ⌘Z · 다시 실행이 돼요.

바꾸는 쪽은 Change를 열고, 손대기 전에 touch(ids)로 그 항목들의 지금 모습을 적어요 (처음 손댈 때 한 번만).
다 바꾼 뒤 finish()가 같은 항목들의 바뀐 모습을 읽어 둘을 기록하고 표(token)를 돌려줘요.
되돌리기는 '전' 모습을, 다시 실행은 '뒤' 모습을 그대로 써요 — 없던 항목은 지우고, 지워진 항목은 원래 id로 되살려요.
기록은 DB 옆 '<이름>-undo.db'에 남겨요 (서버를 다시 켜도 ⌘Z가 돼요 · 백업 · 맞추기에는 싣지 않아요).
DB를 통째로 바꾸면(가져오기 · 바깥 저장소와 맞추기 — 판 번호 epoch가 바뀌어요) 그 전 기록은 쓰지 않아요.
"""

from __future__ import annotations

import json
import sqlite3
import threading
import time
import uuid
import zlib
from collections.abc import Iterable

from flask import jsonify, request
from flask.typing import ResponseReturnValue

from . import config, live, store
from .store import db
from .text import txt
from .web import app

Row = tuple  # (id, parent_id, position, content, collapsed)
State = dict[int, Row | None]  # id → 그 모습 (None = 없음)

CAP = 1_500_000  # 한 번에 이보다 많은 항목을 바꾸면 기록하지 않아요 (적는 동안 메모리)
KEEP = 200  # 기록 수 — 넘으면 오래된 것부터 버려요
BYTES = 300 * 1024 * 1024  # 기록 전체 크기 (줄인 뒤)
_lock = threading.Lock()


def _log() -> sqlite3.Connection:
    """기록 파일 (DB 옆) — 요청마다 열고 닫아요"""
    path = config.DB_PATH.parent / f"{config.DB_PATH.stem}-undo.db"
    con = sqlite3.connect(path, timeout=10)
    con.execute("PRAGMA journal_mode = WAL")
    con.execute(
        "CREATE TABLE IF NOT EXISTS undo_log(token TEXT PRIMARY KEY, at REAL, epoch TEXT, size INTEGER, before BLOB, after BLOB)"
    )
    return con


def _pack(state: State) -> bytes:
    return zlib.compress(json.dumps([[i, r] for i, r in state.items()], ensure_ascii=False).encode(), 3)


def _unpack(b: bytes) -> State:
    return {i: (tuple(r) if r is not None else None) for i, r in json.loads(zlib.decompress(b))}
CHUNK = 900


def rows_of(con: sqlite3.Connection, ids: Iterable[int]) -> State:
    """ids의 지금 모습 (없는 id는 None)"""
    ids = list(ids)
    out: State = dict.fromkeys(ids)
    cur = con.cursor()
    cur.row_factory = None
    for k in range(0, len(ids), CHUNK):
        part = ids[k : k + CHUNK]
        for r in cur.execute(
            f"SELECT id, parent_id, position, content, collapsed FROM nodes WHERE id IN ({','.join('?' * len(part))})", part
        ):
            out[r[0]] = tuple(r)
    return out


def subtree_ids(con: sqlite3.Connection, ids: list[int]) -> list[int]:
    """ids와 그 하위 전부 (부모가 먼저)"""
    out: list[int] = []
    cur = con.cursor()
    cur.row_factory = None
    level = list(ids)
    while level:
        out.extend(level)
        nxt: list[int] = []
        for k in range(0, len(level), CHUNK):
            part = level[k : k + CHUNK]
            nxt.extend(
                r[0] for r in cur.execute(f"SELECT id FROM nodes WHERE parent_id IN ({','.join('?' * len(part))})", part)
            )
        level = nxt
    return out


def kids_ids(con: sqlite3.Connection, parent: int | None) -> list[int]:
    cur = con.cursor()
    cur.row_factory = None
    q = "SELECT id FROM nodes WHERE parent_id IS NULL" if parent is None else "SELECT id FROM nodes WHERE parent_id = ?"
    return [r[0] for r in cur.execute(q, () if parent is None else (parent,))]


class Change:
    """바꾸기 하나: touch(ids)로 손대기 전 모습을 적고, finish()로 기록 → 표 | None"""

    def __init__(self, con: sqlite3.Connection, record: bool = True) -> None:
        self.con, self.before = con, {}  # type: State
        self.ids: set[int] = set()  # 손댄 항목 모두 (기록하지 않아도 — 다른 곳이 무엇이 바뀌었는지 알게)
        self.big, self.off = False, not record  # off: 기록하지 않아요 (앱이 따로 되돌려요)

    def touch(self, ids: Iterable[int]) -> None:
        ids = list(ids)
        self.ids.update(ids)
        if self.big or self.off:
            return
        new = [i for i in ids if i not in self.before]
        if len(self.before) + len(new) > CAP:
            self.big, self.before = True, {}
            return
        if new:
            self.before.update(rows_of(self.con, new))

    def created(self, ids: Iterable[int]) -> None:
        """방금 새로 만든 항목 — 전에는 없었어요 (되돌리면 지워요)"""
        ids = list(ids)
        self.ids.update(ids)
        if self.big or self.off:
            return
        for i in ids:
            self.before.setdefault(i, None)
        if len(self.before) > CAP:
            self.big, self.before = True, {}

    def finish(self) -> tuple[str | None, State]:
        """→ (표 | None, 바뀐 항목의 뒤 모습)"""
        if self.big or self.off:
            return None, {}
        now = rows_of(self.con, self.before)
        before = {i: r for i, r in self.before.items() if r != now[i]}
        after: State = {}
        for i in before:  # 글이 같으면 같은 글 객체를 써서 메모리를 반으로
            a, b = now[i], before[i]
            after[i] = (*a[:3], b[3], a[4]) if a and b and a[3] == b[3] else a
        if not before:
            return None, after
        return record(before, after), after


def record(before: State, after: State) -> str:
    token = uuid.uuid4().hex[:16]
    b, a = _pack(before), _pack(after)
    with _lock:
        con = _log()
        try:
            con.execute("INSERT INTO undo_log VALUES (?,?,?,?,?,?)", (token, time.time(), str(store._epoch), len(b) + len(a), b, a))
            n, size = con.execute("SELECT COUNT(*), COALESCE(SUM(size), 0) FROM undo_log").fetchone()
            while n > 1 and (n > KEEP or size > BYTES):  # 오래된 것부터
                old, s = con.execute("SELECT token, size FROM undo_log ORDER BY at LIMIT 1").fetchone()
                con.execute("DELETE FROM undo_log WHERE token=?", (old,))
                n, size = n - 1, size - s
            con.commit()
        finally:
            con.close()
    return token


def recall(token: str, redo: bool) -> State | None:
    """표 → 써 넣을 모습 (없거나 DB를 통째로 바꾼 뒤면 None)"""
    with _lock:
        con = _log()
        try:
            r = con.execute(f"SELECT epoch, {'after' if redo else 'before'} FROM undo_log WHERE token=?", (token,)).fetchone()
        finally:
            con.close()
    if not r or r[0] != str(store._epoch):
        return None
    return _unpack(r[1])


def write(con: sqlite3.Connection, state: State) -> int:
    """항목들을 state 모습 그대로 (되살리기는 부모부터) → 바꾼 수"""
    now = rows_of(con, state)
    todo = {i: r for i, r in state.items() if r is not None and now[i] is None}  # 되살릴 것
    n = 0
    while todo:  # 부모가 이미 있거나 이번에 되살린 것부터
        ready = [r for r in todo.values() if r[1] is None or r[1] not in todo]
        if not ready:
            break
        for r in ready:
            del todo[r[0]]
            if r[1] is not None and now.get(r[1]) is None and r[1] not in state and not con.execute(
                "SELECT 1 FROM nodes WHERE id=?", (r[1],)
            ).fetchone():
                continue  # 부모가 없어졌어요
            con.execute("INSERT INTO nodes(id, parent_id, position, content, collapsed) VALUES (?,?,?,?,?)", r)
            n += 1
    upd = [(r, now[i]) for i, r in state.items() if r is not None and now[i] is not None and now[i] != r]
    fold = [(r[4], r[0]) for r, o in upd if r[:4] == o[:4]]  # 접힘만 다르면 그것만 (수십만 개 접기 되돌리기가 빨라요)
    con.executemany("UPDATE nodes SET collapsed=? WHERE id=?", fold)
    con.executemany(
        "UPDATE nodes SET parent_id=?, position=?, content=?, collapsed=?, updated_at=CURRENT_TIMESTAMP WHERE id=?",
        [(r[1], r[2], r[3], r[4], r[0]) for r, o in upd if r[:4] != o[:4]],
    )
    gone = [(i,) for i, r in state.items() if r is None and now[i] is not None]
    con.executemany("DELETE FROM nodes WHERE id=?", gone)
    return n + len(upd) + len(gone)


@app.post("/api/apply/undo")
def apply_undo() -> ResponseReturnValue:
    """{ token, redo? } → 그 바꾸기를 되돌려요 (redo면 다시 해요)"""
    d = request.get_json() or {}
    state = recall(str(d.get("token") or ""), bool(d.get("redo")))
    if state is None:
        return jsonify(error=txt("server.journal.no_record")), 410
    con = db()
    try:
        n = write(con, state)
    except sqlite3.Error as e:
        con.rollback()
        return jsonify(error=txt("server.journal.undo_failed", e=e)), 409
    con.commit()
    live._bump(request.headers.get("X-Client-Id"), ids=state)
    return jsonify(ok=True, count=n)

