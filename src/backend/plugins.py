"""플러그인 파일 · 플러그인 저장 칸 · 재생 위치"""

from __future__ import annotations

import http.client
import json
import re
import urllib.error
import urllib.request
from collections.abc import Iterator
from typing import Any
from urllib.parse import urlsplit

from flask import Response, jsonify, request, send_from_directory
from flask.typing import ResponseReturnValue

from .config import PLUGIN_DIR, read_secrets, save_secret
from .files import FILE_NAME_RE
from .live import _bump
from .store import _migrate_prefs, db
from .text import txt
from .web import app


@app.get("/api/plugins")
def list_plugins() -> ResponseReturnValue:
    """plugins/<명령 이름>.js 하나 = 명령 하나. _로 시작하는 파일(_kit · _ui · _tools …)은 여러 명령이 같이 쓰는 도구라
    빼요"""
    return jsonify(
        plugins=sorted(p.name for p in PLUGIN_DIR.glob("*.js") if not p.name.startswith("_")), dir=str(PLUGIN_DIR)
    )  # dir: 플러그인 폴더 (⌘/ 목록에서 경로 복사)


@app.get("/plugins/<path:name>")
def plugin_file(name: str) -> ResponseReturnValue:
    return send_from_directory(PLUGIN_DIR, name, mimetype="text/javascript" if name.endswith(".js") else None)


@app.get("/api/plugin-data/<plugin>/<key>")
def plugin_get(plugin: str, key: str) -> ResponseReturnValue:
    if plugin == "core" and key.startswith(
        "cmd_"
    ):  # 명령 설정을 읽을 때: 예전 이름이 끼어 있으면(합치기 · 다른 기기) 지금 이름으로 옮겨 둬요
        _migrate_prefs(db())
        db().commit()
    r = db().execute("SELECT value FROM plugin_data WHERE plugin=? AND key=?", (plugin, key)).fetchone()
    return jsonify(value=json.loads(r["value"]) if r else None)


@app.put("/api/plugin-data/<plugin>/<key>")
def plugin_put(plugin: str, key: str) -> ResponseReturnValue:
    v = json.dumps(request.get_json().get("value"))
    db().execute("INSERT OR REPLACE INTO plugin_data(plugin, key, value) VALUES (?,?,?)", (plugin, key, v))
    db().commit()
    _bump(request.headers.get("X-Client-Id"), f"{plugin}/{key}")  # 다른 창은 이 설정만 다시 읽어요
    return jsonify(ok=True)


# ---- 비밀 칸: API 키처럼 DB(백업 · 바깥 저장소 맞추기)에 섞이면 안 되는 값. 이 기기의 secrets.json에만 둬요 ----
_SECRET_NAME = re.compile(r"[\w.-]{1,64}")


def _secret_names_ok(plugin: str, key: str) -> bool:
    return plugin != "core" and bool(_SECRET_NAME.fullmatch(plugin)) and bool(_SECRET_NAME.fullmatch(key))


@app.get("/api/plugin-secret/<plugin>/<key>")
def secret_get(plugin: str, key: str) -> ResponseReturnValue:
    if not _secret_names_ok(plugin, key):
        return jsonify(error=txt("server.plugins.bad_name")), 400
    return jsonify(value=read_secrets().get(plugin, {}).get(key))


@app.put("/api/plugin-secret/<plugin>/<key>")
def secret_put(plugin: str, key: str) -> ResponseReturnValue:
    value = (request.get_json(silent=True) or {}).get("value")
    if not _secret_names_ok(plugin, key):
        return jsonify(error=txt("server.plugins.bad_name")), 400
    if len(json.dumps(value)) > 10_000:
        return jsonify(error=txt("server.plugins.too_big")), 400
    save_secret(plugin, key, value)
    return jsonify(ok=True)


# ---- 중계: 브라우저의 다른 사이트 요청을 막는 이 기기의 서비스를 플러그인 대신 이 서버가 불러요 ----
_RELAY_SILENCE_SECONDS = 1000  # 그림을 만들거나 승인을 기다리는 동안은 한참 조용할 수 있어요
_relay_opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))  # 시스템 프록시를 거치지 않아요
_RELAY_DROP = {
    "host", "origin", "referer", "cookie", "user-agent", "connection", "keep-alive", "te", "upgrade",
    "content-length", "transfer-encoding", "accept-encoding", "proxy-authorization", "x-client-id",
}  # fmt: skip


