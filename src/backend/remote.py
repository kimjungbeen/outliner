"""바깥 저장소(Dropbox …)와 맞추기"""

from __future__ import annotations

import functools
import gzip
import json
import os
import re
import shutil
import sqlite3
import tempfile
import time
import uuid
from collections.abc import Callable, Iterable
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from pathlib import Path
from typing import Any, NamedTuple

from flask import jsonify, request, send_file
from flask.typing import ResponseReturnValue
from werkzeug.datastructures import FileStorage

from . import changelog, store, sync_merge
from .config import DB_PATH
from .files import _used_files
from .live import _bump
from .store import _new_epoch, db
from .text import txt
from .transfer import _backup_live, _merge_plugin_data, _replace_live, _snapshot_db
from .web import app

# ---- 바깥 저장소와 맞추기 (Dropbox … — 저장소는 플러그인이 맡아요) ----
# 앱은 저장소를 몰라요. 사본 · 변경분을 만들어 주고(snapshot · changes), 받은 것으로 저장소 판을 다시 만들고(build), 이
# DB와 3-way로 합치고(merge), 저장소에 올린 · 받은 뒤 확정해요(commit).
# 주고받는 건 모두 gzip: 사본은 SQLite 파일(검색 색인 · 빈 공간 없이), 변경분은 한 줄에 하나씩인 JSON(아래
# _write_delta).
# 마지막으로 맞춘 판(base.db)과 그 판의 표시(id — 저장소의 버전) · 맞춘 표시(mark — DB의 remote_clean과 같으면 그 뒤 안
# 바뀜)는 <DB>-remote/<이름>/ 에 둬요 — DB 안에 두면 백업에 섞여 다른 기기로 가요.
# 모든 기기가 저장소 판의 항목 번호를 그대로 써요: 합칠 때 저장소 판에 이 기기의 변경을 얹고(merge), 그 결과로 이 DB를
# 바꿔요 → 다음 합치기도 번호가 맞아요.
# 맞춘 뒤 바뀐 항목은 DB의 트리거가 적어 둬요(changelog.py) → 바뀐 것 찾기 · 합치기 · 받기가 그 항목만 봐요. 기록이 없거나 맞춘 판과
# 어긋나면(처음 · 통째로 바꾼 뒤) 전체를 비교해요 — 결과는 같아요.
# 확정 전 파일 pending-<token>.*: db 사본 · gz 올릴 것 · delta 'base.db + gz가 새 기준' · tick 만들 때의 차수 · ids 맞춘 판에서 바뀐 항목
# 번호들(모르면 없음)
# 이 DB를 바꿀 때(commit apply)도 다른 곳만 고쳐요 — 다른 곳이 아주 많으면(처음 받는 기기) 통째로 바꿔요(_replace_live,
# 먼저 백업).
REMOTE_DIR = DB_PATH.parent / f"{DB_PATH.stem}-remote"


_REMOTE_KEY_RE = re.compile(r"[a-z0-9_-]{1,40}")


_REMOTE_TOKEN_RE = re.compile(r"[0-9a-f]{32}")


REMOTE_CONFLICT = txt("server.remote.conflict_local")


REMOTE_REPLACE_OVER = 200_000  # 이 DB와 다른 곳이 이보다 많으면 고치지 않고 통째로 바꿔요


_NODE_COLS = ("id", "parent_id", "position", "content", "collapsed", "created_at", "updated_at")


def _pd_skip(t: str = "") -> str:
    """plugin_data 조건: 판 번호는 기기마다 따로라 빼요"""
    return f"NOT ({t}plugin = 'core' AND {t}key = 'epoch')"


def _remote_dir(key: str) -> Path:
    if not _REMOTE_KEY_RE.fullmatch(key or ""):
        raise ValueError(txt("server.remote.bad_store"))
    d = REMOTE_DIR / key
    d.mkdir(parents=True, exist_ok=True)
    for old in d.glob("pending-*"):  # 확정하지 않은 사본은 하루 지나면 지워요
        if time.time() - old.stat().st_mtime > 86400:
            old.unlink(missing_ok=True)
    return d


