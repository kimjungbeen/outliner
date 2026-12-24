"""가져오기 · 내보내기 — 개요 글 · DB 파일 · 첨부 묶음"""

from __future__ import annotations

import json
import os
import re
import shutil
import sqlite3
import tempfile
import zipfile
from collections.abc import Iterator
from datetime import datetime
from pathlib import Path
from typing import Any

from flask import Response, g, jsonify, request, send_file
from flask.typing import ResponseReturnValue

from . import changelog, store
from .config import ATTACH_EXT, ATTACH_LIMIT, DB_PATH, FILES_DIR, OTHER_EXT
from .files import FILE_NAME_RE, FILE_URL_RE, _store_attachment
from .live import _bump
from .store import _migrate_prefs, _new_epoch, _where, db, init_db
from .text import txt
from .web import app

# ---- DB 파일 가져오기 (내보내기의 'DB 파일 전체 백업'과 짝) ----
ZIP_FILE_RE = re.compile(r"files/([0-9a-f]{24}\.([a-z0-9]{2,4}))")


def _unpack_full_backup(ztmp: str) -> tuple[str, list[str]]:
    """전체 백업 ZIP → (DB 임시 경로, 첨부 이름 목록). ZIP 안의 경로는 정해진 모양만 받아요 (다른 폴더로 빠져나가는
    이름은 무시)."""
    try:
        z = zipfile.ZipFile(ztmp)
    except zipfile.BadZipFile as e:
        raise ValueError(txt("server.transfer.bad_zip")) from e
    with z:
        if "outliner.db" not in z.namelist():
            g.files_zip = (
                True  # 백업이 아닌 ZIP — 첨부 파일 ZIP이면 /api/import/files로 (가져오기가 알아서 그쪽으로 보내요)
            )
            raise ValueError(txt("server.transfer.not_backup"))
        fd, tmp = tempfile.mkstemp(suffix=".db")
        with os.fdopen(fd, "wb") as out, z.open("outliner.db") as src:
            shutil.copyfileobj(src, out, 1024 * 1024)
        files = [n for n in z.namelist() if (m := ZIP_FILE_RE.fullmatch(n)) and m.group(2) in ATTACH_EXT]
    return tmp, files


def _extract_attachments(ztmp: str, names: list[str]) -> int:
    """전체 백업 ZIP의 첨부를 첨부 폴더로. 이름이 내용 해시라 이미 있는 파일은 같은 파일이에요 → 건너뛰어요. 반환: 새로
    넣은 개수"""
    FILES_DIR.mkdir(parents=True, exist_ok=True)
    added = 0
    with zipfile.ZipFile(ztmp) as z:
        for n in names:
            dest = FILES_DIR / n.split("/", 1)[1]
            if dest.exists():
                continue
            part = dest.with_suffix(dest.suffix + ".part")
            with z.open(n) as src, open(part, "wb") as out:
                shutil.copyfileobj(src, out, 1024 * 1024)
            os.replace(part, dest)
            added += 1
    return added


def _open_uploaded_db() -> tuple[Any, Any]:
    """올린 .db (또는 전체 백업 .zip) 를 임시 파일로 받아 검사하고 읽기 전용으로 열어요.
    반환: ((연결, 컬럼들), 임시 경로) — 잘못된 파일이면 (None, 오류 메시지). ZIP이면 g.zip = (ZIP 경로, 첨부 이름들)"""
    f = request.files.get("file")
    if f is None or not f.filename:
        return None, txt("server.transfer.no_file")
    fd, tmp = tempfile.mkstemp(suffix=".db")
    os.close(fd)
    f.save(tmp)
    try:
        with open(tmp, "rb") as fh:
            head = fh.read(16)
        if head.startswith(b"PK\x03\x04"):
            ztmp = tmp
            tmp, names = _unpack_full_backup(ztmp)
            g.zip = (ztmp, names)
            with open(tmp, "rb") as fh:
                head = fh.read(16)
        if head != b"SQLite format 3\x00":
            raise ValueError(txt("server.transfer.not_sqlite"))
        src = sqlite3.connect(f"file:{tmp}?mode=ro", uri=True)
        src.row_factory = sqlite3.Row
        cols = {r["name"] for r in src.execute("PRAGMA table_info(nodes)")}
        if not {"id", "parent_id", "position", "content"} <= cols:
            raise ValueError(txt("server.transfer.not_our_db"))
        if src.execute("PRAGMA quick_check").fetchone()[0] != "ok":
            raise ValueError(txt("server.transfer.db_corrupt"))
        return (src, cols), tmp
    except (sqlite3.DatabaseError, ValueError) as e:
        os.unlink(tmp)
        return None, str(e) if isinstance(e, ValueError) else txt("server.transfer.db_unreadable")


