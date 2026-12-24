"""점(●) 오른쪽 클릭 → '팝업으로 열기' · '분할 화면으로 열기'. 왼쪽 클릭은 그대로 들어가기. 사용: python3 tests/nodeview_test.py <앱 포트>"""
import sys
import requests
import _routes  # noqa: F401
from playwright.sync_api import sync_playwright

B = f"http://127.0.0.1:{sys.argv[1]}"
for r in requests.get(B + "/api/children").json().get("nodes", []):
    requests.delete(B + f"/api/nodes/{r['id']}")
add = lambda c, p=None: requests.post(B + "/api/nodes", json={"parent_id": p, "position": None, "content": c}).json()["id"]
a = add("띄울 항목"); add("하위 하나", a); add("하위 둘", a); add("다른 항목")
fails = []


def check(n, ok, extra=""):
    print(("PASS " if ok else "FAIL ") + n, "" if ok else extra)
    if not ok:
        fails.append(n)


with sync_playwright() as p:
    br = p.chromium.launch(); pg = br.new_page(viewport={"width": 1280, "height": 800}); errs = []
    pg.on("pageerror", lambda x: errs.append(str(x)))
    pg.goto(B); pg.wait_for_selector("#tree .text"); pg.wait_for_timeout(600)
    bullet = pg.locator(f'#tree .row[data-id="{a}"] .bullet')
    bullet.click(button="right"); pg.wait_for_timeout(200)
    items = pg.locator(".node-menu button").evaluate_all("bs => bs.map(b => b.title)")
    check("메뉴: 팝업 · 분할 아이콘 (설명은 툴팁)", pg.locator(".node-menu button svg").count() == 2 and items == ["팝업으로 열기", "분할 화면으로 열기"], items)
    pg.locator(".node-menu button[title^='분할']").click(); pg.wait_for_timeout(1200)
    sp = pg.locator(".node-view.split")
    b = sp.bounding_box()
    check("분할 칸에 오른쪽", b and abs(b["x"] + b["width"] - 1280) < 1.5 and b["y"] == 0 and b["width"] < 1280, b)
    check("html.ui-split", pg.evaluate("document.documentElement.classList.contains('ui-split')"))
    fr = pg.frame_locator(".node-view iframe")
    fr.locator("#tree .text", has_text="하위 둘").wait_for(timeout=5000)
    check("칸 안에 그 항목 화면", fr.locator("#tree .text", has_text="하위 하나").count() == 1)
    check("메뉴 닫힘", pg.locator(".node-menu").count() == 0)
    check("주 화면은 그대로 (들어가지 않음)", pg.evaluate("location.hash") in ("", "#"), pg.evaluate("location.hash"))
    pg.screenshot(path="/tmp/nodeview-split.png")
    check("띄운 창에도 메뉴 막대", fr.locator("#menubar").is_visible())
    fr.locator("#tree .bullet").first.click(button="right"); pg.wait_for_timeout(300)
    check("칸 안에서도 메뉴", fr.locator(".node-menu button").count() == 2)
    fr.locator(".node-menu button[title^='분할']").click(); pg.wait_for_timeout(1500)
    inner = fr.locator(".node-view.split")
    check("다중 분할: 칸 안에서 또 나뉨", inner.count() == 1 and pg.locator(".node-view").count() == 1)
    ib = inner.bounding_box()  # 바깥 페이지 좌표
    # 방향은 나뉘는 그 창의 모양으로: 바깥 칸(640×800)은 세로로 길어 아래로 반
    check("세로로 긴 창은 아래로 반", ib and abs(ib["height"] - 400) < 2 and abs(ib["y"] - 400) < 2 and abs(ib["x"] - b["x"]) < 2 and abs(ib["width"] - b["width"]) < 2, (ib, b))
    ig = fr.locator(".split-grip")
    check("안쪽 칸도 경계 손잡이", ig.count() == 1 and ig.is_visible())
    gb = ig.bounding_box(); x0 = gb["x"] + 200; y0 = gb["y"] + 4
    pg.mouse.move(x0, y0); pg.mouse.down(); pg.mouse.move(x0, y0 - 60, steps=6); pg.mouse.up(); pg.wait_for_timeout(400)
    ib2 = inner.bounding_box()
    check("안쪽 칸 높이 끌어 바꾸기", abs(ib2["height"] - (ib["height"] + 60)) < 3, (ib, ib2))
    check("같은 규칙: 비율로 기억", (pg.evaluate("localStorage.getItem('outliner.split.height')") or "").startswith("f"))
    bar = pg.locator(".node-view > .att-emb-bar").bounding_box()
    check("바깥 자리 단추는 안쪽 칸 위 (메뉴 막대 아래)", bar["y"] + bar["height"] <= ib2["y"] and bar["y"] > 40, (bar, ib2))
    inner.locator(".att-emb-bar button").last.click(); pg.wait_for_timeout(300)
    check("안쪽 칸 닫기", fr.locator(".node-view").count() == 0)
    # 다른 항목을 팝업으로 → 한 번에 하나, 분할 칸은 내놓아요
    bullet.click(button="right"); pg.locator(".node-menu button[title^='팝업']").click(); pg.wait_for_timeout(800)
    check("팝업 하나만", pg.locator(".node-view").count() == 1 and pg.locator(".node-view.pop").count() == 1)
    check("분할 끝남", not pg.evaluate("document.documentElement.classList.contains('ui-split')"))
    pg.screenshot(path="/tmp/nodeview-pop.png")
    pg.locator(".node-view .att-emb-bar button").last.click(); pg.wait_for_timeout(200)
    check("닫기", pg.locator(".node-view").count() == 0)
    # 왼쪽 클릭은 들어가기
    bullet.click(); pg.wait_for_timeout(500)
    check("왼쪽 클릭은 들어가기", pg.evaluate("location.hash") == f"#{a}", pg.evaluate("location.hash"))
    # 위쪽 경로(빵부스러기): 하위 항목으로 들어가서 경로의 '띄울 항목'을 오른쪽 클릭
    pg.locator("#tree .text", has_text="하위 하나").locator("xpath=ancestor::div[contains(@class,'row')]").locator(".bullet").click(); pg.wait_for_timeout(600)
    crumb = pg.locator("#crumbs a", has_text="띄울 항목")
    crumb.click(button="right"); pg.wait_for_timeout(200)
    check("경로에서도 메뉴", pg.locator(".node-menu button").count() == 2)
    pg.locator(".node-menu button[title^='분할']").click(); pg.wait_for_timeout(1200)
    fr2 = pg.frame_locator(".node-view iframe")
    fr2.locator("#tree .text", has_text="하위 둘").wait_for(timeout=5000)
    check("경로의 그 항목이 분할 칸에", pg.locator(".node-view.split").count() == 1)
    pg.locator("#crumbs a").first.click(button="right"); pg.locator(".node-menu button[title^='팝업']").click(); pg.wait_for_timeout(1200)
    fr3 = pg.frame_locator(".node-view iframe")
    fr3.locator("#tree .text", has_text="다른 항목").wait_for(timeout=5000)
    check("홈도 띄워요", pg.locator(".node-view.pop").count() == 1)
    pg.screenshot(path="/tmp/nodeview-crumb.png")
    # ⌘ · Ctrl+클릭: 바로 분할 (고르기 · 들어가기 없이)
    pg.locator(".node-view .att-emb-bar button").last.click(); pg.wait_for_timeout(200)
    pg.goto(B); pg.wait_for_selector("#tree .text"); pg.wait_for_timeout(500)
    pg.locator(f'#tree .row[data-id="{a}"] .bullet').click(modifiers=["ControlOrMeta"]); pg.wait_for_timeout(1500)
    fr4 = pg.frame_locator(".node-view iframe")
    fr4.locator("#tree .text", has_text="하위 둘").wait_for(timeout=5000)
    check("⌘클릭: 분할로 열림", pg.locator(".node-view.split").count() == 1)
    check("⌘클릭: 들어가지 않고 고르지도 않음", pg.evaluate("location.hash") in ("", "#") and pg.locator("#tree .row.sel, #tree .row.selected").count() == 0, pg.evaluate("location.hash"))
    pg.locator("#tree .text", has_text="다른 항목").click(modifiers=["ControlOrMeta"]); pg.wait_for_timeout(300)
    check("글자 ⌘클릭은 그대로 고르기", pg.evaluate("document.querySelectorAll('#tree .row.sel, #tree .row.selected').length") == 1)
    # 느낌표 임베드 ![](항목 주소)도 분할 · 화면 가득이면 띄운 창과 똑같이: 메뉴 막대 + 그 아래 떠 있는 자리 단추
    pg.locator(".node-view .att-emb-bar button").last.click(); pg.wait_for_timeout(200)
    em = add(f"![]({B}/#{a})")
    pg.goto(B); pg.wait_for_selector("#tree .text"); pg.wait_for_timeout(800)
    card = pg.locator(".att-emb.app").first
    efr = pg.frame_locator(".att-emb.app iframe").first
    efr.locator("#tree .text").first.wait_for(timeout=5000)
    check("임베드 안에서는 메뉴 막대 없음", not efr.locator("#menubar").is_visible())
    card.hover(); card.locator(".att-emb-bar button").nth(2).click(); pg.wait_for_timeout(800)
    check("임베드를 분할로: 메뉴 막대", efr.locator("#menubar").is_visible())
    eb = pg.locator(".att-emb.app.split > .att-emb-bar").bounding_box(); cb = pg.locator(".att-emb.app.split").bounding_box()
    check("임베드 분할: 자리 단추는 메뉴 막대 오른쪽 아래", eb["y"] > 40 and eb["y"] < 60 and abs(eb["x"] + eb["width"] - (cb["x"] + cb["width"])) < 16, (eb, cb))
    pg.screenshot(path="/tmp/embed-split.png")
    pg.locator(".att-emb.app.split > .att-emb-bar button").nth(0).click(); pg.wait_for_timeout(600)
    check("임베드로 되돌리면 메뉴 막대 다시 없음", not efr.locator("#menubar").is_visible())
    check("오류 없음", not errs, errs)
    br.close()

print("FAIL" if fails else "PASS", "nodeview_test", fails or "")
sys.exit(1 if fails else 0)