def _remote_state(d: Path) -> dict[str, Any]:
    try:
        return json.loads((d / "state.json").read_text())
    except (OSError, ValueError):
        return {}


def _mark_clean(con: sqlite3.Connection, key: str, mark: str) -> str:
    """이 DB가 지금 저장소 key의 mark 판과 같다고 표시해요 — 그 뒤 바뀌면 트리거가 지워요 (remote_clean) → 바뀐 항목 기록의
    차수(changelog.tick). 부르는 쪽이 commit"""
    con.execute("INSERT OR REPLACE INTO remote_clean(key, mark) VALUES (?,?)", (key, mark))
    return changelog.tick(con)


def _clean_mark(key: str) -> str | None:
    r = db().execute("SELECT mark FROM remote_clean WHERE key=?", (key,)).fetchone()
    return r[0] if r else None


def _new_token() -> str:
    return uuid.uuid4().hex


def _pending(d: Path, src_path: Path | str, move: bool = False, token: str | None = None) -> str:
    """사본을 확정 전 자리(pending-<token>.db)에 두고 이름표(token)를 돌려줘요. 올릴 gzip은 pending-<token>.gz"""
    token = token or _new_token()
    (shutil.move if move else shutil.copyfile)(src_path, d / f"pending-{token}.db")
    return token


def _pending_path(d: Path, token: str, ext: str = "db") -> Path:
    p = d / f"pending-{token}.{ext}"
    if not _REMOTE_TOKEN_RE.fullmatch(token or "") or not p.exists():
        raise LookupError(txt("server.remote.no_snapshot"))
    return p


def _write_ids(d: Path, token: str, ids: Iterable[int]) -> None:
    (d / f"pending-{token}.ids").write_text(json.dumps(sorted(ids)))


def _read_ids(d: Path, token: str) -> list[int] | None:
    """그 판이 맞춘 판(base.db)과 다를 수 있는 항목 번호들 | None (모름 — 전체 사본에서 만들었어요)"""
    p = d / f"pending-{token}.ids"
    return json.loads(p.read_text()) if p.exists() else None


def _gzip_file(src: Path | str, dest: Path | str, chunk: int = 4 * 1024 * 1024) -> None:
    """gzip — 조각마다 따로 눌러 여러 코어로 (gzip 조각을 이어 붙인 파일도 그대로 풀려요). 140만 개 사본(350MB): 13초 →
    1초"""
    n = os.cpu_count() or 2
    with open(src, "rb") as i, open(dest, "wb") as o, ThreadPoolExecutor(n) as ex:
        window = []  # 앞선 조각부터 차례로 쓰고, 메모리에는 몇 조각만
        while True:
            b = i.read(chunk)
            if b:
                window.append(ex.submit(gzip.compress, b, 6))
            if window and (len(window) >= 2 * n or not b):
                o.write(window.pop(0).result())
            if not b and not window:
                break


def _has_table(con: sqlite3.Connection, name: str, schema: str = "main") -> bool:
    return (
        con.execute(f"SELECT 1 FROM {schema}.sqlite_master WHERE type='table' AND name=?", (name,)).fetchone()
        is not None
    )


_NODES_DIFFER = " OR ".join(f"n.{c} IS NOT o.{c}" for c in ("parent_id", "position", "content", "collapsed"))


def _local_changes(con: sqlite3.Connection, base: Path, since: int | None) -> list[int]:
    """맞춘 판(base) 뒤 이 DB(con)에서 바뀐 항목 번호들. since: 맞춘 차수 — 모르면(None) 전체를 비교해요"""
    if since is not None:
        return [r[0] for r in con.execute("SELECT id FROM remote_log WHERE n > ?", (since,))]
    con.execute("ATTACH ? AS o", (f"file:{base}?mode=ro",))
    return [
        r[0]
        for r in con.execute(
            f"SELECT n.id FROM main.nodes n LEFT JOIN o.nodes o ON o.id = n.id WHERE o.id IS NULL OR {_NODES_DIFFER} "
            "UNION ALL SELECT o.id FROM o.nodes o WHERE NOT EXISTS (SELECT 1 FROM main.nodes n WHERE n.id = o.id)"
        )
    ]


