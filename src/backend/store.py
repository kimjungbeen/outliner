"""SQLite 연결 · 표 만들기 · 설정 옮기기 · 항목 트리 도구"""

from __future__ import annotations

import functools
import json
import os
import re
import shutil
import sqlite3
import uuid
from typing import Any

from flask import g

from .config import DB_PATH, remember_vault, save_secret
from .text import txt
from .web import app
from .welcome import add_welcome

SCHEMA = """
CREATE TABLE IF NOT EXISTS nodes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  parent_id INTEGER REFERENCES nodes(id) ON DELETE CASCADE,
  position INTEGER NOT NULL DEFAULT 0,
  content TEXT NOT NULL DEFAULT '',
  collapsed INTEGER NOT NULL DEFAULT 0,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_parent ON nodes(parent_id, position);
-- 글의 끝 한 글자 · 두 글자: 짧은 낱말 찾기가 써요 (search.py short_term). 글자 3개 색인은 글 끝의 짧은 낱말을 못 찾아요
CREATE INDEX IF NOT EXISTS idx_tail1 ON nodes(lower(substr(content, -1)));
CREATE INDEX IF NOT EXISTS idx_tail2 ON nodes(lower(substr(content, -2)));
CREATE TABLE IF NOT EXISTS plugin_data (
  plugin TEXT, key TEXT, value TEXT, PRIMARY KEY (plugin, key)
);
-- 바깥 저장소와 맞춘 뒤 바뀌었는지: 맞출 때 (저장소, 표시)를 넣고, 항목 · 플러그인 데이터가 바뀌면 트리거가 모두 지워요 (판 번호 epoch는 빼요)
-- → 지문을 계산하지 않아도 돼요 (항목 140만 개면 8초)
CREATE TABLE IF NOT EXISTS remote_clean (key TEXT PRIMARY KEY, mark TEXT);
CREATE TRIGGER IF NOT EXISTS remote_dirty_ni AFTER INSERT ON nodes WHEN EXISTS (SELECT 1 FROM remote_clean) BEGIN DELETE FROM remote_clean; END;
CREATE TRIGGER IF NOT EXISTS remote_dirty_nd AFTER DELETE ON nodes WHEN EXISTS (SELECT 1 FROM remote_clean) BEGIN DELETE FROM remote_clean; END;
CREATE TRIGGER IF NOT EXISTS remote_dirty_nu AFTER UPDATE OF id, parent_id, position, content, collapsed ON nodes WHEN EXISTS (SELECT 1 FROM remote_clean) BEGIN DELETE FROM remote_clean; END;
CREATE TRIGGER IF NOT EXISTS remote_dirty_pi AFTER INSERT ON plugin_data WHEN NOT (new.plugin = 'core' AND new.key = 'epoch') AND EXISTS (SELECT 1 FROM remote_clean) BEGIN DELETE FROM remote_clean; END;
CREATE TRIGGER IF NOT EXISTS remote_dirty_pd AFTER DELETE ON plugin_data WHEN NOT (old.plugin = 'core' AND old.key = 'epoch') AND EXISTS (SELECT 1 FROM remote_clean) BEGIN DELETE FROM remote_clean; END;
CREATE TRIGGER IF NOT EXISTS remote_dirty_pu AFTER UPDATE ON plugin_data WHEN NOT (new.plugin = 'core' AND new.key = 'epoch') AND EXISTS (SELECT 1 FROM remote_clean) BEGIN DELETE FROM remote_clean; END;
-- 맞춘 뒤 바뀐 항목 번호 (맞출 때 전체를 비교하지 않게) — 쓰는 법은 changelog.py. 한 번이라도 맞춘 보관함(remote_tick이 있음)만 적어요
CREATE TABLE IF NOT EXISTS remote_tick (run TEXT, n INTEGER);
CREATE TABLE IF NOT EXISTS remote_seen (key TEXT PRIMARY KEY, mark TEXT, n INTEGER);
CREATE TABLE IF NOT EXISTS remote_log (id INTEGER PRIMARY KEY, n INTEGER);
CREATE TRIGGER IF NOT EXISTS remote_log_ni AFTER INSERT ON nodes WHEN EXISTS (SELECT 1 FROM remote_tick t WHERE NOT EXISTS (SELECT 1 FROM remote_log l WHERE l.id = new.id AND l.n = t.n)) BEGIN DELETE FROM remote_log WHERE id = new.id; INSERT INTO remote_log(id, n) SELECT new.id, n FROM remote_tick; END;
CREATE TRIGGER IF NOT EXISTS remote_log_nd AFTER DELETE ON nodes WHEN EXISTS (SELECT 1 FROM remote_tick t WHERE NOT EXISTS (SELECT 1 FROM remote_log l WHERE l.id = old.id AND l.n = t.n)) BEGIN DELETE FROM remote_log WHERE id = old.id; INSERT INTO remote_log(id, n) SELECT old.id, n FROM remote_tick; END;
CREATE TRIGGER IF NOT EXISTS remote_log_nu AFTER UPDATE ON nodes WHEN EXISTS (SELECT 1 FROM remote_tick t WHERE NOT EXISTS (SELECT 1 FROM remote_log l WHERE l.id = new.id AND l.n = t.n)) BEGIN DELETE FROM remote_log WHERE id = new.id; INSERT INTO remote_log(id, n) SELECT new.id, n FROM remote_tick; END;
CREATE TRIGGER IF NOT EXISTS remote_log_nid AFTER UPDATE OF id ON nodes WHEN EXISTS (SELECT 1 FROM remote_tick t WHERE NOT EXISTS (SELECT 1 FROM remote_log l WHERE l.id = old.id AND l.n = t.n)) BEGIN DELETE FROM remote_log WHERE id = old.id; INSERT INTO remote_log(id, n) SELECT old.id, n FROM remote_tick; END;
"""


