"""분할 경계를 끌어 놓을 때 화면의 1/2 · 1/3 · 1/4 · 2/3 · 3/4 가까이면 그 비율에 붙고, 비율로 기억해요. 사용: python3 tests/splitsnap_test.py <앱 포트>"""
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
    br = p.chromium.launch(); pg = br.new_page(viewport={"width": 1200, "height": 800}); errs = []
    pg.on("pageerror", lambda x: errs.append(str(x)))
    pg.goto(B); pg.wait_for_selector("#tree .text"); pg.wait_for_timeout(800)
    card = pg.locator(".att-emb.page"); card.hover(); card.locator(".att-emb-bar button").nth(2).click(); pg.wait_for_timeout(500)
    sw = lambda: pg.locator(".att-emb.split").bounding_box()["width"]

    def drag(to_x, hold=None):
        g = pg.locator(".split-grip").bounding_box(); y = g["y"] + 300
        pg.mouse.move(g["x"] + 4, y); pg.mouse.down(); pg.mouse.move(to_x, y, steps=8)
        if hold: hold()
        pg.mouse.up(); pg.wait_for_timeout(300)

    seen = []
    drag(1200 - 600 + 15, lambda: seen.append(pg.locator(".split-snap").inner_text() if pg.locator(".split-snap:not([hidden])").count() else ""))
    check("1/2 가까이(15px) → 600에 붙음 · 표시 1/2", abs(sw() - 600) < 1.5 and seen == ["1/2"], (sw(), seen))
    check("비율로 기억", pg.evaluate("localStorage.getItem('outliner.split.width')") == "f0.5")
    drag(1200 - 400 + 10)
    check("1/3 → 400", abs(sw() - 400) < 1.5, sw())
    drag(1200 - 500)
    check("가까운 비율이 없으면 그 자리 (500) · 그것도 비율로 기억 (모든 창 같은 규칙)", abs(sw() - 500) < 1.5 and pg.evaluate("localStorage.getItem('outliner.split.width')") == "f0.4167", (sw(), pg.evaluate("localStorage.getItem('outliner.split.width')")))
    drag(1200 - 600)
    pg.set_viewport_size({"width": 1000, "height": 800}); pg.wait_for_timeout(300)
    check("창 크기가 바뀌어도 1/2", abs(sw() - 500) < 1.5, sw())
    pg.reload(); pg.wait_for_selector("#tree .text"); pg.wait_for_timeout(600)
    check("다시 열어도 비율 그대로", pg.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--split-user').trim()") == "calc(100vw * 0.5)")
    check("오류 없음", not errs, errs)
    br.close()

print("FAIL" if fails else "PASS", "splitsnap_test", fails or "")
sys.exit(1 if fails else 0)
