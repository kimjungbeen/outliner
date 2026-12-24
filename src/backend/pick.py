"""고르기 · 고른 항목마다 하기를 서버에서 — pick · each 플러그인이 api.nodes.pick · api.nodes.each로 불러요.

항목이 수십만 ~ 백만 개를 넘으면 브라우저로 화면 아래를 다 불러와 계산할 수 없어요(한 번에 20만 개까지, 백만 개면 수백 MB).
그래서 고르기(정규식 · 순서 · 단계 · 식)와 접기 · 펼치기 · 들여쓰기 · 내어쓰기 · 지우기를 여기서 하고, 브라우저에는
고른 수 · 바뀐 수 · 미리 보기 몇 줄만 보내요. 고르는 규칙은 plugins/_pick.js와 같아요 (줄임 · 식 · 빈 글자만 맞으면 안 맞음).

식은 자바스크립트 꼴(n % 2 == 0 · d >= 2 && kids > 0 · text.startsWith('#'))을 낱말 단위로 파이썬 식으로 옮겨서 돌려요.
쓸 수 있는 이름 · 메서드만 받아요 (그 밖은 오류).
"""

from __future__ import annotations

import math
import re
import sqlite3
import threading
from collections.abc import Iterable, Iterator
from contextlib import contextmanager
from functools import cached_property
from itertools import groupby
from operator import itemgetter
from typing import Any, Callable

from flask import jsonify
from flask.typing import ResponseReturnValue

from . import live, store
from .journal import rows_of
from .store import Args, db
from .text import txt

PREVIEW = 150

# ---- 고르기 글 → 식 (plugins/_pick.js의 shortOf · orderOf와 같아요) ----
SHORT = {
    "first": "V == 1", txt("server.pick.alias_first"): "V == 1", "last": "V == L", txt("server.pick.alias_last"): "V == L",
    "even": "V % 2 == 0", txt("server.pick.alias_even"): "V % 2 == 0", "odd": "V % 2 == 1", txt("server.pick.alias_odd"): "V % 2 == 1",
    "leaf": "kids == 0", txt("server.pick.alias_leaf"): "kids == 0",
}


def _short(p: str, v: str) -> str | None:
    s = p.strip().lower()

    def put(x: str) -> str:
        return x.replace("V", v).replace("L", "last")

    if s in SHORT:
        return put(SHORT[s])
    if m := re.fullmatch(r"(-?\d+)", s):
        k = int(m[1])
        return put(f"V == {k}" if k >= 0 else f"V == L + 1 - {-k}")
    if m := re.fullmatch(r"(\d+)\s*\+", s):
        return put(f"V >= {int(m[1])}")
    if m := re.fullmatch(r"(\d+)\s*[-~]\s*(\d+)", s):
        return put(f"V >= {int(m[1])} && V <= {int(m[2])}")
    if m := re.fullmatch(r"(-?\d+)\s*~\s*(-?\d+)", s):

        def at(k: int) -> str:
            return f"{k}" if k >= 0 else f"(L + 1 - {-k})"

        return put(f"V >= {at(int(m[1]))} && V <= {at(int(m[2]))}")
    if m := re.fullmatch(r"(-?\d*)n\s*(?:([+-])\s*(\d+))?", s):
        a = 1 if m[1] == "" else -1 if m[1] == "-" else int(m[1])
        b = ((-1 if m[2] == "-" else 1) * int(m[3])) if m[2] else 0
        return put(f"V == {b}" if a == 0 else f"((V - {b}) / {a}) >= 0 && (V - {b}) % {a} == 0")
    return None


