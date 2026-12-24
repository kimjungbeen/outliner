"""첫 화면(index.html) — 화면 코드(JS · CSS) 주소에 고친 시각을 붙여, 안 바뀐 파일은 브라우저가 묻지 않고 저장해 둔 걸 써요.

앱을 켤 때마다 · 임베드 창마다 파일 100여 개를 '바뀌었는지' 묻던 것을 없애요. 코드 속 주소는 그대로예요('./base.js' · '/plugins/pick.js'):
import map이 '/base.js' → '/base.js?v=고친 시각'으로 이어 줘요. 묶기(빌드)가 없어서 파일을 고치고 새로고침하면 바로 반영돼요.
v가 지금 파일과 다르거나 없는 주소는 전처럼 매번 물어봐요 (live.py의 no-cache).
"""

from __future__ import annotations

import json
import posixpath
import re
from pathlib import Path

from flask import Response, request

from .config import BASE, PLUGIN_DIR
from .web import app

STATIC = BASE / "static"
IMPORT = re.compile(r"""^\s*(?:import|export)\s+(?:[^'"]*?\sfrom\s+)?['"](\.{0,2}/[^'"]+\.js)['"]""", re.M)


def _file(url: str) -> Path | None:
    """화면 코드 주소 → 파일 (vendor · 그림 등은 None — 전처럼 물어봐요)"""
    if not re.fullmatch(r"/(?:view/|kit/|plugins/)?[\w.-]+\.(?:js|css)", url):
        return None
    return PLUGIN_DIR / url[9:] if url.startswith("/plugins/") else STATIC / url[1:]


def _tag(f: Path) -> str:
    s = f.stat()
    return f"{s.st_mtime_ns:x}-{s.st_size:x}"


def _with_v(url: str) -> str:
    f = _file(url)
    return f"{url}?v={_tag(f)}" if f and f.is_file() else url


def _needed(urls: dict[str, Path]) -> list[str]:
    """첫 화면에 꼭 필요한 것: main.js와 명령들이 (처음부터) 가져오는 파일 모두 — 쓸 때 불러오는 것(RAW 보정 등)은 빼요"""
    todo = ["/main.js", *(u for u in urls if u.startswith("/plugins/") and not u.startswith("/plugins/_"))]
    seen: dict[str, None] = {}
    while todo:
        u = todo.pop()
        if u in seen or u not in urls:
            continue
        seen[u] = None
        code = urls[u].read_text(encoding="utf-8")
        todo += [posixpath.normpath(posixpath.join(posixpath.dirname(u), dep)) for dep in IMPORT.findall(code)]
    return list(seen)


def _build(urls: dict[str, Path]) -> str:
    """index.html에 import map · 미리 받기 · v 붙은 주소를 넣어요"""
    to = {u: _with_v(u) for u in urls}
    # import map은 어떤 모듈보다 먼저 와야 해요. modulepreload: 가져오는 차례를 기다리지 않고 한꺼번에
    head = f'<script type="importmap">{json.dumps({"imports": to})}</script>'
    head += "".join(f'<link rel="modulepreload" href="{to[u]}">' for u in _needed(urls))
    page = (STATIC / "index.html").read_text(encoding="utf-8").replace("<head>", f"<head>\n  {head}", 1)
    return re.sub(r'(?<=(?:href|.src)=")/[^"]+', lambda m: _with_v(m[0]), page)


_made: tuple[object, str] | None = None  # (파일들의 v, 만든 화면) — 아무 파일도 안 바뀌었으면 다시 만들지 않아요


@app.get("/")
def index() -> Response:
    global _made
    dirs = (STATIC, STATIC / "view", STATIC / "kit")
    urls = {"/" + f.relative_to(STATIC).as_posix(): f for d in dirs for f in sorted(d.glob("*.js"))}
    urls |= {f"/plugins/{f.name}": f for f in sorted(PLUGIN_DIR.glob("*.js"))}
    key = [
        (f, _tag(f)) for f in (STATIC / "index.html", STATIC / "style.css", STATIC / "view/view.css", *urls.values())
    ]
    if _made is None or _made[0] != key:
        _made = (key, _build(urls))
    return Response(_made[1], mimetype="text/html")


@app.after_request
def _keep(resp: Response) -> Response:
    v = request.args.get("v")
    if v and resp.status_code in (200, 304) and request.method == "GET":
        f = _file(request.path)
        if f and f.is_file() and v == _tag(f):
            resp.headers["Cache-Control"] = "public, max-age=31536000, immutable"
    return resp
