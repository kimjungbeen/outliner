"""review 메모장: 떠올린 답을 적고 → 답 보기 → 내 답 | 답 나란히 채점. 사용: python3 tests/review_memo_test.py <앱 포트>"""
import sys, requests
import _routes  # noqa: F401
from playwright.sync_api import sync_playwright

B = f"http://127.0.0.1:{sys.argv[1]}"
fails = []
M, A, Q = (".dlg-ov:not(.out) [data-f=%s]" % k for k in ("memo", "a", "q"))  # 닫히는 중인 앞 카드는 빼고
def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else f" {info}"))
    if not ok: fails.append(name)
add = lambda parent, t: requests.post(B + "/api/nodes", json={"parent_id": parent, "content": t}).json()["id"]

deck = add(None, "메모덱")
for q in ("수도는?", "강은?"):
    c = add(deck, q); f = add(c, ".fsrs"); add(f, "due: 2020-01-01 00:00:00"); add(c, q + " 답")

with sync_playwright() as p:
    br = p.chromium.launch(); pg = br.new_page(viewport={"width": 1100, "height": 800}, device_scale_factor=2)
    errors = []; pg.on("pageerror", lambda e: errors.append(str(e)))
    pg.goto(f"{B}/#{deck}"); pg.wait_for_selector("#title"); pg.wait_for_timeout(400)
    pg.evaluate("document.activeElement?.blur()")
    pg.keyboard.press("Alt+r"); pg.locator(".wfx-dialog .wfx-btn", has_text="밀린 카드").click()
    pg.wait_for_selector(Q)
    check("메모장이 질문 아래에", pg.locator(M).count() == 1)
    check("포커스는 그대로 답 보기 단추", pg.evaluate("document.activeElement?.tagName") == "BUTTON")
    pg.keyboard.press("m"); pg.wait_for_timeout(100)
    check("M → 메모장으로", pg.evaluate("document.activeElement?.dataset.f") == "memo")
    pg.keyboard.type("서울 1 2 3 g"); pg.keyboard.press("Enter"); pg.keyboard.type("둘째 줄")
    check("메모장에선 Space · 숫자 · G · Enter가 그대로 글자", pg.input_value(M) == "서울 1 2 3 g\n둘째 줄" and pg.locator(A).count() == 0 and pg.locator(Q).count() == 1)
    pg.keyboard.press("Escape"); pg.wait_for_timeout(200)
    check("Esc → 메모장에서 나오기만 (창은 그대로)", pg.locator(Q).count() == 1 and pg.evaluate("document.activeElement?.dataset.f") != "memo")
    pg.keyboard.press("m"); pg.keyboard.press("Control+Enter"); pg.wait_for_selector(A)
    pg.fill(M, ""); pg.wait_for_timeout(100)
    check("답을 본 뒤 메모를 지워도 칸은 그대로", pg.locator(M).count() == 1)
    pg.fill(M, "서울 1 2 3 g\n둘째 줄"); pg.keyboard.press("Escape"); pg.wait_for_timeout(200)
    check("⌘Enter → 답 보기, 내 답 | 답 나란히", pg.input_value(M) == "서울 1 2 3 g\n둘째 줄" and "수도는? 답" in pg.inner_text(A))
    box = lambda s: pg.locator(s).bounding_box()
    check("넓은 화면: 내 답 왼쪽 · 답 오른쪽", box(M)["x"] < box(A)["x"], (box(M), box(A)))
    pg.screenshot(path="/tmp/ol/memo-wide.png")
    pg.keyboard.press("3"); pg.wait_for_selector(".wfx-dialog h3:has-text('2 / 2')")
    check("점수(3) 매기면 다음 카드 · 메모장은 비어서", pg.input_value(M) == "")
    pg.keyboard.press(" "); pg.wait_for_selector(A)
    check("메모 없이 답 보기는 답만", pg.locator(M).count() == 0)
    pg.keyboard.press("Escape"); pg.wait_for_timeout(300)
    pg.set_viewport_size({"width": 390, "height": 800})
    pg.evaluate("document.activeElement?.blur()")
    pg.keyboard.press("Alt+r"); pg.locator(".wfx-dialog .wfx-btn", has_text="밀린 카드").click()
    pg.wait_for_selector(Q)
    pg.click(M); pg.keyboard.type("한강"); pg.locator(".wfx-dialog button", has_text="답 보기").click(); pg.wait_for_selector(A)
    check("좁은 화면: 내 답 위 · 답 아래", box(M)["y"] < box(A)["y"])
    pg.screenshot(path="/tmp/ol/memo-phone.png")
    check("페이지 오류 없음", not errors, errors)
    br.close()
print("\n" + ("모두 통과" if not fails else f"실패 {len(fails)}개: {fails}"))
sys.exit(1 if fails else 0)