# 식 낱말: 숫자 · 글자('…' "…") · 이름 · 연산자. 이 밖의 글자가 있으면 오류
_TOKEN = re.compile(
    r"\s*(?:(?P<num>\d+(?:\.\d+)?)|(?P<str>'(?:[^'\\]|\\.)*'|\"(?:[^\"\\]|\\.)*\")|(?P<name>[A-Za-z_$][\w$]*)"
    r"|(?P<op>===|!==|==|!=|<=|>=|&&|\|\||[-+*/%<>!().,]))"
)
NAMES = {"n", "d", "h", "last", "kids", "text", "depth"}
WORDS = {"true": "True", "false": "False", "null": "None"}
METHODS = {  # text.이름( → 파이썬
    "startsWith": ".startswith(", "endsWith": ".endswith(", "includes": ".__contains__(",
    "toLowerCase": ".lower(", "toUpperCase": ".upper(", "trim": ".strip(",
}
MATH = {"floor": "_m.floor", "ceil": "_m.ceil", "abs": "abs", "min": "min", "max": "max", "round": "_round"}


def _js_round(x: float) -> int:
    return math.floor(x + 0.5)


def _py(expr: str) -> str:
    """자바스크립트 꼴 식 → 파이썬 식 글 (못 읽으면 ValueError)"""
    out: list[str] = []
    pos, toks = 0, []
    s = expr.strip()
    while pos < len(s):
        m = _TOKEN.match(s, pos)
        if not m or m.end() == pos:
            raise ValueError(txt("server.pick.bad_char", v1=repr(s[pos:pos + 10])))
        toks.append((m.lastgroup, m[m.lastgroup]))
        pos = m.end()
    i = 0
    while i < len(toks):
        kind, t = toks[i]
        nxt = toks[i + 1][1] if i + 1 < len(toks) else ""
        if kind == "num" or kind == "str":
            out.append(t)
        elif kind == "name":
            if t in NAMES:
                out.append(t)
            elif t in WORDS:
                out.append(WORDS[t])
            elif t == "Math" and nxt == "." and i + 2 < len(toks) and toks[i + 2][1] in MATH:
                out.append(MATH[toks[i + 2][1]])
                i += 2
            else:
                raise ValueError(txt("server.pick.unknown_name", t=t, v2=', '.join(sorted(NAMES))))
        elif t == ".":
            name = toks[i + 1][1] if i + 1 < len(toks) else ""
            if name == "length":
                out.append(".__len__()")
                i += 1
            elif name in METHODS and i + 2 < len(toks) and toks[i + 2][1] == "(":
                out.append(METHODS[name])
                i += 2
            else:
                raise ValueError(txt("server.pick.unknown_method", name=name))
        elif t in ("&&", "||"):
            out.append(" and " if t == "&&" else " or ")
        elif t == "!":
            out.append(" not ")
        elif t == "===":
            out.append("==")
        elif t == "!==":
            out.append("!=")
        else:
            out.append(t)
        i += 1
    return "".join(out)


Ctx = Callable[[int, int, int, int, int, str, int], Any]


def _target(by: str, src: str) -> tuple[str, Any]:
    """('re', 컴파일된 정규식) | ('fn', (n, d, h, last, kids, text, depth) → bool) — 틀리면 ValueError"""
    s = str(src or "").strip()
    if not s:
        raise ValueError(txt("server.pick.empty_value"))
    if by in ("re", "find"):
        flags, body = 0, s
        if m := re.fullmatch(r"/(.+)/([a-z]*)", s, re.S):
            body = m[1]
            flags = (re.I if "i" in m[2] else 0) | (re.M if "m" in m[2] else 0) | (re.S if "s" in m[2] else 0)
        elif len(s) > 1 and s.startswith("/"):
            body = s[1:]
        body = re.sub(r"\(\?<([A-Za-z_]\w*)>", r"(?P<\1>", body)  # 자바스크립트 이름 붙은 묶음 → 파이썬
        try:
            return "re", re.compile(body, flags)
        except re.error as e:
            raise ValueError(txt("server.pick.regex_error", e=e)) from None
    v = "d" if by == "depth" else "n"
    shorts = [_short(x, v) for x in s.split(",")]
    expr = " || ".join(f"({x})" for x in shorts) if all(shorts) else re.sub(r"(?<![=!<>])=(?!=)", "==", s)
    code = _py(expr)
    try:
        fn = eval(  # noqa: S307 — 위에서 낱말을 하나하나 걸러 만든 식이에요 (이름 · 메서드는 정해 둔 것만)
            f"lambda n, d, h, last, kids, text, depth: bool({code})", {"__builtins__": {}, "bool": bool, "_m": math, "_round": _js_round, "abs": abs, "min": min, "max": max}
        )
        fn(1, 1, 0, 1, 0, "", 0)
    except ZeroDivisionError:
        pass
    except Exception as e:  # noqa: BLE001 — 식이 틀렸어요
        raise ValueError(txt("server.pick.expr_error", e=e)) from None
    return "fn", fn


