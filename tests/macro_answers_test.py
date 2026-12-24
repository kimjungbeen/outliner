"""매크로 보여주기: 명령의 창에서 고른 것까지 — 칸 창(sort · pick · each) · 고르기 창(move · export) · 직접 그린 창(datepicker · jump)을 그대로 다시, 창 없이 · 취소하면 빠져요 · 지우기는 먼저 물어요.
사용: 새 DB 서버를 띄운 뒤 python tests/macro_answers_test.py [포트]"""
import datetime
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
def tree(*rows):
    P({"ops": [{"id": r["id"], "delete": True} for r in requests.post(B + "/api/read", json={"what": "children"}).json()["nodes"]]})
    P({"ops": [{"import": {"parent_id": None, "position": None, "items": [{"depth": len(t) - len(t.lstrip("\t")), "text": t.strip()} for t in rows]}}]})
txt = lambda: requests.get(B + "/api/export?format=txt").text.split("\n")[:-1]

with sync_playwright() as p:
    br = p.chromium.launch(); pg = br.new_page(viewport={"width": 1200, "height": 800})
    pg.on("pageerror", lambda e: errors.append(str(e)))
    WIN = ".wfx-dialog"
    wait = pg.wait_for_timeout
    def fresh(*rows): tree(*rows); pg.goto(B); pg.reload(); pg.wait_for_selector("#tree .text"); wait(500)
    at = lambda t: (pg.locator("#tree .text", has_text=t).first.click(), pg.keyboard.press("End"), wait(100))
    say = lambda: pg.inner_text("[data-f=macrobar] [data-f=say]")
    def cmd(name, ms=600): pg.keyboard.press("Control+/"); wait(300); pg.keyboard.type(name); wait(250); pg.keyboard.press("Enter"); wait(ms)
    def rec(): cmd("macro"); pg.locator("[data-f=hit]", has_text="새 매크로 만들기").click(); pg.click(".wfx-dialog [data-f=rec]"); pg.wait_for_selector("[data-f=macrobar]"); wait(300)
    def save(name):
        wait(200); said = say(); pg.click("[data-f=macrobar] [data-f=done]"); pg.wait_for_selector(f"{WIN} [data-f=name]"); wait(250)
        line, steps = pg.input_value(f"{WIN} [data-f=lines]"), pg.inner_text("[data-f=steps]")
        pg.fill(f"{WIN} [data-f=name]", name); pg.click(f"{WIN} [data-f=save]"); wait(500)
        return line, steps, said
    seg = lambda f, t: (pg.locator(f"{WIN} [data-f={f}] button", has_text=t).first.click(), wait(200))
    go = lambda: (pg.click(f"{WIN} [data-f=go]"), wait(500))

    # 칸 창: 방법 고르기
    fresh("가", "나", "다"); at("가"); rec(); cmd("sort"); seg("how", "뒤집기"); go()
    line, steps, said = save("거꾸로")
    check("창에서 고른 방법이 순서에 보여요", "뒤집기" in steps and "직접 골라요" not in steps and "뒤집기" in said, (line, steps, said))
    check("보여줄 때 그대로 됐어요", txt() == ["다", "나", "가"], txt())
    fresh("하나", "둘", "셋", "넷"); at("둘"); cmd("macro:거꾸로", 1000)
    check("다른 목록에서도 창 없이 그대로", txt() == ["넷", "셋", "둘", "하나"] and pg.locator(WIN).count() == 0, txt())

    # 칸에 쓴 글 · 이어지는 명령
    fresh("사과 1", "배 2", "사과 3"); at("배"); rec(); cmd("pick")
    pg.keyboard.press("Escape"); wait(400)
    check("고르지 않고 닫으면 순서에 안 남아요", "보고 있어요" in say(), say())
    cmd("sort"); pg.click(f"{WIN} [data-f=more]"); wait(200); seg("how", "식으로"); pg.fill(f"{WIN} [data-f=expr]", "num"); wait(200); pg.locator(f"{WIN} label", has_text="큰 것부터").click(); wait(200); go()
    line, steps, _ = save("큰 수부터")
    check("더 보기의 칸에 쓴 글도", "num" in steps and "큰 것부터" in steps and line.count("\n") == 0, (line, steps))
    fresh("a 5", "b 9", "c 7"); at("a 5"); cmd("macro:큰 수부터", 1000)
    check("쓴 글대로 다시", txt() == ["b 9", "c 7", "a 5"], txt())

    # 건드리지 않은 '더 보기' 칸은 실행할 때의 자리대로 (고른 항목이 있으면 그 항목만)
    fresh("a", "b", "c", "d"); at("a"); pg.keyboard.press("Shift+ArrowDown"); wait(200); pg.keyboard.press("Shift+ArrowDown"); wait(200); cmd("macro:거꾸로", 1000)
    check("고른 항목이 있으면 그 항목만", txt() == ["b", "a", "c", "d"], txt())

    # 고르는 목록 (move): 보낼 곳
    fresh("상자", "연필", "지우개"); at("연필"); rec(); cmd("move"); pg.keyboard.type("상자"); wait(700); pg.keyboard.press("Enter"); wait(700)
    line, steps, _ = save("상자로")
    check("고른 자리가 순서에", "상자" in steps, (line, steps))
    at("지우개"); cmd("macro:상자로", 1200)
    check("같은 자리로 다시 옮겨요", txt() == ["상자", "\t연필", "\t지우개"], txt())

    # 고르는 목록 (export)
    rec()
    with pg.expect_download() as d: cmd("export"); pg.locator(f"{WIN} [data-f=hit]", has_text="텍스트").click()
    line, steps, _ = save("글로")
    at("상자")
    with pg.expect_download() as d2: cmd("macro:글로", 800)
    check("고른 형식 그대로 내보내요", "텍스트" in steps and d2.value.suggested_filename.endswith(".txt"), (line, steps))

    # 직접 그린 창: 달력에서 → → Enter = 이틀 뒤 · 날을 눌러서
    fresh("약속", "모임"); at("약속"); rec(); cmd("datepicker"); pg.keyboard.press("ArrowRight"); pg.keyboard.press("ArrowRight"); wait(200); pg.keyboard.press("Enter"); wait(600)
    line, steps, _ = save("이틀 뒤"); at("모임"); cmd("macro:이틀 뒤", 1500)
    day = (datetime.date.today() + datetime.timedelta(2)).isoformat()
    check("달력에서 누른 키 그대로", txt() == [f"약속{day}", f"모임{day}"] or txt() == [f"약속 {day}", f"모임 {day}"], (line, txt()))
    fresh("약속", "모임"); at("약속"); rec(); cmd("datepicker"); pg.locator(f"{WIN} [data-f=day]").nth(10).click(); wait(600); got = txt()[0].replace("약속", "")
    line, steps, _ = save("그날"); at("모임"); cmd("macro:그날", 1500)
    check("달력에서 누른 날 그대로", got.strip() in steps and txt()[1] == "모임" + got, (line, steps, txt()))

    # 찾아 가기 (jump): 친 글과 고른 줄
    fresh("여행", "\t숙소", "\t\t예약 번호", "장보기", "\t숙소 근처 가게"); at("장보기"); rec(); cmd("jump"); pg.keyboard.type("숙소"); wait(1200)
    pg.locator(f"{WIN} [data-f=hit]", has_text="가게").click(); wait(800)
    check("그 항목으로 갔어요", "근처 가게" in pg.inner_text("#title"), pg.inner_text("#title"))
    line, steps, _ = save("가게로"); pg.goto(B); wait(700); at("여행"); cmd("macro:가게로", 2500)
    check("고른 줄로 다시 가요", "가게" in steps and "근처 가게" in pg.inner_text("#title") and pg.locator(WIN).count() == 0, (line, steps, pg.inner_text("#title")))
    # 그 줄이 없어졌으면 창을 남겨 사람이 이어서 골라요
    fresh("여행", "\t숙소"); at("여행"); cmd("macro:가게로", 6500)
    check("없어졌으면 이어서 고르게 창을 남겨요", pg.locator(WIN).count() == 1 and "찾지 못했어요" in pg.inner_text("body"), pg.locator(WIN).count())
    pg.keyboard.press("Escape"); wait(800)

    # 지우기: 실행 전에 한 번만 물어요
    fresh("지울 것 1", "남길 것", "지울 것 2"); at("남길 것"); rec(); cmd("each")
    seg("do", "지우기"); pg.fill(f"{WIN} [data-f=level]", "1"); wait(500); go(); pg.locator(f"{WIN} .danger").last.click(); wait(600)
    line, steps, _ = save("비우기"); left = txt()
    fresh("x", "y"); at("x"); cmd("macro:비우기", 800)
    check("지우는 매크로는 먼저 물어요", "실행할까요" in pg.inner_text(WIN) and txt() == ["x", "y"], (line, left))
    pg.locator(f"{WIN} .danger").last.click(); wait(1000)
    check("한 번만 묻고 지워요", pg.locator(WIN).count() == 0 and "x" not in txt(), txt())

    # 고른 항목에 (pick → each): 보여줄 때처럼 고른 것만
    fresh("가 1", "나", "가 2"); at("나"); rec(); pg.keyboard.press("Shift+ArrowDown"); wait(200); pg.keyboard.press("Shift+ArrowDown"); wait(200); cmd("each"); seg("do", "바꾸기")
    pg.fill(f"{WIN} [data-f=find]", "2"); pg.fill(f"{WIN} [data-f=to]", "둘"); wait(600); go(); wait(300); line, steps, _ = save("둘로"); one = txt()
    fresh("a 2", "b 2", "c 2"); at("b 2"); cmd("macro:둘로", 1500)
    check("고른 항목만 바꿔요", one == ["가 1", "나", "가 둘"] and txt() == ["a 2", "b 둘", "c 둘"], (line, one, txt()))

    # 고치기: 실행할 때마다 직접 고르기로
    fresh("가", "나"); at("가"); cmd("macro"); pg.locator("[data-f=hit]", has_text="매크로 고치기").click(); wait(400); pg.locator("[data-f=hit]", has_text="거꾸로").first.click(); wait(500)
    pg.locator(f"{WIN} [data-f=edit]").first.click(); wait(300); pg.locator(f"{WIN} button", has_text="실행할 때마다 직접 고르기").click(); wait(300)
    check("실행할 때마다 고르게 바꿔요", pg.input_value(f"{WIN} [data-f=lines]") == "sort ?" and "직접 골라요" in pg.inner_text("[data-f=steps]"))
    # 읽기에 실패해도(새로고침으로 요청이 끊김 등) 만들어 둔 매크로를 기본값으로 덮어쓰지 않아요
    U = B + "/api/plugin-data/macro/macros"; names = lambda: [m["name"] for m in requests.get(U).json()["value"]]; had, puts = names(), []
    def cut(r): puts.append(1) if r.request.method == "PUT" else None; r.abort() if r.request.method == "GET" else r.continue_()
    pg.route("**/api/plugin-data/macro/macros", cut); pg.reload(); pg.wait_for_selector("#tree .text"); wait(1800)
    check("못 읽었을 때 덮어쓰지 않아요", len(had) > 3 and names() == had and not puts, (had, names(), puts))
    pg.unroute("**/api/plugin-data/macro/macros"); left = [2]
    def once(r): left[0] -= 1; r.abort() if left[0] >= 0 else r.continue_()
    pg.route("**/api/plugin-data/macro/macros", once); fresh("가", "나"); at("가"); wait(1000); cmd("macro:거꾸로", 1000)
    check("잠깐 끊겨도 다시 읽어서 써요", txt() == ["나", "가"] and names() == had, (txt(), names()))
    check("페이지 오류 없음", not errors, errors)
    br.close()

print("\n" + ("모두 통과" if not fails else f"실패 {len(fails)}개: {fails}"))
sys.exit(1 if fails else 0)
