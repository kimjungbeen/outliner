"""플러그인 창은 자주 쓰는 것만 먼저: '더 보기' 칸 · 글로 고르기 · 보조 키를 눌러서 바꾸기. 사용: python3 tests/simple_test.py <앱 포트>"""
import sys
import requests
import _routes  # noqa: F401 — 예전 항목 주소 → /api/read · /api/apply (tests/_routes.py)
from playwright.sync_api import sync_playwright
B = f"http://127.0.0.1:{int(sys.argv[1])}"
fails = []
def check(name, cond, extra=""):
    print(("PASS " if cond else "FAIL ") + name, "" if cond else extra)
    if not cond: fails.append(name)
add = lambda parent, content, pos=0: requests.post(B + "/api/nodes", json={"parent_id": parent, "position": pos, "content": content}).json()["id"]
root = add(None, "쉬운 창")
ids = [add(root, t, i) for i, t in enumerate(["나 (1)", "[x] 가", "Apple (1)", "다"])]
order = lambda: [n["content"] for n in requests.get(f"{B}/api/children?parent={root}&limit=20").json()["nodes"]]
errors = []
with sync_playwright() as p:
    br = p.chromium.launch(); pg = br.new_page(viewport={"width": 1000, "height": 720}); pg.on("pageerror", lambda e: errors.append(str(e)))
    pg.goto(f"{B}/#{root}"); pg.wait_for_selector("#tree .text"); pg.wait_for_function("import('/commands.js').then((P) => P.paletteCommands.has('sort'))")
    run = lambda n: pg.evaluate("(n) => { import('/commands.js').then((P) => P.runCommandNow(P.paletteCommands.get(n))); }", n)
    W = ".wfx-dialog "

    # 더 보기: 가끔 쓰는 칸은 눌러야 보여요
    run("sort"); pg.wait_for_selector(W + "[data-f=how]")
    check("sort: 자주 쓰는 다섯만 먼저", pg.locator(W + "[data-f=how] button").all_inner_texts() == ["글자", "숫자", "날짜", "뒤집기", "섞기"], pg.locator(W + "[data-f=how] button").all_inner_texts())
    check("어디를 칸은 접혀 있어요", pg.locator(W + "[data-f=target]").count() == 0)
    pg.click(W + "[data-f=more]"); pg.wait_for_selector(W + "[data-f=target]")
    check("더 보기를 누르면 나머지가 보여요", pg.locator(W + "[data-f=how] button", has_text="끝낸 일은 뒤로").count() == 1)
    pg.click(W + "[data-f=more]"); pg.wait_for_timeout(100)
    check("접기를 누르면 다시 접혀요", pg.locator(W + "[data-f=target]").count() == 0)
    pg.click(W + "[data-f=more]"); pg.locator(W + "[data-f=how] button", has_text="끝낸 일은 뒤로").click(); pg.wait_for_timeout(500)
    pg.click(W + "[data-f=go]"); pg.wait_for_timeout(800)
    check("끝낸 일은 뒤로", order()[-1] == "[x] 가", order())
    before = order(); run("sort"); pg.wait_for_selector(W + "[data-f=how]"); pg.wait_for_timeout(400); pg.keyboard.press("Enter"); pg.wait_for_timeout(800)
    check("열고 Enter만 눌러도 글자 순서로", order() != before and order().index("나 (1)") < order().index("다"), order())

    # 글로 고르기: 식 글자도 그대로 · 대소문자는 가리지 않아요
    run("pick"); pg.wait_for_selector(W + "[data-f=re]")
    pg.fill(W + "[data-f=re]", "(1)"); pg.wait_for_selector(W + "[data-f=go]:has-text('2개')")
    check("pick: 괄호도 글자 그대로 찾아요", "2개" in pg.inner_text(W + "[data-f=go]"))
    pg.fill(W + "[data-f=re]", "apple"); pg.wait_for_selector(W + "[data-f=go]:has-text('1개')")
    pg.click(W + "[data-f=go]"); pg.wait_for_timeout(700)
    check("pick: apple로 Apple을 골라요", pg.evaluate("import('/api.js').then((m) => m.apiFor('t').view.selection())") == [ids[2]])
    run("pick"); pg.wait_for_selector(W + "[data-f=re]")
    check("다시 열면 글로 고르던 것 그대로", pg.input_value(W + "[data-f=re]") == "apple" and not pg.is_checked(W + "[data-f=isRe]"))
    pg.locator(W + "[data-f=isRe]").check(); pg.fill(W + "[data-f=re]", "^(나|다)"); pg.wait_for_selector(W + "[data-f=go]:has-text('2개')")
    check("정규식을 켜면 식으로", "2개" in pg.inner_text(W + "[data-f=go]"))
    pg.keyboard.press("Escape"); pg.close()

    # 보조 키: 눌러서 바꿔요 (글로 적지 않아도)
    ctx = br.new_context(viewport={"width": 390, "height": 760}, has_touch=True, is_mobile=True)
    pg = ctx.new_page(); pg.on("pageerror", lambda e: errors.append(str(e)))
    pg.goto(f"{B}/#{root}"); pg.wait_for_selector("#mbar"); pg.wait_for_function("import('/commands.js').then((P) => P.paletteCommands.has('toolbar'))")
    bar = lambda: pg.eval_on_selector_all("#mbar .mbar-row", "rs => rs.map(r => [...r.children].map(b => b.dataset.k))")
    first = bar()
    run("toolbar"); pg.wait_for_selector("[data-f=rows]")
    check("고른 키가 없으면 옮기기 · 빼기는 못 눌러요", pg.locator("[data-f=drop]").is_disabled())
    pg.locator("[data-f=key][data-k=TAB]").tap(); pg.locator("[data-f=right]").tap(); pg.wait_for_timeout(100)
    pg.locator("[data-f=add][data-k=ESC]").tap(); pg.wait_for_timeout(100)
    pg.fill("[data-f=char]", "#"); pg.locator("[data-f=addchar]").tap(); pg.wait_for_timeout(100)
    pg.locator("[data-f=key][data-k=CMD]").tap(); pg.locator("[data-f=drop]").tap(); pg.wait_for_timeout(100)
    check("창이 화면 너비를 넘지 않아요", pg.evaluate("document.documentElement.scrollWidth <= innerWidth"))
    pg.locator("[data-f=save]").tap(); pg.wait_for_timeout(500)
    check("옮기기 · 더하기 · 글자 · 빼기가 막대에", bar() == [["SHIFT", "TAB", "ESC", "#", "CTRL", "OPT", "LEFT", "UP", "DOWN", "RIGHT"]], bar())
    run("toolbar"); pg.wait_for_selector("[data-f=rows]"); pg.locator("[data-f=line]").tap(); pg.wait_for_timeout(100); pg.locator("[data-f=save]").tap(); pg.wait_for_timeout(500)
    check("새 줄", len(bar()) == 2, bar())
    run("toolbar"); pg.wait_for_selector("[data-f=rows]"); pg.locator("[data-f=reset]").tap(); pg.wait_for_timeout(500)
    check("처음 배치로", bar() == first, bar())
    check("페이지 오류 없음", not errors, errors)
    br.close()
print("\n" + ("모두 통과" if not fails else f"실패 {len(fails)}개: {fails}"))
sys.exit(1 if fails else 0)
