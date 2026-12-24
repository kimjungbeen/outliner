"""항목 찾기 (/api/search)"""

from __future__ import annotations

import re
import sqlite3
from typing import Any

from flask import jsonify
from flask.typing import ResponseReturnValue

from . import store
from .store import Args, _compile, _path, db
from .text import txt

# ---- 검색 ----
QUERY_TOKEN = re.compile(r'(-?)"([^"]+)"|(-?)"([^"]*)$|(-?)(\S+)')  # "구절" · 닫지 않은 "구절(입력 중) · 낱말


def parse_query(q: str) -> tuple[list[str], list[str], set[str]]:
    """공백 = AND · "구절"(따옴표 안은 글자 그대로: 공백 포함·대소문자 구분) · -제외. (client의 parseQuery와 같은 규칙)
    돌려주는 값: (포함할 것들, 제외할 것들, 따옴표로 묶은 것들의 집합)"""
    pos: list[str] = []
    neg: list[str] = []
    exact: set[str] = set()
    for m in QUERY_TOKEN.finditer(q):
        if m.group(2) is not None:
            text, is_neg, quoted = m.group(2), m.group(1) == "-", True
        elif m.group(4) is not None:  # 닫는 따옴표를 아직 안 쓴 경우: 끝까지를 한 구절로
            text, is_neg, quoted = m.group(4), m.group(3) == "-", True
        else:
            text, is_neg, quoted = m.group(6).strip(), m.group(5) == "-", False
        if (quoted and not text.strip()) or (not quoted and not text.strip('"')):  # 빈 따옴표("")는 무시
            continue
        if text and not (text == "-" and not quoted):  # 입력 중인 '-'만 있는 조각은 무시
            (neg if is_neg else pos).append(text)
            if quoted:
                exact.add(text)
    return pos, neg, exact


TAG_TERM = re.compile(r"[#@][^\W_][\w:-]*")  # 검색어가 태그 하나(#태그, @사람)이면 그 태그 그대로만 찾아요


def _tag_re(t: str) -> str:
    """#태 → '#태'로 끝나는 태그만 (#태그는 아님). 앱의 태그 규칙(글자·숫자·_ · : · -)과 같은 경계."""
    return r"(?<![\w])" + re.escape(t) + r"(?![\w:-])"


def _like(s: str) -> str:
    return "%" + s.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"


LAST = "\U0010ffff"  # 가장 뒤의 글자: t <= x < t + LAST 는 't로 시작하는 것'
COMMON = 20_000  # 이보다 많이 나오는 낱말은 앞에서부터 훑어도 금방 한 쪽(limit)이 차요


def short_term(con: sqlite3.Connection, t: str) -> tuple[str, list[str]] | None:
    """한두 글자 낱말이 든 항목을 색인으로 좁히는 조건 (SQL, 값). 훑는 편이 나으면 None.
    색인은 글자 3개 단위라 짧은 낱말을 바로 찾지 못해요 → 그 낱말로 시작하는 세 글자(기록 → 기록은 · 기록을 …)를 모두 찾고,
    뒤에 글자가 모자란 글 끝은 끝 글자 색인(store.py idx_tail)에서 찾아요. 낱말이 정말 있는지는 부르는 쪽이 LIKE로 다시 봐요."""
    if not store.HAS_FTS or any(not c.isascii() and c.lower() != c.upper() for c in t):
        return None  # É 같은 글자는 색인과 LIKE의 대소문자 규칙이 달라요
    t = t.lower()
    con.execute("CREATE VIRTUAL TABLE IF NOT EXISTS temp.fts_terms USING fts5vocab(main, nodes_fts, instance)")
    starts = [t, t + LAST]
    count = "SELECT COUNT(*) FROM (SELECT 1 FROM temp.fts_terms WHERE term >= ? AND term < ? LIMIT ?)"
    if con.execute(count, (*starts, COMMON)).fetchone()[0] >= COMMON:
        return None
    tail = "SELECT id FROM nodes WHERE lower(substr(content, -2)) >= ? AND lower(substr(content, -2)) < ?"
    args = starts * 2
    if len(t) == 1:
        tail += " UNION ALL SELECT id FROM nodes WHERE lower(substr(content, -1)) = ?"
        args.append(t)
    return f"n.id IN (SELECT doc FROM temp.fts_terms WHERE term >= ? AND term < ? UNION ALL {tail})", args


