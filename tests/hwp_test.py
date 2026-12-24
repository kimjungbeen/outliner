"""한글 문서(.hwp · .hwpx) 보기: 첨부 카드 · 쪽 그리기 · 찾기 · jump의 '파일 내용' · 글자 고치기(본문 · 표 칸 · 한글 조합 · Enter · Backspace · 저장 · 취소). 사용: python3 tests/hwp_test.py <앱 포트>
시험 파일(tests/data/회의록.hwp · .hwpx): 2쪽 — 1쪽에 '사과' 둘(문단 · 표 칸), 2쪽 끝에 하나"""
import os, sys, requests
import _routes  # noqa: F401 — 예전 항목 주소 → /api/read · /api/apply (tests/_routes.py)
from playwright.sync_api import sync_playwright

B = f"http://127.0.0.1:{sys.argv[1]}"
HERE = os.path.dirname(os.path.abspath(__file__))
SHOT = os.environ.get("SHOT_DIR", "")
fails = []
def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else f" {info}"))
    if not ok: fails.append(name)

up = lambda name: requests.post(B + "/api/upload", files={"file": (name, open(os.path.join(HERE, "data", name), "rb").read())}).json()
uh, ux = up("회의록.hwp"), up("회의록.hwpx")
check("올리기: .hwp · .hwpx 받아요", uh.get("url", "").endswith(".hwp") and ux.get("url", "").endswith(".hwpx"), (uh, ux))
w = requests.get(B + "/vendor/rhwp/rhwp_bg.wasm", stream=True)
check("그리는 도구는 application/wasm", w.headers.get("Content-Type", "").startswith("application/wasm"), w.headers.get("Content-Type"))
root = requests.post(B + "/api/nodes", json={"parent_id": None, "position": 0, "content": "한글 시험"}).json()["id"]
top = requests.post(B + "/api/nodes", json={"parent_id": root, "content": "여기서 찾아요"}).json()["id"]
nh = requests.post(B + "/api/nodes", json={"parent_id": root, "content": uh["markdown"]}).json()["id"]
nx = requests.post(B + "/api/nodes", json={"parent_id": root, "content": ux["markdown"]}).json()["id"]
requests.put(B + "/api/plugin-data/core/cmd_keys", json={"value": {"map": {"Alt+Shift+J": "jump"}, "off": []}})

