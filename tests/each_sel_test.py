"""each: 화면에서 항목을 고른 채 부르면 그 항목들만 돌아요 (창 · 매크로 모두). 사용: python3 tests/each_sel_test.py <앱 포트>"""
import sys, requests
import _routes  # noqa: F401 — 예전 항목 주소 → /api/read · /api/apply (tests/_routes.py)
from playwright.sync_api import sync_playwright

B = f"http://127.0.0.1:{sys.argv[1]}"
fails = []
def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else f" {info}"))
    if not ok: fails.append(name)
add = lambda p, c: requests.post(B + "/api/nodes", json={"parent_id": p, "content": c}).json()["id"]
text = lambda i: requests.get(f"{B}/api/view?parent={i}").json()["node"]["content"]
folded = lambda i: requests.get(f"{B}/api/view?parent={i}").json()["node"]["collapsed"]
root = add(None, "each 고르기")
a = add(root, "사과 하나"); b = add(root, "사과 둘"); c = add(root, "사과 셋"); add(b, "둘 아래"); add(c, "셋 아래")
with sync_playwright() as p:
    br = p.chromium.launch(); pg = br.new_page(); errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    def select(*ids):
        pg.goto(f"{B}/#{root}"); pg.wait_for_selector(f'#tree .text[data-id="{a}"]'); pg.wait_for_timeout(300)
        if len(ids) == 1: pg.click(f'#tree .text[data-id="{ids[0]}"]', modifiers=["ControlOrMeta"])  # ⌘누르기 = 하나 고르기
        else: pg.click(f'#tree .text[data-id="{ids[0]}"]'); pg.click(f'#tree .text[data-id="{ids[-1]}"]', modifiers=["Shift"])  # ⇧누르기 = 거기까지
        pg.wait_for_timeout(200)
    run = lambda: pg.evaluate("() => import('/api.js').then((m) => { m.apiFor('t').commands.run('each'); })")
    perform = lambda args: pg.evaluate("(a) => import('/api.js').then((m) => m.apiFor('t').commands.perform('each', a))", args)

    # 창: 고른 두 항목만 바꾸기
    select(a, b); run(); pg.wait_for_selector("[data-f=within]")
    check("고른 게 있으면 '어디서 · 고른 2개'이 기본", "고른 2개" in pg.inner_text("[data-f=within]") and pg.locator("[data-f=within] .on, [data-f=within] [aria-pressed=true], [data-f=within] [aria-selected=true]").first.inner_text().startswith("고른"), pg.inner_text("[data-f=within]"))
    pg.locator("[data-f=do] button", has_text="바꾸기").click(); pg.wait_for_timeout(100)
    pg.locator("[data-f=find]").fill("사과"); pg.locator("[data-f=to]").fill("배"); pg.wait_for_timeout(600)
    check("미리 보기: 2개 바꾸기", "2개" in pg.inner_text("[data-f=go]"), pg.inner_text("[data-f=go]"))
    pg.locator("[data-f=go]").click(); pg.wait_for_timeout(1000)
    check("고른 두 항목만 바뀜 (셋은 그대로)", (text(a), text(b), text(c)) == ("배 하나", "배 둘", "사과 셋"), (text(a), text(b), text(c)))

    # 창: 접기 — 조건 없이 고른 항목 모두
    select(b, c); run(); pg.wait_for_selector("[data-f=within]")
    pg.locator("[data-f=do] button", has_text="접기").click(); pg.wait_for_timeout(600)
    check("접기: 조건 칸은 숨기고 고른 항목 모두 (2개)", pg.locator("[data-f=narrow]").count() == 0 and pg.locator("[data-f=by]").count() == 0 and "2개" in pg.inner_text("[data-f=go]"), pg.inner_text("[data-f=go]"))
    pg.locator("[data-f=go]").click(); pg.wait_for_timeout(1000)
    check("고른 둘만 접힘", folded(b) and folded(c), (folded(b), folded(c)))

    # '이 화면 모두'로 바꾸면 예전처럼
    select(a); run(); pg.wait_for_selector("[data-f=within]")
    pg.locator("[data-f=do] button", has_text="바꾸기").click(); pg.locator("[data-f=within] button", has_text="이 화면 모두").click()
    pg.locator("[data-f=find]").fill("셋"); pg.locator("[data-f=to]").fill("넷"); pg.wait_for_timeout(600)
    pg.locator("[data-f=go]").click(); pg.wait_for_timeout(1000)
    check("이 화면 모두: 고르지 않은 항목도", text(c) == "사과 넷", text(c))

    # 매크로 · AI (창 없이): 고른 항목이 있으면 그 안에서만
    select(b, c)
    r = perform({"do": "replace", "find": "사과", "to": "귤"})
    check("창 없이 바꾸기도 고른 것만", text(c) == "귤 넷" and text(a) == "배 하나", (r, text(a), text(c)))
    r = perform({"do": "unfold"})
    check("창 없이 조건 없는 펼치기 = 고른 항목 모두", not folded(b) and not folded(c), r)
    pg.reload(); pg.wait_for_selector(f'#tree .text[data-id="{a}"]'); pg.click(f'#tree .text[data-id="{a}"]'); pg.wait_for_timeout(200)
    check("(고른 게 없어요)", pg.evaluate("() => import('/api.js').then((m) => m.apiFor('t').view.selection().length)") == 0)
    r = perform({"do": "unfold"})
    check("고른 게 없으면 조건을 달라고 (예전처럼)", isinstance(r, dict) and r.get("ok") is False, r)
    check("오류 없음", not errs, errs)
    br.close()
print("\n" + ("모두 통과" if not fails else f"실패 {len(fails)}개: {fails}"))
sys.exit(1 if fails else 0)
