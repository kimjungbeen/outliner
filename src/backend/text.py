"""서버의 글자 — 앱 화면과 같은 글자 파일(static/texts/ko.json)에서 읽어요. 코드에는 키만: t("server.node.missing")
값 속 {이름}은 키워드 값으로 바꿔요: t("server.file.too_big", mb=1024). 없는 키는 키 그대로 돌려줘요."""

from __future__ import annotations

import json
import re
from functools import lru_cache
from pathlib import Path
from typing import Any


@lru_cache(maxsize=1)
def texts() -> dict[str, Any]:
    path = Path(__file__).parent.parent / "static" / "texts" / "ko.json"  # config를 부르면 돌고 돌아요 (config도 글자를 써요)
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def lookup(key: str) -> str | None:
    v: Any = texts()
    for part in key.split("."):
        if not isinstance(v, dict) or part not in v:
            return None
        v = v[part]
    return v if isinstance(v, str) else None


def t(key: str, **values: Any) -> str:
    s = lookup(key)
    if s is None:
        return key
    if not values:
        return s
    return re.sub(r"\{(\w+)\}", lambda m: str(values[m.group(1)]) if m.group(1) in values else m.group(0), s)


txt = t  # 코드 속 t(시간 · 글 같은 변수)와 헷갈리지 않게 이 이름으로 써요