class Only(NamedTuple):
    """비교할 항목을 좁혀요: ids + 이 DB의 기록(log: 이 DB가 a인지 b(main)인지)에서 since 차수 뒤에 바뀐 것"""

    since: int | None = None
    log: str = "main"
    ids: Iterable[int] = ()


def _write_delta(
    a_path: Path | str, b_path: Path | str, out_gz: Path | str, limit: int | None = None, only: Only | None = None
) -> int | None:
    """a → b 변경분을 gzip JSON 줄로 out_gz에 써요 → 바뀐 줄 수. limit보다 많으면 쓰지 않고 None.
    only면 그 항목들만 비교해요 (나머지는 같다고 알 때 — 플러그인 데이터는 늘 다 봐요).
    줄: 첫 줄 {"v":1,"cols":[…],"seq":가장 큰 번호} · ["n", 항목 칸들…](넣거나 고침) · ["x", id](지움) · ["d", plugin,
    key, value] · ["dx", plugin, key]"""
    con = sqlite3.connect(f"file:{b_path}?mode=ro", uri=True)
    try:
        con.execute("ATTACH ? AS a", (f"file:{a_path}?mode=ro",))
        if only is not None:
            con.execute("CREATE TEMP TABLE touched (id INTEGER PRIMARY KEY)")
        con.execute("BEGIN")  # 기록과 항목을 같은 순간의 판에서 읽어요
        if only is not None:
            con.executemany("INSERT OR IGNORE INTO temp.touched VALUES (?)", ((i,) for i in only.ids))
            if only.since is not None:
                con.execute(
                    f"INSERT OR IGNORE INTO temp.touched SELECT id FROM {only.log}.remote_log WHERE n > ?", (only.since,)
                )
        cols = [
            c
            for c in _NODE_COLS
            if c in {r[1] for r in con.execute("PRAGMA main.table_info(nodes)")}
            and c in {r[1] for r in con.execute("PRAGMA a.table_info(nodes)")}
        ]
        differs = " OR ".join(f"n.{c} IS NOT o.{c}" for c in cols if c != "id")
        # CROSS JOIN: 바뀐 항목(적음)을 먼저 훑고 번호로 찾게
        new, old = (
            ("main.nodes n", "a.nodes o")
            if only is None
            else ("temp.touched t CROSS JOIN main.nodes n ON n.id = t.id", "temp.touched t CROSS JOIN a.nodes o ON o.id = t.id")
        )
        q_nodes = f"FROM {new} LEFT JOIN a.nodes o ON o.id = n.id WHERE o.id IS NULL OR {differs}"
        q_gone = f"FROM {old} WHERE NOT EXISTS (SELECT 1 FROM main.nodes n WHERE n.id = o.id)"
        pd = _has_table(con, "plugin_data") and _has_table(con, "plugin_data", "a")
        q_data = (
            f"FROM main.plugin_data n LEFT JOIN a.plugin_data o ON o.plugin = n.plugin AND o.key = n.key "
            f"WHERE (o.plugin IS NULL OR o.value IS NOT n.value) AND {_pd_skip('n.')}"
        )
        q_dgone = (
            f"FROM a.plugin_data o WHERE {_pd_skip('o.')} "
            "AND NOT EXISTS (SELECT 1 FROM main.plugin_data n WHERE n.plugin = o.plugin AND n.key = o.key)"
        )
        seq = (
            con.execute("SELECT seq FROM main.sqlite_sequence WHERE name='nodes'").fetchone()
            if _has_table(con, "sqlite_sequence")
            else None
        )

        def line(o: Any) -> bytes:
            return (json.dumps(o, ensure_ascii=False) + "\n").encode()

        queries = [("n", f"SELECT {', '.join('n.' + c for c in cols)} {q_nodes}"), ("x", f"SELECT o.id {q_gone}")]
        if pd:
            queries += [("d", f"SELECT n.plugin, n.key, n.value {q_data}"), ("dx", f"SELECT o.plugin, o.key {q_dgone}")]
        count = 0  # 세면서 바로 써요 (먼저 세고 다시 읽으면 두 배 걸려요) — limit을 넘으면 그만두고 지워요
        with gzip.open(out_gz, "wb", compresslevel=6) as out:
            out.write(line({"v": 1, "cols": cols, "seq": seq[0] if seq else None}))
            for tag, q in queries:
                for r in con.execute(q):
                    count += 1
                    if limit is not None and count > limit:
                        break
                    out.write(line([tag, *r]))
                if limit is not None and count > limit:
                    break
        return None if limit is not None and count > limit else count  # 넘었으면 쓰다 만 파일 — 부르는 쪽이 지워요
    finally:
        con.close()


