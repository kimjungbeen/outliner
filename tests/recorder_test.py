"""녹음 플러그인(record): 시작하면 창이 닫히고 뒤에서 녹음 → 글을 계속 쓰고 다른 화면에도 가요 → 막대에서 일시정지 · 이어서 · 끝내기 →
미리 듣기 · 이름 → 넣기(mp3 첨부가 시작할 때의 항목 아래에, 커서는 그대로). 크롬의 가짜 마이크(삐 소리)로 해요. 사용: python3 tests/recorder_test.py <앱 포트>"""
import sys, requests
import _routes  # noqa: F401 — 예전 항목 주소 → /api/read · /api/apply (tests/_routes.py)
from playwright.sync_api import sync_playwright

B = f"http://127.0.0.1:{sys.argv[1]}"
fails = []
SHOT = sys.argv[2] if len(sys.argv) > 2 else ""
def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else f" {info}"))
    if not ok: fails.append(name)
root = requests.post(B + "/api/nodes", json={"parent_id": None, "position": 0, "content": "녹음 시험"}).json()["id"]
base = requests.post(B + "/api/nodes", json={"parent_id": root, "content": "회의"}).json()["id"]
other = requests.post(B + "/api/nodes", json={"parent_id": root, "content": "다른 글"}).json()["id"]
away = requests.post(B + "/api/nodes", json={"parent_id": None, "position": 1, "content": "딴 화면"}).json()["id"]
requests.post(B + "/api/nodes", json={"parent_id": away, "content": "딴 화면 글"})
kids = lambda: [n["content"] for n in requests.get(f"{B}/api/children?parent={root}&limit=20").json()["nodes"]]
content = lambda i: next(n["content"] for n in requests.get(f"{B}/api/children?parent={root}&limit=20").json()["nodes"] if n["id"] == i)

