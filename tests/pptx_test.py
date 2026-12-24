"""파워포인트(.pptx) 보기: 첨부 카드 · 슬라이드 넘기기 · 찾기 · jump의 '파일 내용'. 사용: python3 tests/pptx_test.py <앱 포트>
시험 파일(tests/data/보고.pptx): 슬라이드 3장 — '사과'가 1번 제목 · 2번 표 칸 · 3번 본문에 하나씩, 2번에 그림"""
import os, sys, requests
import _routes  # noqa: F401 — 예전 항목 주소 → /api/read · /api/apply (tests/_routes.py)
from playwright.sync_api import sync_playwright

B = f"http://127.0.0.1:{sys.argv[1]}"
HERE = os.path.dirname(os.path.abspath(__file__))
SHOT = os.environ.get("SHOT_DIR", "")
EXE = os.environ.get("PW_CHROMIUM") or (p if os.path.exists(p := "/opt/pw-browsers/chromium") else None)
fails = []
def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else f" {info}"))
    if not ok: fails.append(name)

u = requests.post(B + "/api/upload", files={"file": ("보고.pptx", open(os.path.join(HERE, "data", "보고.pptx"), "rb").read())}).json()
check("올리기: .pptx 받아요", u.get("url", "").endswith(".pptx"), u)
root = requests.post(B + "/api/nodes", json={"parent_id": None, "position": 0, "content": "슬라이드 시험"}).json()["id"]
top = requests.post(B + "/api/nodes", json={"parent_id": root, "content": "여기서 찾아요"}).json()["id"]
requests.post(B + "/api/nodes", json={"parent_id": root, "content": u["markdown"]})
requests.put(B + "/api/plugin-data/core/cmd_keys", json={"value": {"map": {"Alt+Shift+J": "jump"}, "off": []}})

