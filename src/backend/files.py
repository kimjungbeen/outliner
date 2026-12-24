"""첨부 파일 올리기 · 관리 · 내려받기 · 꺼낸 글 · PDF 인쇄"""

from __future__ import annotations

import gzip
import hashlib
import json
import os
import re
import shutil
import sqlite3
import subprocess
import tempfile
import urllib.error
import urllib.parse
import urllib.request
import zipfile
from datetime import datetime
from pathlib import Path
from typing import IO, Any

from flask import jsonify, request, send_file, send_from_directory
from flask.typing import ResponseReturnValue

from .config import ATTACH_EXT, ATTACH_LIMIT, DB_PATH, FILES_DIR, OTHER_EXT, _kind
from .store import _path, db
from .text import txt
from .web import app


@app.put("/api/attachments/raw/<name>")
def attachment_restore(name: str) -> ResponseReturnValue:
    """첨부를 그 이름 그대로 넣어요 (다른 기기 · 저장소에서 받은 첨부 — 이름이 내용 해시라 같은 이름이면 같은 파일).
    이미 있으면 그대로"""
    if not FILE_NAME_RE.fullmatch(f"/files/{name}") or name.rsplit(".", 1)[-1] not in ATTACH_EXT:
        return jsonify(error=txt("server.files.bad_name")), 400
    dest = FILES_DIR / name
    if dest.exists():
        return jsonify(ok=True, added=False)
    FILES_DIR.mkdir(parents=True, exist_ok=True)
    fd, part = tempfile.mkstemp(dir=FILES_DIR, suffix=".part")
    size = 0
    try:
        with os.fdopen(fd, "wb") as out:
            while chunk := request.stream.read(1024 * 1024):
                size += len(chunk)
                if size > ATTACH_LIMIT:
                    return jsonify(error=txt("server.files.too_big")), 413
                out.write(chunk)
        os.replace(part, dest)
    finally:
        if os.path.exists(part):
            os.unlink(part)
    return jsonify(ok=True, added=True)


# ---- 첨부 파일 (이미지 · 영상 · 오디오 · PDF) ----
# 파일은 내용 해시로 이름을 지어 data 폴더에 저장하고(같은 파일은 한 번만), 항목에는 ![이름](/files/해시.확장자) 를
# 적어요.
@app.post("/api/upload")
def upload() -> ResponseReturnValue:
    f = request.files.get("file")
    if f is None or not f.filename:
        return jsonify(error=txt("server.files.no_file")), 400
    name = Path(f.filename).name
    ext = name.rsplit(".", 1)[-1].lower() if "." in name else ""
    if ext not in ATTACH_EXT:
        ext = OTHER_EXT  # 보기로 열 수 없는 파일도 거절하지 않고 첨부로 (이름 · 크기 · 내려받기)
    try:
        return jsonify(_store_attachment(f.stream, name, ext, ATTACH_LIMIT))
    except ValueError as e:
        return jsonify(error=str(e)), 413