# ---- 화면 아래 트리 (한 번 읽어 두고, 그 뒤로는 바뀐 항목만 고쳐 써요: 백만 개를 다시 읽으면 몇 초가 걸려요) ----
Links = Iterable[tuple[int | None, int]]  # (부모, 항목) — 부모끼리 모여서 자리 차례로
Texts = Iterable[tuple[int, str, int]]  # (항목, 글, 접힘) — 차례 상관없이


class Tree:
    """화면(root) 아래 항목들: order · depth(문서 차례와 단계) · text · parent · kids · collapsed · height(아래로 몇 단계)"""

    def __init__(self, root: int | None, links: Links, texts: Texts) -> None:
        self.root = root
        self.parent: dict[int, int | None] = {}
        self.kids: dict[int | None, list[int]] = {}
        self.text: dict[int, str] = {}
        self.collapsed: set[int] = set()
        self._add(links, texts)
        self._walk()

    def _add(self, links: Links, texts: Texts) -> None:
        for p, group in groupby(links, key=itemgetter(0)):
            kids = self.kids[p] = [i for _p, i in group]
            for i in kids:
                self.parent[i] = p
                self.text[i] = ""  # 번호 하나를 parent · kids · text가 같이 써요 (백만 개면 수십 MB를 아껴요)
        for i, content, folded in texts:
            if i not in self.text:
                continue
            self.text[i] = content
            (self.collapsed.add if folded else self.collapsed.discard)(i)

    def _walk(self) -> None:
        """kids → 문서 차례 (깊이 우선)"""
        order: list[int] = []
        depth: list[int] = []
        stack = [iter(self.kids.get(self.root, ()))]
        while stack:
            d = len(stack) - 1
            for nid in stack[-1]:
                order.append(nid)
                depth.append(d)
                if nid in self.kids:  # 하위를 먼저 (남은 형제는 돌아와서)
                    stack.append(iter(self.kids[nid]))
                    break
            else:
                stack.pop()
        self.order, self.depth = order, depth
        self.__dict__.pop("height", None)

    @cached_property
    def height(self) -> dict[int, int]:
        """하위가 있는 항목 → 아래로 몇 단계 (식에 h를 쓸 때만 세요)"""
        out: dict[int, int] = {}
        for nid in reversed(self.order):
            p = self.parent[nid]
            if p != self.root and p is not None:
                out[p] = max(out.get(p, 0), out.get(nid, 0) + 1)
        return out

    def patch(self, con: sqlite3.Connection, ids: Iterable[int]) -> None:
        """ids가 바뀌었어요 (글 · 접힘 · 자리 · 새로 생김 · 지워짐) → 그 항목들만 DB에서 다시 읽어 맞춰요"""
        now = rows_of(con, ids)
        parents: set[int | None] = set()
        for i, row in now.items():
            if i in self.parent:
                parents.add(self.parent[i])
                if row:
                    self.text[i] = row[3]
                    (self.collapsed.add if row[4] else self.collapsed.discard)(i)
            if row:
                parents.add(row[1])
        # 그 밖의 부모는 화면 밖이거나, 그 위 항목이 들어올 때 같이 읽어요
        moved = [self._relink(con, p) for p in parents if p == self.root or p in self.parent]
        if any(moved):
            self._walk()
            self._forget_gone()

    def _relink(self, con: sqlite3.Connection, p: int | None) -> bool:
        """p의 하위 목록을 다시 읽어요 → 달라졌나"""
        new = [r[0] for r in _rows(con, "SELECT id FROM nodes WHERE parent_id IS ? ORDER BY position, id", (p,))]
        if new == self.kids.get(p, []):
            return False
        if new:
            self.kids[p] = new
        else:
            del self.kids[p]
        for i in new:
            if i not in self.parent:  # 새로 들어온 항목은 하위까지 (화면 밖에서 옮겨 왔을 수도)
                self._add(_links(con, i), _texts(con, i))
                self.text[i], folded = _rows(con, "SELECT content, collapsed FROM nodes WHERE id = ?", (i,)).fetchone()
                if folded:
                    self.collapsed.add(i)
            self.parent[i] = p
        return True

    def _forget_gone(self) -> None:
        """차례에 없는 항목(지워졌거나 화면 밖으로 나간 것)을 잊어요"""
        if len(self.order) == len(self.parent):
            return
        for i in self.parent.keys() - set(self.order):
            del self.parent[i], self.text[i]
            self.kids.pop(i, None)
            self.collapsed.discard(i)