@app.post("/api/import/files")
def import_files_zip() -> ResponseReturnValue:
    """첨부 파일 ZIP(file 창의 '내려받기'로 여럿 받은 것 · 첨부 전체 ZIP 등)을 풀어 첨부 폴더로.
    ZIP 안의 이미지 · 영상 · 오디오 · PDF만 (폴더 안에 있어도), 다른 파일은 건너뛰어요. 이름이 내용 해시라 이미 있는
    파일은 같은 것을 써요.
    반환: files=[{url, markdown, name, kind}], skipped=건너뛴 개수"""
    f = request.files.get("file")
    if f is None or not f.filename:
        return jsonify(error=txt("server.transfer.no_file")), 400
    fd, tmp = tempfile.mkstemp(suffix=".zip")
    os.close(fd)
    f.save(tmp)
    out, skipped = [], 0
    try:
        with zipfile.ZipFile(tmp) as z:
            for info in z.infolist():
                base = Path(info.filename).name
                ext = base.rsplit(".", 1)[-1].lower() if "." in base else ""
                if info.is_dir() or base.startswith(".") or "__MACOSX" in info.filename:
                    continue
                if ext not in ATTACH_EXT or ext == OTHER_EXT:  # 보기가 있는 파일만 (.bin은 보기가 없는 첨부의 저장 이름이에요)
                    skipped += 1
                    continue
                with z.open(info) as src:
                    out.append(_store_attachment(src, base, ext, ATTACH_LIMIT))
    except zipfile.BadZipFile:
        return jsonify(error=txt("server.transfer.bad_zip")), 400
    except ValueError as e:
        return jsonify(error=str(e)), 413
    finally:
        os.unlink(tmp)
    return jsonify(files=out, skipped=skipped)


@app.post("/api/import/db")
def import_db() -> ResponseReturnValue:
    """.db 또는 전체 백업 .zip. ZIP이면 DB 처리가 끝난 뒤(미리보기가 아닐 때) 첨부 파일도 넣고, 응답에
    files·files_added를 붙여요."""
    g.zip = None
    resp: Any = _import_db()
    z = g.get("zip")
    if z:
        ztmp, names = z
        try:
            status = resp[1] if isinstance(resp, tuple) else 200
            body = (resp[0] if isinstance(resp, tuple) else resp).get_json()
            if status == 200 and not body.get("error"):
                body["files"] = len(names)
                if not body.get("dry_run"):
                    body["files_added"] = _extract_attachments(ztmp, names)
                resp = jsonify(body)
        finally:
            if os.path.exists(ztmp):
                os.unlink(ztmp)
    return resp


