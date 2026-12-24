"""3-way 합치기 — 바깥 저장소 맞추기(api.backup.merge)가 써요

세 DB의 항목 번호가 같아요(모든 기기가 저장소 판의 번호를 그대로 써요). 공통 기준(base)과 비교해서:
- 기준에 있던 항목(같은 번호) → 같은 항목. 상대 쪽에서만 바뀐 것을 반영해요.
- 기준에 없던 번호 → 상대가 새로 만든 항목. 이 DB에서 새 번호를 받아 추가해요.
- 기준에 있었는데 상대 쪽에 없음 → 상대가 지운 항목. 여기서 고치지 않았을 때만 지워요.
- 양쪽이 같은 항목의 글을 다르게 고침 → 여기 글은 그대로 두고, 바로 아래에 상대 버전을 '⚠ 충돌' 항목으로 넣어요.

상대 쪽에서 바뀐 항목(touched)과 그 형제 · 조상만 읽어요 — 보관함이 커도 바뀐 만큼만 걸려요.
"""

from __future__ import annotations

import sqlite3
from collections.abc import Iterable
from datetime import datetime
from typing import Any, NamedTuple, cast

from .text import txt

CONFLICT_PREFIX = txt("server.sync_merge.conflict_incoming")


class Node(NamedTuple):
    parent: int | None
    position: int
    content: str
    collapsed: int


class Side:
    """합치는 동안 바뀌지 않는 판(기준 · 상대) — 필요한 항목만 읽고 기억해요"""

    def __init__(self, con: sqlite3.Connection) -> None:
        self.con = con
        self.col = "collapsed" if "collapsed" in {r[1] for r in con.execute("PRAGMA table_info(nodes)")} else "0"
        self._nodes: dict[int, Node | None] = {}
        self._kids: dict[int | None, list[int]] = {}
        self._index: dict[int | None, dict[int, int]] = {}
        self._paths: dict[int, tuple[Any, ...] | None] = {}

    def get(self, nid: int) -> Node | None:
        if nid not in self._nodes:
            q = f"SELECT parent_id, position, content, {self.col} FROM nodes WHERE id=?"
            r = self.con.execute(q, (nid,)).fetchone()
            self._nodes[nid] = Node(r[0], r[1], r[2] or "", int(bool(r[3]))) if r else None
        return self._nodes[nid]

    def __contains__(self, nid: int | None) -> bool:
        return nid is not None and self.get(nid) is not None

    def __getitem__(self, nid: int) -> Node:
        n = self.get(nid)
        if n is None:
            raise KeyError(nid)
        return n

    def kids(self, parent: int | None) -> list[int]:
        """parent의 자식들 (화면 순서)"""
        if parent not in self._kids:
            w, a = _under(parent)
            self._kids[parent] = [r[0] for r in self.con.execute(f"SELECT id FROM nodes WHERE {w} ORDER BY position, id", a)]
        return self._kids[parent]

    def index(self, nid: int) -> int:
        """형제 안에서 몇 번째인지"""
        parent = self[nid].parent
        if parent not in self._index:
            self._index[parent] = {k: i for i, k in enumerate(self.kids(parent))}
        return self._index[parent][nid]

    def flat(self, nid: int) -> tuple[int, int]:
        """부모와 상관없이 (자리, 번호) 순서"""
        return self[nid].position, nid

    def outline(self, nid: int) -> tuple[Any, ...]:
        """트리 순서(부모 → 자식, 형제는 화면 순서)로 줄 세우는 값 — 맨 위에서 닿지 않는 항목(고아)은 맨 뒤에 flat 순서로"""
        chain: list[int] = []
        at: int | None = nid
        while at is not None and at not in self._paths and at in self:
            self._paths[at] = None  # 돌고 도는 부모면 여기서 멈춰요
            chain.append(at)
            at = self[at].parent
        path: tuple[Any, ...] | None = () if at is None else self._paths.get(at)
        for k in reversed(chain):
            path = None if path is None else (*path, self.flat(k))
            self._paths[k] = path
        mine = self._paths[nid]
        return (1, self.flat(nid)) if mine is None else (0, *mine)


def _under(parent: int | None) -> tuple[str, tuple[int, ...]]:
    return ("parent_id IS NULL", ()) if parent is None else ("parent_id = ?", (parent,))


def _reordered(B: Side, F: Side, touched: Iterable[int]) -> set[int]:
    """양쪽에 다 있는 항목 중 상대 쪽에서 부모가 바뀌었거나, 형제 중 '양쪽에 다 있는' 바로 앞 항목이 달라진 것"""
    out: set[int] = set()
    parents: set[int | None] = set()  # 형제 순서가 바뀌었을 수 있는 곳
    for i in touched:
        b, f = B.get(i), F.get(i)
        if b and f and b.parent != f.parent:
            out.add(i)
        if b and f and (b.parent, b.position) == (f.parent, f.position):
            continue
        parents |= {n.parent for n in (b, f) if n}

    def before(side: Side, parent: int | None) -> dict[int, int | None]:
        prev: dict[int, int | None] = {}
        last = None
        for k in side.kids(parent):
            if k in B and k in F:
                prev[k] = last
                last = k
        return prev

    for p in parents:
        was, now = before(B, p), before(F, p)
        out |= {k for k in was.keys() & now.keys() if was[k] != now[k]}
    return out