def _apply_delta(con: sqlite3.Connection, gz_path: Path | str, ids: set[int] | None = None) -> int:
    """_write_delta로 만든 변경분을 con(트랜잭션 안 · 외래 키 꺼 둠)에 적용 → 적용한 줄 수. 형식이 틀리면 ValueError.
    ids를 주면 건드린 항목 번호를 거기에 더해요"""
    have = {r[1] for r in con.execute("PRAGMA table_info(nodes)")}
    pd = _has_table(con, "plugin_data")
    n = 0
    try:
        with gzip.open(gz_path, "rt", encoding="utf-8") as f:
            head = json.loads(f.readline() or "null")
            if not isinstance(head, dict) or head.get("v") != 1 or "id" not in head.get("cols", []):
                raise ValueError(txt("server.remote.not_changes"))
            cols = head["cols"]
            id_at = 1 + cols.index("id")
            keep = [i for i, c in enumerate(cols) if c in have and c in _NODE_COLS]
            use = [cols[i] for i in keep]
            upsert = (
                f"INSERT INTO nodes({', '.join(use)}) VALUES ({', '.join('?' * len(use))}) "
                f"ON CONFLICT(id) DO UPDATE SET {', '.join(f'{c}=excluded.{c}' for c in use if c != 'id')}"
            )
            batch: list[Any] = []

            def flush() -> None:
                if batch:
                    con.executemany(upsert, batch)
                    batch.clear()

            for raw in f:
                row = json.loads(raw)
                kind = row[0]
                if ids is not None and kind in ("n", "x"):
                    ids.add(row[id_at] if kind == "n" else row[1])
                if kind == "n":
                    batch.append(tuple(row[1 + i] for i in keep))
                    if len(batch) >= 5000:
                        flush()
                    n += 1
                    continue
                flush()
                if kind == "x":
                    con.execute("DELETE FROM nodes WHERE id=?", (row[1],))
                elif kind == "d" and pd:
                    con.execute(
                        "INSERT OR REPLACE INTO plugin_data(plugin, key, value) VALUES (?,?,?)", tuple(row[1:4])
                    )
                elif kind == "dx" and pd:
                    con.execute("DELETE FROM plugin_data WHERE plugin=? AND key=?", tuple(row[1:3]))
                else:
                    continue
                n += 1
            flush()
    except (OSError, EOFError, json.JSONDecodeError, IndexError, TypeError) as e:
        raise ValueError(txt("server.remote.bad_changes_read", e=e)) from e
    if (
        head.get("seq")
        and _has_table(con, "sqlite_sequence")  # 지운 번호도 다시 쓰지 않게 가장 큰 번호를 이어받아요
        and con.execute("UPDATE sqlite_sequence SET seq = MAX(seq, ?) WHERE name='nodes'", (head["seq"],)).rowcount == 0
    ):
        con.execute("INSERT INTO sqlite_sequence(name, seq) VALUES ('nodes', ?)", (head["seq"],))
    return n


def _apply_delta_file(db_path: Path | str, gz_path: Path | str, ids: set[int] | None = None) -> int:
    con = sqlite3.connect(db_path, isolation_level=None)
    try:
        con.execute("PRAGMA foreign_keys = OFF")
        con.execute("BEGIN IMMEDIATE")
        try:
            n = _apply_delta(con, gz_path, ids)
            con.execute("COMMIT")
        except Exception:
            con.execute("ROLLBACK")
            raise
        return n
    finally:
        con.close()


