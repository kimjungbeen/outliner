"""처음 켠 보관함의 '시작하기': 영상이 나오고, 안내문대로 하면 정말 그렇게 되는지. 사용: python3 tests/welcome_test.py <앱 포트 (새 DB)>"""
import os, re, sqlite3, subprocess, sys, tempfile
from playwright.sync_api import sync_playwright

B = f"http://127.0.0.1:{sys.argv[1]}"
SRC = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "src")
fails = []
def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else f"  {info}"), flush=True)
    if not ok: fails.append(name)


# 다 지운 뒤 다시 켜도 되살아나지 않아요 · 쓰던 DB는 그대로
with tempfile.TemporaryDirectory() as d:
    db = os.path.join(d, "app.db")
    def init(): subprocess.run([sys.executable, "-c", "import sys; sys.path.insert(0, sys.argv[1]); from backend.store import init_db; init_db()", SRC], env=dict(os.environ, OUTLINER_DB=db), check=True)
    def sql(q):
        con = sqlite3.connect(db); r = con.execute(q).fetchall(); con.commit(); con.close(); return r
    init()
    rows = [r[0] for r in sql("SELECT content FROM nodes ORDER BY id")]
    check("새 DB에 시작하기", rows[0] == "시작하기" and len(rows) > 10, rows)
    check("안내문에 빈 자리({이름})나 없는 키가 없음", not [r for r in rows if re.search(r"\{\w+\}|server\.", r)], rows)
    names = set(re.findall(r"/files/(\S+?\.mp4)", " ".join(rows)))
    check("영상 둘이 첨부 폴더에", len(names) == 2 and all(os.path.getsize(os.path.join(d, "app-files", n)) > 100_000 for n in names), names)
    init(); check("다시 켜도 한 번만", len(sql("SELECT id FROM nodes")) == len(rows))
    sql("DELETE FROM nodes"); init()
    check("다 지우고 다시 켜면 비어 있음", not sql("SELECT id FROM nodes"))