def _rows(con: sqlite3.Connection, sql: str, args: tuple[Any, ...] = ()) -> sqlite3.Cursor:
    cur = con.cursor()
    cur.row_factory = None  # 그냥 튜플로 (sqlite3.Row보다 빨라요)
    return cur.execute(sql, args)


_UNDER = "WITH RECURSIVE sub(id) AS (SELECT ? UNION ALL SELECT n.id FROM nodes n JOIN sub ON n.parent_id = sub.id) "


def _links(con: sqlite3.Connection, root: int | None) -> Links:
    if root is None:
        return _rows(con, "SELECT parent_id, id FROM nodes ORDER BY parent_id, position, id")
    return _rows(con, _UNDER + "SELECT parent_id, id FROM nodes WHERE parent_id IN sub ORDER BY parent_id, position, id", (root,))


def _texts(con: sqlite3.Connection, root: int | None) -> Texts:
    if root is None:
        return _rows(con, "SELECT id, content, collapsed FROM nodes")
    return _rows(con, _UNDER + "SELECT id, content, collapsed FROM nodes WHERE parent_id IN sub", (root,))


@contextmanager
def _one_view(con: sqlite3.Connection) -> Iterator[None]:
    """안에서 여러 번 읽어도 같은 때의 모습으로 (그사이 다른 창이 고쳐도)"""
    if con.in_transaction:
        yield
        return
    con.execute("BEGIN")
    try:
        yield
    finally:
        con.rollback()  # 읽기만 했어요


class TreeCache:
    """마지막에 쓴 트리 하나. 쓰는 동안은 잠가서, 고쳐 쓰는 중인 트리를 다른 요청이 보지 않고 둘이 함께 읽지도 않아요"""

    IDLE = 300.0  # 이만큼(초) 안 쓰면 메모리를 돌려줘요
    MANY = 100_000  # 이보다 많이 바뀌었으면 고쳐 쓰지 않고 다시 읽어요

    def __init__(self) -> None:
        self._lock = threading.RLock()
        self._tree: Tree | None = None
        self._seen: tuple[str, int] = ("", 0)  # 트리가 본 (DB 판 번호, 바꾸기 번호)
        self._timer: threading.Timer | None = None

    @contextmanager
    def use(self, root: int | None) -> Iterator[Tree]:
        with self._lock:
            if self._timer:
                self._timer.cancel()
            try:
                yield self._fresh(root)
            finally:
                self._timer = threading.Timer(self.IDLE, self.drop)
                self._timer.daemon = True
                self._timer.start()

    def drop(self) -> None:
        with self._lock:
            self._tree = None

    def _fresh(self, root: int | None) -> Tree:
        seen = (store._epoch, live._rev)  # 읽기 전 번호: 읽는 동안 바뀐 것은 다음에 고쳐 써요
        t, con = self._tree, db()
        ids = live.changed_since(self._seen[1]) if t and t.root == root and self._seen[0] == seen[0] else None
        self._tree = None  # 읽다가 틀리면 버리고, 새로 읽는 동안 옛 트리를 함께 들고 있지 않아요
        with _one_view(con):
            if t is None or ids is None or len(ids) > self.MANY:
                t = None
                t = Tree(root, _links(con, root), _texts(con, root))
            elif ids:
                t.patch(con, ids)
        self._tree, self._seen = t, seen
        return t


