"""뒤로 가기: 들어가기 전에 보던 스크롤 자리로 돌아와요 · 새로 들어가면 맨 위부터. 사용: python3 tests/backscroll_test.py <앱 포트>"""
import sys
import requests
import _routes  # noqa: F401
from playwright.sync_api import sync_playwright

B = f"http://127.0.0.1:{sys.argv[1]}"
for r in requests.get(B + "/api/children").json().get("nodes", []):
    requests.delete(B + f"/api/nodes/{r['id']}")
add = lambda c, p=None: requests.post(B + "/api/nodes", json={"parent_id": p, "position": None, "content": c}).json()["id"]
ids = [add(f"항목 {i}") for i in range(120)]
deep = ids[80]
inner = [add(f"안쪽 {i}", deep) for i in range(60)]
fails = []


def check(n, ok, extra=""):
    print(("PASS " if ok else "FAIL ") + n, "" if ok else extra)
    if not ok: fails.append(n)


with sync_playwright() as p:
    br = p.chromium.launch(); pg = br.new_page(viewport={"width": 1000, "height": 700}); errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto(B); pg.wait_for_selector("#tree .text"); pg.wait_for_timeout(500)
    row = pg.locator(f'#tree .row[data-id="{deep}"]'); row.scroll_into_view_if_needed(); pg.mouse.wheel(0, 120); pg.wait_for_timeout(300)
    y0 = pg.evaluate("scrollY"); top0 = row.bounding_box()["y"]
    pg.evaluate(f"location.hash = '{deep}'"); pg.wait_for_selector('#tree .text >> text=안쪽 0'); pg.wait_for_timeout(300)
    check("들어가면 맨 위부터", pg.evaluate("scrollY") == 0, pg.evaluate("scrollY"))
    pg.mouse.wheel(0, 500); pg.wait_for_timeout(300); y1 = pg.evaluate("scrollY")
    pg.go_back(); pg.wait_for_selector("#tree .text >> text=항목 0"); pg.wait_for_timeout(500)
    check("뒤로: 보던 줄이 같은 높이에", y0 > 500 and abs(row.bounding_box()["y"] - top0) < 3, (top0, row.bounding_box()["y"]))
    pg.go_forward(); pg.wait_for_selector('#tree .text >> text=안쪽 0'); pg.wait_for_timeout(500)
    check("앞으로: 그 화면에서 보던 자리", y1 > 0 and abs(pg.evaluate("scrollY") - y1) < 3, (y1, pg.evaluate("scrollY")))
    pg.locator(f'#tree .text[data-id="{inner[40]}"]').click(); pg.wait_for_timeout(600)
    check("커서를 옮겨도 주소는 #항목 그대로", pg.evaluate("location.hash") == f"#{deep}", pg.evaluate("location.hash"))
    p2 = br.new_page(viewport={"width": 1000, "height": 700}); p2.goto(f"{B}/#{deep}/{inner[50]}"); p2.wait_for_selector("#tree .text >> text=안쪽 0")
    check("예전 #항목/숫자 주소도 그 항목 화면", p2.inner_text("#title") == "항목 80")
    check("오류 없음", not errs, str(errs))
    br.close()
print("FAIL" if fails else "PASS", "backscroll_test", fails or "")
sys.exit(1 if fails else 0)