def merge(
    live: sqlite3.Connection,
    src: sqlite3.Connection,
    base: sqlite3.Connection,
    touched: Iterable[int],
    label: str = "",
    conflict_prefix: str = CONFLICT_PREFIX,
) -> dict[str, int]:
    """live(이 DB 연결)에 src 쪽 변경을 3-way로 합쳐요. base: 두 쪽의 공통 기준 — 세 DB의 항목 번호가 같아요.
    touched: src에서 base 뒤로 바뀐 항목 번호들 (넉넉해도 돼요 · 빠지면 그 변경은 합쳐지지 않아요). src · base는 합치는 동안 그대로여야 해요.
    {added, updated, moved, deleted, conflicts, orphans, kept}를 돌려줘요"""
    B, F = Side(base), Side(src)
    con = live

    def at(nid: int | None) -> tuple[int | None, str, int] | None:
        """이 DB의 지금 항목 (부모, 글, 접힘) — 합치면서 바뀌니 늘 새로 읽어요"""
        r = None if nid is None else con.execute("SELECT parent_id, content, collapsed FROM nodes WHERE id=?", (nid,)).fetchone()
        return (r[0], r[1] or "", int(bool(r[2]))) if r else None

    def here(nid: int) -> tuple[int | None, str, int]:
        return cast("tuple[int | None, str, int]", at(nid))

    touched = [i for i in set(touched) if i in B or i in F]
    in_base = sorted((i for i in touched if i in B), key=B.flat)
    stats = {"added": 0, "updated": 0, "moved": 0, "deleted": 0, "conflicts": 0, "orphans": 0, "kept": 0}
    newmap: dict[int, int] = {}  # 상대 번호(공통 백업에 없던 것 + 되살린 것) → 이 DB 번호
    holder: list[int | None] = [None]
    holder_last: list[int | None] = [None]
    added_ids: set[int] = set()

    def m(bid: int) -> int | None:  # 공통 백업 번호 → 이 DB 번호 (지워졌으면 None)
        return bid if at(bid) else None

    def resolve(fid: int | None) -> int | None:  # 상대 번호 → 이 DB 번호
        if fid in newmap:
            return newmap[fid]
        return m(fid) if fid is not None and fid in B else None

    def inside(parent: int | None, nid: int) -> bool:  # parent가 nid 자신이거나 그 하위인가
        p, g = parent, 0
        while p is not None and g < 100000:
            if p == nid:
                return True
            n = at(p)
            p, g = (n[0] if n else None), g + 1
        return False

    def place(
        parent: int | None, after: int | None
    ) -> int:  # parent 아래 after 뒤(없으면 맨 앞)를 비우고 그 자리 번호를 돌려줘요
        w, a = ("parent_id IS NULL", ()) if parent is None else ("parent_id = ?", (parent,))
        if after is None:
            con.execute(f"UPDATE nodes SET position = position + 1 WHERE {w}", a)
            return 0
        pos = con.execute("SELECT position FROM nodes WHERE id=?", (after,)).fetchone()[0]
        con.execute(f"UPDATE nodes SET position = position + 1 WHERE {w} AND position > ?", (*a, pos))
        return pos + 1

    def anchor(
        fid: int, lp: int | None
    ) -> int | None:  # 상대 쪽에서 fid 바로 앞 형제 중, 이 DB에서 같은 부모(lp) 아래 있는 가장 가까운 것
        sibs = F.kids(F[fid].parent)
        for k in range(F.index(fid) - 1, -1, -1):
            r = resolve(sibs[k])
            n = at(r)
            if n and n[0] == lp:
                return r
        return None

    def skip_local_new(lp: int | None, after: int | None) -> int | None:
        """after 바로 뒤에 이어지는 '이 기기에서만 새로 만든' 항목들은 건너뛰어요 (양쪽 모두 끝에 추가했으면 여기 것이
        먼저)."""
        w, a = ("parent_id IS NULL", ()) if lp is None else ("parent_id = ?", (lp,))
        if after is None:
            rows = con.execute(f"SELECT id FROM nodes WHERE {w} ORDER BY position, id", a)
        else:
            pos = con.execute("SELECT position FROM nodes WHERE id=?", (after,)).fetchone()[0]
            rows = con.execute(
                f"SELECT id FROM nodes WHERE {w} AND (position > ? OR (position = ? AND id > ?)) ORDER BY position, id",
                (*a, pos, pos, after),
            )
        for (i,) in rows:
            if i in B or i in added_ids:
                break
            after = i
        return after

    def get_holder() -> int | None:
        if holder[0] is None:
            mx = con.execute("SELECT MAX(position) FROM nodes WHERE parent_id IS NULL").fetchone()[0]
            text = txt("server.sync_merge.orphan_moved", v1=format(datetime.now(), '%Y-%m-%d %H:%M'), label=label)
            new_id = cast(
                int,
                con.execute(
                    "INSERT INTO nodes(parent_id, position, content) VALUES (NULL,?,?)",
                    (0 if mx is None else mx + 1, text.strip()),
                ).lastrowid,
            )
            holder[0] = new_id
        return holder[0]

    conflicts = []

    # 1) 글 · 접힘: 공통 백업에 있던 항목
    for bid in in_base:
        b, f, mine = B[bid], F.get(bid), at(bid)
        if f is None or mine is None:
            continue
        if f.content != b.content:
            if mine[1] == b.content:
                con.execute("UPDATE nodes SET content=?, updated_at=CURRENT_TIMESTAMP WHERE id=?", (f.content, bid))
                stats["updated"] += 1
            elif mine[1] != f.content:
                conflicts.append((bid, f.content))
        if f.collapsed != b.collapsed and mine[2] == b.collapsed:
            con.execute("UPDATE nodes SET collapsed=? WHERE id=?", (f.collapsed, bid))

    # 2) 이동: 상대 쪽에서 부모나 순서가 바뀌었고, 여기서는 부모를 안 바꾼 항목
    for fid in sorted(_reordered(B, F, touched), key=F.outline):
        mine = at(fid)
        if mine is None:
            continue
        bp, fp = B[fid].parent, F[fid].parent
        if bp is not None and m(bp) is None:
            continue
        if mine[0] != bp:  # 여기서도 다른 곳으로 옮겼으면 여기 쪽을 따라요
            continue
        lp = None
        if fp is not None:
            lp = resolve(fp)
            if lp is None or inside(lp, fid):
                continue
        after = anchor(fid, lp)
        if after == fid:
            continue
        con.execute("UPDATE nodes SET parent_id=NULL, position=-1 WHERE id=?", (fid,))  # 잠깐 빼고 자리 계산
        pos = place(lp, after)
        con.execute("UPDATE nodes SET parent_id=?, position=? WHERE id=?", (lp, pos, fid))
        stats["moved"] += 1

    # 3) 추가: 상대가 새로 만든 항목 + 여기서 지웠지만 상대가 고친 항목(되살림)
    for fid in sorted((i for i in touched if i in F), key=F.outline):
        fp, _, fc, fcol = F[fid]
        if fid in B:
            if m(fid) is not None:
                continue
            if fc == B[fid].content:  # 여기서 지웠고 상대도 안 고침 → 지운 채로
                continue
        if fp is None:
            lp, after = None, None
        else:
            lp = resolve(fp)
            if lp is None:  # 부모가 여기서 지워졌어요 → 맨 아래 '합치기' 항목 안으로
                lp = get_holder()
                stats["orphans"] += 1
                after = holder_last[0]
        if lp is None or lp != holder[0]:
            after = skip_local_new(lp, anchor(fid, lp))
        pos = place(lp, after)
        nid = cast(
            int,
            con.execute(
                "INSERT INTO nodes(parent_id, position, content, collapsed) VALUES (?,?,?,?)", (lp, pos, fc, fcol)
            ).lastrowid,
        )
        newmap[fid] = nid
        added_ids.add(nid)
        if lp is not None and lp == holder[0]:
            holder_last[0] = nid
        stats["added"] += 1

    # 4) 삭제: 상대가 지웠고 여기서는 글을 안 고친 항목. 남길 하위 항목이 있으면 지우지 않아요.
    cands = []
    for bid in in_base:
        mine = at(bid)
        if bid in F or mine is None:
            continue
        if mine[1] != B[bid].content:
            stats["kept"] += 1
            continue
        cands.append(bid)

    def depth(nid: int) -> int:
        d, p = 0, here(nid)[0]
        while p is not None and d < 100000:
            n = at(p)
            d, p = d + 1, (n[0] if n else None)
        return d

    for i in sorted(cands, key=lambda i: -depth(i)):  # 깊은 것부터
        if con.execute("SELECT 1 FROM nodes WHERE parent_id=? LIMIT 1", (i,)).fetchone():
            stats["kept"] += 1
            continue
        con.execute("DELETE FROM nodes WHERE id=?", (i,))
        stats["deleted"] += 1

    # 5) 충돌: 여기 글은 그대로, 바로 아래 형제로 상대 버전
    for lid, fc in conflicts:
        mine = at(lid)
        if mine is None:
            continue
        lp = mine[0]
        pos = place(lp, lid)
        con.execute("INSERT INTO nodes(parent_id, position, content) VALUES (?,?,?)", (lp, pos, conflict_prefix + fc))
        stats["conflicts"] += 1

    return stats