def _merge_plugin_data(live: sqlite3.Connection, src_path: Path | str) -> int:
    """합치기 때 가져온 DB의 기록도 더해요: PDF · 이미지 · 오디오 · 영상 북마크(같은 id는 여기 것 유지) · 구간 반복(같은
    구간은 하나로) · 재생 위치(여기 없는 곡만) · 접은 PDF · 이미지 마크업.
    한쪽에서 지운 기록은 지워지지 않아요 (더하기만). 더한 개수를 돌려줘요."""
    try:
        src = sqlite3.connect(f"file:{src_path}?mode=ro", uri=True)
    except sqlite3.Error:
        return 0
    try:
        if not src.execute("SELECT 1 FROM sqlite_master WHERE name='plugin_data'").fetchone():
            return 0
        theirs = dict(
            src.execute(
                "SELECT key, value FROM plugin_data WHERE plugin='core' AND key IN "
                "('pdf_marks','doc_marks','sheet_marks','img_marks','media_marks',"
                "'media_loops','media_pos','pdf_folded','img_ink','doc_ink','raw_edit')"
            )
        )
    except sqlite3.Error:
        return 0
    finally:
        src.close()
    added = 0
    for key, raw in theirs.items():
        try:
            other = json.loads(raw)
        except (TypeError, ValueError):
            continue
        r = live.execute("SELECT value FROM plugin_data WHERE plugin='core' AND key=?", (key,)).fetchone()
        try:
            mine = json.loads(r[0]) if r else None
        except (TypeError, ValueError):
            mine = None
        if key == "pdf_folded":
            if not isinstance(other, list):
                continue
            mine = mine if isinstance(mine, list) else []
            new = [u for u in other if u not in mine]
            mine += new
            added += len(new)
        else:
            if not isinstance(other, dict):
                continue
            mine = mine if isinstance(mine, dict) else {}
            for url, v in other.items():
                # 재생 위치 · 마크업(원본 + 그린 것) · RAW 보정값: 여기 없는 것만
                if key in ("media_pos", "img_ink", "raw_edit"):
                    if url not in mine and isinstance(v, dict):
                        mine[url] = v
                        added += 1
                    continue
                if not isinstance(v, list):
                    continue
                got = mine.get(url)
                cur: list[Any] = got if isinstance(got, list) else []
                for item in v:
                    if not isinstance(item, dict):
                        continue
                    if key in (
                        "pdf_marks",
                        "doc_marks",
                        "sheet_marks",
                        "img_marks",
                        "media_marks",
                        "doc_ink",
                    ):  # doc_ink: Word 문서 마크업 (그은 것마다 id)
                        dup = any(isinstance(x, dict) and x.get("id") == item.get("id") for x in cur)
                    else:
                        dup = any(
                            isinstance(x, dict)
                            and abs((x.get("a") or 0) - (item.get("a") or 0)) < 0.3
                            and abs((x.get("b") or 0) - (item.get("b") or 0)) < 0.3
                            for x in cur
                        )
                    if not dup:
                        cur.append(item)
                        added += 1
                if key == "media_loops":
                    cur.sort(key=lambda x: (x.get("a") or 0, x.get("b") or 0))
                if cur:
                    mine[url] = cur
        live.execute(
            "INSERT OR REPLACE INTO plugin_data(plugin, key, value) VALUES ('core',?,?)", (key, json.dumps(mine))
        )
    return added


def _backup_live(live: sqlite3.Connection, prefix: str, keep: int = 0) -> str:
    """지금 DB를 <DB>-<prefix>-<시각>.db로 통째로 안전 복사 → 그 이름. keep이면 최근 것만 남겨요"""
    path = DB_PATH.parent / f"{DB_PATH.stem}-{prefix}-{datetime.now().strftime('%Y%m%d-%H%M%S')}.db"
    dst = sqlite3.connect(path)
    live.backup(dst)
    dst.close()
    if keep:
        for old in sorted(DB_PATH.parent.glob(f"{DB_PATH.stem}-{prefix}-*.db"))[:-keep]:
            old.unlink(missing_ok=True)
    return path.name