def _check_db(path: Path | str) -> int:
    """저장소에서 받은 사본이 이 앱의 DB인지 — 아니면 ValueError"""
    with open(path, "rb") as fh:
        if fh.read(16) != b"SQLite format 3\x00":
            raise ValueError(txt("server.remote.not_sqlite"))
    try:
        con = sqlite3.connect(f"file:{path}?mode=ro", uri=True)
        try:
            if not {"id", "parent_id", "position", "content"} <= {
                r[1] for r in con.execute("PRAGMA table_info(nodes)")
            }:
                raise ValueError(txt("server.remote.not_our_db"))
            if con.execute("PRAGMA quick_check").fetchone()[0] != "ok":
                raise ValueError(txt("server.remote.db_corrupt"))
            return con.execute("SELECT COUNT(*) FROM nodes").fetchone()[0]
        finally:
            con.close()
    except sqlite3.DatabaseError as e:
        raise ValueError(txt("server.remote.db_unreadable")) from e


def _save_upload(f: FileStorage, dest: Path | str, gunzip: bool = True) -> None:
    """올린 파일 → dest (gzip이면 풀어서)"""
    head = f.stream.read(2)
    f.stream.seek(0)
    if gunzip and head == b"\x1f\x8b":
        with gzip.GzipFile(fileobj=f.stream) as i, open(dest, "wb") as o:
            shutil.copyfileobj(i, o, 1024 * 1024)
    else:
        f.save(dest)


def _merge_plugin_rows(m: sqlite3.Connection, local_path: Path | str, base_path: Path | str) -> int:
    """플러그인 데이터 3-way: 이 기기에서만 바꾼 칸은 이 기기 것으로 (저장소 쪽도 바꿨으면 저장소 것 — 북마크 같은
    기록은 _merge_plugin_data가 더해요)"""

    def rows(path: Path | str) -> dict[tuple[str, str], str]:
        con = sqlite3.connect(f"file:{path}?mode=ro", uri=True)
        try:
            return {(a, b): v for a, b, v in con.execute("SELECT plugin, key, value FROM plugin_data")}
        except sqlite3.Error:
            return {}
        finally:
            con.close()

    L, B = rows(local_path), rows(base_path)
    M = {(a, b): v for a, b, v in m.execute("SELECT plugin, key, value FROM plugin_data")}
    n = 0
    for k in set(L) | set(B):
        if k == ("core", "epoch"):
            continue
        lv, bv = L.get(k), B.get(k)
        if lv == bv or M.get(k) != bv:
            continue
        if lv is None:
            m.execute("DELETE FROM plugin_data WHERE plugin=? AND key=?", k)
        else:
            m.execute("INSERT OR REPLACE INTO plugin_data(plugin, key, value) VALUES (?,?,?)", (*k, lv))
        n += 1
    return n


def _remote_call(fn: Callable[..., ResponseReturnValue]) -> Callable[..., ResponseReturnValue]:
    @functools.wraps(fn)
    def wrap(key: str, *a: Any, **kw: Any) -> ResponseReturnValue:
        try:
            return fn(_remote_dir(key), *a, **kw)
        except ValueError as e:
            return jsonify(error=str(e)), 400
        except LookupError as e:
            return jsonify(error=str(e)), 404
        except sqlite3.Error as e:
            return jsonify(error=txt("server.remote.db_failed", e=e)), 500

    return wrap


def _files_of(path: Path | str) -> list[str]:
    """그 판의 글이 쓰는 첨부 이름들 — 저장소에서 받을 첨부를 고를 때 (안 쓰는 첨부는 받지 않게)"""
    con = sqlite3.connect(f"file:{path}?mode=ro", uri=True)
    con.row_factory = sqlite3.Row
    try:
        return sorted(_used_files(con))
    finally:
        con.close()


def _count_nodes(path: Path | str) -> int:
    con = sqlite3.connect(f"file:{path}?mode=ro", uri=True)
    try:
        return con.execute("SELECT COUNT(*) FROM nodes").fetchone()[0]
    finally:
        con.close()


def _since(d: Path) -> int | None:
    """맞춘 판(base.db · state.json)과 이어지는 바뀐 항목 기록의 차수 | None (모름 → 전체 비교)"""
    return changelog.since(db(), d.name, _remote_state(d).get("mark"))


