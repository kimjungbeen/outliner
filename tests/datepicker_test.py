"""datepicker(날짜 고르기, 예전 now): 작은 달력 · Enter = 오늘 · 화살표로 옮겨 넣기 · 날짜 누르기 · 시각도 · 창 없이. 사용: python3 tests/datepicker_test.py <앱 포트>"""
import sys, datetime, re, requests
import _routes  # noqa: F401 — 예전 항목 주소 → /api/read · /api/apply (tests/_routes.py)
from playwright.sync_api import sync_playwright

B = f"http://127.0.0.1:{sys.argv[1]}"
fails = []
def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else f" {info}"))
    if not ok: fails.append(name)
nid = requests.post(B + "/api/nodes", json={"parent_id": None, "position": 0, "content": "회의 메모"}).json()["id"]
requests.put(B + "/api/plugin-data/datepicker/withTime", json={"value": False})  # 지난 시험이 켜 둔 시각도는 끄고
requests.put(B + "/api/plugin-data/core/cmd_keys", json={"value": {"map": {"Alt+N": "datepicker"}, "off": []}})  # 기본 단축키가 없는 명령 — 사용자가 ⌘/에서 하듯
content = lambda: requests.get(f"{B}/api/view?parent={nid}").json()["node"]["content"]
td = datetime.date.today(); today = td.isoformat()
with sync_playwright() as p:
    br = p.chromium.launch(); pg = br.new_page()
    errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto(B); pg.wait_for_selector(f'#tree .text[data-id="{nid}"]')
    pg.click(f'#tree .text[data-id="{nid}"]'); pg.keyboard.press("End"); pg.keyboard.press("Home"); pg.keyboard.press("ArrowRight"); pg.keyboard.press("ArrowRight")  # '회의|'
    pg.keyboard.press("Alt+n"); pg.wait_for_selector(".wfx-dialog h3:text-is('날짜 넣기')")
    check("⌥N → 날짜 고르기 달력 (이 달 · 오늘이 골라짐)", pg.inner_text("[data-f=title]") == f"{td.year}년 {td.month}월" and pg.locator(f"[data-f=day][data-day='{today}'][data-on]").count() == 1, pg.inner_text("[data-f=title]"))
    pg.keyboard.press("Enter"); pg.wait_for_timeout(1200)
    check("Enter = 오늘 날짜, 쓰던 자리에 바로", content() == f"회의 {today} 메모", content())
    pg.keyboard.type("!"); pg.wait_for_timeout(800)
    check("넣은 뒤 커서는 그 자리 그대로", content() == f"회의 {today}! 메모", content())
    # 화살표: → 하루 · ↓ 한 주 → 오늘 + 8일
    pg.keyboard.press("Alt+n"); pg.wait_for_selector(".wfx-dialog [data-f=grid]")
    pg.keyboard.press("ArrowRight"); pg.keyboard.press("ArrowDown"); pg.wait_for_timeout(150)
    want = (td + datetime.timedelta(days=8)).isoformat()
    check("→ ↓ = 8일 뒤 미리보기", pg.inner_text("[data-f=preview]") == want, pg.inner_text("[data-f=preview]"))
    pg.keyboard.press("Enter"); pg.wait_for_timeout(1200)
    check("고른 날짜를 넣음", content() == f"회의 {today}! {want} 메모", content())
    # PageDown 다음 달 · 날짜를 누르면 바로 넣기 (시각도)
    pg.keyboard.press("Alt+n"); pg.wait_for_selector(".wfx-dialog [data-f=grid]")
    pg.keyboard.press("PageDown"); pg.wait_for_timeout(150)
    nm = datetime.date(td.year + (td.month == 12), td.month % 12 + 1, 1)
    check("PageDown = 다음 달", pg.inner_text("[data-f=title]") == f"{nm.year}년 {nm.month}월", pg.inner_text("[data-f=title]"))
    pg.locator("[data-f=time]").click(); pg.wait_for_timeout(150)
    check("시각도 → 미리보기에 시각", re.fullmatch(r"\d{4}-\d\d-\d\d \d\d:\d\d:\d\d", pg.inner_text("[data-f=preview]")) is not None, pg.inner_text("[data-f=preview]"))
    pg.locator(f"[data-f=day][data-day='{nm.isoformat()}']").click(); pg.wait_for_timeout(1200)
    check("날짜를 누르면 그 날짜 + 시각을 바로", re.search(re.escape(nm.isoformat()) + r" \d\d:\d\d:\d\d", content()) is not None, content())
    pg.keyboard.press("Alt+n"); pg.wait_for_selector(".wfx-dialog [data-f=grid]")
    check("시각도는 기억", re.fullmatch(r".* \d\d:\d\d:\d\d", pg.inner_text("[data-f=preview]")) is not None, pg.inner_text("[data-f=preview]"))
    pg.keyboard.press("Escape"); pg.wait_for_timeout(300)
    before = content()
    check("Esc = 그만 (안 넣음)", pg.locator(".wfx-dialog").count() == 0 and content() == before)
    # 창 없이 (매크로 · AI)
    pg.click(f'#tree .text[data-id="{nid}"]'); pg.keyboard.press("End")
    r = pg.evaluate("() => import('/api.js').then((m) => m.apiFor('t').commands.perform('datepicker', { date: '+1' }))")
    pg.wait_for_timeout(800)
    tm = (td + datetime.timedelta(days=1)).isoformat()
    check("창 없이 date=+1 → 내일", content().endswith(tm), (r, content()))
    r = pg.evaluate("() => import('/api.js').then((m) => m.apiFor('t').commands.perform('datepicker', { date: '어제' }))")
    check("이상한 date는 안내", isinstance(r, dict) and r.get("ok") is False, r)
    check("오류 없음", not errs, errs)
    br.close()
print("\n" + ("모두 통과" if not fails else f"실패 {len(fails)}개: {fails}"))
sys.exit(1 if fails else 0)
