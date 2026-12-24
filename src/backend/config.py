"""보관함 위치 · 경로 · 첨부 형식 — 다른 모듈은 모두 이 위에 있어요"""

from __future__ import annotations

import json
import os
import shutil
import threading
import time
from pathlib import Path
from typing import Any

from .text import txt

BASE = Path(__file__).parent.parent  # 코드 (static/ · plugins/ — pip으로 설치하면 outliner 꾸러미)


def data_dir() -> Path:
    """기본 보관함(글 · 첨부 · 설정을 두는 곳). 개발 폴더(pyproject.toml 옆 — pip install -e)에서 켜면 그 폴더의 data/,
    .whl로 설치했으면 홈 폴더의 Outliner/ — 코드와 따로라 업데이트 · 지우기를 해도 그대로예요. 명령 vault로 다른 폴더로
    바꿀 수 있어요"""
    if (BASE.parent / "pyproject.toml").is_file():
        return BASE.parent / "data"
    return Path.home() / "Outliner"


# 보관함(vault) — 데이터 폴더를 다른 곳으로 (명령 vault): 기본 위치에 location.json { path, move_from? } — 다음에 켤
# 때부터 그 폴더를 써요.
# 써 온 보관함은 기본 위치의 vaults.json { history: [{ path, t }] }에 남겨요 (보관함 DB 밖이라 바꿔도 그대로 · 최근
# 20개)
# move_from이 있으면 켜면서(DB를 열기 전) 그 폴더의 것을 새 폴더로 옮겨요. OUTLINER_DB(테스트 · 안드로이드 앱)가 있으면
# 그게 먼저예요
LOCATION = data_dir() / "location.json"


VAULTS = data_dir() / "vaults.json"


def _read_location() -> dict[str, Any] | None:
    try:
        loc = json.loads(LOCATION.read_text(encoding="utf-8"))
        return loc if isinstance(loc, dict) and loc.get("path") else None
    except (OSError, ValueError):
        return None


def _move_data(src: Path, dst: Path) -> None:
    """src 폴더의 것(location.json 빼고)을 dst로. 같은 디스크면 이름만 바꾸고, 다른 디스크면 다 복사한 뒤에 지워요
    (중간에 실패해도 원본은 그대로)"""
    dst.mkdir(parents=True, exist_ok=True)
    items = [x for x in src.iterdir() if x.name != LOCATION.name and not (dst / x.name).exists()]
    if src.stat().st_dev == dst.stat().st_dev:
        for x in items:
            x.rename(dst / x.name)
        return
    for x in items:
        (shutil.copytree if x.is_dir() else shutil.copy2)(x, dst / x.name)
    for x in items:
        shutil.rmtree(x) if x.is_dir() else x.unlink()


def _resolve_data() -> Path:
    loc = _read_location()
    if not loc:
        return data_dir()
    d = Path(loc["path"])
    src = Path(loc["move_from"]) if loc.get("move_from") else None
    if src and src.resolve() != d.resolve() and src.is_dir():
        try:
            print(txt("server.config.moving_data", src=src, d=d), flush=True)
            _move_data(src, d)
        except OSError as e:  # 못 옮기면 이번에는 예전 폴더로 켜고, 다음에 다시 해 봐요
            print(txt("server.config.move_failed", e=e), flush=True)
            return src
    if d.resolve() == data_dir().resolve():
        LOCATION.unlink(missing_ok=True)  # 기본 위치로 돌아왔으면 메모도 필요 없어요
    elif src:
        LOCATION.write_text(json.dumps({"path": str(d)}, ensure_ascii=False), encoding="utf-8")
    return d


def vault_history() -> list[dict[str, Any]]:
    try:
        h = json.loads(VAULTS.read_text(encoding="utf-8")).get("history")
        return [x for x in h if isinstance(x, dict) and x.get("path")] if isinstance(h, list) else []
    except (OSError, ValueError, AttributeError):
        return []


def remember_vault(path: Path | str, what: str = "open") -> None:
    """보관함 기록에 남겨요 (맨 앞으로) — what: open(이 보관함으로 켬) · set(다음에 켤 곳으로 정함)"""
    try:
        p = str(Path(path))
        h = [{"path": p, "t": int(time.time()), "what": what}] + [x for x in vault_history() if x["path"] != p]
        data_dir().mkdir(parents=True, exist_ok=True)
        VAULTS.write_text(json.dumps({"history": h[:20]}, ensure_ascii=False, indent=1), encoding="utf-8")
    except OSError:
        pass  # 기록은 못 남겨도 켜는 데는 지장 없어요


DB_PATH = Path(
    os.environ.get("OUTLINER_DB") or _resolve_data() / "app.db"
)  # 테스트 · 안드로이드 앱은 OUTLINER_DB로 바꿔요


PLUGIN_DIR = BASE / "plugins"


