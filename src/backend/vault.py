"""보관함(데이터 폴더) 바꾸기"""

from __future__ import annotations

import json
import os
import sys
import threading
import time
from pathlib import Path

from flask import jsonify, request
from flask.typing import ResponseReturnValue

from .config import DB_PATH, LOCATION, _read_location, data_dir, remember_vault, vault_history
from .text import txt
from .web import app


@app.get("/api/vault")
def vault() -> ResponseReturnValue:
    """보관함(데이터 폴더) { path: 지금, default: 기본 위치, fixed: OUTLINER_DB로 정해져 바꿀 수 없음, next: 다음에 켤
    때 쓸 곳(바꿔 둔 게 있으면), move: 그때 옮기는지,
    history: 써 온 보관함 [{ path, t(초), what: open · set, exists, has_data }] (최근 것부터) }"""
    loc = _read_location()
    nxt = Path(loc["path"]) if loc else data_dir()
    pending = not os.environ.get("OUTLINER_DB") and nxt.resolve() != DB_PATH.parent.resolve()
    return jsonify(
        path=str(DB_PATH.parent),
        default=str(data_dir()),
        fixed=bool(os.environ.get("OUTLINER_DB")),
        next=str(nxt) if pending else None,
        move=bool(pending and loc and loc.get("move_from")),
        history=[
            {**x, "exists": Path(x["path"]).is_dir(), "has_data": (Path(x["path"]) / "app.db").is_file()}
            for x in vault_history()
        ],
    )


def _folder_arg() -> tuple[Path | None, str | None]:
    raw = str((request.get_json() or {}).get("path") or "").strip()
    p = Path(os.path.expanduser(raw)) if raw else None
    if not p or not p.is_absolute():
        return None, txt("server.vault.need_full_path_eg")
    return p, None


@app.post("/api/vault/check")
def vault_check() -> ResponseReturnValue:
    """{ path } → { path, exists, has_data(그 폴더에 이미 글 app.db가 있음), current(지금 쓰는 폴더), error }"""
    p, err = _folder_arg()
    if err or p is None:
        return jsonify(error=err)
    if p.exists() and not p.is_dir():
        return jsonify(error=txt("server.vault.not_folder"))
    return jsonify(
        path=str(p),
        exists=p.is_dir(),
        has_data=(p / "app.db").is_file(),
        current=p.exists() and p.resolve() == DB_PATH.parent.resolve(),
    )


@app.get("/api/vault/browse")
def vault_browse() -> ResponseReturnValue:
    """폴더 찾아보기 (브라우저 안의 창이 써요 — 브라우저 파일 창은 실제 경로를 알려 주지 않아서) ?path=폴더(없으면 지금
    보관함의 위 폴더) · hidden=1이면 .으로 시작하는 폴더도
    → { path, parent(맨 위면 null), has_data(그 폴더에 글 app.db), dirs: [{ name, path, has_data }], home, roots:
    드라이브(윈도우) · / } | { error, path }"""
    raw = (request.args.get("path") or "").strip()
    p = Path(os.path.expanduser(raw)) if raw else DB_PATH.parent.parent
    if not p.is_absolute():
        return jsonify(error=txt("server.vault.need_full_path"), path=raw)
    p = p.resolve()
    while not p.is_dir() and p != p.parent:  # 없는 폴더면 있는 데까지 올라가요
        p = p.parent
    hidden = request.args.get("hidden") == "1"
    try:
        dirs = []
        for x in sorted(p.iterdir(), key=lambda x: x.name.lower()):
            try:
                if x.is_dir() and (hidden or not x.name.startswith(".")):
                    dirs.append({"name": x.name, "path": str(x), "has_data": (x / "app.db").is_file()})
            except OSError:
                continue  # 들어갈 수 없는 폴더는 빼요
    except OSError as e:
        return jsonify(error=txt("server.vault.cannot_open", v1=e.strerror or e), path=str(p))
    roots = [f"{d}:\\" for d in "ABCDEFGHIJKLMNOPQRSTUVWXYZ" if Path(f"{d}:\\").exists()] if os.name == "nt" else ["/"]
    return jsonify(
        path=str(p),
        parent=str(p.parent) if p.parent != p else None,
        has_data=(p / "app.db").is_file(),
        dirs=dirs,
        home=str(Path.home()),
        roots=roots,
    )


@app.post("/api/vault")
def vault_set() -> ResponseReturnValue:
    """{ path, move } → 다음에 켤 때부터 그 폴더를 써요. move면 그때 지금 폴더의 것을 옮겨 가요 (그 폴더에 글이 있으면
    안 돼요) → { ok, path, move } | { error }"""
    if os.environ.get("OUTLINER_DB"):
        return jsonify(error=txt("server.vault.fixed"))
    p, err = _folder_arg()
    if err or p is None:
        return jsonify(error=err)
    move = bool((request.get_json() or {}).get("move"))
    cur = DB_PATH.parent
    try:
        p.mkdir(parents=True, exist_ok=True)
        probe = p / ".outliner-write-test"
        probe.write_text("ok")
        probe.unlink()
    except OSError as e:
        return jsonify(error=txt("server.vault.cannot_write", v1=e.strerror or e))
    same = p.resolve() == cur.resolve()
    if move and not same and (p / "app.db").is_file():
        return jsonify(error=txt("server.vault.has_data"))
    move = move and not same
    loc = {"path": str(p), **({"move_from": str(cur)} if move else {})}
    if p.resolve() == data_dir().resolve() and not move:
        LOCATION.unlink(missing_ok=True)  # 기본 위치 그대로 쓰기 (지금 기본 위치이면 바꿔 둔 것 취소)
    else:
        data_dir().mkdir(parents=True, exist_ok=True)
        LOCATION.write_text(json.dumps(loc, ensure_ascii=False), encoding="utf-8")
    if not same:
        remember_vault(p, "set")
    return jsonify(ok=True, path=str(p), move=move, same=same)


@app.post("/api/vault/restart")
def vault_restart() -> ResponseReturnValue:
    """서버를 같은 명령으로 다시 켜요 (바꿔 둔 보관함을 바로 쓰려고 — 옮겨 가기도 켜면서 해요) → { ok, pid }.
    답을 보낸 뒤 이 프로세스를 새 서버로 바꿔요(exec) — 화면은 /api/ping의 db가 바뀌면 새로고침해요 (pid는 그대로)"""
    if os.environ.get("OUTLINER_DB"):
        return jsonify(error=txt("server.vault.fixed"))
    argv = [sys.executable, *getattr(sys, "orig_argv", [sys.executable, *sys.argv])[1:]]  # python -m outliner · outliner · python src/server.py 그대로

    def later() -> None:
        time.sleep(0.5)  # 답이 나갈 틈
        sys.stdout.flush()
        # 열린 파일 · 소켓은 새 서버로 넘기지 않아요 (넘어가면 포트를 이 서버가 계속 잡고 있어서 새 서버가 못 켜져요)
        try:
            fds = [int(f) for f in os.listdir("/dev/fd")]  # 맥 · 리눅스 (윈도우는 exec가 새 프로세스라 괜찮아요)
        except OSError:
            fds = []
        for fd in fds:
            if fd > 2:
                try:
                    os.set_inheritable(fd, False)
                except OSError:
                    pass
        os.execv(sys.executable, argv)

    threading.Thread(target=later, daemon=True).start()
    return jsonify(ok=True, pid=os.getpid())
