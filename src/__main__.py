"""python -m outliner (또는 outliner) — 서버만 켜요. 맨 앞에 접속 주소(기본 http://127.0.0.1:4300)를 보여 주고, 그 뒤로
서버 기록(요청 · 오류)이 이어져요 · 끄기는 Ctrl+C
옵션: --port 4300 (OUTLINER_PORT). 이미 같은 보관함의 서버가 켜져 있으면 주소만 알려 줘요.
그 포트를 다른 보관함의 Outliner나 다른 프로그램이 쓰고 있으면 포트를 바꾸지 않고 누가 쓰는지 알려 주고 끝나요
(주소가 바뀌면 브라우저에 저장한 화면 설정이 따로 놀아서 — 다른 포트로 켜려면 --port)
"""

from __future__ import annotations

import argparse
import json
import os
import socket
import subprocess
import sys
import time
import urllib.request
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).parent))  # server · backend는 꾸러미 이름 없이 불러요

from backend.text import txt  # noqa: E402 — 위 경로를 넣은 뒤에 불러요

# 이 컴퓨터의 서버를 부를 땐 시스템 프록시를 거치지 않아요 — urllib는 127.0.0.1도 프록시로 보내서, 프록시 너머의 다른
# Outliner가 대답할 수 있어요
_local = urllib.request.build_opener(urllib.request.ProxyHandler({}))


def our_server(port: int, timeout: float = 0.8) -> dict[str, Any] | None:
    """그 포트에 이 앱의 서버가 떠 있으면 그 정보({ app, db, … })를, 아니면 None"""
    try:
        with _local.open(f"http://127.0.0.1:{port}/api/ping", timeout=timeout) as r:
            info = json.loads(r.read())
            return info if info.get("app") == "outliner" else None
    except Exception:
        return None


def port_owner(port: int) -> int | None:
    """그 포트를 잡고 있는 프로그램의 PID (lsof가 있으면 — 맥 · 리눅스 · Termux에 pkg install lsof) | None"""
    try:
        out = subprocess.run(
            ["lsof", "-nP", "-t", f"-iTCP:{port}", "-sTCP:LISTEN"], capture_output=True, text=True, timeout=5
        ).stdout.split()
        return int(out[0]) if out else None
    except (OSError, ValueError, subprocess.SubprocessError):
        return None


def port_free(port: int) -> bool:
    """그 포트로 켤 수 있는지 (방금 끈 서버의 연결이 남아 있어도 다시 써요 — 서버(werkzeug)도 이렇게 열어요)"""
    with socket.socket() as s:
        s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        try:
            s.bind(("127.0.0.1", port))
            return True
        except OSError:
            return False


def main() -> None:
    ap = argparse.ArgumentParser(prog="python -m outliner", description=txt("server.main.description"))
    ap.add_argument("--port", type=int, default=int(os.environ.get("OUTLINER_PORT", 4300)))
    a = ap.parse_args()
    import server

    port, url = a.port, f"http://127.0.0.1:{a.port}"
    info = None
    if not port_free(port):  # 누가 쓰고 있어요 — 느린 기기(휴대폰)에서 바쁜 서버도 알아보게 몇 초 더 물어봐요
        end = time.time() + 6
        while not info and not port_free(port) and time.time() < end:
            info = our_server(port, timeout=2)
            if not info:
                time.sleep(0.5)
    pid = (info or {}).get("pid") or (None if port_free(port) else port_owner(port))
    kill = f"kill {pid}" if pid else txt("server.main.open_url")
    if info and info.get("db") == str(server.DB_PATH.resolve()):
        print(txt("server.main.already_running", url=url, v2=pid or "?", kill=kill), flush=True)
        return
    if info:
        sys.exit(
            txt(
                "server.main.other_vault",
                port=port,
                v2=pid or "?",
                v3=Path(info["db"]).parent,
                url=url,
                parent=server.DB_PATH.parent,
                kill=kill,
                v7=pid or "PID",
            )
        )
    if not port_free(port):
        who = f"PID {pid}" if pid else txt("server.main.lsof_hint", port=port)
        sys.exit(txt("server.main.port_busy", port=port, who=who, v3="kill " + str(pid) if pid else "kill PID"))
    server.init_db()
    print(txt("server.main.serving", port=port), flush=True)
    print(txt("server.main.vault", parent=server.DB_PATH.parent), flush=True)
    print(txt("server.main.pid", v1=os.getpid(), v2=os.getpid()), flush=True)
    try:
        server.app.run(
            host="127.0.0.1", port=port, threaded=True, use_reloader=False
        )  # 로컬 전용: 다른 기기에서는 접속할 수 없어요
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
