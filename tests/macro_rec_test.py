"""매크로 보여주기: 누른 키 · 쓴 글 · 부른 명령이 순서로 · 다른 자리에서 그대로 다시 · 창에서 고르는 명령은 '?' · 이어서 보여주기 · 취소.
사용: 새 DB 서버를 띄운 뒤 python tests/macro_rec_test.py [포트]"""
import sys
import requests
from playwright.sync_api import sync_playwright

PORT = sys.argv[1] if len(sys.argv) > 1 else "5101"
B = f"http://127.0.0.1:{PORT}"
fails, errors = [], []
def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else f"  {info}"))
    if not ok: fails.append(name)

P = lambda o: requests.post(B + "/api/apply", json=o).json()
P({"ops": [{"id": r["id"], "delete": True} for r in requests.post(B + "/api/read", json={"what": "children"}).json()["nodes"]]})
P({"ops": [{"import": {"parent_id": None, "position": None, "items": [{"depth": d, "text": t} for d, t in [(0, "장보기"), (1, "우유"), (0, "여행"), (1, "숙소 예약하기"), (1, "항공권")]]}}]})
txt = lambda: requests.get(B + "/api/export?format=txt").text.split("\n")[:-1]
saved = lambda: {m["name"]: m["lines"] for m in requests.get(B + "/api/plugin-data/macro/macros").json()["value"]}