with sync_playwright() as pw:
    b = pw.chromium.launch()
    p = b.new_page(viewport={"width": 1100, "height": 1100})
    p.goto(B + "/"); p.wait_for_selector("#tree video")
    texts = lambda: [t.strip() for t in p.locator("#tree .text").all_inner_texts()]
    row = lambda t: p.locator("#tree .text", has_text=t).first
    def cursor(t): row(t).click(); p.keyboard.press("End")
    p.wait_for_function("document.querySelector('#tree video').readyState >= 1")
    check("영상 길이 30~60초 (글은 40초)", 30 < p.evaluate("document.querySelector('#tree video').duration") < 60)
    p.evaluate("document.querySelector('#tree video').play()"); p.wait_for_function("document.querySelector('#tree video').currentTime > 0.3")
    check("영상이 재생됨", True); p.evaluate("document.querySelector('#tree video').pause()")
    check("더 알아보기는 접혀 있음", not any("파일 —" in t for t in texts()))

    n = len(texts()); cursor("이 줄 끝에서"); p.keyboard.press("Enter"); p.wait_for_timeout(300)
    check("Enter: 새 항목", len(texts()) == n + 1)
    p.keyboard.type("abc"); x = lambda: row("abc").bounding_box()["x"]; x0 = x()
    p.keyboard.press("Tab"); p.wait_for_timeout(300); x1 = x()
    p.keyboard.press("Shift+Tab"); p.wait_for_timeout(300)
    check("Tab: 안으로 · Shift+Tab: 밖으로", x1 > x0 and x() == x0, (x0, x1, x()))
    cursor("접혀요"); p.keyboard.press("Control+ArrowUp"); p.wait_for_timeout(400); folded = row("숨는 줄").count() == 0
    p.keyboard.press("Control+ArrowDown"); p.wait_for_timeout(400)
    check("⌘↑ 접기 · ⌘↓ 펼치기", folded and row("숨는 줄").count() == 1, folded)
    p.locator("#tree .row", has_text="이 항목만 크게").first.locator(".bullet, .dot").first.click(); p.wait_for_timeout(500)
    inside = any("잘 들어왔어요" in t for t in texts()) and not any("숨는 줄" in t for t in texts())
    p.keyboard.press("Control+,"); p.wait_for_timeout(500)
    up = any("숨는 줄" in t for t in texts()) and "시작하기" not in texts()
    p.get_by_text("홈", exact=True).first.click(); p.wait_for_timeout(500)
    check("점: 안으로 · ⌘, 한 단계 밖으로 · 홈: 처음 화면", inside and up and "시작하기" in texts(), (inside, up, texts()))
    p.keyboard.press("Control+/"); p.wait_for_selector(".cmdl-dlg")
    check("⌘/ 목록에 jump", "jump" in p.locator(".cmdl-dlg").inner_text())
    cmd = p.locator('.cmdl-row[data-name="duplicate"]'); cmd.locator(".cmdl-opt").click(); p.wait_for_timeout(200)
    names = cmd.locator(".cmdl-panel").inner_text()
    check("꺼내 두기: 명령 오른쪽 단추에 안내문의 이름들", all(n in names for n in ("고정", "막대", "글자", "태그", "메뉴")) and cmd.locator(".cmdl-kbd").count() == 1, names)
    cmd.locator(".cmdl-panel button", has_text="메뉴").click(); p.wait_for_timeout(400)
    check("꺼내 두기: 메뉴를 켜면 메뉴바에", "duplicate" in p.locator("#menubar").inner_text(), p.locator("#menubar").inner_text())
    p.keyboard.press("Escape"); p.wait_for_timeout(300)
    menu = p.locator("#menubar").inner_text().split()
    check("처음 메뉴바: 명령 이름 그대로 jump · export · import · vault, AI 없음", menu[-4:] == ["jump", "export", "import", "vault"] and "ai" not in menu, menu)
    row("이 줄 끝에서").click()
    for key, name in (("k", "⌘K: 전체에서 찾기"), ("f", "⌘F: 이 화면에서 찾기")):
        p.keyboard.press("Control+" + key); p.wait_for_selector("[data-f=search]"); p.keyboard.type("숨는 줄"); p.wait_for_timeout(600)
        check(name, "숨는 줄이에요" in p.locator("[data-f=hit-text]").first.inner_text()); p.keyboard.press("Escape"); p.wait_for_timeout(150)
        if p.locator("[data-f=search]").count(): p.keyboard.press("Escape"); p.wait_for_timeout(200)
    row("abc").click(); p.keyboard.press("Control+Enter"); p.wait_for_timeout(500)
    check("⌘Enter: 할 일", "[ ] abc" in row("abc").inner_text(), row("abc").inner_text())
    p.keyboard.press("Control+Enter"); p.wait_for_timeout(400); p.keyboard.press("Control+Enter"); p.wait_for_timeout(400)
    row("abc").click(); p.keyboard.press("End"); p.keyboard.press("Shift+Home"); p.keyboard.press("Control+b"); p.wait_for_timeout(400)
    check("⌘B: 굵게", "**abc**" in row("abc").inner_text(), row("abc").inner_text())
    p.locator("#tree .row", has_text="꺼내 두기").last.locator(".chev").first.click(); p.wait_for_timeout(300)
    p.wait_for_function("(v => v.length === 2 && v[1].readyState >= 1 && v[1].duration > 30)([...document.querySelectorAll('#tree video')])")
    check("꺼내 두기를 펼치면 두 번째 영상", True)
    t = row("이 줄 끝에서"); tb = t.bounding_box(); p.mouse.click(tb["x"] + 8, tb["y"] + tb["height"] / 2); p.wait_for_timeout(500)
    c = p.evaluate("fetch('/api/read?what=search&q=' + encodeURIComponent('이 줄 끝에서')).then(r => r.text())")
    check("네모 누르면 체크", "[x]" in c, c[:200])
    row("시작하기").click(); p.keyboard.press("Control+Shift+Backspace"); p.wait_for_timeout(500)
    if os.environ.get("SHOT"): p.screenshot(path=os.environ["SHOT"])
    if row("직접 해 보기").count(): p.keyboard.press("Enter"); p.wait_for_timeout(500)
    check("⌘⇧⌫: 통째로 지우기", row("직접 해 보기").count() == 0, texts())
    b.close()
print("실패 %d개" % len(fails) if fails else "모두 통과"); sys.exit(1 if fails else 0)