def _replace_live(
    src: sqlite3.Connection, cols: set[str], tmp: str, prefix: str = "before-import", keep: int = 0
) -> tuple[int, str]:
    """지금 DB의 내용을 src(읽기 전용 연결 · 컬럼들 · 그 파일 경로)로 통째로 바꿔요 — 먼저 지금 DB를
    <DB>-<prefix>-<시각>.db로 백업. → (항목 수, 백업 이름)"""
    live = sqlite3.connect(DB_PATH, timeout=30)
    try:
        backup_name = _backup_live(live, prefix)  # 지금 DB를 통째로 안전 복사
        # 파일을 덮어쓰지 않고 '내용'을 옮겨요: 우리 표·색인·번호표가 그대로 유지되고, 다른 앱에서 만든 DB도 안전해요
        live.execute("PRAGMA foreign_keys = OFF")
        use = [
            k for k in ("id", "parent_id", "position", "content", "collapsed", "created_at", "updated_at") if k in cols
        ]
        live.execute("BEGIN IMMEDIATE")
        changelog.forget(live)
        live.execute("DELETE FROM nodes")  # 색인은 트리거가 함께 비워요
        cur = src.execute(f"SELECT {', '.join(use)} FROM nodes ORDER BY id")
        while batch := cur.fetchmany(5000):
            live.executemany(
                f"INSERT INTO nodes({', '.join(use)}) VALUES ({', '.join('?' * len(use))})", [tuple(r) for r in batch]
            )
        if src.execute("SELECT 1 FROM sqlite_master WHERE name='plugin_data'").fetchone():
            live.execute("DELETE FROM plugin_data")
            live.executemany(
                "INSERT OR REPLACE INTO plugin_data(plugin, key, value) VALUES (?,?,?)",
                [tuple(r) for r in src.execute("SELECT plugin, key, value FROM plugin_data")],
            )
        _migrate_prefs(live)
        seq = (
            src.execute("SELECT seq FROM sqlite_sequence WHERE name='nodes'").fetchone()
            if src.execute("SELECT 1 FROM sqlite_master WHERE name='sqlite_sequence'").fetchone()
            else None
        )
        if seq:  # 지운 번호도 다시 쓰지 않도록 '지금까지 쓴 가장 큰 번호'를 이어받아요
            live.execute("UPDATE sqlite_sequence SET seq = MAX(seq, ?) WHERE name='nodes'", (seq[0],))
        live.commit()
        store._epoch = _new_epoch(live)
        live.commit()
    finally:
        live.close()
    src.close()
    init_db()  # 빠진 표·색인 보충
    _bump(request.headers.get("X-Client-Id"))
    n = db().execute("SELECT COUNT(*) FROM nodes").fetchone()[0]
    if keep:  # 자주 바꾸는 길(바깥 저장소와 맞추기)은 최근 것만 남겨요
        for old in sorted(DB_PATH.parent.glob(f"{DB_PATH.stem}-{prefix}-*.db"))[:-keep]:
            old.unlink(missing_ok=True)
    return n, backup_name


def _import_db() -> ResponseReturnValue:
    """multipart: file=.db, mode=append(기본: 그 DB의 항목들을 parent_id 아래 맨 끝에 붙여요) | replace(현재 DB 전체를
    교체, 먼저 자동 백업) | check(읽을 수 있는지만 — 바꾸지 않아요)"""
    mode = request.form.get("mode", "append")
    opened, tmp = _open_uploaded_db()
    if opened is None:
        return jsonify(error=tmp, files_zip=bool(g.get("files_zip"))), 400
    src, cols = opened
    try:
        if mode == "check":
            return jsonify(mode="check", dry_run=True)
        if mode == "replace":
            n, backup = _replace_live(src, cols, tmp)
            return jsonify(mode="replace", count=n, backup=backup)
        # 아래에 붙이기: 새 번호를 매겨 부모→자식 순서로 복사 (id가 겹쳐도 안전)
        rows = src.execute(
            f"SELECT id, parent_id, position, content, {'collapsed' if 'collapsed' in cols else '0 AS collapsed'} "
            "FROM nodes ORDER BY position, id"
        ).fetchall()
        kids: dict[Any, list[Any]] = {}
        ids = {r["id"] for r in rows}
        for r in rows:
            kids.setdefault(r["parent_id"] if r["parent_id"] in ids else None, []).append(r)
        con = db()
        target = request.form.get("parent_id", type=int)
        w, a = _where(target)
        base = con.execute(f"SELECT COALESCE(MAX(position), -1) + 1 FROM nodes WHERE {w}", a).fetchone()[0]
        count, seen = 0, set()
        stack = [(r, target, base + i) for i, r in enumerate(kids.get(None, []))][::-1]
        while stack:
            r, parent, pos = stack.pop()
            if r["id"] in seen:
                continue
            seen.add(r["id"])
            new = con.execute(
                "INSERT INTO nodes(parent_id, position, content, collapsed) VALUES (?,?,?,?)",
                (parent, pos, r["content"] or "", int(bool(r["collapsed"]))),
            ).lastrowid
            count += 1
            stack.extend((c, new, i) for i, c in reversed(list(enumerate(kids.get(r["id"], [])))))
        records = _merge_plugin_data(con, tmp)
        con.commit()
        return jsonify(mode="append", count=count, records=records)
    except sqlite3.Error as e:
        return jsonify(error=txt("server.transfer.import_failed", e=e)), 500
    finally:
        try:
            src.close()
        except sqlite3.Error:
            pass
        if os.path.exists(tmp):
            os.unlink(tmp)