with sync_playwright() as p:
    br = p.chromium.launch(**({"executable_path": EXE} if EXE else {}))
    pg = br.new_page(viewport={"width": 1100, "height": 900})
    errors = []; pg.on("pageerror", lambda e: errors.append(str(e)))
    pg.goto(f"{B}/#{root}"); pg.wait_for_selector(f'#tree .text[data-id="{top}"]')
    c = pg.locator(f'.att-pptx[data-url="{u["url"]}"]')
    c.scroll_into_view_if_needed()
    pg.wait_for_function(f"document.querySelector('.att-pptx[data-url=\"{u['url']}\"] .pptx-slide')?.textContent.includes('사과 판매 보고')", timeout=30000)
    at = lambda: c.locator(".pptx-at").inner_text()
    btn = lambda label: c.locator(f'.att-pdfhead button[aria-label^="{label}"]')
    check("카드 · 1 / 3", at() == "1 / 3", at())
    check("첫 슬라이드의 글이 보여요", "2026년 11월" in c.locator(".pptx-slide").inner_text())
    check("앞 단추는 꺼져 있어요", btn("앞 슬라이드").is_disabled())
    check("칸 너비에 맞춰 줄여요", pg.evaluate(f"(() => {{ const v = document.querySelector('.att-pptx[data-url=\"{u['url']}\"] .att-docview'); return v.scrollWidth <= v.clientWidth + 1; }})()"))
    btn("다음 슬라이드").click()
    check("다음 → 2 / 3 · 표", at() == "2 / 3" and "지역별 매출" in c.locator(".pptx-slide").inner_text() and c.locator(".pptx-slide table, .pptx-slide [data-node-type=table]").count() >= 1, (at(), c.locator(".pptx-slide").inner_text()[:80]))
    pg.wait_for_function(f"[...document.querySelectorAll('.att-pptx[data-url=\"{u['url']}\"] .pptx-slide img')].some((i) => i.complete && i.naturalWidth > 0)", timeout=10000)
    check("그림도 그려요", True)
    c.locator(".att-docview").click()
    pg.keyboard.press("ArrowRight")
    check("→ 키로 3 / 3", at() == "3 / 3" and "다음 할 일" in c.locator(".pptx-slide").inner_text(), at())
    check("마지막이면 다음 단추가 꺼져요", btn("다음 슬라이드").is_disabled())
    pg.keyboard.press("Home")
    check("Home으로 1 / 3", at() == "1 / 3", at())
    if SHOT: c.screenshot(path=os.path.join(SHOT, "pptx-card.png"))
    # 찾기
    btn("슬라이드 안에서 찾기").click()
    c.locator(".att-pdffindq").fill("사과"); pg.wait_for_timeout(500)
    check("찾기 — 제목 · 표 칸 · 본문 3곳", c.locator(".att-pdffindn").inner_text() == "1 / 3", c.locator(".att-pdffindn").inner_text())
    check("찾은 곳에 칸을 얹어요", c.locator(".pptx-hit.cur").count() == 1 and at() == "1 / 3")
    c.locator(".att-pdffindq").press("Enter")
    check("Enter로 다음 — 2번 슬라이드로 넘어가요", c.locator(".att-pdffindn").inner_text() == "2 / 3" and at() == "2 / 3" and c.locator(".pptx-hit.cur").count() == 1, (c.locator(".att-pdffindn").inner_text(), at()))
    c.locator(".att-pdffindq").press("Escape")
    check("Esc로 찾기 닫기 · 칸도 지워요", c.locator(".pptx-hit").count() == 0)
    # 화면 가득: 높이에도 맞추고 ← → 로 넘겨요
    btn("화면 가득").click(); pg.wait_for_timeout(300)
    fits = pg.evaluate(f"(() => {{ const v = document.querySelector('.att-pptx[data-url=\"{u['url']}\"] .att-docview'); return v.scrollHeight <= v.clientHeight + 1 && v.scrollWidth <= v.clientWidth + 1; }})()")
    check("화면 가득: 한 장이 화면 안에 다 보여요", fits)
    pg.keyboard.press("ArrowRight")
    check("화면 가득: → 키로 넘겨요", at() == "3 / 3", at())
    if SHOT: pg.screenshot(path=os.path.join(SHOT, "pptx-full.png"))
    pg.keyboard.press("Escape"); pg.wait_for_timeout(200)
    # jump의 '파일 내용': 슬라이드도 찾고, 고르면 그 슬라이드의 그 자리로
    O = ".dlg-ov:not(.out) "
    pg.click(f'#tree .text[data-id="{top}"]'); pg.keyboard.press("Alt+Shift+J"); pg.wait_for_selector(O + "[data-f=search]")
    pg.keyboard.type("사과"); pg.wait_for_timeout(200)
    pg.keyboard.press("Tab"); pg.keyboard.press("Tab")
    pg.wait_for_function(f"document.querySelector('{O}[data-f=info]').textContent.startsWith('3개 · 파일 1개')", timeout=30000)
    paths = [pg.locator(O + "[data-kind=fh] [data-f=hit-path]").nth(i).inner_text() for i in range(pg.locator(O + "[data-kind=fh]").count())]
    check("파일 내용: 슬라이드 · 이름 · n번 슬라이드", paths == ["슬라이드 · 보고 · 1번 슬라이드", "슬라이드 · 보고 · 2번 슬라이드", "슬라이드 · 보고 · 3번 슬라이드"], paths)
    pg.locator(O + "[data-kind=fh]").nth(2).click(); pg.wait_for_timeout(800)
    check("고르면 3번 슬라이드의 결과로", c.locator(".att-pdffindn").inner_text() == "3 / 3" and at() == "3 / 3" and c.locator(".pptx-hit.cur").count() == 1, (c.locator(".att-pdffindn").inner_text(), at()))
    check("화면 오류 없음", not errors, errors)
    br.close()

print("\n" + ("모두 통과" if not fails else f"실패 {len(fails)}개: {fails}"))
sys.exit(1 if fails else 0)
