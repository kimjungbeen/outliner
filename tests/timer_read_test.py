"""스톱워치 낭독 시간 예측(timer): 견본을 읽은 시간 + 창의 두 칸(견본 글 · 나머지 글) → 나머지를 읽는 데 걸릴 시간.
글자는 읽는 글자만(빈칸 · 문장 부호 · 서식 기호 · 주소 빼고). 사용: python3 tests/timer_read_test.py <앱 포트> [스크린샷]"""
import sys, re
from playwright.sync_api import sync_playwright

B = f"http://127.0.0.1:{sys.argv[1]}"
SHOT = sys.argv[2] if len(sys.argv) > 2 else ""
fails = []
def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else f" {info}"))
    if not ok: fails.append(name)
secs = lambda s: sum(int(x) * 60 ** i for i, x in enumerate(reversed(s.split(":"))))
SAMPLE = "**가나다** 라마, [바사](https://example.com) 아자차!"  # 10자
REST = "가" * 30 + "\n" + "나 " * 70 + "https://example.com/긴주소"  # 100자

with sync_playwright() as p:
    br = p.chromium.launch(); pg = br.new_page(viewport={"width": 900, "height": 760}); pg.set_default_timeout(8000)
    errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto(B); pg.wait_for_selector("#tree .text"); pg.wait_for_timeout(300)
    pg.evaluate("() => { import('/api.js').then((m) => m.apiFor('t').commands.run('timer')); }")
    pg.wait_for_selector(".wfx-dialog [data-f=mode]")
    pg.locator(".wfx-dialog [data-f=mode] button", has_text="스톱워치").click()
    pg.locator(".wfx-dialog [data-f=start]").click(); pg.wait_for_selector("[data-f=timerbar]")
    check("스톱워치 막대에 예측 단추", pg.locator("[data-f=timerbar] [data-f=estimate]").count() == 1)
    pg.wait_for_timeout(3100)
    pg.locator("[data-f=timerbar] [data-f=estimate]").click(); pg.wait_for_selector(".wfx-dialog [data-f=sample]")
    check("예측을 누르면 스톱워치가 멈춰요", pg.locator("[data-f=timerbar]").get_attribute("data-state") == "paused")
    check("글이 없으면 —", pg.inner_text(".wfx-dialog [data-f=rest_time]").endswith("—"))
    pg.fill(".wfx-dialog [data-f=sample]", SAMPLE); pg.fill(".wfx-dialog [data-f=rest]", REST); pg.wait_for_timeout(200)
    sr = pg.inner_text(".wfx-dialog [data-f=srate]"); rt = pg.inner_text(".wfx-dialog [data-f=rest_time]")
    print(sr.replace("\n", " "), "|", rt.replace("\n", " "))
    m = re.search(r"1분에 약 ([\d,]+)자", sr)
    check("읽은 글 칸: 1분에 몇 자", m is not None, sr)
    t = 600 / int(m.group(1).replace(",", "")) if m else 3  # 읽은 글 10자
    r = re.search(r"앞으로 100자\s*약 (\d+:\d\d)", rt)
    check("읽을 글 칸: 100자 (주소 · 빈칸 빼고)", r is not None, rt)
    rs = secs(r.group(1)) if r else 0  # 잰 시간은 초 아래까지 써요 (보이는 건 초까지)
    check("나머지 시간 = 견본 시간 × 10", abs(rs - t * 10) < 3, (t, rt))
    check("끝나는 시각", re.search(r"\d\d:\d\d쯤 끝나요", pg.inner_text(".wfx-dialog [data-f=end]")) is not None)
    check("적는 동안 칸에서 커서가 안 빠져요", pg.evaluate("document.activeElement?.dataset?.f") == "rest")
    if SHOT: pg.wait_for_timeout(600); pg.screenshot(path=SHOT)
    pg.keyboard.press("Escape"); pg.wait_for_timeout(300)
    pg.locator("[data-f=timerbar] [data-f=estimate]").click(); pg.wait_for_selector(".wfx-dialog [data-f=sample]")
    check("다시 열어도 붙여 넣은 글 그대로", pg.input_value(".wfx-dialog [data-f=sample]") == SAMPLE and pg.input_value(".wfx-dialog [data-f=rest]") == REST)
    pg.keyboard.press("Escape")
    check("오류 없음", not errs, errs)
    br.close()
print("\n" + ("모두 통과" if not fails else f"실패 {len(fails)}개: {fails}"))
sys.exit(1 if fails else 0)
