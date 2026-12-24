"""로컬 outliner 서버. 실행: python src/server.py — 여기서는 켜기만 하고, 하는 일은 backend/의 모듈마다 있어요"""

import os

from backend import apply, files, journal, linkinfo, live, nodes, page, pick, plugins, read, remote, search, transfer, vault  # noqa: F401 — 가져오면 주소가 등록돼요
from backend.config import DB_PATH  # noqa: F401 — __main__이 써요
from backend.store import init_db
from backend.text import txt
from backend.web import app

if __name__ == "__main__":
    init_db()
    port = int(
        os.environ.get("OUTLINER_PORT", 4300)
    )  # OUTLINER → 키패드 68 85 46 37 → 두 자리씩 더한 일의 자리 = 4300 (5000은 맥 AirPlay와 겹쳐 403이 나요)
    url = f"http://127.0.0.1:{port}"
    print(txt("server.main.open_url", url=url), flush=True)
    app.run(host="127.0.0.1", port=port, threaded=True)  # 로컬 전용: 외부에서 접속할 수 없어요