requests.put(B + "/api/plugin-data/core/cmd_keys", json={"value": {"map": {"Alt+Shift+R": "record"}, "off": []}})  # 기본 단축키가 없는 명령 — 사용자가 ⌘/에서 하듯 지정해 두고 시작해요
with sync_playwright() as p:
    br = p.chromium.launch(args=["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--autoplay-policy=no-user-gesture-required"])
    pg = br.new_page(viewport={"width": 1000, "height": 760})
    pg.goto(f"{B}/#{root}"); pg.wait_for_selector(f'#tree .text[data-id="{base}"]'); pg.wait_for_timeout(400)
    start = ".wfx-dialog:has([data-f=rec])"; review = ".wfx-dialog:has([data-f=name])"; bar = "[data-f=recbar]"
    def open_rec():
        pg.click(f'#tree .text[data-id="{base}"]'); pg.keyboard.press("End")
        pg.keyboard.press("Alt+Shift+R"); pg.wait_for_selector(start)
    def active_text(): return pg.evaluate("document.activeElement?.dataset?.id ? +document.activeElement.dataset.id : null")
    open_rec()
    check("⌥⇧R로 시작 창 · 음질 기본은 보통", pg.locator(f"{start} [data-f=rate] button.on").inner_text() == "보통")
    pg.locator(f"{start} [data-f=rate] button", has_text="작은 파일").click()
    pg.locator(f"{start} button", has_text="시작").click(); pg.wait_for_selector(bar); pg.wait_for_timeout(500)
    check("시작하면 창이 닫히고 막대만", pg.locator(start).count() == 0 and pg.locator(".dlg-ov:not(.out)").count() == 0)
    check("쓰던 항목에 커서가 돌아와요", active_text() == base, active_text())
    pg.wait_for_timeout(2300)
    t1 = pg.inner_text(f"{bar} [data-f=time]")
    check("녹음 중: 시간이 흘러요", t1 in ("0:02", "0:03"), t1)
    check("소리 크기 막대가 움직여요", pg.evaluate(f"parseFloat(document.querySelector('{bar} [data-f=meter] i').style.width)") > 0)
    # 녹음하는 동안 앱을 그대로 써요
    pg.click(f'#tree .text[data-id="{other}"]'); pg.keyboard.press("End"); pg.keyboard.type(" 고침"); pg.wait_for_timeout(900)
    check("녹음 중에 글을 쓸 수 있어요", content(other) == "다른 글 고침", content(other))
    pg.locator(f"{bar} [data-f=pause]").click(); pg.wait_for_timeout(200)
    check("막대를 눌러도 글 칸의 커서는 그대로", active_text() == other, active_text())
    pg.keyboard.type("!"); pg.wait_for_timeout(900)
    check("막대를 누른 뒤 이어서 쓰기", content(other) == "다른 글 고침!", content(other))
    tp = pg.inner_text(f"{bar} [data-f=time]")
    check("일시정지 표시", pg.locator(f"{bar}[data-phase=paused]").count() == 1)
    pg.wait_for_timeout(800)
    check("일시정지 동안 시간은 멈춰요", pg.inner_text(f"{bar} [data-f=time]") == tp, (tp, pg.inner_text(f"{bar} [data-f=time]")))
    pg.locator(f"{bar} [data-f=resume]").click(); pg.wait_for_timeout(600)
    pg.evaluate(f"location.hash='#{away}'"); pg.wait_for_selector('#tree .text:has-text("딴 화면 글")'); pg.wait_for_timeout(500)
    check("다른 화면으로 가도 막대가 그대로", pg.locator(f"{bar}[data-phase=rec]").count() == 1)
    pg.evaluate(f"location.hash='#{root}'"); pg.wait_for_selector(f'#tree .text[data-id="{other}"]'); pg.wait_for_timeout(300)
    # 끝내기 → 미리 듣기
    pg.click(f'#tree .text[data-id="{other}"]'); pg.keyboard.press("End")
    m0 = pg.locator(".ui-float").bounding_box(); pg.mouse.move(m0["x"] + 6, m0["y"] + m0["height"] / 2); pg.mouse.down(); pg.mouse.move(m0["x"] + 700, m0["y"] + m0["height"] / 2 - 94, steps=4); pg.mouse.up(); pg.wait_for_timeout(500)
    m1 = pg.locator(".ui-float").bounding_box(); w = pg.evaluate("innerWidth")
    check("막대를 끌면 가까운 모서리(오른쪽 아래)로 붙어요", abs((w - m1["x"] - m1["width"]) - m0["x"]) < 3 and abs(m1["y"] - m0["y"]) < 3, (m0, m1))
    pg.locator(f"{bar} [data-f=finish]").click(); pg.wait_for_selector(f"{review} audio[src]")
    check("끝내면 막대가 사라져요", pg.locator(bar).count() == 0)
    pg.wait_for_function(f"document.querySelector('{review} audio').readyState >= 1")
    dur = pg.evaluate(f"document.querySelector('{review} audio').duration")
    check("미리 듣기 (멈춘 동안은 빼고)", 2 < dur < 9, dur)
    check("이름 칸 기본값 · 크기", pg.input_value(f"{review} [data-f=name]").startswith("녹음 ") and "MB" in pg.inner_text(f"{review} [data-f=size]"), pg.inner_text(f"{review} [data-f=size]"))
    pg.mouse.click(5, 5); pg.wait_for_timeout(200)
    check("미리 듣기 창은 바깥을 눌러도 그대로", pg.locator(review).count() == 1)
    pg.fill(f"{review} [data-f=name]", "회의 메모"); pg.keyboard.press("Enter"); pg.wait_for_timeout(1500)
    ks = kids()
    check("Enter로 넣기: 시작할 때의 항목 바로 아래에 mp3", len(ks) == 3 and ks[0] == "회의" and ks[1].startswith("![회의 메모](/files/") and ks[1].endswith(".mp3)"), ks)
    url = ks[1].split("](")[1].rstrip(")") if len(ks) == 3 else ""
    head = requests.get(B + url).content[:3] if url else b""
    check("올라간 파일은 mp3", head[:2] == b"\xff\xfb" or head == b"ID3", head)
    check("화면에 오디오 플레이어", pg.locator(".att-audio", has_text="회의 메모").count() == 1)
    check("넣어도 커서는 쓰던 항목에", active_text() == other, active_text())
    pg.keyboard.type("#"); pg.wait_for_timeout(900)
    check("커서 자리 그대로 이어서 쓰기 (줄 끝)", content(other) == "다른 글 고침!#", content(other))
    # 다른 화면에서 끝내도 시작한 항목 아래로
    open_rec(); pg.locator(f"{start} button", has_text="시작").click(); pg.wait_for_selector(bar); pg.wait_for_timeout(1000)
    pg.screenshot(path=SHOT + "/rec-bar.png", clip={"x": 0, "y": 660, "width": 500, "height": 100}) if SHOT else None
    pg.evaluate(f"location.hash='#{away}'"); pg.wait_for_selector('#tree .text:has-text("딴 화면 글")'); pg.wait_for_timeout(500)
    pg.locator(f"{bar} [data-f=finish]").click(); pg.wait_for_selector(f"{review} audio[src]")
    pg.fill(f"{review} [data-f=name]", "딴 화면에서 끝냄"); pg.keyboard.press("Enter"); pg.wait_for_timeout(1500)
    ks = kids()
    check("다른 화면에서 끝내도 시작한 항목 바로 아래에", len(ks) == 4 and ks[1].startswith("![딴 화면에서 끝냄]"), ks)
    awaykids = [n["content"] for n in requests.get(f"{B}/api/children?parent={away}&limit=20").json()["nodes"]]
    check("지금 화면에는 들어가지 않아요", awaykids == ["딴 화면 글"], awaykids)
    pg.evaluate(f"location.hash='#{root}'"); pg.wait_for_selector(f'#tree .text[data-id="{base}"]'); pg.wait_for_timeout(500)
    check("돌아오면 화면에도 보여요", pg.locator(".att-audio", has_text="딴 화면에서 끝냄").count() == 1)
    # 지운 항목에서 시작했으면 잃지 않고 지금 화면에
    gone = requests.post(B + "/api/nodes", json={"parent_id": root, "content": "지울 항목"}).json()["id"]
    pg.reload(); pg.wait_for_selector(f'#tree .text[data-id="{gone}"]'); pg.wait_for_timeout(400)
    pg.click(f'#tree .text[data-id="{gone}"]'); pg.keyboard.press("Alt+Shift+R"); pg.wait_for_selector(start)
    pg.locator(f"{start} button", has_text="시작").click(); pg.wait_for_selector(bar); pg.wait_for_timeout(700)
    pg.locator(f"{bar} [data-f=finish]").click(); pg.wait_for_selector(f"{review} audio[src]")
    requests.delete(f"{B}/api/nodes/{gone}"); pg.wait_for_timeout(100)
    pg.fill(f"{review} [data-f=name]", "지운 자리"); pg.keyboard.press("Enter"); pg.wait_for_timeout(1500)
    ks = kids()
    check("시작한 항목이 지워졌어도 녹음은 지금 화면에", any(k.startswith("![지운 자리]") for k in ks) and not any(k == "지울 항목" for k in ks), ks)
    for n in requests.get(f"{B}/api/children?parent={root}&limit=20").json()["nodes"]:
        if n["content"].startswith("![지운 자리]"): requests.delete(f"{B}/api/nodes/{n['id']}")
    pg.reload(); pg.wait_for_selector(f'#tree .text[data-id="{base}"]'); pg.wait_for_timeout(400)
    # 다시 부르면 끝내요 · 음질 기억 · 다시 녹음 · 버리기
    open_rec()
    check("고른 음질을 기억", pg.locator(f"{start} [data-f=rate] button.on").inner_text() == "작은 파일")
    pg.locator(f"{start} button", has_text="시작").click(); pg.wait_for_selector(bar); pg.wait_for_timeout(800)
    pg.evaluate("window.__blocked = (() => { const e = new Event('beforeunload', { cancelable: true }); dispatchEvent(e); return e.defaultPrevented; })()")
    check("녹음 중 새로고침 · 탭 닫기는 브라우저가 물어봐요", pg.evaluate("window.__blocked"))
    pg.keyboard.press("Alt+Shift+R"); pg.wait_for_selector(f"{review} audio[src]")
    check("녹음 중에 record를 다시 부르면 끝내요", pg.locator(bar).count() == 0)
    pg.locator(f"{review} button", has_text="다시 녹음").click(); pg.wait_for_selector(start); pg.wait_for_timeout(500)
    check("다시 녹음 → 시작 창", pg.locator(review).count() == 0)
    pg.locator(f"{start} button", has_text="시작").click(); pg.wait_for_selector(bar); pg.wait_for_timeout(600)
    pg.locator(f"{bar} [data-f=finish]").click(); pg.wait_for_selector(f"{review} audio[src]")
    pg.keyboard.press("Escape"); pg.wait_for_selector("text=창을 닫으면 녹음이 사라져요")
    pg.keyboard.press("Escape"); pg.wait_for_timeout(300)
    check("묻는 창에서 취소하면 미리 듣기로", pg.locator(review).count() == 1)
    pg.keyboard.press("Escape"); pg.wait_for_selector("text=창을 닫으면 녹음이 사라져요"); pg.keyboard.press("Enter"); pg.wait_for_timeout(500)
    check("확인하면 닫히고 아무것도 넣지 않아요", pg.locator(review).count() == 0 and len(kids()) == 4, kids())
    pg.evaluate("window.__blocked = (() => { const e = new Event('beforeunload', { cancelable: true }); dispatchEvent(e); return e.defaultPrevented; })()")
    check("끝낸 뒤에는 새로고침을 묻지 않아요", not pg.evaluate("window.__blocked"))
    br.close()

print("\n" + ("모두 통과" if not fails else f"실패 {len(fails)}개: {fails}"))
sys.exit(1 if fails else 0)
