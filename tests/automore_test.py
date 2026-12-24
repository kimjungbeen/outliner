"""'더 보기': 항목이 많으면 스크롤해서 끝에 가까이 가면 저절로 다음 쪽을 불러와요 (누르지 않아도). 사용: python3 tests/automore_test.py <앱 포트>"""
import sys, requests
import _routes  # noqa: F401 — 예전 항목 주소 → /api/read · /api/apply (tests/_routes.py)
from playwright.sync_api import sync_playwright

B = f"http://127.0.0.1:{sys.argv[1]}"
fails = []
def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else f" {info}"))
    if not ok: fails.append(name)
N = 750  # 한 쪽 300개 → 세 쪽
root = requests.post(B + "/api/nodes", json={"parent_id": None, "content": "많은 항목"}).json()["id"]
s = requests.Session()
for i in range(N): s.post(B + "/api/nodes", json={"parent_id": root, "position": i, "content": f"줄 {i + 1}"})
rows = lambda: pg.evaluate("document.querySelectorAll('#tree .text').length")
with sync_playwright() as p:
    br = p.chromium.launch(); pg = br.new_page(viewport={"width": 900, "height": 700}); errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto(f"{B}/#{root}"); pg.wait_for_selector("#tree .text"); pg.wait_for_timeout(500)
    first = rows()
    check("처음엔 한 쪽만 (300개) · 끝에 '더 보기'", first == 300 and pg.locator("#tree .more").count() == 1, first)
    pg.wait_for_timeout(800)
    check("끝까지 안 내리면 그대로", rows() == 300, rows())
    pg.evaluate("window.scrollTo(0, document.documentElement.scrollHeight)"); pg.wait_for_timeout(1500)
    check("끝 가까이 스크롤하면 누르지 않아도 다음 쪽 (600개)", rows() == 600, rows())
    pg.evaluate("window.scrollTo(0, document.documentElement.scrollHeight)"); pg.wait_for_timeout(1500)
    check("또 내리면 나머지까지 · '더 보기' 줄 없어짐", rows() == N and pg.locator("#tree .more").count() == 0, rows())
    t = pg.evaluate("[...document.querySelectorAll('#tree .text')].map((e) => e.textContent)")
    check("순서 그대로", t == [f"줄 {i + 1}" for i in range(N)], t[295:305])
    check("오류 없음", not errs, errs)
    br.close()
print("\n" + ("모두 통과" if not fails else f"실패 {len(fails)}개: {fails}"))
sys.exit(1 if fails else 0)