trees = TreeCache()


def by_height(expr: str) -> bool:
    """식이 h(아래로 몇 단계)를 쓰나 — 백만 개면 세는 데 0.3초라 쓸 때만"""
    return re.search(r"\bh\b", str(expr)) is not None


def _pick(t: Tree, by: str, src: str) -> list[bool]:
    kind, f = _target(by, src)
    if by == "find":  # 바꾸기의 찾을 글: 자리만 가리키는 ^ · $도 맞은 거예요 (앞에 · 뒤에 붙이기) — 빈 항목은 빼요
        return [bool(t.text[nid].strip() and f.search(t.text[nid])) for nid in t.order]
    if kind == "re":
        return [bool((m := f.search(t.text[nid])) and m.group(0)) for nid in t.order]
    last = (max(t.depth) + 1 if t.depth else 0) if by == "depth" else len(t.order)
    height = t.height if by_height(src) else {}
    out = []
    for i, nid in enumerate(t.order):
        k = t.kids.get(nid)
        try:
            out.append(f(i + 1, t.depth[i] + 1, height.get(nid, 0), last, len(k) if k else 0, t.text[nid], t.depth[i]))
        except ZeroDivisionError:
            out.append(False)
    return out


# ---- 고른 항목마다 하기 (plugins/each.js의 opsOf와 같아요) ----
def _plan(t: Tree, act: str, ids: list[int]) -> dict[str, Any]:
    """→ { count, collapse: [(id, 0|1)], delete: [id], move: [(parent, position, id)] }"""
    picked = set(ids)
    root = t.root

    def under(nid: int) -> bool:
        p = t.parent.get(nid)
        while p is not None and p != root:
            if p in picked:
                return True
            p = t.parent.get(p)
        return False

    if act in ("fold", "unfold"):
        want = act == "fold"
        lst = [i for i in ids if t.kids.get(i) and (i in t.collapsed) != want]
        return {"count": len(lst), "collapse": [(i, 1 if want else 0) for i in lst], "delete": [], "move": []}
    top = [i for i in ids if not under(i)]
    if act == "delete":
        return {"count": len(top), "collapse": [], "delete": top, "move": []}
    ch: dict[int | None, list[int]] = {}

    def get(p: int | None) -> list[int]:
        if p not in ch:
            ch[p] = list(t.kids.get(p, []))
        return ch[p]

    newp: dict[int, int | None] = {}
    opened: list[int] = []
    count = 0
    by_parent: dict[int | None, list[int]] = {}
    for i in top:
        by_parent.setdefault(t.parent[i], []).append(i)
    for p, lst in by_parent.items():
        if act == "outdent":
            if p == root or p is None:
                continue
            gp = newp.get(p, t.parent[p])
            moving = set(lst)
            ch[p] = [x for x in get(p) if x not in moving]
            to = get(gp)
            k = to.index(p) + 1
            to[k:k] = lst
            for i in lst:
                newp[i] = gp
            count += len(lst)
        else:  # indent: 이어진 묶음마다 바로 앞 형제 밑 맨 끝으로
            sibs = get(p)
            at = {x: k for k, x in enumerate(sibs)}
            moving: set[int] = set()
            k = 0
            while k < len(lst):
                i0 = at[lst[k]]
                run = [lst[k]]
                while k + len(run) < len(lst) and i0 + len(run) < len(sibs) and sibs[i0 + len(run)] == lst[k + len(run)]:
                    run.append(lst[k + len(run)])
                k += len(run)
                prev = sibs[i0 - 1] if i0 > 0 else None
                if prev is None or prev in picked:
                    continue
                get(prev).extend(run)
                for i in run:
                    moving.add(i)
                    newp[i] = prev
                if prev in t.collapsed:
                    opened.append(prev)
                count += len(run)
            ch[p] = [x for x in get(p) if x not in moving]
    move = []
    for p, lst in ch.items():
        for pos, i in enumerate(lst):
            if newp.get(i, t.parent[i]) == p:
                move.append((p, pos, i))
    return {"count": count, "collapse": [(i, 0) for i in opened], "delete": [], "move": move if count else []}