# ---- 내보내기 (선택한 부분만 읽어요) ----
@app.get("/api/export")
def export_outline() -> ResponseReturnValue:
    """format=md|txt|json, ids=선택한 노드(하위 항목 포함, 화면 순서). ids가 없으면 전체."""
    fmt = request.args.get("format", "md")
    con = db()
    ids = [int(x) for x in request.args.get("ids", "").split(",") if x.strip().isdigit()]
    cols = "n.id, n.parent_id, n.content, n.collapsed"
    if ids:
        ph = ",".join("?" * len(ids))
        rows = con.execute(
            f"""WITH RECURSIVE sub(id) AS (SELECT id FROM nodes WHERE id IN ({ph})
                  UNION ALL SELECT n.id FROM nodes n JOIN sub ON n.parent_id = sub.id)
                SELECT {cols} FROM nodes n JOIN sub ON sub.id = n.id ORDER BY n.position""",
            ids,
        ).fetchall()
    else:
        rows = con.execute(f"SELECT {cols} FROM nodes n ORDER BY n.position").fetchall()
    kids: dict[Any, list[Any]] = {}
    by_id: dict[Any, Any] = {}
    for r in rows:
        by_id[r["id"]] = r
        kids.setdefault(r["parent_id"], []).append(r)
    tops = [by_id[i] for i in ids if i in by_id] if ids else kids.get(None, [])

    def walk(roots: list[Any]) -> Iterator[Any]:  # 재귀 대신 스택으로: 아주 깊은 트리에서도 안전해요
        seen, stack = set(), [(n, 0) for n in reversed(roots)]
        while stack:
            n, depth = stack.pop()
            if n["id"] in seen:
                continue
            seen.add(n["id"])
            yield n, depth
            stack.extend((c, depth + 1) for c in reversed(kids.get(n["id"], [])))

    if fmt == "json":
        # 항목에 든 PDF · 이미지 · 오디오 · 영상의 북마크도 함께 (파일 주소마다 · 가져오기에서 되살려요)
        marks = {}
        for key in ("pdf_marks", "doc_marks", "sheet_marks", "img_marks", "media_marks"):
            r = con.execute("SELECT value FROM plugin_data WHERE plugin='core' AND key=?", (key,)).fetchone()
            try:
                marks[key] = json.loads(r["value"]) if r else {}
            except ValueError:
                marks[key] = {}
        objs = {}
        for n, _ in walk(tops):
            objs[n["id"]] = {"content": n["content"], "collapsed": bool(n["collapsed"]), "children": []}
            for key, by_url in marks.items():
                got = {u: by_url[u] for u in dict.fromkeys(FILE_URL_RE.findall(n["content"] or "")) if by_url.get(u)}
                if got:
                    objs[n["id"]][key] = got
        for n, _ in walk(tops):
            if n["parent_id"] in objs and n not in tops:
                objs[n["parent_id"]]["children"].append(objs[n["id"]])
        body = json.dumps([objs[n["id"]] for n in tops if n["id"] in objs], ensure_ascii=False, indent=2)
        mime = "application/json"
    elif fmt == "txt":
        body, mime = "\n".join("\t" * d + n["content"] for n, d in walk(tops)), "text/plain"
    else:
        fmt, mime = "md", "text/markdown"
        body = "\n".join("  " * d + "- " + n["content"] for n, d in walk(tops))
    stamp = datetime.now().strftime("%Y%m%d-%H%M")
    return Response(
        body + "\n",
        mimetype=mime,
        headers={"Content-Disposition": f'attachment; filename="outline-{stamp}.{fmt}"'},
    )


