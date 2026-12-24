"""날짜 있는 할 일(due): 지난 일 · 오늘 · 다가오는 일로 모으기 · 체크하면 저장 · 글을 누르면 그 항목으로. 사용: python3 tests/due_test.py <앱 포트>"""
import sys, datetime, requests
import _routes  # noqa: F401
from playwright.sync_api import sync_playwright

B = f"http://127.0.0.1:{sys.argv[1]}"
fails = []
def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else f" {info}"))
    if not ok: fails.append(name)
add = lambda parent, t: requests.post(B + "/api/nodes", json={"parent_id": parent, "content": t}).json()["id"]
day = lambda n: (datetime.date.today() + datetime.timedelta(days=n)).isoformat()
box = add(None, "집안일")
past = add(box, f"[ ] {day(-3)} 택배"); now = add(box, f"[ ] {day(0)} 관리비"); soon = add(box, f"[ ] {day(6)} 검사")
with sync_playwright() as p:
    br = p.chromium.launch(); pg = br.new_page(viewport={"width": 1100, "height": 800})
    errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto(B); pg.wait_for_selector("#tree .text"); pg.wait_for_timeout(300)
    def due():
        pg.evaluate("() => { import('/api.js').then((m) => m.apiFor('t').commands.run('due')); }"); pg.wait_for_selector(".wfx-dialog [data-f=todo-row]")
    due()
    rows = pg.locator(".wfx-dialog [data-f=todo-row]")
    check("지난 일 · 오늘 · 다가오는 일 순서로 D-day", rows.locator("[data-f=dday]").all_inner_texts() == ["D+3", "D-Day", "D-6"], rows.all_inner_texts())
    rows.nth(0).locator("input").click(); pg.wait_for_timeout(700)
    check("체크하면 바로 저장", requests.get(f"{B}/api/view?parent={past}").json()["node"]["content"].startswith("[x]") and "남은 일 2개" in pg.inner_text("[data-f=count]"))
    pg.locator(".wfx-dialog [data-f=upcoming]").click(); pg.wait_for_timeout(200)
    check("다가오는 일을 끄면 빠져요", rows.count() == 2, rows.count())
    rows.nth(1).locator("[data-f=go]").click(); pg.wait_for_timeout(1200)
    check("글을 누르면 창이 닫히고 그 항목이 보여요", pg.locator(".wfx-dialog").count() == 0 and pg.locator(f'#tree .text[data-id="{now}"]').is_visible())
    check("오류 없음", not errs, errs)
    br.close()
print("\n" + ("모두 통과" if not fails else f"실패 {len(fails)}개: {fails}"))
sys.exit(1 if fails else 0)
