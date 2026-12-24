"""다른 창에서 글만 고치면 화면 전체를 다시 그리지 않고 그 줄만 고쳐요 (깜빡임 · 임베드 다시 받기 없음). 구조가 바뀌면 전처럼 다시 그려요. 사용: python3 tests/livepatch_test.py <앱 포트>"""
import sys
import requests
import _routes  # noqa: F401
from playwright.sync_api import sync_playwright

B = f"http://127.0.0.1:{sys.argv[1]}"
for r in requests.get(B + "/api/children").json().get("nodes", []):
    requests.delete(B + f"/api/nodes/{r['id']}")
add = lambda c, p=None: requests.post(B + "/api/nodes", json={"parent_id": p, "position": None, "content": c}).json()["id"]
a = add("첫 항목"); b = add("둘째 항목"); t = add("임베드할 항목"); add("하위", t); e = add(f"![]({B}/#{t})")
fails = []


def check(n, ok, extra=""):
    print(("PASS " if ok else "FAIL ") + n, "" if ok else extra)
    if not ok:
        fails.append(n)


with sync_playwright() as p:
    br = p.chromium.launch(); ctx = br.new_context(viewport={"width": 1200, "height": 800})
    pg = ctx.new_page(); other = ctx.new_page(); errs = []
    pg.on("pageerror", lambda x: errs.append(str(x)))
    pg.goto(B); pg.wait_for_selector("#tree .text"); pg.wait_for_timeout(800)
    pg.frame_locator(".att-emb.app iframe").locator("#tree .text").first.wait_for(timeout=5000)
    pg.evaluate("""() => { window.__row = document.querySelector('#tree .text[data-id="%d"]'); window.__other = document.querySelector('#tree .text[data-id="%d"]');
      document.querySelector('.att-emb.app iframe').contentWindow.__alive = 1; }""" % (a, b))
    other.goto(B); other.wait_for_selector("#tree .text"); other.wait_for_timeout(500)
    el = other.locator(f'#tree .text[data-id="{a}"]'); el.click(); other.keyboard.press("End"); other.keyboard.type(" 고침")
    other.wait_for_timeout(1800)
    check("글이 바뀜", pg.locator(f'#tree .text[data-id="{a}"]').inner_text() == "첫 항목 고침", pg.locator(f'#tree .text[data-id="{a}"]').inner_text())
    check("그 줄만 고침 (줄 요소 그대로)", pg.evaluate("""() => window.__row === document.querySelector('#tree .text[data-id="%d"]') && window.__other === document.querySelector('#tree .text[data-id="%d"]')""" % (a, b)))
    check("임베드 다시 받지 않음", pg.evaluate("document.querySelector('.att-emb.app iframe').contentWindow.__alive") == 1)
    # 같은 브라우저의 다른 창에는 치는 즉시 (저장 · 서버를 기다리지 않음)
    other.locator(f'#tree .text[data-id="{b}"]').click(); other.keyboard.press("End"); other.keyboard.type("!")
    pg.wait_for_timeout(120)
    check("치는 즉시 보임 (0.12초 안)", pg.locator(f'#tree .text[data-id="{b}"]').inner_text() == "둘째 항목!", pg.locator(f'#tree .text[data-id="{b}"]').inner_text())
    other.wait_for_timeout(1500)
    check("저장 뒤에도 그 줄 그대로", pg.evaluate("() => window.__other === document.querySelector('#tree .text[data-id=\"%d\"]')" % b))
    # 구조가 바뀌면(새 항목) 전처럼 다시 그려요
    add("새 항목")
    pg.wait_for_timeout(1500)
    check("새 항목은 다시 그려서 보여요", pg.locator("#tree .text", has_text="새 항목").count() == 1)
    check("오류 없음", not errs, errs)
    br.close()

print("FAIL" if fails else "PASS", "livepatch_test", fails or "")
sys.exit(1 if fails else 0)