with sync_playwright() as p:
    br = p.chromium.launch()
    pg = br.new_page(viewport={"width": 1100, "height": 900})
    errors = []; pg.on("pageerror", lambda e: errors.append(str(e)))
    pg.goto(f"{B}/#{root}"); pg.wait_for_selector(f'#tree .text[data-id="{top}"]')
    card = lambda u: pg.locator(f'.att-hwp[data-url="{u}"]')
    for u, what in ((uh["url"], ".hwp"), (ux["url"], ".hwpx")):
        card(u).scroll_into_view_if_needed()
        pg.wait_for_function(f"document.querySelector('.att-hwp[data-url=\"{u}\"] .hwp-img')?.complete", timeout=30000)
        c = card(u)
        check(f"{what}: 카드 · 2쪽", c.locator(".hwp-page").count() == 2, c.locator(".hwp-page").count())
        check(f"{what}: 쪽이 그려져요 (그림 너비 > 0)", pg.evaluate(f"document.querySelector('.att-hwp[data-url=\"{u}\"] .hwp-img').naturalWidth") > 0)
        check(f"{what}: 칸 너비에 맞춰 줄여요", pg.evaluate(f"(() => {{ const v = document.querySelector('.att-hwp[data-url=\"{u}\"] .att-docview'); return v.scrollWidth <= v.clientWidth + 1; }})()"))
        c.locator(".att-pdfhead button[aria-label^=\"문서 안에서 찾기\"]").click()  # 찾기
        c.locator(".att-pdffindq").fill("사과"); pg.wait_for_timeout(500)
        check(f"{what}: 찾기 — 문단 · 표 칸 · 2쪽까지 3곳", c.locator(".att-pdffindn").inner_text() == "1 / 3", c.locator(".att-pdffindn").inner_text())
        check(f"{what}: 찾은 곳에 칸을 얹어요", c.locator(".hwp-page").nth(0).locator(".hwp-hit").count() == 2 and c.locator(".hwp-page").nth(1).locator(".hwp-hit").count() == 1)
        if SHOT and what == ".hwp": c.screenshot(path=os.path.join(SHOT, "hwp-card.png"))
        c.locator(".att-pdffindq").press("Enter"); c.locator(".att-pdffindq").press("Enter")
        check(f"{what}: Enter로 다음 — 2쪽으로", c.locator(".att-pdffindn").inner_text() == "3 / 3" and c.locator(".hwp-page").nth(1).locator(".hwp-hit.cur").count() == 1)
        c.locator(".att-pdffindq").press("Escape")
        check(f"{what}: Esc로 찾기 닫기 · 칸도 지워요", c.locator(".hwp-hit").count() == 0)
    # jump의 '파일 내용': 한글 문서도 찾고, 고르면 그 쪽의 그 자리로
    O = ".dlg-ov:not(.out) "
    pg.click(f'#tree .text[data-id="{top}"]'); pg.keyboard.press("Alt+Shift+J"); pg.wait_for_selector(O + "[data-f=search]")
    pg.keyboard.type("사과"); pg.wait_for_timeout(200)
    pg.keyboard.press("Tab"); pg.keyboard.press("Tab")
    pg.wait_for_function(f"document.querySelector('{O}[data-f=info]').textContent.startsWith('6개 · 파일 2개')", timeout=30000)
    paths = [pg.locator(O + "[data-kind=fh] [data-f=hit-path]").nth(i).inner_text() for i in range(pg.locator(O + "[data-kind=fh]").count())]
    check("파일 내용: 한글 · 이름 · 쪽", sum(1 for x in paths if x.startswith("한글 · 회의록 · 2쪽")) == 2 and len(paths) == 6, paths)
    i = next(k for k, x in enumerate(paths) if x.startswith("한글 · 회의록 · 2쪽"))
    pg.locator(O + "[data-kind=fh]").nth(i).click(); pg.wait_for_timeout(800)
    cur = pg.evaluate("[...document.querySelectorAll('.att-hwp')].map((c) => [c.querySelector('.att-pdffindn').textContent, [...c.querySelectorAll('.hwp-page')].findIndex((p) => p.querySelector('.hwp-hit.cur'))])")
    check("고르면 그 문서의 2쪽 결과로", ["3 / 3", 1] in cur, cur)

    # ---- 글자 고치기 ----
    def at(u, x, y, page=0):  # 쪽 좌표(px) → 화면에서 누르기 (보기 칸 · 화면을 그 자리가 보이게 옮기고)
        pos = card(u).evaluate("""(c, [x, y, i]) => {
          const v = c.querySelector('.att-docview'), el = c.querySelectorAll('.hwp-page')[i];
          c.scrollIntoView({ block: 'center' });
          let r = el.getBoundingClientRect(); const k = r.width / parseFloat(el.style.width);
          v.scrollTop += r.top + y * k - v.getBoundingClientRect().top - 60;
          r = el.getBoundingClientRect(); return [r.left + x * k, r.top + y * k];
        }""", [x, y, page])
        pg.mouse.click(*pos)
    def found(u, q):
        c = card(u); fq = c.locator(".att-pdffindq")
        if not fq.is_visible(): c.locator(".att-pdfhead button[aria-label^=\"문서 안에서 찾기\"]").click()
        fq.fill(q); pg.wait_for_timeout(400); n = c.locator(".att-pdffindn").inner_text(); fq.press("Escape"); return n
    cdp = pg.context.new_cdp_session(pg)
    for u, what, nid in ((uh["url"], ".hwp", nh), (ux["url"], ".hwpx", nx)):
        c = card(u)
        c.locator(".att-pdfhead button[aria-label^=\"글자 고치기\"]").click(); pg.wait_for_selector(f'.att-hwp[data-url="{u}"].editing .hwp-caret')
        check(f"{what}: 편집 — 막대 · 커서 · 저장은 아직 꺼짐", c.locator(".att-docbar").is_visible() and c.locator(".att-docbar .att-btn.primary").is_disabled())
        at(u, 114, 160)  # '오늘' 앞 (본문 둘째 문단 맨 앞)
        pg.keyboard.type("AB")
        cdp.send("Input.imeSetComposition", {"text": "ㄱ", "selectionStart": 1, "selectionEnd": 1}); cdp.send("Input.imeSetComposition", {"text": "가", "selectionStart": 1, "selectionEnd": 1})
        check(f"{what}: 조합 중인 글자는 글 칸에 보여요", c.locator(".hwp-input.composing").count() == 1)
        cdp.send("Input.insertText", {"text": "가"}); pg.wait_for_timeout(100)
        pg.keyboard.press("Backspace"); pg.keyboard.type("나")  # '가' 지우고 '나'
        pg.keyboard.press("Enter"); pg.wait_for_timeout(300)
        check(f"{what}: 저장 단추가 켜져요", c.locator(".att-docbar .att-btn.primary").is_enabled())
        at(u, 430, 200)  # 표 '사과 주문' 칸
        pg.keyboard.press("ArrowLeft"); pg.keyboard.press("ArrowLeft"); pg.keyboard.press("ArrowLeft")
        pg.keyboard.type("Z"); pg.wait_for_timeout(300)
        content = lambda: pg.evaluate(f"import('/base.js').then((m) => m.state.nodes.get({nid}).content)")
        before = content()
        pg.keyboard.press("Control+s")
        pg.wait_for_function(f"!document.querySelector('.att-hwp[data-url=\"{u}\"]') && document.querySelector('.att-hwp')", timeout=20000); pg.wait_for_timeout(500)
        after = content()
        nu = after[after.index("(/files/") + 1:after.index(")", after.index("(/files/"))]
        check(f"{what}: 저장 — 항목의 링크가 같은 형식의 새 파일로", u not in after and nu.endswith(what) and nu != u, (before, after))
        pg.wait_for_function(f"document.querySelector('.att-hwp[data-url=\"{nu}\"] .hwp-img')?.complete", timeout=30000)
        check(f"{what}: 다시 연 파일에 고친 글 (본문 · 한글 · Enter)", found(nu, "ABA") == "없음" and found(nu, "AB나") == "1 / 1" and found(nu, "AB나오늘") == "없음", [found(nu, "AB나"), found(nu, "AB나오늘")])
        check(f"{what}: 다시 연 파일에 고친 글 (표 칸)", found(nu, "Z") == "1 / 1", found(nu, "Z"))
        check(f"{what}: 다른 글은 그대로", found(nu, "사과") == "1 / 3" and found(nu, "회의록") == "1 / 1")
        if SHOT and what == ".hwp":
            card(nu).locator(".att-pdfhead button[aria-label^=\"글자 고치기\"]").click(); at(nu, 114, 140); pg.wait_for_timeout(300); card(nu).screenshot(path=os.path.join(SHOT, "hwp-edit.png")); card(nu).locator(".att-docbar .att-btn").first.click()
        uh_new = nu
    # 취소: 고친 것을 버려요
    u = uh_new; c = card(u)
    c.locator(".att-pdfhead button[aria-label^=\"글자 고치기\"]").click(); pg.wait_for_selector(f'.att-hwp[data-url="{u}"].editing .hwp-caret')
    at(u, 114, 140); pg.keyboard.type("QQQ"); pg.wait_for_timeout(200)
    c.locator(".att-docbar .att-btn").first.click(); pg.wait_for_selector(".dlg-ov:not(.out) .pdf-btn.danger"); pg.click(".dlg-ov:not(.out) .pdf-btn.danger"); pg.wait_for_timeout(300)
    check("취소 — 고친 것을 버리고 원래대로", not c.evaluate("e => e.classList.contains('editing')") and found(u, "QQQ") == "없음")
    check("화면 오류 없음", not errors, errors)
    br.close()

print("\n" + ("모두 통과" if not fails else f"실패 {len(fails)}개: {fails}"))
sys.exit(1 if fails else 0)