FILES_DIR = DB_PATH.parent / f"{DB_PATH.stem}-files"  # 첨부 파일(이미지·영상·오디오·PDF·문서)이 저장되는 곳


AUDIO_EXT = {"mp3", "wav", "m4a", "aac", "ogg", "oga", "opus", "flac", "weba"}
# 카메라 RAW 사진 (보기 · 보정 — 원본은 그대로, 내보내기는 JPEG로)
# 캐논 · 니콘 · 소니 · DNG · 후지 · 올림푸스 · 파나소닉 · 펜탁스 · 시그마 · 핫셀 · 라이카 …
RAW_EXT = {
    "cr2",
    "cr3",
    "crw",
    "nef",
    "nrw",
    "arw",
    "srf",
    "sr2",
    "dng",
    "raf",
    "orf",
    "rw2",
    "rwl",
    "pef",
    "srw",
    "x3f",
    "3fr",
    "fff",
    "iiq",
    "mos",
    "mrw",
    "kdc",
    "dcr",
    "erf",
}


ATTACH_EXT = {
    "png",
    "jpg",
    "jpeg",
    "gif",
    "webp",
    "avif",
    "bmp",
    "heic",
    "heif",
    "mp4",
    "webm",
    "mov",
    "m4v",
    "ogv",
    "pdf",
    "docx",
    "xlsx",
    "hwp",
    "hwpx",
    "pptx",  # 파워포인트 (보기만, 예전 .ppt는 못 열어요)
    "zip",  # 압축 파일 (안의 파일 목록 · 꺼내기)
    "bin",
} | AUDIO_EXT  # heic · heif: 아이폰 사진 (브라우저가 못 열면 화면이 JPEG로 바꿔 보여 줘요) · docx: Word 문서 · xlsx: 엑셀 (예전 .doc · .xls은 못 열어요) · hwp · hwpx: 한글 문서 (보기만)
# bin: 보기로 열 수 없는 그 밖의 파일 — 내려받기만 하는 첨부. 원래 이름(확장자 포함)은 글의 [이름]에 남아요 (OTHER_EXT)
ATTACH_EXT |= RAW_EXT  # 카메라 RAW 사진


OTHER_EXT = "bin"  # 보기가 없는 파일은 이 확장자로 저장해요 — 주소 모양(/files/해시.확장자)이 그대로고, 브라우저가 열지 않고 내려받아요


def _kind(ext: str) -> str:
    return (
        "file"
        if ext == OTHER_EXT
        else "image"
        if ext in {"png", "jpg", "jpeg", "gif", "webp", "avif", "bmp", "heic", "heif"} | RAW_EXT
        else "pdf"
        if ext == "pdf"
        else "doc"
        if ext == "docx"
        else "sheet"
        if ext == "xlsx"
        else "hwp"
        if ext in {"hwp", "hwpx"}
        else "pptx"
        if ext == "pptx"
        else "zip"
        if ext == "zip"
        else "audio"
        if ext in AUDIO_EXT
        else "video"
    )


ATTACH_LIMIT = 1024**3


PAGE = 300  # 한 부모 아래에서 한 번에 불러오는 자식 수


VIEW_CAP = 3000  # 한 화면(view) 요청이 돌려주는 노드 최대 개수


# 플러그인의 비밀 칸 (API 키 · 토큰): DB 밖 이 기기의 파일이라 백업 · 바깥 저장소 맞추기 · 다른 기기에 실리지 않아요.
# 테스트(OUTLINER_DB)는 그 DB 옆에, 평소에는 기본 보관함 폴더에 둬요 (보관함을 옮겨도 이 기기에 남아요)
SECRETS_PATH = (DB_PATH.parent if os.environ.get("OUTLINER_DB") else data_dir()) / "secrets.json"
_secrets_lock = threading.Lock()


def read_secrets() -> dict[str, dict[str, Any]]:
    try:
        d = json.loads(SECRETS_PATH.read_text(encoding="utf-8"))
        return {k: v for k, v in d.items() if isinstance(v, dict)} if isinstance(d, dict) else {}
    except (OSError, ValueError):
        return {}


def save_secret(plugin: str, key: str, value: Any) -> None:
    """값을 넣거나(value) 지워요(None · 빈 글). 나만 읽을 수 있게(600) 써요"""
    with _secrets_lock:
        d = read_secrets()
        mine = d.setdefault(plugin, {})
        if value not in (None, ""):
            mine[key] = value
        elif mine.pop(key, None) is None:
            return
        if not mine:
            d.pop(plugin)
        SECRETS_PATH.parent.mkdir(parents=True, exist_ok=True)
        tmp = SECRETS_PATH.with_suffix(".tmp")
        fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump(d, f, ensure_ascii=False)
        os.replace(tmp, SECRETS_PATH)
