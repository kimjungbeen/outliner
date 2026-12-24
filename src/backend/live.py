"""여러 창 맞추기 — 쓰기마다 번호를 올리고 Server-Sent Events로 알려요"""

from __future__ import annotations

import json
import os
import threading
from collections import deque
from collections.abc import Iterable, Iterator

from flask import Response, jsonify, request
from flask.typing import ResponseReturnValue

from . import store
from .config import DB_PATH
from .web import app

# ---- 여러 브라우저 동기화 ----
# 쓰기 요청이 성공할 때마다 번호를 올리고, 열려 있는 모든 화면에 Server-Sent Events로 알려요.
# 화면은 자기가 보낸 변경(X-Client-Id)이 아닐 때만 새로 불러와요.
# 설정 · 기록(plugin_data)이 바뀌면 그 칸 이름도 같이 알려요 → 다른 창은 항목은 그대로 두고 그 설정만 다시 읽어요
# (메뉴바 · 단축키 · 북마크 · 마크업 …)
_sync = threading.Condition()


_events: list[tuple[int, str, str | None]] = []  # 최근 변경 [(번호, 보낸 화면 id, 바뀐 설정 'plugin/key' | None)]


_rev = 0


# 번호마다 바뀐 항목 — 읽어 둔 트리(pick.py)가 다시 읽지 않고 그 항목들만 고쳐 쓰게. None = 무엇이 바뀌었는지 몰라요
_changed: deque[tuple[int, frozenset[int] | None]] = deque(maxlen=2000)
MANY = 200_000  # 이보다 많으면 적어 두지 않아요 (그만큼이면 다시 읽는 편이 빨라요)


def changed_since(rev: int) -> set[int] | None:
    """rev 뒤로 바뀐 항목 id들 — 하나라도 모르면 None"""
    with _sync:
        if rev == _rev:
            return set()
        fresh = [ids for r, ids in _changed if r > rev]
        if len(fresh) != _rev - rev or None in fresh:
            return None
        return set().union(*(ids for ids in fresh if ids is not None))


def _bump(origin: str | None, key: str | None = None, ids: Iterable[int] | None = None) -> None:
    """바뀐 것을 알려요. key: 설정만 바뀌었으면 그 칸 (항목은 그대로) · ids: 바뀐 항목들 (모르면 None)"""
    global _rev
    known = frozenset(() if key is not None else ids) if key is not None or ids is not None else None
    with _sync:
        _rev += 1
        _changed.append((_rev, known if known is None or len(known) <= MANY else None))
        _events.append((_rev, origin or "", key))
        del _events[:-500]
        _sync.notify_all()


# 첨부 파일만 다루는 요청 (항목은 그대로예요)
FILES_ONLY = ("/api/upload", "/api/file-text", "/api/pdf-text", "/api/print-pdf")


@app.after_request
def _track_writes(resp: Response) -> Response:
    if (
        request.method in ("POST", "PATCH", "PUT", "DELETE")
        and request.path.startswith("/api/")
        and resp.status_code < 400
        and not request.path.startswith(
            ("/api/plugin-data", "/api/media-pos", "/api/attachments", "/api/remote", "/api/read", "/api/apply")  # 고르기 · 읽기는 바꾸지 않고, apply는 바꿨을 때만 스스로 알려요
        )
    ):
        _bump(request.headers.get("X-Client-Id"), ids=() if request.path.startswith(FILES_ONLY) else None)
    if (
        resp.status_code < 400
        and request.method == "GET"
        and not request.path.startswith(("/api/", "/files/"))
        and "Cache-Control" not in resp.headers
    ):
        # 화면 · 플러그인 · 라이브러리 파일은 매번 '바뀌었는지'만 물어봐요 (안 바뀌었으면 304라 가벼워요).
        # 이 머리글이 없으면 브라우저가 알아서 한동안 저장해 둔 걸 써서(특히 폰 크롬) 앱을 새 버전으로 바꿔도 예전
        # 화면이 떠요
        resp.headers["Cache-Control"] = "no-cache"
    return resp


# 실시간 연결 수 (브라우저마다 하나: 창들이 연결 하나를 나눠 써요). 전용 창 실행기가 '마지막 창이 닫히면 서버도 끄기'에
# 써요
_clients = 0


@app.get("/api/events")
def events() -> ResponseReturnValue:
    def stream() -> Iterator[str]:
        global _clients
        with _sync:
            _clients += 1
        try:
            cur = _rev
            yield "retry: 1500\n\n"
            # 처음 연결: 지금 DB의 epoch
            yield f"data: {json.dumps({'rev': cur, 'origins': [], 'epoch': store._epoch})}\n\n"
            while True:
                with _sync:
                    if _rev == cur:
                        _sync.wait(timeout=5)
                    fresh = [(o, k) for r, o, k in _events if r > cur]
                    changed = _rev != cur
                    cur = _rev
                if changed:
                    nodes = sorted(
                        {o for o, k in fresh if k is None}
                    )  # 항목이 바뀐 화면들 (없으면 항목은 다시 받지 않아요)
                    data = sorted({(k, o) for o, k in fresh if k is not None})  # 바뀐 설정 [칸, 보낸 화면]
                    yield f"data: {json.dumps({'rev': cur, 'origins': nodes, 'data': data, 'epoch': store._epoch})}\n\n"
                else:
                    yield ": ping\n\n"  # 연결 유지 (창이 닫혔으면 여기서 알아채요)
        finally:
            with _sync:
                _clients -= 1

    return Response(
        stream(), mimetype="text/event-stream", headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"}
    )


@app.get("/api/ping")
def ping() -> ResponseReturnValue:
    """python -m outliner가 '이미 켜진 이 앱의 서버인지' 확인할 때 써요 (pid: 강제로 끌 때 kill pid)"""
    return jsonify(app="outliner", db=str(DB_PATH.resolve()), clients=_clients, epoch=store._epoch, pid=os.getpid())


def open_clients() -> int:
    return _clients