def _tmp_db() -> str:
    fd, tmp = tempfile.mkstemp(suffix=".db")
    os.close(fd)
    return tmp


@app.get("/api/remote/<key>")
@_remote_call
def remote_status(d: Path) -> ResponseReturnValue:
    """{ synced: 마지막으로 맞춘 저장소 버전 | null, changed: 그 뒤 이 DB가 바뀌었는지, base: 맞춘 판이 남아 있는지 }"""
    st = _remote_state(d)
    if not st.get("id"):
        return jsonify(synced=None, changed=None, base=False)
    return jsonify(synced=st["id"], changed=_clean_mark(d.name) != st.get("mark"), base=(d / "base.db").exists())


@app.post("/api/remote/<key>/snapshot")
@_remote_call
def remote_snapshot(d: Path) -> ResponseReturnValue:
    """{ of: 'live'(기본) | 'base' } → 그 판의 사본 { token, size } — GET …/pending/<token> 이 gzip 사본.
    live는 올린 뒤 commit(token, 새 버전)으로 확정해요. base(마지막으로 맞춘 판)는 저장소를 정리할 때(새 사본으로 갈음)
    올리기만"""
    of = (request.get_json(silent=True) or {}).get("of", "live")
    token = _new_token()
    if of == "base":
        if not (d / "base.db").exists():
            raise LookupError(txt("server.remote.no_base"))
        _pending(d, d / "base.db", token=token)
    else:
        con = db()
        at = _mark_clean(con, d.name, token)  # 사본을 뜨기 전에 — 그사이 고치면 지워져서 다음에 다시 올려요
        con.commit()
        (d / f"pending-{token}.tick").write_text(at)
        _pending(d, _snapshot_db(), move=True, token=token)
    _gzip_file(d / f"pending-{token}.db", d / f"pending-{token}.gz")
    return jsonify(token=token, size=os.path.getsize(d / f"pending-{token}.gz"))


@app.post("/api/remote/<key>/changes")
@_remote_call
def remote_changes(d: Path) -> ResponseReturnValue:
    """마지막으로 맞춘 판 → 지금 DB의 변경분 { token, size, count } — GET …/pending/<token> 이 gzip 변경분.
    올린 뒤 commit(token, 새 버전)으로 확정하면 '맞춘 판 + 이 변경분'이 새 기준이 돼요 (count 0이면 올릴 필요 없어요)"""
    base = d / "base.db"
    if not base.exists():
        raise LookupError(txt("server.remote.no_base"))
    token = _new_token()
    gz = d / f"pending-{token}.gz"
    since = _since(d)
    con = db()
    at = _mark_clean(con, d.name, token)  # 비교하기 전에 — 그사이 고치면 지워져서 다음에 다시 올려요
    con.commit()
    (d / f"pending-{token}.tick").write_text(at)
    count = _write_delta(base, DB_PATH, gz, only=None if since is None else Only(since))
    (
        d / f"pending-{token}.delta"
        # 확정할 때 맞춘 판에 이 변경분을 바로 얹어요 (맞춘 판을 복사하지 않아요 — 휴대폰에선 수백 MB 복사가 몇 초)
    ).touch()
    return jsonify(token=token, size=os.path.getsize(gz), count=count)


@app.get("/api/remote/<key>/pending/<token>")
@_remote_call
def remote_pending(d: Path, token: str) -> ResponseReturnValue:
    """올릴 gzip (snapshot · changes · merge가 만든 것)"""
    return send_file(_pending_path(d, token, "gz"), mimetype="application/gzip")