# 검색 인덱스: FTS5 trigram(글자 3개 단위) — 한글/영어 부분 일치를 노드가 수십만 개여도 인덱스로 찾아요.
FTS_SCHEMA = """
CREATE VIRTUAL TABLE nodes_fts USING fts5(content, content='nodes', content_rowid='id', tokenize='trigram');
CREATE TRIGGER nodes_ai AFTER INSERT ON nodes BEGIN
  INSERT INTO nodes_fts(rowid, content) VALUES (new.id, new.content);
END;
CREATE TRIGGER nodes_ad AFTER DELETE ON nodes BEGIN
  INSERT INTO nodes_fts(nodes_fts, rowid, content) VALUES ('delete', old.id, old.content);
END;
CREATE TRIGGER nodes_au AFTER UPDATE OF content ON nodes BEGIN
  INSERT INTO nodes_fts(nodes_fts, rowid, content) VALUES ('delete', old.id, old.content);
  INSERT INTO nodes_fts(rowid, content) VALUES (new.id, new.content);
END;
"""


@functools.lru_cache(maxsize=64)
def _compile(pattern: str) -> re.Pattern[str]:
    return re.compile(pattern, re.IGNORECASE)


def _regexp(pattern: str, text: str | None) -> int:
    return 1 if _compile(pattern).search(text or "") else 0


class Args(dict):  # type: ignore[type-arg]
    """읽기 요청 값 (주소 뒤 ?a=1과 JSON을 합친 것, null은 빼요) — werkzeug MultiDict.get처럼 type으로 바꿔요"""

    def __init__(self, *parts: Any) -> None:
        super().__init__()
        for p in parts:
            self.update({k: v for k, v in dict(p or {}).items() if v is not None})

    def get(self, key: str, default: Any = None, type: Any = None) -> Any:  # noqa: A002
        v = super().get(key, default)
        if type is None or v is default:
            return v
        try:
            return type(v)
        except (TypeError, ValueError):
            return default

    def flag(self, key: str) -> bool:
        return super().get(key) in (True, 1, "1", "true")


def _tune(con: sqlite3.Connection) -> None:
    con.execute("PRAGMA foreign_keys = ON")
    con.execute("PRAGMA synchronous = NORMAL")  # WAL과 함께 쓰면 안전하면서 빨라요
    con.execute("PRAGMA temp_store = MEMORY")
    con.execute("PRAGMA cache_size = -65536")  # 64MB 페이지 캐시
    con.execute("PRAGMA mmap_size = 268435456")


