"""바뀐 항목 적어 두기 — 바깥 저장소와 맞출 때 보관함 전체를 비교하지 않고 바뀐 항목만 보게 해요

맞춘 뒤 바뀐 항목 번호를 트리거가 remote_log에 적어요 (표 · 트리거는 store.py SCHEMA). 적는 데 쓰는 '차수'(remote_tick.n)는 맞출 때마다
하나씩 올라가요: 차수 n에 표시(mark)해 두면, 그 뒤 바뀐 것은 모두 n보다 큰 차수로 적혀요.
저장소마다 어디까지 맞췄는지는 remote_seen에 — 맞춘 표시(mark)가 다르거나 없으면 '모름'이라, 부르는 쪽이 예전처럼 전체를 비교해요.
한 번도 맞추지 않은 보관함은 remote_tick이 비어 있어서 아무것도 적지 않아요.
"""

from __future__ import annotations

import sqlite3
import uuid


def tick(con: sqlite3.Connection) -> str:
    """지금까지를 한 차수로 끊어요 → 표시 '<run>:<차수>' (이 뒤 바뀐 것은 더 큰 차수로 적혀요). 부르는 쪽이 commit"""
    r = con.execute("SELECT run, n FROM remote_tick").fetchone()
    if r is None:
        run, n = uuid.uuid4().hex, 0
        con.execute("INSERT INTO remote_tick(run, n) VALUES (?, 1)", (run,))
    else:
        run, n = r
        con.execute("UPDATE remote_tick SET n = n + 1")
    return f"{run}:{n}"


def seen(con: sqlite3.Connection, key: str, mark: str, at: str) -> None:
    """저장소 key와 at(tick의 표시)까지 맞췄다고 적고, 모든 저장소가 맞춘 기록은 지워요. 부르는 쪽이 commit"""
    run, _, n = at.partition(":")
    con.execute("DELETE FROM remote_seen WHERE key=?", (key,))
    if not con.execute("SELECT 1 FROM remote_tick WHERE run=?", (run,)).fetchone():
        return  # 그사이 보관함을 통째로 바꿔서 기록이 끊겼어요 → 모름
    con.execute("INSERT INTO remote_seen(key, mark, n) VALUES (?,?,?)", (key, mark, int(n)))
    con.execute("DELETE FROM remote_log WHERE n <= (SELECT MIN(n) FROM remote_seen)")


def since(con: sqlite3.Connection, key: str, mark: str | None) -> int | None:
    """저장소 key와 mark 판으로 맞춘 차수 — 그 뒤 바뀐 항목은 remote_log의 n이 이보다 큰 것. 모르면 None"""
    r = con.execute("SELECT n FROM remote_seen WHERE key=? AND mark=?", (key, mark)).fetchone()
    return r[0] if r else None


def forget(con: sqlite3.Connection) -> None:
    """적기를 그만두고 기록을 버려요 — 보관함을 통째로 바꾸기 직전에 (수백만 줄을 적지 않게). 다음에 맞출 때 새로 시작해요"""
    for t in ("remote_tick", "remote_seen", "remote_log"):
        con.execute(f"DELETE FROM {t}")