def _store_attachment(stream: IO[bytes], name: str, ext: str, limit: int | None = None) -> dict[str, Any]:
    """stream을 내용 해시 이름으로 첨부 폴더에 저장하고 응답 정보를 돌려줘요. limit 바이트를 넘으면 ValueError"""
    FILES_DIR.mkdir(parents=True, exist_ok=True)
    h = hashlib.sha256()
    size = 0
    fd, tmp = tempfile.mkstemp(dir=FILES_DIR, suffix=".part")
    try:
        with os.fdopen(fd, "wb") as out:
            while chunk := stream.read(1024 * 1024):
                size += len(chunk)
                if limit and size > limit:
                    raise ValueError(txt("server.files.too_big_mb", v1=limit // (1024 * 1024)))
                h.update(chunk)
                out.write(chunk)
        stored = f"{h.hexdigest()[:24]}.{ext}"
        os.replace(tmp, FILES_DIR / stored)
    finally:
        if os.path.exists(tmp):
            os.unlink(tmp)
    kind = _kind(ext)
    label = re.sub(r"[\[\]()]", "", name if ext == OTHER_EXT else name.rsplit(".", 1)[0]) or txt(
        "server.files.attachments"
    )  # 그 밖의 파일은 확장자까지 이름에 남겨요 (내려받을 때 원래 이름으로)
    return dict(  # noqa: C408
        url=f"/files/{stored}",
        name=name,
        kind=kind,
        markdown=f"![{label}](/files/{stored})",  # 느낌표: 항목 아래에 미리보기 (없으면 링크만)
    )


def chrome_path() -> str | None:
    """Chrome / Edge / Chromium 실행 파일 (전용 창 열기 · PDF 만들기에 써요). 없으면 None"""
    names = [
        "google-chrome",
        "google-chrome-stable",
        "chromium",
        "chromium-browser",
        "microsoft-edge",
        "msedge",
        "chrome",
    ]
    for n in names:
        p = shutil.which(n)
        if p:
            return p
    cands = [
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
        "/Applications/Chromium.app/Contents/MacOS/Chromium",
    ]
    for base in filter(
        None, [os.environ.get("PROGRAMFILES"), os.environ.get("PROGRAMFILES(X86)"), os.environ.get("LOCALAPPDATA")]
    ):  # 윈도우 (pip 설치)
        cands += [f"{base}/Microsoft/Edge/Application/msedge.exe", f"{base}/Google/Chrome/Application/chrome.exe"]
    return next((c for c in cands if Path(c).exists()), None)


@app.post("/api/print-pdf")
def print_pdf() -> ResponseReturnValue:
    """{html, name} — 인쇄용 문서를 크롬(headless)으로 PDF로 만들어 첨부로 저장해요 → 첨부 정보(markdown 포함)"""
    d = request.get_json() or {}
    html = str(d.get("html") or "")
    name = re.sub(r'[\\/:*?"<>|\n\r\t]', " ", str(d.get("name") or "")).strip()[:80] or txt("server.files.exports")
    exe = chrome_path()
    if not exe:
        return jsonify(error=txt("server.files.need_chrome")), 400
    base = f'<base href="{request.host_url}">'  # 문서 속 /files/… 이미지를 이 서버에서 불러와요
    html = re.sub(r"<head>", "<head>" + base, html, count=1) if "<head>" in html else base + html
    with tempfile.TemporaryDirectory() as tmp:
        src, out = Path(tmp) / "doc.html", Path(tmp) / "out.pdf"
        src.write_text(html, encoding="utf-8")
        args = [
            exe,
            "--headless=new",
            "--disable-gpu",
            "--no-first-run",
            "--no-default-browser-check",
            f"--user-data-dir={Path(tmp) / 'profile'}",
            "--no-pdf-header-footer",
            "--virtual-time-budget=10000",
            f"--print-to-pdf={out}",
            src.as_uri(),
        ]
        try:
            subprocess.run(args, capture_output=True, timeout=90)
        except subprocess.TimeoutExpired:
            return jsonify(error=txt("server.files.pdf_timeout")), 500
        if not out.exists() or out.stat().st_size == 0:
            return jsonify(error=txt("server.files.pdf_failed")), 500
        with out.open("rb") as fh:
            return jsonify(_store_attachment(fh, f"{name}.pdf", "pdf"))


IMAGE_TYPE_EXT = {
    "image/png": "png",
    "image/jpeg": "jpg",
    "image/jpg": "jpg",
    "image/gif": "gif",
    "image/webp": "webp",
    "image/avif": "avif",
    "image/bmp": "bmp",
    "image/heic": "heic",
    "image/heif": "heif",
}


@app.post("/api/upload-url")
def upload_url() -> ResponseReturnValue:
    """웹페이지에서 끌어다 놓은 이미지: 브라우저가 파일 대신 주소만 줄 때 서버가 그 주소에서 내려받아 첨부로
    저장해요."""
    if not request.is_json:  # 다른 사이트의 단순 요청이 끼어드는 것을 막아요
        return jsonify(error=txt("server.files.json_only")), 415
    url = (request.get_json().get("url") or "").strip()
    u = urllib.parse.urlsplit(url)
    if u.scheme not in ("http", "https") or not u.hostname:
        return jsonify(error=txt("server.files.http_only")), 400
    host = u.hostname.lower()
    if host in ("localhost", "0.0.0.0") or host.startswith(
        ("127.", "[::1]", "::1")
    ):  # 이 앱이나 이 컴퓨터의 다른 서버는 부르지 않아요
        return jsonify(error=txt("server.files.local_image")), 400
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
            "(KHTML, like Gecko) Chrome/130 Safari/537.36",
            "Accept": "image/avif,image/webp,image/png,image/*;q=0.8,*/*;q=0.5",
            # 남의 사이트에서 직접 불러가는 것을 막는 곳이 있어서 그 사이트 주소를 붙여요
            "Referer": f"{u.scheme}://{u.netloc}/",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            ctype = (r.headers.get("Content-Type") or "").split(";")[0].strip().lower()
            path_name = Path(urllib.parse.unquote(urllib.parse.urlsplit(r.geturl()).path)).name
            ext = IMAGE_TYPE_EXT.get(ctype) or (path_name.rsplit(".", 1)[-1].lower() if "." in path_name else "")
            if ext == "jpeg":
                ext = "jpg"
            if ext not in IMAGE_TYPE_EXT.values():
                return jsonify(error=txt("server.files.not_image", v1=ctype or txt("server.files.unknown_type"))), 400
            stem = path_name.rsplit(".", 1)[0] if "." in path_name else path_name
            name = f"{stem[:80] or txt('server.files.web_image')}.{ext}"
            return jsonify(_store_attachment(r, name, ext, limit=100 * 1024 * 1024))
    except ValueError as e:
        return jsonify(error=str(e)), 413
    except (urllib.error.URLError, OSError) as e:
        return jsonify(error=txt("server.files.image_download_failed", v1=getattr(e, 'reason', e))), 502


@app.get("/files/<path:name>")
def serve_file(name: str) -> ResponseReturnValue:
    if not re.fullmatch(r"[0-9a-f]{24}\.[a-z0-9]{2,4}", name) or name.rsplit(".", 1)[-1] not in ATTACH_EXT:
        return "", 404
    resp = send_from_directory(
        FILES_DIR, name, conditional=True, max_age=31536000
    )  # 영상은 Range 요청으로 이어서 재생돼요
    resp.headers["X-Content-Type-Options"] = "nosniff"
    return resp


# ---- 첨부 파일 관리 (목록 · 어디서 쓰는지 · 안 쓰는 파일 정리 · 폴더 열기 · 전체 ZIP) ----
FILE_NAME_RE = re.compile(r"/files/([0-9a-f]{24}\.[a-z0-9]{2,4})")


FILE_URL_RE = re.compile(r"/files/[0-9a-f]{24}\.[a-z0-9]{2,4}")  # 글 속 첨부 주소 (북마크를 찾을 때)


def _attachment_refs(con: sqlite3.Connection) -> dict[str, list[Any]]:
    """파일 이름 → [(id, parent_id, content)] (글에 그 파일이 적힌 항목들)"""
    refs: dict[str, list[Any]] = {}
    for r in con.execute("SELECT id, parent_id, content FROM nodes WHERE content LIKE '%/files/%'"):
        for name in set(FILE_NAME_RE.findall(r["content"])):
            refs.setdefault(name, []).append((r["id"], r["parent_id"], r["content"]))
    return refs


def _ink_bases(con: sqlite3.Connection, refs: dict[str, list[Any]]) -> dict[str, Any]:
    """마크업한 이미지의 원본 (그 마크업 이미지를 항목이 쓰는 동안은 '다시 고치기'에 필요해서 지우지 않아요) → {원본
    이름: 마크업 이미지 이름}"""
    r = con.execute("SELECT value FROM plugin_data WHERE plugin='core' AND key='img_ink'").fetchone()
    try:
        ink = json.loads(r["value"]) if r else {}
    except ValueError:
        ink = {}
    out = {}
    for url, v in ink.items() if isinstance(ink, dict) else []:
        m, b = FILE_NAME_RE.fullmatch(url), FILE_NAME_RE.fullmatch(str((v or {}).get("base", "")))
        if m and b and m.group(1) in refs:
            out[b.group(1)] = m.group(1)
    return out


def _used_files(con: sqlite3.Connection) -> set[str]:
    """글이 쓰는 첨부 + 그 마크업 이미지의 원본 — 정리(orphans)에서 남기는 것과 같아요. con.row_factory는 sqlite3.Row"""
    refs = _attachment_refs(con)
    try:
        bases = _ink_bases(con, refs)
    except sqlite3.OperationalError:  # plugin_data가 없는 판
        bases = {}
    return set(refs) | set(bases)


@app.get("/api/attachments")
def attachments_list() -> ResponseReturnValue:
    con = db()
    refs = _attachment_refs(con)
    bases = _ink_bases(con, refs)
    out: list[dict[str, Any]] = []
    total = 0
    if FILES_DIR.exists():
        for f in FILES_DIR.iterdir():
            if not FILE_NAME_RE.fullmatch("/files/" + f.name):
                continue
            st = f.stat()
            ext = f.suffix[1:].lower()
            total += st.st_size
            rs = refs.get(f.name, [])
            out.append(
                {
                    "name": f.name,
                    "url": f"/files/{f.name}",
                    "kind": _kind(ext),
                    "size": st.st_size,
                    "mtime": int(st.st_mtime),
                    "ref_count": len(rs),
                    "ink_base": f.name in bases,
                    "refs": [{"id": i, "parent_id": p, "content": ct[:160]} for i, p, ct in rs[:5]],
                }
            )
    missing = sorted(n for n in refs if not (FILES_DIR / n).exists())  # 글에는 있는데 파일이 없는 경우
    out.sort(key=lambda x: -x["mtime"])
    return jsonify(
        files=out,
        total_size=total,
        missing=[{"name": n, "refs": [{"id": i, "content": ct[:160]} for i, _, ct in refs[n][:3]]} for n in missing],
        folder=str(FILES_DIR),
    )


@app.get("/api/attachments/refs")
def attachments_refs() -> ResponseReturnValue:
    """?name=해시.확장자 — 이 첨부를 쓰는 항목 전부 (경로 포함). 관리 창에서 '쓰는 곳'을 펼칠 때."""
    name = request.args.get("name") or ""
    if not FILE_NAME_RE.fullmatch("/files/" + name):
        return jsonify(error=txt("server.files.not_attachment_name")), 400
    con = db()
    cache: dict[int, Any] = {}
    rows = con.execute(
        "SELECT id, parent_id, content FROM nodes WHERE content LIKE ? ORDER BY id", (f"%/files/{name}%",)
    ).fetchall()
    return jsonify(
        refs=[
            {
                "id": r["id"],
                "parent_id": r["parent_id"],
                "content": r["content"][:300],
                "path": _path(con, r["id"], cache)[:-1],
            }
            for r in rows
            if name in FILE_NAME_RE.findall(r["content"])
        ]
    )


@app.post("/api/attachments/delete")
def attachments_delete() -> ResponseReturnValue:
    """{names:[…]} 를 지워요. 항목이 아직 쓰고 있는 파일은 force:true 가 아니면 건너뛰어요. {orphans:true} 는 안 쓰는
    파일 전부."""
    body = request.get_json() or {}
    con = db()
    refs = _attachment_refs(con)
    if body.get("orphans"):
        names = (
            [f.name for f in FILES_DIR.iterdir() if FILE_NAME_RE.fullmatch("/files/" + f.name)]
            if FILES_DIR.exists()
            else []
        )
        bases = _ink_bases(con, refs)  # 마크업 원본은 정리에서 빼요
        names = [n for n in names if n not in refs and n not in bases]
    else:
        names = [n for n in body.get("names", []) if isinstance(n, str) and FILE_NAME_RE.fullmatch("/files/" + n)]
    deleted, skipped, freed = [], [], 0
    for n in names:
        fp = FILES_DIR / n
        if not fp.exists():
            continue
        if n in refs and not body.get("force"):
            skipped.append(n)
            continue
        freed += fp.stat().st_size
        fp.unlink()
        (TEXT_DIR / f"{n}.json.gz").unlink(missing_ok=True)  # 꺼내 둔 글도
        deleted.append(n)
    return jsonify(deleted=deleted, skipped=skipped, freed=freed)


# ---- 꺼낸 글 저장: 브라우저가 파일에서 꺼낸 글(PDF 쪽 · Word 문단 · 표의 칸 · 자막 줄)을 저장해 둬요 ----
# jump의 '파일 내용'이 다음부터(다른 기기도) 다시 읽지 않아요. 첨부 파일 이름은 내용의 해시라 내용이 바뀌지 않아요
# (고쳐 저장하면 새 이름) — 그래서 지울 때만 같이 지우면 돼요.
# 폴더 이름은 처음 PDF만 담던 때 그대로예요 — 있는 보관함의 글을 다시 뽑지 않게
TEXT_DIR = DB_PATH.parent / f"{DB_PATH.stem}-pdftext"


TEXT_V = 1  # 꺼내는 규칙이 바뀌면 올려요


@app.get("/api/file-text/<name>")
@app.get("/api/pdf-text/<name>")  # 예전 주소 — 이 판 전에 열어 둔 창이 쓸 수 있어요
def file_text_get(name: str) -> ResponseReturnValue:
    fp = TEXT_DIR / f"{name}.json.gz"
    if not FILE_NAME_RE.fullmatch("/files/" + name) or not fp.is_file():
        return jsonify(pages=None)
    try:
        d = json.loads(gzip.decompress(fp.read_bytes()))
    except (OSError, ValueError):
        return jsonify(pages=None)
    return jsonify(pages=d.get("pages") if d.get("v") == TEXT_V else None)


@app.put("/api/file-text/<name>")
@app.put("/api/pdf-text/<name>")  # 예전 주소
def file_text_put(name: str) -> ResponseReturnValue:
    pages = (request.get_json() or {}).get("pages")
    if not FILE_NAME_RE.fullmatch("/files/" + name) or not (FILES_DIR / name).is_file():
        return jsonify(error=txt("server.files.not_attachment")), 400
    if not isinstance(pages, list) or not all(isinstance(p, str) for p in pages):
        return jsonify(error=txt("server.files.bad_pages")), 400
    TEXT_DIR.mkdir(parents=True, exist_ok=True)
    tmp = TEXT_DIR / f"{name}.tmp"
    tmp.write_bytes(gzip.compress(json.dumps({"v": TEXT_V, "pages": pages}, ensure_ascii=False).encode()))
    os.replace(tmp, TEXT_DIR / f"{name}.json.gz")
    return jsonify(ok=True)


@app.post("/api/attachments/pack")
def attachments_pack() -> ResponseReturnValue:
    """첨부를 ZIP 하나로 (af의 다운로드 · 전체 ZIP). 폼: names=a.pdf,b.png 또는 all, 그리고 브라우저가 북마크 · 마크업을
    파일 안에 담아
    보낸 판(파일 이름 = 저장 이름)은 원래 파일 대신 그걸 넣어요. 이름은 글에 적힌 이름 — 폼 전송이라 큰 ZIP도 바로
    디스크로 받아져요."""
    want = request.form.get("names") or ""
    every = want == "all"
    if every:
        names = (
            sorted(f.name for f in FILES_DIR.iterdir() if FILE_NAME_RE.fullmatch("/files/" + f.name))
            if FILES_DIR.exists()
            else []
        )
    else:
        names = [n for n in want.split(",") if FILE_NAME_RE.fullmatch("/files/" + n) and (FILES_DIR / n).is_file()]
    if not names:
        return jsonify(error=txt("server.files.nothing_to_download")), 404
    swap = {f.filename: f for f in request.files.getlist("f") if f.filename in names}
    nice = _download_names(names, _attachment_refs(db()))
    fd, tmp = tempfile.mkstemp(suffix=".zip")
    os.close(fd)
    with zipfile.ZipFile(tmp, "w", zipfile.ZIP_STORED) as z:  # 이미 압축된 형식이라 저장만 해요
        for n in names:
            if n in swap:
                z.writestr(nice[n], swap[n].read())
            else:
                z.write(FILES_DIR / n, nice[n])
    label = "attachments" if every else f"attachments-{len(names)}"
    resp = send_file(tmp, as_attachment=True, download_name=f"{label}-{datetime.now():%Y%m%d-%H%M}.zip")
    resp.call_on_close(lambda: Path(tmp).unlink(missing_ok=True))
    return resp


def _download_names(names: list[str], refs: dict[str, list[Any]]) -> dict[str, str]:
    """저장 이름(해시.확장자) → 내려받을 때 쓸 이름. 글에 적힌 [이름](/files/…) 을 쓰고, 겹치면 (2)·(3)을 붙여요."""
    out, used = {}, set()
    for n in names:
        stem, ext = n.rsplit(".", 1)
        label = ""
        for _, _, ct in refs.get(n, []):
            m = re.search(r"\[([^\]]*)\]\(/files/" + re.escape(n) + r"\)", ct)
            if m and m.group(1).strip():
                label = m.group(1).strip()
                break
        label = re.sub(r'[\\/:*?"<>|\x00-\x1f]', "_", label)[:120].strip(" .") or stem
        if ext == OTHER_EXT and "." in label:  # 그 밖의 파일: 이름에 적힌 원래 확장자 그대로 (보고서.key.bin 이 되지 않게)
            ext = label.rsplit(".", 1)[1]
        if not label.lower().endswith("." + ext.lower()):
            label += "." + ext
        base, k, cand = label[: -len(ext) - 1], 2, label
        while cand.lower() in used:
            cand, k = f"{base} ({k}).{ext}", k + 1
        used.add(cand.lower())
        out[n] = cand
    return out


@app.get("/api/attachments/names")
def attachments_names() -> ResponseReturnValue:
    """?names=a.pdf,b.png — 내려받을 때 쓸 이름(글에 적힌 이름, 겹치면 (2)…). 브라우저에서 북마크를 담아 ZIP을 만들 때
    써요."""
    names = [
        n
        for n in (request.args.get("names") or "").split(",")
        if FILE_NAME_RE.fullmatch("/files/" + n) and (FILES_DIR / n).is_file()
    ]
    return jsonify(names=_download_names(names, _attachment_refs(db())) if names else {})


@app.get("/api/attachments/download")
def attachments_download() -> ResponseReturnValue:
    """?names=a.pdf,b.png — 고른 첨부를 내려받아요. 하나면 그 파일 그대로, 여럿이면 ZIP 하나로. 이름은 글에 적힌
    이름으로."""
    names = [
        n
        for n in (request.args.get("names") or "").split(",")
        if FILE_NAME_RE.fullmatch("/files/" + n) and (FILES_DIR / n).is_file()
    ]
    if not names:
        return jsonify(error=txt("server.files.nothing_to_download")), 404
    nice = _download_names(names, _attachment_refs(db()))
    if len(names) == 1:
        return send_file(FILES_DIR / names[0], as_attachment=True, download_name=nice[names[0]])
    fd, tmp = tempfile.mkstemp(suffix=".zip")
    os.close(fd)
    with zipfile.ZipFile(tmp, "w", zipfile.ZIP_STORED) as z:
        for n in names:
            z.write(FILES_DIR / n, nice[n])
    resp = send_file(
        tmp, as_attachment=True, download_name=f"attachments-{len(names)}-{datetime.now():%Y%m%d-%H%M}.zip"
    )
    resp.call_on_close(lambda: Path(tmp).unlink(missing_ok=True))
    return resp