def db() -> sqlite3.Connection:
    if "db" not in g:
        g.db = sqlite3.connect(DB_PATH, timeout=10)
        g.db.row_factory = sqlite3.Row
        _tune(g.db)
        g.db.create_function("REGEXP", 2, _regexp, deterministic=True)
    return g.db


@app.teardown_appcontext
def close_db(_: BaseException | None) -> None:
    con = g.pop("db", None)
    if con:
        con.close()


def init_db() -> None:
    global HAS_FTS
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    if not os.environ.get("OUTLINER_DB"):
        remember_vault(DB_PATH.parent)  # 보관함 기록 (테스트 · 안드로이드 앱처럼 OUTLINER_DB로 정한 실행은 빼요)
    con = sqlite3.connect(DB_PATH)
    con.execute("PRAGMA journal_mode = WAL")
    con.executescript(SCHEMA)
    fresh = con.execute("SELECT 1 FROM sqlite_master WHERE name='nodes_fts'").fetchone() is None
    if fresh:
        try:
            con.executescript(FTS_SCHEMA)
            if con.execute("SELECT 1 FROM nodes LIMIT 1").fetchone():
                con.execute("INSERT INTO nodes_fts(nodes_fts) VALUES ('rebuild')")  # 기존 데이터 색인 (한 번만)
        except sqlite3.OperationalError as e:
            print(txt("server.store.fts_fallback"), e)
    HAS_FTS = con.execute("SELECT 1 FROM sqlite_master WHERE name='nodes_fts'").fetchone() is not None
    for t in ("node_shares", "users"):  # (이전 버전이 만들었던) 계정·공유 표: 비어 있거나 기본 사용자뿐이면 지워요
        if (
            con.execute("SELECT 1 FROM sqlite_master WHERE name=?", (t,)).fetchone()
            and con.execute(f"SELECT COUNT(*) FROM {t}").fetchone()[0] <= 1
        ):
            con.execute(f"DROP TABLE {t}")
    add_welcome(con)  # 처음 켠 빈 보관함이면 시작하기 안내
    _migrate_prefs(con)
    _migrate_file_bang(con)
    shutil.rmtree(
        DB_PATH.parent / f"{DB_PATH.stem}-sync", ignore_errors=True
    )  # 예전 파일 합치기가 쌓던 기준 DB들 (합치기는 이제 바깥 저장소 맞추기에만)
    global _epoch
    r = con.execute("SELECT value FROM plugin_data WHERE plugin='core' AND key='epoch'").fetchone()
    _epoch = (
        json.loads(r[0]) if r else _new_epoch(con)
    )  # 이 DB의 '판' 번호. 통째로 바꾸면 새로 매겨서, 열려 있던 화면이 새로고침해요
    con.commit()
    con.close()


# 예전 명령 이름 → 지금 이름 (명령을 합치거나 이름을 바꾼 것). 사용자 설정(내가 정한 단축키 · ★)을 서버가 한 번 옮겨요 —
# 화면 코드는 플러그인 이름을 몰라요
_RENAMED = {
    "backup-all": "export",
    "export-pdf": "export",
    "af": "file",
    "attach": "import",
    "ca": "collapse",
    "ea": "expand",
    "ord": "sort",
    "rx": "each",
    "regex": "each",
    "gen": "generate",
    "tx": "reshape",
    "fs": "verse",
    "mt": "each",
    "tag": "each",
    "rv": "review",
    "dt": "review",
    "due": "review",
    "sc": "calendar",
    "lf": "plain",
    "links": "plain",
    "rec": "record",
    "today-date": "datepicker",
    "date": "datepicker",
    "timestamp": "datepicker",
    "time": "datepicker",
    "now": "datepicker",  # 지금 넣기는 날짜 고르기로 (2026-12-09)
    "play-all": "play",
    "mobile-keys": "toolbar",
    "search": "jump",
    "baruk": "ai",
    "replace": "each",  # 찾아 바꾸기는 each의 바꾸기로 (Alt+G도)
}


# 다른 명령에 합쳐진 것: '기본 단축키 끄기'는 옮기지 않아요 (합친 명령까지 꺼지면 안 돼요)
_MERGED = {
    "backup-all",
    "export-pdf",
    "attach",
    "dt",
    "due",
    "today-date",
    "date",
    "timestamp",
    "time",
    "mt",
    "tag",
}


