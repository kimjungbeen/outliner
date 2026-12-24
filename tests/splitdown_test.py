"""세로로 긴 화면에서는 분할 칸이 아래에 놓이고, 회전(창 크기)에 따라 바뀌며, 끌면 높이의 1/2 · 1/3 …에 붙어요. 사용: python3 tests/splitdown_test.py <앱 포트>"""
import sys
import requests
import _routes  # noqa: F401
from playwright.sync_api import sync_playwright

B = f"http://127.0.0.1:{sys.argv[1]}"
for r in requests.get(B + "/api/children").json().get("nodes", []):
    requests.delete(B + f"/api/nodes/{r['id']}")
add = lambda c: requests.post(B + "/api/nodes", json={"parent_id": None, "position": None, "content": c}).json()["id"]
t = add("가 볼 항목"); e = add(f"![]({B}/#{t})")
fails = []


def check(n, ok, extra=""):
    print(("PASS " if ok else "FAIL ") + n, "" if ok else extra)
    if not ok:
        fails.append(n)


with sync_playwright() as p:
    br = p.chromium.launch(); pg = br.new_page(viewport={"width": 820, "height": 1180}); errs = []
    pg.on("pageerror", lambda x: errs.append(str(x)))
    pg.goto(B); pg.wait_for_selector("#tree .text"); pg.wait_for_timeout(800)
    card = pg.locator(".att-emb.page"); card.hover(); card.locator(".att-emb-bar button").nth(2).click(); pg.wait_for_timeout(500)
    box = lambda: pg.locator(".att-emb.split").bounding_box()
    b = box()
    check("세로 화면: 칸이 아래에 가득 너비", b["x"] == 0 and abs(b["width"] - 820) < 1.5 and abs(b["y"] + b["height"] - 1180) < 1.5, b)
    pad = pg.evaluate("parseFloat(getComputedStyle(document.body).paddingBottom)")
    check("앱은 위쪽 자리 (아래 여백 = 칸 높이)", abs(pad - b["height"]) < 1.5, (pad, b["height"]))

    def drag(to_y, hold=None):
        g = pg.locator(".split-grip").bounding_box(); x = g["x"] + 300
        pg.mouse.move(x, g["y"] + 4); pg.mouse.down(); pg.mouse.move(x, to_y, steps=8)
        if hold: hold()
        pg.mouse.up(); pg.wait_for_timeout(300)

    seen = []
    drag(1180 - 590 + 15, lambda: seen.append(pg.locator(".split-snap").inner_text() if pg.locator(".split-snap:not([hidden])").count() else ""))
    check("1/2 가까이 → 590에 붙음 · 표시 1/2", abs(box()["height"] - 590) < 1.5 and seen == ["1/2"], (box(), seen))
    check("높이는 따로 기억", pg.evaluate("[localStorage.getItem('outliner.split.height'), localStorage.getItem('outliner.split.width')]") == ["f0.5", None])
    drag(1180 - 700)
    check("가까운 비율이 없으면 그 자리 (700)", abs(box()["height"] - 700) < 1.5, box())
    drag(1180 - 393 + 10)
    check("1/3 → 393", abs(box()["height"] - 393) < 1.5, box())
    pg.set_viewport_size({"width": 1180, "height": 820}); pg.wait_for_timeout(300)
    b = box()
    check("가로로 돌리면 오른쪽으로", abs(b["height"] - 820) < 1.5 and abs(b["x"] + b["width"] - 1180) < 1.5 and b["y"] == 0, b)
    pg.set_viewport_size({"width": 820, "height": 1180}); pg.wait_for_timeout(300)
    check("다시 세로로 → 아래, 기억한 1/3", abs(box()["height"] - 393) < 1.5 and box()["x"] == 0, box())
    pg.set_viewport_size({"width": 400, "height": 800}); pg.wait_for_timeout(300)
    b = box()
    check("좁은 화면은 전처럼 화면 가득", b["x"] == 0 and b["y"] == 0 and abs(b["height"] - 800) < 1.5, b)
    check("오류 없음", not errs, errs)
    br.close()

print("FAIL" if fails else "PASS", "splitdown_test", fails or "")
sys.exit(1 if fails else 0)