def _snapshot_db() -> str:
    """내보낼 DB 사본 → 임시 경로. 지금 DB를 그대로 복사하면 지운 뒤 남은 빈 공간과 검색 색인까지 들어가 아주 커져요
    (항목 140만 개: 1.6GB → 가져오기 한도를 넘어요). 그래서 검색 색인을 뺀 표만 새 파일에 한 번에 옮겨요(빈 공간 없음) —
    색인은 항목에서 다시 만들 수 있어요 (이 파일을 가져오면 항목을 넣을 때 · 그대로 앱 DB로 쓰면 켤 때 저절로).
    (예전엔 통째로 VACUUM INTO 한 뒤 색인을 지우고 다시 VACUUM — 140만 개에 몇 초 더 걸렸어요)"""
    fd, tmp = tempfile.mkstemp(suffix=".db")
    os.close(fd)
    os.unlink(tmp)
    con = sqlite3.connect(tmp, isolation_level=None)
    try:
        con.execute("PRAGMA journal_mode = OFF")  # 새 임시 파일 — 중간에 끊기면 버려요
        con.execute("PRAGMA synchronous = OFF")
        con.execute("ATTACH ? AS src", (str(DB_PATH),))
        con.execute("BEGIN")  # 한 트랜잭션 안에서 읽어서 표끼리 같은 순간의 판이에요
        objs = con.execute(
            "SELECT type, name, tbl_name, sql FROM src.sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%'"
            " AND tbl_name NOT LIKE 'nodes_fts%' AND NOT (type = 'trigger' AND sql LIKE '%nodes_fts%')"
        ).fetchall()
        tables = [o for o in objs if o[0] == "table" and not o[3].upper().startswith("CREATE VIRTUAL")]
        for _, name, _, sql in tables:
            con.execute(sql)
            if name.startswith("remote_"):  # 맞추기 기록은 이 기기 것 — 표만
                continue
            con.execute(
                f'INSERT INTO main."{name}" SELECT * FROM src."{name}"' + (" ORDER BY rowid" if name == "nodes" else "")
            )
        if con.execute("SELECT 1 FROM src.sqlite_master WHERE name='sqlite_sequence'").fetchone():
            con.execute(
                "DELETE FROM main.sqlite_sequence"
            )  # 지운 번호도 다시 쓰지 않게 '지금까지 쓴 가장 큰 번호'를 그대로
            con.execute("INSERT INTO main.sqlite_sequence SELECT * FROM src.sqlite_sequence")
        for kind, _, _, sql in objs:
            if kind in ("index", "trigger", "view"):
                con.execute(sql)
        con.execute("COMMIT")
        con.execute("DETACH src")
    except sqlite3.Error:  # 이상한 표가 있으면 예전처럼 통째로 복사
        con.close()
        if os.path.exists(tmp):
            os.unlink(tmp)
        dst = sqlite3.connect(tmp)
        db().backup(dst)
        dst.close()
        return tmp
    finally:
        con.close()
    return tmp


@app.get("/api/export/db")
def export_db() -> ResponseReturnValue:
    """DB만 내려받기 (빈 공간 · 검색 색인 없이 작게 — _snapshot_db)."""
    tmp = _snapshot_db()
    stamp = datetime.now().strftime("%Y%m%d-%H%M")
    resp = send_file(tmp, as_attachment=True, download_name=f"outliner-{stamp}.db")
    resp.call_on_close(lambda: os.unlink(tmp))
    return resp


@app.get("/api/export/all")
def export_all() -> ResponseReturnValue:
    """전체 백업: DB + 첨부 파일을 ZIP 하나로. 가져오기에서 이 ZIP을 고르면 둘 다 돌아와요."""
    tmpdb = _snapshot_db()
    ztmp = tempfile.NamedTemporaryFile(suffix=".zip", delete=False)  # noqa: SIM115
    ztmp.close()
    n = 0
    try:
        with zipfile.ZipFile(ztmp.name, "w") as z:
            z.write(tmpdb, "outliner.db", compress_type=zipfile.ZIP_DEFLATED)
            if FILES_DIR.exists():
                for p in sorted(FILES_DIR.iterdir()):
                    if p.is_file() and FILE_NAME_RE.fullmatch(f"/files/{p.name}"):
                        z.write(
                            p, f"files/{p.name}", compress_type=zipfile.ZIP_STORED
                        )  # 이미지·영상은 이미 압축돼 있어요
                        n += 1
            z.writestr(
                "manifest.json",
                json.dumps(
                    {
                        "app": "outliner",
                        "kind": "full-backup",
                        "created": datetime.now().isoformat(timespec="seconds"),
                        "files": n,
                    },
                    ensure_ascii=False,
                ),
            )
    finally:
        os.unlink(tmpdb)
    stamp = datetime.now().strftime("%Y%m%d-%H%M")
    resp = send_file(ztmp.name, as_attachment=True, download_name=f"outliner-full-{stamp}.zip")
    resp.call_on_close(lambda: os.unlink(ztmp.name))
    return resp