def _migrate_prefs(con: sqlite3.Connection) -> None:
    """처음 켤 때 · DB를 통째로 바꾼 뒤: 예전 이름으로 남은 명령 설정과 앱이 갖고 있던 플러그인 데이터를 지금 자리로
    옮겨요."""

    def get(pl: str, k: str) -> Any:
        r = con.execute("SELECT value FROM plugin_data WHERE plugin=? AND key=?", (pl, k)).fetchone()
        return json.loads(r[0]) if r else None

    def put(pl: str, k: str, v: Any) -> None:
        con.execute("INSERT OR REPLACE INTO plugin_data(plugin, key, value) VALUES (?,?,?)", (pl, k, json.dumps(v)))

    def to(n: str) -> str:
        return _RENAMED.get(n, n)

    con.execute("DELETE FROM plugin_data WHERE plugin='_sync'")  # 예전 파일 합치기의 계보
    favs = get("core", "cmd_favs")
    if isinstance(favs, list) and any(n in _RENAMED for n in favs):
        put("core", "cmd_favs", list(dict.fromkeys(to(n) for n in favs)))
    keys = get("core", "cmd_keys")
    if isinstance(keys, dict):
        m, off = (keys.get("map", {}), keys.get("off", [])) if "map" in keys else (keys, [])  # 예전 형식(조합 → 이름)도
        if "map" not in keys or any(n in _RENAMED for n in list(m.values()) + list(off)):
            put(
                "core",
                "cmd_keys",
                {
                    "map": {c: to(n) for c, n in m.items()},
                    "off": list(dict.fromkeys(to(n) for n in off if n not in _MERGED)),
                },
            )
    for where in ("cmd_bar", "cmd_text"):
        v = get("core", where)
        if isinstance(v, dict) and any(n in _RENAMED for n in v):
            put("core", where, {to(n): on for n, on in v.items()})
    # Baruk 전용이던 baruk 플러그인 → 여러 AI를 쓰는 ai 플러그인: 주소는 접속 목록으로, 키는 DB 밖 비밀 칸으로
    old_url, old_key = get("baruk", "url"), get("baruk", "key")
    if old_url is not None or old_key is not None:
        if get("ai", "connections") is None:
            row = {"id": "baruk", "name": "Baruk", "kind": "baruk", "url": str(old_url or "").strip(), "model": "", "max_tokens": None}
            put("ai", "connections", [row])
        if old_key:
            save_secret("ai", "key.baruk", str(old_key))
        con.execute("DELETE FROM plugin_data WHERE plugin='baruk' AND key IN ('url','key')")
    # 형광펜 색 기록: 예전엔 앱 칸(core hl_colors · hl_recent) → 이제 highlight 플러그인 칸
    old = [c for c in (get("core", "hl_colors") or []) if isinstance(c, str)] + (
        [get("core", "hl_recent")] if isinstance(get("core", "hl_recent"), str) else []
    )
    if old:
        mine = get("highlight", "colors") or []
        put("highlight", "colors", list(dict.fromkeys([*mine, *old])))
        con.execute("DELETE FROM plugin_data WHERE plugin='core' AND key IN ('hl_colors','hl_recent')")
    _migrate_img_measure(con)


_PLAIN_FILE = re.compile(r"(?<!!)\[([^\]]*)\]\((/files/[0-9a-f]{24}\.[a-z0-9]{2,4})\)")


def _migrate_file_bang(con: sqlite3.Connection) -> None:
    """첨부 미리보기는 이제 ![이름](/files/…)만 (느낌표 없는 [이름](/files/…)는 링크). 예전엔 이미지 말고는 느낌표 없이 넣었어요 →
    한 번만 기존 글의 첨부 표시에 느낌표를 붙여 지금 보이는 미리보기를 그대로 둬요 (사용자 결정 2026-12-06). 했으면 core file_bang에 표시"""
    if con.execute("SELECT 1 FROM plugin_data WHERE plugin='core' AND key='file_bang'").fetchone():
        return
    rows = con.execute("SELECT id, content FROM nodes WHERE content LIKE '%](/files/%'").fetchall()
    for nid, content in rows:
        new = _PLAIN_FILE.sub(r"![\1](\2)", content)
        if new != content:
            con.execute("UPDATE nodes SET content=? WHERE id=?", (new, nid))
    con.execute("INSERT OR REPLACE INTO plugin_data(plugin, key, value) VALUES ('core','file_bang','true')")