ACTS = {"fold": txt("server.pick.act_fold"), "unfold": txt("server.pick.act_unfold"), "indent": txt("server.pick.act_indent"), "outdent": txt("server.pick.act_outdent"), "delete": txt("server.pick.act_delete"), "show": txt("server.pick.act_show"), "replace": txt("server.pick.act_replace")}


def _js_regex(body: str, flags: int = 0) -> re.Pattern[str]:
    """자바스크립트 정규식 글 → 파이썬 (이름 붙은 묶음 (?<a>…)도) — 틀리면 ValueError"""
    try:
        return re.compile(re.sub(r"\(\?<([A-Za-z_]\w*)>", r"(?P<\1>", body), flags)
    except re.error as e:
        raise ValueError(txt("server.pick.regex_error", e=e)) from None


def _js_repl(to: str) -> Callable[[re.Match[str]], str]:
    """자바스크립트 replace의 바꿀 글($1 · $& · $<이름> · $$) → 파이썬 sub 함수"""
    def one(m: re.Match[str]) -> str:
        def part(x: re.Match[str]) -> str:
            k = x[1]
            if k == "$":
                return "$"
            if k == "&":
                return m[0]
            if k.startswith("<"):
                name = k[1:-1]
                return (m.groupdict().get(name) or "") if name in m.re.groupindex else x[0]
            n = int(k)
            if 0 < n <= m.re.groups:
                return m[n] or ""
            if len(k) == 2 and 0 < int(k[0]) <= m.re.groups:  # $12인데 묶음이 1개면 $1 + '2'
                return (m[int(k[0])] or "") + k[1]
            return x[0]
        return re.sub(r"\$(\$|&|<[A-Za-z_]\w*>|\d{1,2})", part, to)
    return one


def replace_plan(t: Tree, ids: list[int], opts: dict[str, Any]) -> list[tuple[int, str]]:
    """고른 ids의 글에서 찾아 바꾸기 → [(id, 새 글)] (replace 명령과 같아요: 앞뒤 빈칸을 떼고 모두 바꿔요 · 정규식이면 $1 · $&)"""
    find = str(opts.get("find") or "")
    if not find:
        raise ValueError(txt("server.pick.replace_find"))
    regex = bool(opts.get("regex"))
    rx = _js_regex(find if regex else re.escape(find), re.I if opts.get("icase") else 0)
    to = str(opts.get("to") or "")
    repl: Any = _js_repl(to) if regex else (lambda _m: to)
    out = []
    for nid in ids:
        s = t.text.get(nid) or ""
        if rx.search(s):
            new = rx.sub(repl, s.strip()).strip()
            if new != s:
                out.append((nid, new))
    return out


def plan_of(t: Tree, act: str, ids: list[int], opts: dict[str, Any] | None = None) -> dict[str, Any]:
    """act(ACTS)를 고른 ids에 하면 → { count, collapse, delete, move, set } (_plan과 같고, show는 고른 항목까지 가는 길의 접힌 조상을 펼쳐요 ·
    replace는 opts { find, to, regex?, icase? }로 글을 바꿔요 → set: [(id, 새 글)])"""
    if act not in ACTS:
        raise ValueError(txt("server.pick.bad_act", v1=' · '.join(ACTS)))
    if act == "replace":
        changes = replace_plan(t, ids, opts or {})
        return {"count": len(changes), "collapse": [], "delete": [], "move": [], "set": changes}
    if act != "show":
        return _plan(t, act, ids)
    need = set()
    for nid in ids:
        p = t.parent[nid]
        while p is not None and p != t.root and p not in need:
            need.add(p)
            p = t.parent[p]
    fold = [(p, 0) for p in need if p in t.collapsed]
    return {"count": len(fold), "collapse": fold, "delete": [], "move": []}