def _relay_chunks(upstream: Any) -> Iterator[bytes]:
    """받은 조각을 바로 넘겨요. 브라우저가 끊으면 여기가 닫혀 상대도 끊긴 것을 알아요"""
    try:
        while chunk := upstream.read1(65536):
            yield chunk
    except (OSError, http.client.HTTPException):
        pass  # 상대 쪽이 끊겼어요
    finally:
        upstream.close()


@app.route("/api/plugin-relay", methods=["GET", "POST", "PUT", "DELETE"])
def plugin_relay() -> ResponseReturnValue:
    """?url=의 주소를 불러 응답을 흘려보내요. 이 앱의 화면에서 온 요청만 받고, Origin은 보내지 않아요"""
    if request.headers.get("Sec-Fetch-Site") not in (None, "same-origin"):
        return jsonify(error=txt("server.plugins.cross_site")), 403
    url = request.args.get("url", "")
    if urlsplit(url).scheme not in ("http", "https"):
        return jsonify(error=txt("server.plugins.http_only")), 400
    # 플러그인이 준 헤더는 넘겨요 (서비스마다 인증 헤더가 달라요). 브라우저와 이 앱의 것(Origin · 쿠키 · Sec-* …)은 빼요
    headers = {k: v for k, v in request.headers.items() if k.lower() not in _RELAY_DROP and not k.lower().startswith("sec-")}
    req = urllib.request.Request(url, data=request.get_data() or None, headers=headers, method=request.method)
    try:
        upstream = _relay_opener.open(req, timeout=_RELAY_SILENCE_SECONDS)
    except urllib.error.HTTPError as e:
        with e:
            return Response(e.read(), e.code, content_type=e.headers.get("Content-Type"))
    except (OSError, http.client.HTTPException) as e:
        return jsonify(error=txt("server.plugins.unreachable", url=url, e=e)), 502
    return Response(
        _relay_chunks(upstream),
        upstream.status,
        content_type=upstream.headers.get("Content-Type"),
        headers={"Cache-Control": "no-store"},
    )


# ---- 첨부 재생·읽기 위치 (PDF 마지막 페이지 · 영상/오디오 마지막 재생 위치) ----
# DB에 저장해서 같은 서버에 붙은 브라우저·기기 모두 이어서 볼 수 있어요. {파일 주소: {page} | {t}}
@app.get("/api/media-pos")
def media_pos_get() -> ResponseReturnValue:
    r = db().execute("SELECT value FROM plugin_data WHERE plugin='core' AND key='media_pos'").fetchone()
    return jsonify(pos=json.loads(r["value"]) if r else {})


@app.post("/api/media-pos")
def media_pos_set() -> ResponseReturnValue:
    d = request.get_json() or {}
    url = str(d.get("url") or "")
    if not FILE_NAME_RE.fullmatch(url):
        return jsonify(error=txt("server.plugins.not_attachment_url")), 400
    con = db()
    con.execute("BEGIN IMMEDIATE")
    r = con.execute("SELECT value FROM plugin_data WHERE plugin='core' AND key='media_pos'").fetchone()
    pos = json.loads(r["value"]) if r else {}
    cur = pos.get(url) or {}
    if "page" in d:
        cur["page"] = max(1, int(d["page"]))
    if "t" in d:
        cur["t"] = max(0.0, round(float(d["t"]), 1))
    if d.get("fit") in ("width", "page"):  # PDF 맞춤: 가로 · 세로
        cur["fit"] = d["fit"]
    if "rate" in d:  # 재생 속도
        cur["rate"] = min(4.0, max(0.25, float(d["rate"])))
    pos[url] = cur
    con.execute(
        "INSERT OR REPLACE INTO plugin_data(plugin, key, value) VALUES ('core','media_pos',?)", (json.dumps(pos),)
    )
    con.commit()
    return jsonify(ok=True)
