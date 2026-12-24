"""커서가 없는 항목은 마크다운 기호와 주소를 화면에서만 숨겨요 — 글 · 저장 · 커서 · 글자 고르기 · 서식은 그대로. 사용: python3 tests/mdhide_test.py <앱 포트>"""
import sys
import requests
import _routes  # noqa: F401 — 예전 항목 주소 → /api/read · /api/apply (tests/_routes.py)
from playwright.sync_api import sync_playwright

B = f"http://127.0.0.1:{sys.argv[1]}"
for r in requests.get(B + "/api/children").json().get("nodes", []):
    requests.delete(B + f"/api/nodes/{r['id']}")
add = lambda c: requests.post(B + "/api/nodes", json={"parent_id": None, "position": None, "content": c}).json()["id"]
LONG = "[링크](https://example.com/" + "a" * 300 + ")"
MD = "**굵게** 와 [구글](https://example.com/a#b) #태그1 끝"
md = add(MD); head = add("# 제목 글"); hr = add("---"); bare = add("주소 https://example.com/bare 끝")
above = add(LONG + " 첫 줄"); mid = add("셋째 " + LONG + " 끝글자"); below = add("아래 줄 글자"); pick = add("앞 [구글](https://example.com/g) 뒤 고를 글자")
lk1 = add("앞 [구글](https://example.com/g) 뒤"); lk2 = add("앞 [구글](https://example.com/g) 뒤"); bd = add("앞 **굵게** 뒤"); wr = add("앞 *기울* 뒤 **굵** 끝")
saved = lambda i: next(n["content"] for n in requests.get(B + "/api/children").json()["nodes"] if n["id"] == i)
fails = []


def check(n, ok, extra=""):
    print(("PASS " if ok else "FAIL ") + n, "" if ok else extra)
    if not ok:
        fails.append(n)