@app.post("/api/remote/<key>/build")
@_remote_call
def remote_build(d: Path) -> ResponseReturnValue:
    """저장소 판을 이 기기에서 다시 만들어요 → { token, count(항목 수), files(그 판이 쓰는 첨부 이름들) }
    multipart: snapshot=저장소의 gzip 사본(없으면 마지막으로 맞춘 판에서 시작) · changes=그 뒤 변경분들(gzip, 차례대로
    여러 개)
    그다음 commit(token, 버전, { apply: true })(받기) 또는 merge(token)(양쪽 다 바뀜)"""
    snap, changes = request.files.get("snapshot"), request.files.getlist("changes")
    tmp = _tmp_db()
    ids: set[int] = set()  # 변경분들이 건드린 항목
    try:
        if snap is not None:
            _save_upload(snap, tmp)
            _check_db(tmp)
        elif (d / "base.db").exists():
            shutil.copyfile(d / "base.db", tmp)
        else:
            raise LookupError(txt("server.remote.no_base_snapshot"))
        for f in changes:
            fd, gz = tempfile.mkstemp(suffix=".gz")
            os.close(fd)
            try:
                _save_upload(f, gz, gunzip=False)
                _apply_delta_file(tmp, gz, ids)
            finally:
                os.unlink(gz)
        count, files = _count_nodes(tmp), _files_of(tmp)
        token = _pending(d, tmp, move=True)
        if snap is None:
            _write_ids(d, token, ids)
        return jsonify(token=token, count=count, files=files)
    finally:
        if os.path.exists(tmp):
            os.unlink(tmp)


def _record_touched(con: sqlite3.Connection) -> None:
    """이 연결로 바꾸는 항목 번호를 temp.touched에 모아요 (연결을 닫으면 없어져요)"""
    con.execute("CREATE TEMP TABLE touched (id INTEGER PRIMARY KEY)")
    for ev, ref in (("INSERT", "new"), ("DELETE", "old"), ("UPDATE", "new")):
        con.execute(
            f"CREATE TEMP TRIGGER touched_{ev.lower()} AFTER {ev} ON main.nodes "
            f"BEGIN INSERT OR IGNORE INTO touched VALUES ({ref}.id); END"
        )


@app.post("/api/remote/<key>/merge")
@_remote_call
def remote_merge(d: Path) -> ResponseReturnValue:
    """{ token: build로 만든 저장소 판 } → 그 판에 '마지막으로 맞춘 판 뒤 이 기기에서 바꾼 것'을 얹은 판 { token, size,
    count, added, updated, …, files(합친 판이 쓰는 첨부 이름들) }
    GET …/pending/<새 token> 이 저장소 판 → 합친 판의 gzip 변경분 (올린 뒤 commit(새 token, 새 버전, { apply: true })).
    저장소 판의 번호를 그대로 써요. 양쪽에서 같은 항목의 글을 고쳤으면 저장소 글은 그대로, 바로 아래에 이 기기 글을 '⚠
    충돌' 항목으로"""
    base = d / "base.db"
    if not base.exists():
        return jsonify(error=txt("server.remote.no_base_merge")), 409
    built = str((request.get_json(silent=True) or {}).get("token") or "")
    remote, ids = _pending_path(d, built), _read_ids(d, built)
    since = _since(d)
    token = _new_token()
    out, gz = d / f"pending-{token}.db", d / f"pending-{token}.gz"
    shutil.copyfile(remote, out)
    local, was = (sqlite3.connect(f"file:{p}?mode=ro", uri=True) for p in (DB_PATH, base))
    m = sqlite3.connect(out)
    try:
        for con in (local, was):
            con.execute("BEGIN")  # 합치는 동안 고쳐도 같은 순간의 판을 읽어요
        m.execute(
            "CREATE TABLE IF NOT EXISTS plugin_data (plugin TEXT, key TEXT, value TEXT, PRIMARY KEY (plugin, key))"
        )
        _record_touched(m)
        info = sync_merge.merge(
            m,
            local,
            was,
            _local_changes(local, base, since),
            label=txt("server.remote.this_device"),
            conflict_prefix=REMOTE_CONFLICT,
        )
        merged = {r[0] for r in m.execute("SELECT id FROM temp.touched")}
        info["settings"] = _merge_plugin_rows(m, DB_PATH, base)
        info["records"] = _merge_plugin_data(m, DB_PATH)
        m.commit()
    finally:
        for con in (local, was, m):
            con.close()
    count = _write_delta(remote, out, gz, only=Only(ids=merged))
    if ids is not None:
        _write_ids(d, token, merged.union(ids))
    return jsonify(token=token, size=os.path.getsize(gz), count=count, files=_files_of(out), **info)


