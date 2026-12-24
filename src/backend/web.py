"""Flask 앱 하나와 요청 입구 검사(다른 사이트의 몰래 요청 막기)"""

from __future__ import annotations

import mimetypes
import os

from flask import Flask, jsonify, request
from flask.typing import ResponseReturnValue

from .config import BASE
from .text import txt

app = Flask(__name__, root_path=str(BASE), static_folder="static", static_url_path="")


app.config["MAX_CONTENT_LENGTH"] = (
    64 * 1024**3
)  # 백업(.db · 전체 백업 .zip)은 아주 클 수 있어요 — 첨부 파일 하나는 따로 1GB까지 (ATTACH_LIMIT)


mimetypes.add_type("text/javascript", ".js")  # Windows 등에서 .js가 text/plain으로 잡히는 문제 방지


mimetypes.add_type("text/javascript", ".mjs")  # PDF.js (static/vendor/pdfjs)


mimetypes.add_type("image/heic", ".heic")  # 아이폰 사진 — 운영체제에 등록이 없으면 사파리도 그림으로 못 열어요
mimetypes.add_type("image/heif", ".heif")
mimetypes.add_type("application/wasm", ".wasm")  # 한글 문서 보기 (static/vendor/rhwp) — 이게 아니면 브라우저가 더 느린 길로 불러요


for _ext, _mime in {
    ".mp3": "audio/mpeg",
    ".wav": "audio/wav",
    ".m4a": "audio/mp4",
    ".aac": "audio/aac",
    ".ogg": "audio/ogg",
    ".oga": "audio/ogg",
    ".opus": "audio/ogg",
    ".flac": "audio/flac",
    ".weba": "audio/webm",
}.items():
    mimetypes.add_type(_mime, _ext)  # 운영체제에 등록이 없어도 브라우저가 재생할 수 있게


# ---- 다른 사이트가 이 앱에 몰래 요청하지 못하게 ----
# 앱이 켜져 있을 때 내가 방문한 다른 웹페이지가 127.0.0.1로 폼을 보내 DB를 바꾸거나 지우는 것을 막아요.
_LOCAL_HOSTS = ("127.0.0.1", "localhost", "[::1]")


def _codespace_host() -> str | None:
    """GitHub Codespaces에서 켰으면 이 포트의 주소. 기본(Private)은 GitHub에 로그인한 본인만 열 수 있어요"""
    name = os.environ.get("CODESPACE_NAME")
    domain = os.environ.get("GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN", "app.github.dev")
    return f"{name}-{request.environ.get('SERVER_PORT')}.{domain}".lower() if name else None


def _same_app(origin: str) -> bool:
    """쓰기 요청이 이 앱의 화면에서 왔는지"""
    o_host = origin.split("://", 1)[-1].lower()
    online = _codespace_host()
    if o_host == request.host.lower():
        return True
    # Codespaces는 Host나 Origin 가운데 하나만 localhost로 바꿔서 주기도 해요 → 둘을 같은 주소로 봐요
    return online is not None and o_host in (online, f"localhost:{request.environ.get('SERVER_PORT')}")


@app.before_request
def _guard() -> ResponseReturnValue | None:
    h = request.host or ""
    host = h[: h.index("]") + 1] if h.startswith("[") else h.split(":")[0]  # 포트를 뗀 이름
    if host not in _LOCAL_HOSTS and h.lower() != _codespace_host():  # 다른 이름으로 접속(DNS 리바인딩) → 거절
        return jsonify(error=txt("server.web.local_only")), 403
    if request.method in ("GET", "HEAD", "OPTIONS"):
        return None
    if request.headers.get("Sec-Fetch-Site") == "cross-site":
        return jsonify(error=txt("server.web.cross_site")), 403
    origin = request.headers.get("Origin")
    if origin and origin != "null" and not _same_app(origin):
        return jsonify(error=txt("server.web.cross_site")), 403
    return None