def _migrate_img_measure(con: sqlite3.Connection) -> None:
    """이미지 거리 재기가 마크업 도구가 되면서: 예전 축척(core img_scale) · 재기 경로(core img_paths)를 마크업 기록(core
    img_ink)의 '측정' 레이어로 옮겨요 (숨긴 레이어 — 예전처럼 그림에는 안 들어가요). 그때 마크업 기록의 예전 모양 { base, marks }도
    레이어 하나로 (화면은 예전 모양도 읽어요). 옮기기 전 값은 core img_measure_old에 남겨요."""

    def get(k: str) -> Any:
        r = con.execute("SELECT value FROM plugin_data WHERE plugin='core' AND key=?", (k,)).fetchone()
        try:
            return json.loads(r[0]) if r else None
        except (TypeError, ValueError):
            return None

    if not con.execute("SELECT 1 FROM plugin_data WHERE plugin='core' AND key IN ('img_scale','img_paths')").fetchone():
        return  # 옮길 것이 없어요 (명령 설정을 읽을 때마다 불려서 가볍게)
    raw_ink, scales, paths = get("img_ink"), get("img_scale"), get("img_paths")
    scales = scales if isinstance(scales, dict) else {}
    paths = paths if isinstance(paths, dict) else {}
    ink = raw_ink if isinstance(raw_ink, dict) else {}
    changed = False
    for v in ink.values():  # { base, marks } → { base, layers }
        if isinstance(v, dict) and "layers" not in v and isinstance(v.get("marks"), list):
            v["layers"] = [{"id": "l" + uuid.uuid4().hex[:8], "name": txt("server.store.markup_layer"), "items": v.pop("marks")}]
            changed = True
    for url in list(dict.fromkeys([*scales, *paths])):
        items: list[Any] = []
        sc = scales.get(url)
        if isinstance(sc, dict) and isinstance(sc.get("a"), list) and isinstance(sc.get("b"), list) and sc.get("value"):
            items.append({"t": "ref", "a": sc["a"], "b": sc["b"], "value": sc["value"], "unit": str(sc.get("unit") or "")})
        for p in paths.get(url) or []:
            pts, closed = (p, False) if isinstance(p, list) else ((p or {}).get("pts"), bool((p or {}).get("closed")))
            if isinstance(pts, list) and len(pts) >= 2:
                items.append({"t": "path", "pts": pts, **({"closed": True} if closed and len(pts) >= 3 else {})})
        if not items:
            continue
        # 그 이미지 자체 + 그 이미지를 원본으로 마크업한 이미지들 (예전엔 마크업을 저장하면 축척 · 경로가 옛 주소에 남았어요)
        targets = [url, *(k for k, v in ink.items() if k != url and isinstance(v, dict) and v.get("base") == url)]
        for k in targets:
            rec = ink.setdefault(k, {"base": url, "layers": []})
            if not isinstance(rec.get("layers"), list):
                rec["layers"] = []
            rec["layers"].append(
                {"id": "l" + uuid.uuid4().hex[:8], "name": txt("server.store.measure_layer"), "hidden": True, "items": json.loads(json.dumps(items))}
            )
        changed = True
    if scales or paths:
        con.execute(
            "INSERT OR REPLACE INTO plugin_data(plugin, key, value) VALUES ('core','img_measure_old',?)",
            (json.dumps({"img_scale": scales, "img_paths": paths}),),
        )
        con.execute("DELETE FROM plugin_data WHERE plugin='core' AND key IN ('img_scale','img_paths')")
    if changed:
        con.execute("INSERT OR REPLACE INTO plugin_data(plugin, key, value) VALUES ('core','img_ink',?)", (json.dumps(ink),))


def _new_epoch(con: sqlite3.Connection) -> str:
    """DB를 통째로 바꿀 때마다 새 값. 열려 있는 화면이 이걸 보고 새로고침해요 (미리 받아 둔 항목 번호가 새 DB와 겹치지
    않게)."""
    e = uuid.uuid4().hex[:12]
    con.execute("INSERT OR REPLACE INTO plugin_data(plugin, key, value) VALUES ('core','epoch',?)", (json.dumps(e),))
    return e