@app.post("/api/remote/<key>/commit")
@_remote_call
def remote_commit(d: Path) -> ResponseReturnValue:
    """{ token, id, apply, backup } — 그 판이 저장소의 id 버전과 같다고 적어요 (다음 맞추기의 기준).
    apply면 먼저 이 DB를 그 판으로 — 다른 곳만 고치고(많으면 통째로 바꾸고, 먼저 백업), 열린 화면은 새로고침해요.
    backup이면 고치기만 할 때도 먼저 지금 DB를 <DB>-before-remote-<시각>.db로 (이 기기의 맞추지 않은 글을 버릴 때)"""
    body = request.get_json(silent=True) or {}
    rid, token = body.get("id"), str(body.get("token") or "")
    if not isinstance(rid, str) or not rid or len(rid) > 200:
        return jsonify(error=txt("server.remote.bad_version")), 400
    if (
        not body.get("apply") and _REMOTE_TOKEN_RE.fullmatch(token) and (d / f"pending-{token}.delta").exists()
    ):  # changes: 맞춘 판 + 변경분
        _apply_delta_file(d / "base.db", _pending_path(d, token, "gz"))
        p = d / "base.db"
    else:
        p = _pending_path(d, token)
    out: dict[str, Any] = {}
    reload_others, origin = False, None
    tick = d / f"pending-{token}.tick"
    at = tick.read_text() if tick.exists() else ""  # 이 차수까지 맞췄어요 (apply면 아래에서 새로)
    if body.get("apply"):
        fd, gz = tempfile.mkstemp(suffix=".gz")
        os.close(fd)
        try:
            since, ids = _since(d), _read_ids(d, token)
            # 둘 다 맞춘 판에서 출발했으니, 이 DB에서 바뀐 것과 그 판에서 바뀐 것만 다를 수 있어요
            only = None if since is None or ids is None else Only(since, "a", ids)
            n = _write_delta(DB_PATH, p, gz, limit=REMOTE_REPLACE_OVER, only=only)
            if n is None:  # 처음 받는 기기처럼 거의 다 다르면 통째로
                src = sqlite3.connect(f"file:{p}?mode=ro", uri=True)
                src.row_factory = sqlite3.Row
                cols = {r["name"] for r in src.execute("PRAGMA table_info(nodes)")}
                out["count"], out["backup"] = _replace_live(src, cols, str(p), prefix="before-remote", keep=1)
                con = db()
                at = _mark_clean(con, d.name, token)
                con.commit()
            else:
                live = sqlite3.connect(DB_PATH, timeout=30, isolation_level=None)
                try:
                    if body.get("backup"):
                        out["backup"] = _backup_live(live, "before-remote", keep=1)
                    live.execute("PRAGMA foreign_keys = OFF")
                    live.execute("BEGIN IMMEDIATE")
                    try:
                        out["changed"] = _apply_delta(live, gz)
                        at = _mark_clean(live, d.name, token)
                        store._epoch = _new_epoch(
                            live
                        )  # 미리 받아 둔 항목 번호가 받은 항목과 겹치지 않게 열린 화면은 새로고침
                        live.execute("COMMIT")
                    except Exception:
                        live.execute("ROLLBACK")
                        raise
                finally:
                    live.close()
                reload_others, origin = True, request.headers.get("X-Client-Id")
        finally:
            os.unlink(gz)
    if p != d / "base.db":
        os.replace(p, d / "base.db")
    (d / "state.json").write_text(
        json.dumps({"id": rid, "mark": token, "at": datetime.now().isoformat(timespec="seconds")})
    )
    con = db()
    changelog.seen(con, d.name, token, at)
    con.commit()
    for old in d.glob("pending-*"):
        old.unlink(missing_ok=True)
    resp = jsonify(ok=True, **out)
    if reload_others:  # 열린 화면에 새로고침 신호는 이 답을 보낸 뒤에 (먼저 보내면 새로고침에 이 답이 끊겨요)
        resp.call_on_close(lambda: _bump(origin))
    return resp