def root_of(raw: Any) -> int | None:
    return None if raw in (None, "", "root", "null") else int(raw)


def picked_ids(t: Tree, by: str, value: str, only: Any = None) -> tuple[list[int], list[bool]]:
    """고르기 → (고른 id들, 차례마다 골랐나). by 'all' = 모두. only: 이 id들 안에서만 (화면에서 고른 항목 — each)"""
    hit = [True] * len(t.order) if by == "all" else _pick(t, by, value)
    if only is not None:
        keep = {int(i) for i in only}
        hit = [h and nid in keep for nid, h in zip(t.order, hit)]
    return [nid for nid, h in zip(t.order, hit) if h], hit


def pick_nodes(a: Args) -> ResponseReturnValue:
    with trees.use(root_of(a.get("root"))) as t:
        return _pick_nodes(t, a)


def _pick_nodes(t: Tree, d: Args) -> ResponseReturnValue:
    """고르기만 해요 (바꾸지 않아요 — 바꾸기는 /api/apply의 { where, do }).
    { root, by: re | find(re와 같고 ^ · $처럼 빈 자리도 맞아요 — 바꾸기) | nth | depth | all, value, only?(이 id들 안에서만), act?: fold · unfold · indent · outdent · delete · show, preview?, ids?, cap? }
    → { total, picked, count?(act를 하면 바뀔 수), rows(미리 보기), ids?(ids: true면, 고른 것 — 많으면 잘라요) }"""
    by, act = d.get("by") or "re", d.get("act") or ""
    try:
        ids, hit = picked_ids(t, by, d.get("value", ""), d.get("only"))
        plan = plan_of(t, act, ids, d.get("replace")) if act else None
    except ValueError as e:
        return jsonify(error=str(e)), 400
    preview = int(d.get("preview") or 0)
    rows = [
        {"depth": t.depth[k], "text": t.text[nid][:200], "hit": hit[k]} for k, nid in enumerate(t.order[:preview])
    ]
    out: dict[str, Any] = {"total": len(t.order), "picked": len(ids), "rows": rows}
    if plan:
        out["count"] = plan["count"]
    if d.get("ids"):
        cap = int(d.get("cap") or 200000)
        out["ids"], out["capped"] = ids[:cap], len(ids) > cap
    return jsonify(out)


def query_nodes(a: Args) -> ResponseReturnValue:
    with trees.use(root_of(a.get("root"))) as t:
        return _query_nodes(t, a)


def _query_nodes(t: Tree, d: Args) -> ResponseReturnValue:
    """화면 아래(root) 항목을 문서 차례로 조금씩 읽어요 — 백만 개도 브라우저로 한꺼번에 불러오지 않고.
    { root, by?, value?(고르기 — 없으면 전부), after?(이 id 다음부터), limit?(기본 1000, 최대 10000) }
    → { total, picked, nodes: [{ id, parent_id, depth(root 바로 아래 0), content, collapsed, kids }], next(이어 받을 after | null) }"""
    by, value = d.get("by") or "", d.get("value", "")
    try:
        if by:
            ids, _ = picked_ids(t, by, value)
            idx = {nid: k for k, nid in enumerate(t.order)}
            pairs = [(idx[i], i) for i in ids]
        else:
            pairs = list(enumerate(t.order))
    except ValueError as e:
        return jsonify(error=str(e)), 400
    limit = max(1, min(int(d.get("limit") or 1000), 10000))
    start = 0
    if d.get("after") is not None:
        after = int(d["after"])
        start = next((k + 1 for k, (_, nid) in enumerate(pairs) if nid == after), len(pairs))
    part = pairs[start : start + limit]
    nodes = [
        {"id": nid, "parent_id": t.parent[nid], "depth": t.depth[k], "content": t.text[nid],
         "collapsed": 1 if nid in t.collapsed else 0, "kids": len(t.kids.get(nid) or ())}
        for k, nid in part
    ]
    more = start + limit < len(pairs)
    return jsonify(total=len(t.order), picked=len(pairs), nodes=nodes, next=part[-1][1] if more and part else None)