_epoch = ""


HAS_FTS = False


def _where(parent: int | None) -> tuple[str, tuple[int, ...]]:
    """parent_id 비교식. NULL이면 IS NULL (인덱스를 타요)."""
    return ("parent_id IS NULL", ()) if parent is None else ("parent_id = ?", (parent,))


def _move(con: sqlite3.Connection, d: dict[str, Any]) -> str | None:
    """옮기기 하나 (커밋은 부른 쪽이) → 오류 글 | None"""
    ids = d.get("ids") or [d["id"]]
    parent, before, after = d.get("parent_id"), d.get("before_id"), d.get("after_id")
    moving = set(ids)
    if before in moving or after in moving:
        return txt("server.store.self_anchor")
    p, guard = parent, 0  # 자기 자신이나 자기 하위 항목 안으로는 옮길 수 없어요
    while p is not None and guard < 1000:
        if p in moving:
            return txt("server.store.into_self")
        r = con.execute("SELECT parent_id FROM nodes WHERE id=?", (p,)).fetchone()
        p, guard = (r["parent_id"] if r else None), guard + 1
    w, a = _where(parent)
    anchor = before if before is not None else after
    if anchor is not None:
        r = con.execute("SELECT parent_id, position FROM nodes WHERE id=?", (anchor,)).fetchone()
        if r is None or r["parent_id"] != parent:
            return txt("server.store.anchor_elsewhere")
        base = r["position"] if before is not None else r["position"] + 1
        con.execute(f"UPDATE nodes SET position = position + ? WHERE {w} AND position >= ?", (len(ids), *a, base))
    else:
        mx = con.execute(f"SELECT MAX(position) FROM nodes WHERE {w}", a).fetchone()[0]
        base = 0 if mx is None else mx + 1
    for k, nid in enumerate(ids):
        con.execute("UPDATE nodes SET parent_id=?, position=? WHERE id=?", (parent, base + k, nid))
    return None


def slot(parent: int | None, index: int | None, count: int = 1) -> int:
    """parent의 자식 목록에서 index번째 자리(끝이면 None/큰 값)를 count칸 비우고, 그 position 값을 돌려줘요.
    position에 빈 번호가 있어도 '몇 번째'를 정확히 계산해요. 뒤쪽 형제만 밀기 때문에 맨 끝에 넣을 땐 O(1)."""
    con = db()
    w, a = _where(parent)
    if index is not None and index >= 0:
        row = con.execute(
            f"SELECT position FROM nodes WHERE {w} ORDER BY position LIMIT 1 OFFSET ?", (*a, index)
        ).fetchone()
        if row is not None:
            base = row[0]
            con.execute(f"UPDATE nodes SET position = position + ? WHERE {w} AND position >= ?", (count, *a, base))
            return base
    mx = con.execute(f"SELECT MAX(position) FROM nodes WHERE {w}", a).fetchone()[0]
    return 0 if mx is None else mx + 1


def _node_json(r: sqlite3.Row) -> dict[str, Any]:
    return {
        "id": r["id"],
        "parent_id": r["parent_id"],
        "content": r["content"],
        "collapsed": r["collapsed"],
        "hk": r["hk"],
    }


NODE_COLS = "n.id, n.parent_id, n.content, n.collapsed, EXISTS(SELECT 1 FROM nodes c WHERE c.parent_id = n.id) AS hk"


def _path(con: sqlite3.Connection, nid: int, cache: dict[int, Any]) -> list[dict[str, Any]]:
    """nid의 조상 목록 [{id, content}] (맨 위 → 바로 위 부모)"""
    chain, p, guard = [], nid, 0
    while p is not None and guard < 200:
        if p not in cache:
            r = con.execute("SELECT parent_id, content FROM nodes WHERE id=?", (p,)).fetchone()
            cache[p] = (r["parent_id"], r["content"]) if r else (None, "")
        parent, content = cache[p]
        chain.append({"id": p, "content": content})
        p, guard = parent, guard + 1
    chain.reverse()
    return chain
