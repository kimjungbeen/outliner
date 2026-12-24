"""링크 임베드 도우미: 바깥 주소를 한 번 읽어 (1) 그 사이트가 남의 페이지 안(iframe)에 뜨는 걸 막는지, (2) 미리보기 카드에 쓸
제목 · 설명 · 대표 그림 · 아이콘을 알려줘요. 화면(static/embed.js)은 바깥 사이트를 늘 이 카드로 보여요 (blocked는 참고용).
- 브라우저는 막힌 iframe을 빈 칸으로만 보여 줘서 화면만으로는 알 수 없어요 → 서버가 응답 머리(X-Frame-Options · CSP frame-ancestors)를 봐요
- 앞부분(512KB)만 읽고, 한 시간 동안 기억해요. 이 컴퓨터(localhost)는 부르지 않아요"""

from __future__ import annotations

import html
import re
import time
import urllib.error
import urllib.parse
import urllib.request
from typing import Any

from flask import jsonify, request
from flask.typing import ResponseReturnValue

from .web import app

_CACHE: dict[str, tuple[float, dict[str, Any]]] = {}
_TTL, _MAX = 3600, 512 * 1024
_UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36"
_META = re.compile(r"<meta\b[^>]*>", re.I)
_ATTR = re.compile(r"""([a-zA-Z:_-]+)\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))""")
_TITLE = re.compile(r"<title[^>]*>(.*?)</title>", re.I | re.S)
_ICON = re.compile(r"<link\b[^>]*>", re.I)


def frame_blocked(headers: Any) -> bool:
    """응답 머리로 보아 iframe에 안 뜨는지 (DENY · SAMEORIGIN · frame-ancestors가 * 아님)"""
    xfo = (headers.get("X-Frame-Options") or "").strip().lower()
    if xfo in ("deny", "sameorigin") or xfo.startswith("allow-from"):
        return True
    csps = (headers.get_all("Content-Security-Policy") if hasattr(headers, "get_all") else [headers.get("Content-Security-Policy")]) or []
    for csp in csps:
        for part in (csp or "").split(";"):
            bits = part.strip().split()
            if bits and bits[0].lower() == "frame-ancestors":
                return not any(b == "*" for b in bits[1:])
    return False


def parse_head(text: str, base: str) -> dict[str, str]:
    """HTML 앞부분 → { title, desc, image, icon, site } (없으면 빈 글)"""
    meta: dict[str, str] = {}
    for tag in _META.findall(text):
        a = {m.group(1).lower(): html.unescape(m.group(3) or m.group(4) or m.group(5) or "") for m in _ATTR.finditer(tag)}
        key = (a.get("property") or a.get("name") or "").lower()
        if key and "content" in a and key not in meta:
            meta[key] = a["content"].strip()
    icon = ""
    for tag in _ICON.findall(text):
        a = {m.group(1).lower(): (m.group(3) or m.group(4) or m.group(5) or "") for m in _ATTR.finditer(tag)}
        if "icon" in a.get("rel", "").lower().split() and a.get("href"):
            icon = html.unescape(a["href"])
            break
    t = _TITLE.search(text)
    title = meta.get("og:title") or meta.get("twitter:title") or (html.unescape(re.sub(r"\s+", " ", t.group(1)).strip()) if t else "")
    image = meta.get("og:image") or meta.get("twitter:image") or ""
    host = urllib.parse.urlsplit(base).hostname or ""
    return {
        "title": title[:300],
        "desc": (meta.get("og:description") or meta.get("description") or meta.get("twitter:description") or "")[:500],
        "image": urllib.parse.urljoin(base, image) if image else "",
        "icon": urllib.parse.urljoin(base, icon or "/favicon.ico"),
        "site": meta.get("og:site_name") or host.removeprefix("www."),
    }


@app.get("/api/link-info")
def link_info() -> ResponseReturnValue:
    url = (request.args.get("url") or "").strip()
    u = urllib.parse.urlsplit(url)
    host = (u.hostname or "").lower()
    if u.scheme not in ("http", "https") or not host:
        return jsonify(error="http(s)"), 400
    if host in ("localhost", "0.0.0.0") or host.startswith(("127.", "[::1]", "::1")):  # 이 컴퓨터의 다른 서버는 부르지 않아요
        return jsonify(error="local"), 400
    hit = _CACHE.get(url)
    if hit and time.time() - hit[0] < _TTL:
        return jsonify(hit[1])
    req = urllib.request.Request(url, headers={"User-Agent": _UA, "Accept": "text/html,application/xhtml+xml,*/*;q=0.8", "Accept-Language": "ko,en;q=0.8"})
    try:
        with urllib.request.urlopen(req, timeout=10) as r:
            ctype = (r.headers.get("Content-Type") or "").lower()
            charset = r.headers.get_content_charset() or "utf-8"
            body = r.read(_MAX) if "html" in ctype else b""
            info: dict[str, Any] = {"url": r.geturl(), "blocked": frame_blocked(r.headers), "type": ctype.split(";")[0]}
    except urllib.error.HTTPError as e:  # 오류 쪽도 머리는 봐요 (로그인 벽 등)
        info, body = {"url": url, "blocked": True, "type": "", "status": e.code}, b""
    except (urllib.error.URLError, OSError, ValueError) as e:
        return jsonify(error=str(getattr(e, "reason", e))), 502
    info.update(parse_head(body.decode(charset, "replace") if body else "", info["url"]))
    _CACHE[url] = (time.time(), info)
    return jsonify(info)