with sync_playwright() as p:
    br = p.chromium.launch(); cx = br.new_context(viewport={"width": 1200, "height": 800}, permissions=["clipboard-read", "clipboard-write"]); pg = cx.new_page()
    pg.on("pageerror", lambda e: errors.append(str(e)))
    pg.goto(B); pg.wait_for_selector("#tree .text"); pg.wait_for_timeout(500)
    at = lambda t: (pg.locator("#tree .text", has_text=t).first.click(), pg.keyboard.press("End"), pg.wait_for_timeout(100))
    say = lambda: pg.inner_text("[data-f=macrobar] [data-f=say]")
    def cmd(name, wait=600): pg.keyboard.press("Control+/"); pg.wait_for_timeout(300); pg.keyboard.type(name); pg.wait_for_timeout(250); pg.keyboard.press("Enter"); pg.wait_for_timeout(wait)
    def rec(): cmd("macro"); pg.locator("[data-f=hit]", has_text="새 매크로 만들기").click(); pg.click(".wfx-dialog [data-f=rec]"); pg.wait_for_selector("[data-f=macrobar]"); pg.wait_for_timeout(400)
    lines = lambda: pg.input_value(".wfx-dialog [data-f=lines]")

    # ⌘/ 목록: macro도 다른 명령처럼 · 만든 매크로는 그 갈래에 이름 그대로
    at("우유"); pg.keyboard.press("Control+/"); pg.wait_for_selector(".cmdl-dlg"); pg.wait_for_timeout(300)
    check("macro가 다른 명령처럼 목록에 있어요", pg.locator(".cmdl-row[data-name=macro]").count() == 1)
    check("내 매크로는 이름 그대로 · 하는 일이 쉬운 말로", pg.inner_text(".cmdl-row[data-name='macro:접기'] .cmdl-name") == "접기" and "항목 고르기" in pg.inner_text(".cmdl-row[data-name='macro:접기']"), pg.inner_text(".cmdl-row[data-name='macro:접기']"))
    pg.keyboard.press("Escape"); pg.wait_for_timeout(300)

    at("우유"); rec()
    check("보여주기 막대 · 아직 끝낼 것이 없어요", "보고 있어요" in say() and pg.locator("[data-f=macrobar] [data-f=done]").is_disabled())
    pg.keyboard.press("Enter"); pg.wait_for_timeout(300); pg.keyboard.type("빵과 =잼x"); pg.keyboard.press("Backspace"); pg.keyboard.press("Tab"); pg.wait_for_timeout(400)
    check("막대가 마지막에 한 일을 쉬운 말로", "들여쓰기" in say(), say())
    cmd("todo")
    pg.locator("#tree .text", has_text="여행").first.click(); pg.wait_for_timeout(100)
    check("누른 항목이 몇 줄 떨어졌는지로", "2줄 아래 항목 누르기" in say() or "1줄 아래 항목 누르기" in say(), say()); pg.click("[data-f=macrobar] [aria-label='마지막 것 빼기']")
    pg.locator("#tree .row", has_text="여행").first.locator(".bullet").click(button="left", modifiers=[], no_wait_after=True); pg.wait_for_timeout(500)
    check("점을 누른 것은 안 들어간다고 알려요", "점" in say(), say())
    pg.go_back(); pg.wait_for_timeout(700)
    pg.click("[data-f=macrobar] [data-f=done]"); pg.wait_for_selector(".wfx-dialog [data-f=name]"); pg.wait_for_timeout(300)
    check("한 일이 순서대로", lines() == 'key Enter\ntype text="빵과 =잼"\nkey Tab\ntodo', lines())
    pg.fill(".wfx-dialog [data-f=name]", "살 것"); pg.click(".wfx-dialog [data-f=save]"); pg.wait_for_timeout(700)
    check("저장", "살 것" in saved(), saved())
    at("항공권"); cmd("살 것", 2000)
    check("다른 자리에서 그대로 다시", txt()[-1] == "\t\t[ ] 빵과 =잼" and txt()[-2] == "\t항공권", txt())

    # ↓ 여러 번 · 되돌리기 · 창에서 고르는 명령
    at("장보기"); rec()
    for _ in range(2): pg.keyboard.press("ArrowDown"); pg.wait_for_timeout(120)
    check("같은 키는 하나로", "×2" in say(), say())
    pg.keyboard.press("Control+ArrowUp"); pg.wait_for_timeout(300); pg.click("[data-f=macrobar] [aria-label='마지막 것 빼기']")
    check("마지막 것 빼기", "아래" in say(), say())
    cmd("pick"); pg.keyboard.press("Escape"); pg.wait_for_timeout(500)
    pg.click("[data-f=macrobar] [data-f=done]"); pg.wait_for_selector(".wfx-dialog [data-f=name]"); pg.wait_for_timeout(300)
    check("고르지 않고 닫은 명령은 빠져요", lines() == "key Down Down", lines())
    pg.click(".wfx-dialog [data-f=rec]"); pg.wait_for_selector("[data-f=macrobar]"); pg.wait_for_timeout(400)
    pg.keyboard.press("Shift+ArrowDown"); pg.wait_for_timeout(200); pg.click("[data-f=macrobar] [data-f=done]"); pg.wait_for_selector(".wfx-dialog [data-f=name]"); pg.wait_for_timeout(300)
    check("이어서 보여주기는 뒤에 붙어요", lines() == "key Down Down\nkey Shift+Down", lines())
    pg.fill(".wfx-dialog [data-f=name]", "고르기"); pg.click(".wfx-dialog [data-f=save]"); pg.wait_for_timeout(600)
    pg.keyboard.press("Escape"); requests.put(B + "/api/plugin-data/macro/macros", json={"value": [{"name": "고르기", "lines": "pick ?"}, {"name": "살 것", "lines": saved()["살 것"]}]}); pg.reload(); pg.wait_for_timeout(700)
    at("장보기"); cmd("macro:고르기", 1200)
    check("'이름 ?'는 실행하면 그 창이 떠요", pg.locator(".wfx-dialog", has_text="항목 고르기").count() == 1)
    pg.keyboard.press("Escape"); pg.wait_for_timeout(1200)

    # 클릭 · ⇧ · ⌘클릭 · 끌기 · 복사 · 붙여넣기: 다른 자리에서 그대로
    done = lambda: (pg.click("[data-f=macrobar] [data-f=done]"), pg.wait_for_selector(".wfx-dialog [data-f=name]"), pg.wait_for_timeout(300))
    def save(name): pg.fill(".wfx-dialog [data-f=name]", name); pg.click(".wfx-dialog [data-f=save]"); pg.wait_for_timeout(700)
    row = lambda t: pg.locator("#tree .text", has_text=t).first
    seld = lambda: pg.eval_on_selector_all("#tree .row.selected .text", "e => e.map((x) => x.textContent)")
    clip = lambda: pg.evaluate("navigator.clipboard.readText()")
    P({"ops": [{"id": r["id"], "delete": True} for r in requests.post(B + "/api/read", json={"what": "children"}).json()["nodes"]]})
    P({"ops": [{"import": {"parent_id": None, "position": None, "items": [{"depth": 0, "text": f"{c}{i}"} for c in "가나" for i in range(1, 6)]}}]})
    requests.put(B + "/api/plugin-data/macro/macros", json={"value": []}); pg.goto(B); pg.reload(); pg.wait_for_selector("#tree .text"); pg.wait_for_timeout(700)
    at("가1"); rec()
    row("가3").click(); pg.wait_for_timeout(150); pg.keyboard.press("End"); pg.keyboard.press("Shift+Home"); pg.keyboard.press("Control+c"); pg.wait_for_timeout(150)
    row("가5").click(); pg.wait_for_timeout(150); pg.keyboard.press("End"); pg.keyboard.press("Control+v"); pg.wait_for_timeout(300)
    check("복사 · 붙여넣기가 됐어요", "가5가3" in txt() or row("가5가3").count() == 1, txt())
    done(); got = lines(); print(got)
    check("클릭 · 복사 · 붙여넣기가 순서로", "click by=2" in got and "key Mod+C" in got and "key Mod+V" in got and "type" not in got, got)
    check("쉬운 말로", "2줄 아래 항목 누르기" in pg.inner_text(".wfx-dialog") and "복사" in pg.inner_text(".wfx-dialog"), pg.inner_text(".wfx-dialog"))
    save("옮겨 적기"); at("나1"); cmd("옮겨 적기", 2500)
    check("다른 자리에서 클릭 · 복사 · 붙여넣기 그대로", txt()[-1] == "나5나3", txt())
    at("가1"); rec(); row("가2").click(); pg.wait_for_timeout(150); row("가4").click(modifiers=["Shift"]); pg.wait_for_timeout(150); row("가3").click(modifiers=["ControlOrMeta"]); pg.wait_for_timeout(150)
    picked = seld(); pg.keyboard.press("Control+c"); pg.wait_for_timeout(500); done(); got = lines()
    check("⇧ · ⌘클릭", picked == ["가2", "가4"] and "pick=range" in got and "pick=add" in got, (picked, got))
    save("골라 복사"); pg.keyboard.press("Escape"); at("나1"); cmd("골라 복사", 2500)
    check("고르기 그대로 · 고른 항목 복사", seld() == ["나2", "나4"] and "나2" in clip() and "나4" in clip() and "나3" not in clip(), (seld(), clip()))
    pg.keyboard.press("Escape"); at("가1"); rec(); a, b = row("가2").bounding_box(), row("가4").bounding_box()
    pg.mouse.move(a["x"] + 8, a["y"] + 8); pg.mouse.down(); pg.mouse.move(b["x"] + 8, b["y"] + 8, steps=6); pg.mouse.up(); pg.wait_for_timeout(300)
    picked = seld(); pg.keyboard.press("Control+x"); pg.wait_for_timeout(600); done(); got = lines()
    check("끌어서 고르기", picked == ["가2", "가3", "가4"] and "pick=range" in got and "key Mod+X" in got, (picked, got))
    save("끌어 자르기"); at("나1"); cmd("끌어 자르기", 2500)
    if pg.locator(".wfx-dialog, .pdf-dlg").count(): pg.keyboard.press("Enter"); pg.wait_for_timeout(2000)
    check("끌어서 고르고 잘라내기 그대로", txt() == ["가1", "가5가3", "나1", "나5나3"], txt())
    # 늘 이 항목
    at("가1"); rec(); row("나1").click(); pg.wait_for_timeout(200); done()
    pg.click(".wfx-dialog [data-f=edit]"); pg.wait_for_selector("[data-form]"); pg.wait_for_timeout(300); pg.locator(".wfx-dialog [data-f=same]").last.click(); pg.wait_for_timeout(200); pg.screenshot(path="/tmp/m-same.png"); pg.locator(".wfx-dialog [data-f=go]").last.click(); pg.wait_for_timeout(500)
    check("늘 이 항목으로", "same=true" in lines() and "‘나1’ 누르기" in pg.inner_text(".wfx-dialog"), (lines(), pg.inner_text(".wfx-dialog")))
    save("늘 나1"); at("나5"); cmd("늘 나1", 1500); pg.keyboard.type("!"); pg.wait_for_timeout(900)
    check("어디서 돌려도 그 항목", "나1!" in txt(), txt())
    # 키를 실제로 눌러 넣기
    cmd("macro"); pg.locator("[data-f=hit]", has_text="새 매크로 만들기").click(); pg.wait_for_selector(".wfx-dialog [data-f=add]"); pg.wait_for_timeout(300)
    pg.click(".wfx-dialog [data-f=add]"); pg.wait_for_timeout(400); pg.keyboard.type("다른 키"); pg.wait_for_timeout(400); pg.keyboard.press("Enter"); pg.wait_for_selector("[data-keys]"); pg.wait_for_timeout(300)
    check("키 칸에 바로 커서", pg.evaluate("!!document.activeElement.dataset.keys"))
    for k in ["Tab", "Shift+Tab", "Escape", "Control+ArrowUp", "Enter", "Backspace"]: pg.keyboard.press(k); pg.wait_for_timeout(80)
    pg.screenshot(path="/tmp/m-keys.png")
    chips = pg.locator("[data-keys] button"); check("누른 키가 차례로 (창은 그대로)", chips.count() == 6, pg.inner_text("[data-keys]"))
    chips.nth(2).click(); pg.wait_for_timeout(200); pg.locator(".wfx-dialog [data-f=go]").last.click(); pg.wait_for_timeout(500)
    check("키가 순서로 (뺀 것은 빼고)", lines() == "key Tab Shift+Tab Mod+Up Enter Backspace", lines())
    pg.screenshot(path="/tmp/m-steps.png")
    pg.keyboard.press("Escape"); pg.wait_for_timeout(500)
    if pg.locator(".wfx-dialog").count(): pg.keyboard.press("Escape"); pg.wait_for_timeout(300)

    # 취소
    pg.keyboard.press("Escape"); before = saved(); at("가1"); rec(); pg.keyboard.press("Tab"); pg.wait_for_timeout(200)
    pg.locator("[data-f=macrobar] button", has_text="취소").click(); pg.wait_for_timeout(500)
    check("취소하면 만들던 창으로 · 아무것도 안 남아요", pg.locator("[data-f=macrobar]").count() == 0 and pg.locator(".wfx-dialog [data-f=step]").count() == 0 and pg.locator(".wfx-dialog [data-f=rec]").count() == 1 and saved() == before)
    check("페이지 오류 없음", not errors, errors)
    br.close()

print("\n" + ("모두 통과" if not fails else f"실패 {len(fails)}개: {fails}"))
sys.exit(1 if fails else 0)
