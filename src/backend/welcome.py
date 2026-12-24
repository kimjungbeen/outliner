"""처음 켠 빈 보관함에 넣는 '시작하기' — 둘러보기 영상 + 직접 해 보는 안내문 (글은 ko.json의 server.welcome)"""

from __future__ import annotations

import hashlib
import shutil
import sqlite3

from .config import BASE, FILES_DIR
from .text import txt

VIDEOS = {"video": "welcome.mp4", "keep_video": "welcome-keep.mp4"}  # 글 키 → static/의 영상 파일

# 안내문: (글 키, 하위, 접어 두기)
Item = tuple[str, "list[Item]", bool]
TRY: list[Item] = [
    ("try_enter", [], False),
    ("try_tab", [], False),
    ("try_fold", [("try_fold_child", [], False)], False),
    ("try_zoom", [("try_zoom_child", [], False)], False),
    ("try_palette", [], False),
    ("try_find", [], False),
]
MORE: list[Item] = [
    (k, [], False) for k in ("more_menu", "more_todo", "more_format", "more_file", "more_move", "more_undo", "more_tag")
]
KEEP: list[Item] = [
    (k, [], False) for k in ("keep_video", "keep_fav", "keep_bar", "keep_text", "keep_tag", "keep_menu", "keep_key")
]
GUIDE: list[Item] = [
    ("video", [], False),
    ("try", TRY, False),
    ("keep", KEEP, True),
    ("more", MORE, True),
    ("done", [], False),
]


def _add_video(key: str) -> str | None:
    """영상을 보통 첨부처럼 내용 해시 이름으로 첨부 폴더에 → 글에 적을 첨부 표시 (못 넣으면 None — 안내문만)"""
    src = BASE / "static" / VIDEOS[key]
    try:
        name = hashlib.sha256(src.read_bytes()).hexdigest()[:24] + ".mp4"
        FILES_DIR.mkdir(parents=True, exist_ok=True)
        if not (FILES_DIR / name).exists():
            shutil.copyfile(src, FILES_DIR / name)
    except OSError:
        return None
    return f"![{txt(f'server.welcome.{key}')}](/files/{name})"


def add_welcome(con: sqlite3.Connection) -> None:
    """항목이 한 번도 없던 DB에만 넣어요 — 다 지운 뒤 다시 켜도 되살아나지 않게 (쓴 번호가 sqlite_sequence에 남아요)"""
    if con.execute("SELECT 1 FROM nodes LIMIT 1").fetchone():
        return
    if con.execute("SELECT 1 FROM sqlite_sequence WHERE name='nodes'").fetchone():
        return

    def add(parent: int | None, pos: int, text: str, collapsed: bool = False) -> int | None:
        return con.execute(
            "INSERT INTO nodes(parent_id, position, content, collapsed) VALUES (?,?,?,?)",
            (parent, pos, text, int(collapsed)),
        ).lastrowid

    def add_all(parent: int | None, items: list[Item]) -> None:
        for i, (key, kids, collapsed) in enumerate(items):
            text = _add_video(key) if key in VIDEOS else txt(f"server.welcome.{key}")
            if text:
                add_all(add(parent, i, text, collapsed), kids)

    add_all(add(None, 0, txt("server.welcome.title")), GUIDE)