def search(a: Args) -> ResponseReturnValue:
    """q=검색어, scope=이 항목의 하위에서만, regex=1이면 q 전체를 정규식(대소문자 무시)으로, limit=최대 결과 수.
    after=이어 받기용 마지막 id. 일반 검색: 글자 3개 이상은 인덱스(FTS5), 그보다 짧은 낱말은
    short_term으로 좁힌 뒤 LIKE. 정규식은 (범위 안) 행을 훑어요."""
    con = db()
    q = a.get("q", "")
    limit = min(int(a.get("limit", 100)), 500)
    scope = a.get("scope", type=int)
    regex = a.flag("regex")
    after = a.get(
        "after", type=int
    )  # 이어 받기: 앞서 받은 마지막 id 뒤부터 (id 순서라 몇 번째 쪽이든 같은 속도)
    prefix = ""
    pre_args: list[Any] = []
    where: list[str] = []
    args: list[Any] = []
    if scope is not None:
        prefix = (
            "WITH RECURSIVE sub(id) AS (SELECT id FROM nodes WHERE parent_id = ? "
            "UNION ALL SELECT n.id FROM nodes n JOIN sub ON n.parent_id = sub.id) "
        )
        pre_args = [scope]
        where.append("n.id IN (SELECT id FROM sub)")
    if regex:
        if not q:
            return jsonify(results=[], more=False, terms=[])
        try:
            _compile(q)
        except re.error as e:
            return jsonify(error=txt("server.search.regex_error", e=e), results=[], more=False, terms=[])
        where.append("n.content REGEXP ?")
        args.append(q)
        terms = [q]
    else:
        pos, neg, exact = parse_query(q)
        terms = pos
        if not pos:
            return jsonify(results=[], more=False, terms=[])
        long_terms = [t for t in pos if len(t) >= 3]
        if store.HAS_FTS and long_terms:
            match = " AND ".join('"' + t.replace('"', '""') + '"' for t in long_terms)
            where.append("n.id IN (SELECT rowid FROM nodes_fts WHERE nodes_fts MATCH ?)")
            args.append(match)
            like_pos = [t for t in pos if len(t) < 3]
        else:
            like_pos = pos
        for t in like_pos:
            if len(t) < 3 and (narrow := short_term(con, t)):
                where.append(narrow[0])
                args += narrow[1]
            where.append("n.content LIKE ? ESCAPE '\\'")
            args.append(_like(t))
        for t in neg:
            if TAG_TERM.fullmatch(t):
                where.append("NOT (n.content REGEXP ?)")  # -#태그: 그 태그가 그대로 있는 것만 빼요
                args.append(_tag_re(t))
            elif t in exact:
                where.append("instr(n.content, ?) = 0")  # 따옴표로 묶은 제외어: 대소문자까지 그대로
                args.append(t)
            else:
                where.append("n.content NOT LIKE ? ESCAPE '\\'")
                args.append(_like(t))
        for t in pos:
            if TAG_TERM.fullmatch(t):  # 태그는 그대로만: #태 로 #태그 를 찾지 않아요
                where.append("n.content REGEXP ?")
                args.append(_tag_re(t))
            if t in exact:  # 따옴표로 묶은 것: 위의 색인/LIKE가 후보를 줄인 뒤, 대소문자까지 그대로 들어 있는지 확인
                where.append("instr(n.content, ?) > 0")
                args.append(t)
    if after is not None:
        where.append("n.id > ?")
        args.append(after)
    try:
        rows = con.execute(
            f"{prefix}SELECT n.id, n.parent_id, n.content FROM nodes n "
            f"WHERE {' AND '.join(where)} ORDER BY n.id LIMIT ?",
            (*pre_args, *args, limit + 1),
        ).fetchall()
    except sqlite3.OperationalError as e:
        return jsonify(error=str(e)), 400
    cache: dict[int, Any] = {}
    results = [
        {"id": r["id"], "parent_id": r["parent_id"], "content": r["content"], "path": _path(con, r["id"], cache)[:-1]}
        for r in rows[:limit]
    ]
    return jsonify(results=results, more=len(rows) > limit, terms=terms, exact=sorted(exact) if not regex else [])