with sync_playwright() as p:
    br = p.chromium.launch(); pg = br.new_page(viewport={"width": 1000, "height": 900}); errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto(B); pg.wait_for_selector("#tree .text"); pg.wait_for_timeout(600)
    T = lambda i: pg.locator(f'#tree .text[data-id="{i}"]')
    active = lambda: pg.evaluate("document.activeElement.dataset?.id")
    caret = lambda: pg.evaluate("(() => { const s = getSelection(), e = document.activeElement, r = s.getRangeAt(0).cloneRange(); r.selectNodeContents(e); r.setEnd(s.focusNode, s.focusOffset); return r.toString().length; })()")

    def press(i, dx=20):  # 눌렀다가 1px 움직이고 떼기 (사람의 클릭처럼)
        b = T(i).bounding_box(); x, y = b["x"] + dx, b["y"] + b["height"] / 2
        pg.mouse.move(x, y); pg.mouse.down(); pg.wait_for_timeout(60); pg.mouse.move(x + 1, y); pg.wait_for_timeout(40); pg.mouse.up(); pg.wait_for_timeout(150)

    check("커서 없음: 기호 · 주소가 안 보임", T(md).inner_text() == "굵게 와 구글 #태그1 끝", T(md).inner_text())
    check("글은 그대로 있음 (textContent)", T(md).text_content() == MD)
    check("제목 기호도 숨김", T(head).inner_text() == "제목 글")
    check("구분선은 그대로", T(hr).inner_text() == "---")
    check("단독 주소는 그대로", T(bare).inner_text() == "주소 https://example.com/bare 끝")
    T(md).click(position={"x": 3, "y": 8}); pg.wait_for_timeout(150)
    check("커서를 놓으면 글 전체가 보임", T(md).inner_text() == MD, T(md).inner_text())
    pg.keyboard.press("End"); pg.keyboard.type("!"); pg.wait_for_timeout(500); T(below).click(); pg.wait_for_timeout(500)
    check("고치면 글 전체가 저장", saved(md) == MD + "!", saved(md))
    check("벗어나면 다시 숨김", T(md).inner_text() == "굵게 와 구글 #태그1 끝!", T(md).inner_text())

    T(above).click(); pg.wait_for_timeout(150)
    press(below)
    check("펼쳐진 위 항목이 접혀도 누른 항목에 커서", active() == str(below), active())
    check("조금 움직여도 글자가 골라지지 않음", pg.evaluate("getSelection().isCollapsed"))
    pg.wait_for_timeout(250)  # 기호가 숨는 움직임(.16초)이 끝난 뒤
    check("위 항목은 접힘", T(above).inner_text() == "링크 첫 줄", T(above).inner_text()[:30])
    dx = T(mid).evaluate("e => { const n = [...e.childNodes].at(-1), r = new Range(); r.setStart(n, 3); r.setEnd(n, 4); return r.getBoundingClientRect().left - e.getBoundingClientRect().left + 2; }")
    press(mid, dx)
    check("숨은 주소 뒤를 눌러도 그 글자에 커서", T(mid).text_content().rfind("끝글자") <= caret() <= len(T(mid).text_content()), str(caret()))
    check("누른 뒤 펼쳐짐", "https://" in T(mid).inner_text())

    pg.keyboard.press("Escape"); T(pick).click(); pg.keyboard.press("End")
    for _ in range(5):
        pg.keyboard.press("Shift+ArrowLeft")
    pg.wait_for_selector(".fmt-bar:not([hidden])"); pg.wait_for_timeout(150)
    check("고른 글자 (링크 뒤)", pg.evaluate("getSelection().toString()") == "고를 글자", pg.evaluate("getSelection().toString()"))
    pg.locator(".fmt-bar button", has_text="B").first.click(); pg.wait_for_timeout(500)
    check("글자 메뉴 굵게는 고른 자리에", saved(pick) == "앞 [구글](https://example.com/g) 뒤 **고를 글자**", saved(pick))
    pg.keyboard.press("ControlOrMeta+a"); pg.wait_for_timeout(80)
    check("⌘A는 글 전체", pg.evaluate("getSelection().toString()") == saved(pick))
    # 링크 · 서식 글자를 고치면 새로고침 없이 바로 보여요 (고친 글자가 숨는 기호 · 주소 조각에 들어가도 다시 그려요)
    def edit(i, right, *ks):
        T(i).click(); pg.keyboard.press("Home")
        for _ in range(right):
            pg.keyboard.press("ArrowRight")
        for k in ks:
            pg.keyboard.type(k[1:]) if k.startswith("+") else pg.keyboard.press(k)
            pg.wait_for_timeout(400)
        T(below).click(); pg.wait_for_timeout(300)
    edit(lk1, 3, "+X", "+Y")
    check("링크 글자 맨 앞에 쓰면 바로 보임", T(lk1).inner_text() == "앞 XY구글 뒤" and saved(lk1) == "앞 [XY구글](https://example.com/g) 뒤", T(lk1).inner_text())
    edit(lk2, 5, "Backspace", "Backspace", "+새글")
    check("링크 글자를 지우고 새로 쓰면 바로 보임", T(lk2).inner_text() == "앞 새글 뒤", T(lk2).inner_text())
    edit(bd, 4, "Shift+ArrowRight", "+굵", "+은")
    T(wr).click(); pg.evaluate("""(id) => { const el = document.querySelector(`#tree .text[data-id="${id}"]`), w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), pt = (p) => { for (let t = w.nextNode(); t; t = w.nextNode()) { if (p <= t.nodeValue.length) return [t, p]; p -= t.nodeValue.length; } }; const [a, ao] = pt(10), [b, bo] = pt(4), r = new Range(); r.setStart(a, ao); r.setEnd(b, bo); getSelection().removeAllRanges(); getSelection().addRange(r); }""", wr)
    pg.keyboard.type("**"); pg.wait_for_timeout(100); T(below).click(); pg.wait_for_timeout(40)
    fresh = pg.evaluate("async (c) => { const m = await import('/paint.js'), d = document.createElement('div'); m.paintText(d, c); return d.innerHTML; }", T(wr).text_content())
    check("고른 채 기호로 감싸고 바로 벗어나도 바로 그려짐", T(wr).inner_html() == fresh, T(wr).inner_html())
    check("굵게 글자를 바꿔 써도 바로 보임", T(bd).inner_text() == "앞 굵은게 뒤", T(bd).inner_text())
    # ⌘/로 부른 명령: 고른 글자 · 커서 자리에 (창이 뜨면 풀리지만 되돌려 놔요)
    def cmd(name):
        pg.keyboard.press("ControlOrMeta+/"); pg.wait_for_selector(".cmdl-dlg [data-f=search]"); pg.keyboard.type(name); pg.wait_for_selector(f".cmdl-row .cmdl-name:text-is('{name}')"); pg.wait_for_timeout(350); pg.keyboard.press("Enter"); pg.wait_for_timeout(500)
    T(below).click(); pg.keyboard.press("End")
    for _ in range(2):
        pg.keyboard.press("Shift+ArrowLeft")
    cmd("bold")
    check("⌘/ bold는 고른 글자에", saved(below) == "아래 줄 **글자**", saved(below))
    cmd("bold")
    check("⌘/ bold를 다시 부르면 풀림", saved(below) == "아래 줄 글자", saved(below))
    pg.keyboard.press("End"); pg.keyboard.press("ArrowLeft"); cmd("bold")
    check("안 고르면 커서 자리에 한 쌍", saved(below) == "아래 줄 글****자", saved(below))
    pg.keyboard.press("ControlOrMeta+z"); pg.wait_for_timeout(300)
    pg.keyboard.press("End")
    for _ in range(2):
        pg.keyboard.press("Shift+ArrowLeft")
    pg.keyboard.press("ControlOrMeta+/"); pg.wait_for_selector(".cmdl-dlg [data-f=search]"); pg.keyboard.press("Escape"); pg.wait_for_timeout(400)
    check("그냥 닫아도 고른 글자 그대로", pg.evaluate("getSelection().toString()").endswith("자") and not pg.evaluate("getSelection().isCollapsed"), pg.evaluate("getSelection().toString()"))
    # 마지막 항목 아래로 더 내릴 수 있어요
    pg.evaluate("scrollTo(0, 1e6)"); pg.wait_for_timeout(150)
    bottom = pg.locator("#tree .text").last.bounding_box()
    check("맨 아래까지 내리면 마지막 항목이 화면 위쪽에", bottom["y"] + bottom["height"] < 900 * 0.6, str(bottom))
    check("페이지 오류 없음", not errs, str(errs))
    br.close()
print("\n" + ("모두 통과" if not fails else f"실패 {len(fails)}개: {fails}"))
sys.exit(1 if fails else 0)
