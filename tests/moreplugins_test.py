"""move · split · count · tree · each · delete · keys에서 단축키 바꾸기 · 선택 막대 고르기 · verse(_bible을 합침). 사용: python3 tests/moreplugins_test.py <앱 포트>"""
import sys, requests
import _routes  # noqa: F401 — 예전 항목 주소 → /api/read · /api/apply (tests/_routes.py)
from playwright.sync_api import sync_playwright

B = f"http://127.0.0.1:{sys.argv[1]}"
fails = []
def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else f" {info}"))
    if not ok: fails.append(name)
add = lambda parent, t: requests.post(B + "/api/nodes", json={"parent_id": parent, "content": t}).json()["id"]
node = lambda i: requests.get(B + f"/api/view?parent={i}").json()
kids = lambda i: [n["content"] for n in node(i)["nodes"]]

root = add(None, "더 플러그인")
far = add(None, "먼 목적지")
a = add(root, "옮길 가"); b = add(root, "옮길 나"); c = add(root, "첫 줄\n둘째 줄\n셋째 줄")
d = add(root, "하나. 둘! 셋?")

with sync_playwright() as p:
    br = p.chromium.launch(); pg = br.new_page()
    errors = []; pg.on("pageerror", lambda e: errors.append(str(e)))
    pg.goto(f"{B}/#{root}"); pg.wait_for_selector(f'#tree .text[data-id="{a}"]'); pg.wait_for_timeout(300)
    def run(name):
        pg.keyboard.press("Control+/")
        pg.wait_for_selector(".cmdl-dlg [data-f=search]"); pg.keyboard.type(name); pg.wait_for_timeout(150); pg.keyboard.press("Enter")

    names = pg.evaluate("import('/commands.js').then((P) => [...P.paletteCommands.keys()])")
    check("합친 옛 이름(cite · tags · fold · tree · delete …)은 없고 each · move · split · count · verse · jump · find가 있어요", not {"cite", "tags", "regex", "fold", "reshape", "search", "replace", "tree", "delete", "collapse"} & set(names) and {"each", "move", "split", "count", "verse", "jump", "find"} <= set(names), names)

    # count: 고른 게 없으면 지금 화면 (기준 항목 + 하위 4개)
    pg.click(f'#tree .text[data-id="{a}"]'); run("count"); pg.wait_for_selector(".wfx-dialog h3:has-text('글자 수')")
    t = pg.inner_text(".wfx-dialog")
    check("count: 지금 화면 아래 5개 항목", "지금 화면 아래 5개 항목" in t, t)
    pg.keyboard.press("Escape"); pg.wait_for_timeout(200)

    # move: 둘 고르고 선택 막대 '옮기기' → '먼' 검색 → Enter
    pg.click(f'#tree .text[data-id="{a}"]'); pg.keyboard.press("Escape"); pg.wait_for_timeout(100)
    pg.click(f'#tree .text[data-id="{a}"]', modifiers=["ControlOrMeta"]); pg.click(f'#tree .text[data-id="{b}"]', modifiers=["ControlOrMeta"]); pg.wait_for_timeout(150)
    pg.click("#sel-cmds button:text-is('옮기기')"); pg.wait_for_selector(".v-prompt [data-f=search]")
    check("move: '치고 고르는 창'(다른 검색과 같은 모양) · 안내에 고른 개수", "2개를" in pg.get_attribute(".v-prompt [data-f=search]", "placeholder"), pg.get_attribute(".v-prompt [data-f=search]", "placeholder"))
    pg.fill(".v-prompt [data-f=search]", "먼 목적지"); pg.wait_for_timeout(600)
    rows = pg.eval_on_selector_all(".v-prompt [data-f=hit] .v-text:first-child", "e => e.map(x => x.textContent)")
    check("move: 검색 결과에 목적지 (옮길 항목 자신은 빠져요)", "먼 목적지" in rows and not any("옮길" in r for r in rows), rows)
    pg.keyboard.press("Enter"); pg.wait_for_timeout(900)
    check("move: 목적지 아래 맨 끝으로", kids(far) == ["옮길 가", "옮길 나"] and "옮길 가" not in kids(root), (kids(far), kids(root)))
    pg.keyboard.press("Escape"); pg.click(f'#tree .text[data-id="{c}"]'); pg.keyboard.press("ControlOrMeta+z"); pg.wait_for_timeout(900)
    check("move: 되돌리면 제자리", kids(root)[:2] == ["옮길 가", "옮길 나"], kids(root))

    # split: 커서 항목을 줄마다
    pg.click(f'#tree .text[data-id="{c}"]'); run("split"); pg.wait_for_selector(".wfx-dialog [data-f=by]")
    pg.click(".wfx-dialog [data-f=by] button[data-v=line]"); pg.wait_for_timeout(150)
    check("split 미리 보기: 1개 항목 → 3개", "1개 항목 → 3개" in pg.inner_text(".wfx-dialog [data-f=note]"), pg.inner_text(".wfx-dialog [data-f=note]"))
    pg.click(".wfx-dialog [data-f=go]"); pg.wait_for_timeout(900)
    ks = kids(root)
    check("split: 첫 줄은 그 자리, 나머지는 바로 아래 형제로", ks[2:5] == ["첫 줄", "둘째 줄", "셋째 줄"] and ks[5] == "하나. 둘! 셋?", ks)
    # 문장마다 + 하위로
    pg.click(f'#tree .text[data-id="{d}"]'); run("split"); pg.wait_for_selector(".wfx-dialog [data-f=by]")
    pg.click(".wfx-dialog [data-f=by] button[data-v=sentence]")
    if not pg.is_checked(".wfx-dialog [data-f=kids]"): pg.check(".wfx-dialog [data-f=kids]")
    pg.wait_for_timeout(150); pg.click(".wfx-dialog [data-f=go]"); pg.wait_for_timeout(900)
    check("split 문장마다 · 하위로", node(d)["node"]["content"] == "하나." and kids(d) == ["둘!", "셋?"], (node(d)["node"]["content"], kids(d)))

    # each 접기 (예전 tree · collapse): 단계로 골라 접어요
    def doing(what, ready):
        run("each"); pg.wait_for_selector(".wfx-dialog [data-f=do]")
        pg.locator(".wfx-dialog [data-f=do] button", has_text=what).click(); pg.wait_for_selector(f".wfx-dialog [data-f={ready}]")
    doing("접기", "by"); pg.locator(".wfx-dialog [data-f=by] button", has_text="단계로").click()
    pg.fill(".wfx-dialog [data-f=level]", "1"); pg.wait_for_selector(".wfx-dialog [data-f=go]:has-text('1개 접기')")
    pg.click(".wfx-dialog [data-f=go]"); pg.wait_for_timeout(800)
    check("each 접기: 하위가 있는 항목만 접혀요", node(d)["node"]["collapsed"] == 1, node(d)["node"])

    # each 바꾸기 (예전 replace): 글자 그대로 (정규식을 안 켜면 ?도 글자)
    doing("바꾸기", "find")
    pg.fill(".wfx-dialog [data-f=find]", "셋?"); pg.fill(".wfx-dialog [data-f=to]", "넷 $1"); pg.wait_for_timeout(500)
    check("each 바꾸기: 글자 그대로 1개", "중 1개" in pg.inner_text(".wfx-dialog [data-f=note]"), pg.inner_text(".wfx-dialog [data-f=note]"))
    pg.click(".wfx-dialog [data-f=go]"); pg.wait_for_timeout(800)
    check("each 바꾸기: $도 글자 그대로", kids(d) == ["둘!", "넷 $1"], kids(d))
    # 입력 기록 지우기 (api.ui.forget) — 대화창 기록 줄의 ✕
    hist = lambda k: (requests.get(f"{B}/api/plugin-data/wfx/hist-{k}").json().get("value") or {}).get("recent", [])
    check("each를 실행하면 기록이 생겨요", [h["v"]["do"] for h in hist("each")] == ["replace", "fold"], hist("each"))
    run("each"); pg.wait_for_selector(".wfx-dialog .wfx-hist-row")
    r = pg.locator(".wfx-dialog .wfx-hist-row").first; r.hover(); r.locator(".wfx-del").click(); pg.wait_for_timeout(500)
    check("기록 줄의 ✕ → 그 기록만 지워져요", [h["v"]["do"] for h in hist("each")] == ["fold"] and pg.locator(".wfx-dialog .wfx-hist-row").count() == 1, hist("each"))
    pg.keyboard.press("Escape"); pg.wait_for_timeout(300)
    # each 지우기 (예전 delete)
    doing("지우기", "by"); pg.locator(".wfx-dialog [data-f=by] button", has_text="글로").click(); pg.locator(".wfx-dialog [data-f=isRe]").check()
    check("each 지우기: 바꿀 글 칸이 없어요", pg.locator(".wfx-dialog [data-f=to]").count() == 0)
    pg.fill(".wfx-dialog [data-f=re]", "^넷"); pg.wait_for_selector(".wfx-dialog [data-f=go]:has-text('1개 지우기')"); pg.click(".wfx-dialog [data-f=go]")
    pg.wait_for_selector(".wfx-dialog .wfx-btn.danger:has-text('지우기')"); pg.click(".wfx-dialog .wfx-btn.danger:has-text('지우기')"); pg.wait_for_timeout(800)
    check("each 지우기: 한 번 더 묻고 지워요", kids(d) == ["둘!"], kids(d))

    # 선택 막대 · 글자 메뉴에 띄울 명령을 ⌘/ 명령 목록에서 고르기
    def toggle(name, which):
        pg.fill(".cmdl-dlg [data-f=search]", name); pg.wait_for_timeout(150)
        r = pg.locator(".cmdl-row", has=pg.locator(".cmdl-name", has_text=name)).first
        if not r.locator(".cmdl-panel").is_visible(): r.locator(".cmdl-opt").click()  # 설정은 줄의 설정 단추로 펼쳐요
        r.locator(".cmdl-t", has_text=which).click(); pg.wait_for_timeout(300)
    pg.click(f'#tree .text[data-id="{d}"]'); pg.keyboard.press("ControlOrMeta+/"); pg.wait_for_selector(".cmdl-dlg [data-f=search]")
    toggle("count", "막대"); toggle("plain", "막대"); toggle("jump", "글자")
    pg.keyboard.press("Escape"); pg.keyboard.press("Escape")  # 첫 Esc는 찾는 글을 지워요
    pg.wait_for_timeout(200)
    bar = (requests.get(B + "/api/plugin-data/core/cmd_bar").json().get("value") or {})
    check("막대 설정 저장 (count 켜기 · plain 끄기)", bar == {"count": True, "plain": False}, bar)
    pg.click(f'#tree .text[data-id="{d}"]'); pg.keyboard.press("Escape"); pg.click(f'#tree .text[data-id="{d}"]', modifiers=["ControlOrMeta"]); pg.wait_for_timeout(200)
    btns = pg.eval_on_selector_all("#sel-cmds button", "els => els.map(e => e.textContent)")
    check("선택 막대: count는 생기고 서식 없애기는 빠져요", "count" in btns and "서식 없애기" not in btns and "옮기기" in btns, btns)
    check("선택 막대는 늘 한 줄", pg.evaluate("document.querySelector('#selbar').offsetHeight") < 50)
    pg.keyboard.press("Escape"); pg.wait_for_timeout(200)
    # 글자 메뉴에 더한 명령: 고른 글자를 첫 인자로 받아요 (jump → 그 글자로 검색)
    pg.evaluate("""(id) => { const t = document.querySelector(`#tree .text[data-id="${id}"]`); t.focus(); const n = [...t.childNodes].find((x) => x.nodeType === 3);
      const r = document.createRange(); r.setStart(n, 0); r.setEnd(n, 2); getSelection().removeAllRanges(); getSelection().addRange(r); }""", d)
    pg.wait_for_selector(".fmt-bar:not([hidden]) .fmt-btn.txt")
    b = pg.locator(".fmt-bar .fmt-btn.txt", has_text="jump")
    check("글자 메뉴: 더한 명령은 한 줄 글자 단추", b.count() == 1 and b.bounding_box()["height"] <= 31)
    b.click(); pg.wait_for_selector(".dlg-ov:not(.out) .palette")
    check("고른 글자가 명령의 인자로 (검색어)", pg.input_value(".dlg-ov:not(.out) .palette [data-f=search]") == "하나", pg.input_value(".dlg-ov:not(.out) .palette [data-f=search]"))
    pg.keyboard.press("Escape"); pg.wait_for_timeout(200)

    # ⌘/: 줄 끝의 단축키를 눌러 그 자리에서 바꾸기
    pg.click(f'#tree .text[data-id="{d}"]'); pg.keyboard.press("ControlOrMeta+/"); pg.wait_for_selector(".cmdl-dlg [data-f=search]")
    pg.fill(".cmdl-dlg [data-f=search]", "count"); pg.wait_for_timeout(150)
    row = pg.locator(".cmdl-row", has=pg.locator(".cmdl-name", has_text="count")).first
    row.locator(".cmdl-opt").click(); row.locator(".cmdl-kbd").click(); pg.wait_for_selector(".key-dlg .key-box")
    pg.keyboard.press("Alt+Shift+9"); pg.wait_for_timeout(100); pg.keyboard.press("Enter"); pg.wait_for_timeout(500)
    check("⌘/: 지정 창을 닫으면 명령 목록은 그대로", pg.is_visible(".cmdl-dlg [data-f=search]") and pg.locator(".key-dlg").count() == 0)
    kb = row.locator(".cmdl-kbd").text_content()
    check("⌘/: 바꾼 단축키가 바로 보여요", "9" in kb, kb)
    saved = requests.get(B + "/api/plugin-data/core/cmd_keys").json().get("value") or {}
    check("⌘/: 저장됨", "count" in (saved.get("map") or {}).values(), saved)
    pg.keyboard.press("Escape"); pg.keyboard.press("Escape"); pg.wait_for_timeout(200)

    # 글을 입력받는 명령: 부를 때 고른 글자가 입력 칸에 미리 (단축키 · ⌘/ 모두)
    def pick(nid, a, b):
        pg.evaluate("""([id, a, b]) => { const t = document.querySelector(`#tree .text[data-id="${id}"]`); t.focus(); const n = [...t.childNodes].find((x) => x.nodeType === 3);
          const r = document.createRange(); r.setStart(n, a); r.setEnd(n, b); getSelection().removeAllRanges(); getSelection().addRange(r); }""", [nid, a, b])
        pg.wait_for_timeout(150)
    pick(d, 0, 2); pg.keyboard.press("Alt+g"); pg.wait_for_selector(".wfx-dialog [data-f=find]")
    check("단축키(⌃G each): 고른 글자가 찾을 글에", pg.input_value(".wfx-dialog [data-f=find]") == "하나", pg.input_value(".wfx-dialog [data-f=find]"))
    pg.keyboard.press("Escape"); pg.wait_for_timeout(300)
    pick(d, 0, 2); pg.keyboard.press("ControlOrMeta+/"); pg.wait_for_selector(".cmdl-dlg [data-f=search]"); pg.keyboard.type("each"); pg.wait_for_timeout(150); pg.keyboard.press("Enter")
    pg.wait_for_selector(".wfx-dialog [data-f=find]")
    check("⌘/로 부른 each: 바꾸기의 찾을 글에 고른 글자", pg.input_value(".wfx-dialog [data-f=find]") == "하나", pg.input_value(".wfx-dialog [data-f=find]"))
    pg.keyboard.press("Escape"); pg.wait_for_timeout(300)
    pg.click(f'#tree .text[data-id="{d}"]'); pg.keyboard.press("End"); doing("바꾸기", "find")
    check("고른 글자가 없으면 지난번에 찾은 글", pg.input_value(".wfx-dialog [data-f=find]") == "셋?", pg.input_value(".wfx-dialog [data-f=find]"))
    pg.keyboard.press("Escape"); pg.wait_for_timeout(300)


    add(root, "참고 (요 3:16)")
    pg.reload(); pg.wait_for_selector("#tree .text"); pg.wait_for_timeout(300)
    run("verse"); pg.wait_for_selector(".v-prompt [data-f=search]"); pg.keyboard.type("요 3:16"); pg.keyboard.press("Enter"); pg.wait_for_timeout(900)
    found = pg.eval_on_selector_all("#tree .row.found .text", "e => e.map(x => x.textContent)")
    check("verse: 성구 찾기", found == ["참고 (요 3:16)"], found)
    # 제목(들어와 있는 항목)에 커서가 있어도 명령은 그 항목에 — 다른 항목과 같아요
    pg.goto(f"{B}/#{d}"); pg.wait_for_selector("#title"); pg.wait_for_timeout(300)
    pg.click("#title"); pg.keyboard.press("End")
    pg.keyboard.press("ControlOrMeta+/"); pg.wait_for_selector(".cmdl-dlg [data-f=search]"); pg.keyboard.type("todo"); pg.wait_for_timeout(150); pg.keyboard.press("Enter"); pg.wait_for_timeout(800)
    check("제목에 커서: todo가 그 항목에", node(d)["node"]["content"].startswith("[ ] "), node(d)["node"]["content"])
    pg.click("#title"); pg.keyboard.press("End")
    pg.keyboard.press("ControlOrMeta+/"); pg.wait_for_selector(".cmdl-dlg [data-f=search]"); pg.keyboard.type("todo"); pg.wait_for_timeout(150); pg.keyboard.press("Enter"); pg.wait_for_timeout(800)
    check("제목에 커서: 한 번 더 부르면 다음 단계로 ([x])", node(d)["node"]["content"].startswith("[x] "), node(d)["node"]["content"])
    # jump만의 북마크: 결과의 🔖 → 빈 칸으로 열면 북마크가 먼저 → Enter로 그 항목 안으로
    pg.goto(f"{B}/#{root}"); pg.wait_for_selector("#tree .text"); pg.wait_for_timeout(300)
    run("jump"); pg.wait_for_selector(".dlg-ov:not(.out) .palette [data-f=search]"); pg.keyboard.type("먼 목적지"); pg.wait_for_selector("[data-f=hit][data-kind=hit]"); pg.wait_for_timeout(300)
    r = pg.locator("[data-f=hit][data-kind=hit]").first; r.hover(); r.locator("[data-f=hit-mark]").click(); pg.wait_for_timeout(500)
    saved = requests.get(f"{B}/api/plugin-data/jump/bookmarks").json().get("value") or []
    check("jump: 🔖 → 북마크 (jump 저장 칸)", [m["id"] for m in saved] == [far], saved)
    pg.keyboard.press("Escape"); pg.wait_for_timeout(300)
    run("jump"); pg.wait_for_selector("[data-kind=bm]")
    check("빈 칸으로 열면 북마크가 맨 위", "먼 목적지" in pg.inner_text("[data-kind=bm] [data-f=hit-text]"))
    check("북마크 줄에도 주소 복사(🔗)", pg.locator("[data-kind=bm] [data-f=hit-link]").count() == 1)
    pg.keyboard.press("1"); pg.wait_for_timeout(300)
    check("숫자는 번호로 고르지 않고 그대로 입력", pg.input_value(".dlg-ov:not(.out) .palette [data-f=search]") == "1" and pg.evaluate("location.hash.split('/')[0]") != f"#{far}", pg.evaluate("location.hash.split('/')[0]"))
    pg.keyboard.press("Backspace"); pg.wait_for_selector("[data-kind=bm]"); pg.keyboard.press("Enter"); pg.wait_for_timeout(800)
    check("Enter → 북마크한 항목 안으로", pg.evaluate("location.hash.split('/')[0]") == f"#{far}", pg.evaluate("location.hash.split('/')[0]"))
    run("find"); pg.wait_for_selector(".dlg-ov:not(.out) .palette [data-f=search]"); pg.wait_for_timeout(400)
    check("find에는 북마크가 없어요", pg.locator("[data-kind=bm], [data-f=hit-mark]").count() == 0)
    pg.keyboard.press("Escape"); pg.wait_for_timeout(200)
    # 제목에서도 # · @를 치면 태그 목록
    add(root, "회의 #회의록")
    pg.goto(f"{B}/#{d}"); pg.wait_for_selector("#title"); pg.wait_for_timeout(300)
    pg.click("#title"); pg.keyboard.press("End"); pg.keyboard.type(" #회"); pg.wait_for_selector(".tag-ac", timeout=5000)
    check("제목에서 # → 태그 목록", "#회의록" in pg.inner_text(".tag-ac"), pg.inner_text(".tag-ac"))
    pg.keyboard.press("Enter"); pg.wait_for_timeout(800)
    check("제목: Enter로 태그 넣기", node(d)["node"]["content"].rstrip().endswith("#회의록"), node(d)["node"]["content"])
    # review: 실행하면 전역 · 하위 · 현재 노드 중에서 골라요
    deck = add(None, "복습덱")
    for q in ("질문하나", "질문둘"):
        c = add(deck, q); f = add(c, ".fsrs"); add(f, "due: 2020-01-01 00:00:00"); add(c, q + "의 답")
    later = add(deck, "아직"); f2 = add(later, ".fsrs"); add(f2, "due: 2999-01-01 00:00:00")
    box = add(None, "상자"); outside = add(box, "바깥질문"); f3 = add(outside, ".fsrs"); add(f3, "due: 2020-01-01 00:00:00")
    def review_opts():
        run("review"); pg.wait_for_selector(".wfx-dialog .wfx-btn")
        return pg.eval_on_selector_all(".wfx-dialog .wfx-btn", "e => e.map(x => x.textContent)")
    pg.goto(f"{B}/#{deck}"); pg.wait_for_selector("#title"); pg.wait_for_timeout(300)
    pg.click("#title"); opts = review_opts()
    check("review: 하위 · 현재 노드 (밀린 개수, 전역 없음)", opts[:2] == ["밀린 카드 2개", "이 항목 · 복습덱"] and not any("전역" in o for o in opts), opts)
    check("줌인한 화면에선 기본(Enter)이 하위", "밀린 카드" in pg.inner_text(".wfx-dialog .wfx-btn.primary"))
    pg.locator(".wfx-dialog .wfx-btn", has_text="밀린 카드").click(); pg.wait_for_selector("[data-f=q]")
    check("하위: 그 아래 밀린 카드만 (2개 · 바깥 · 아직은 빼고)", pg.locator(".wfx-dialog h3:has-text('1 / 2')").count() == 1, pg.inner_text(".wfx-dialog h3"))
    pg.keyboard.press(" "); pg.wait_for_timeout(200)
    check("답을 보면 등급 안내", "떠올렸나요" in pg.inner_text("[data-f=guide]"))
    pg.keyboard.press("3"); pg.wait_for_selector(".wfx-dialog h3:has-text('2 / 2')")
    check("다음 카드로 이어서", pg.locator(".wfx-dialog h3:has-text('2 / 2')").count() == 1)
    check("하위는 화면을 그대로 (그 항목으로 안 옮겨요)", pg.evaluate("location.hash.split('/')[0]") == f"#{deck}", pg.evaluate("location.hash.split('/')[0]"))
    pg.keyboard.press("Escape"); pg.wait_for_timeout(800)
    check("그만두면 몇 개 했는지", "1개 복습했어요" in pg.inner_text("#toast"), pg.inner_text("#toast"))
    pg.goto(f"{B}/#{deck}"); pg.wait_for_selector("#tree .text"); pg.wait_for_timeout(300)
    pg.evaluate(f"document.querySelector('#tree .text[data-id=\"{later}\"]').focus()"); pg.wait_for_timeout(100)
    opts = review_opts()
    check("커서가 있는 항목 = 현재 노드 (기본)", "이 항목 · 아직" in opts and "이 항목" in pg.inner_text(".wfx-dialog .wfx-btn.primary"), opts)
    pg.keyboard.press("Enter"); pg.wait_for_selector("[data-f=q]")
    check("현재 노드: 그 항목 하나", pg.inner_text("[data-f=q]") == "아직", pg.inner_text("[data-f=q]"))
    pg.keyboard.press("Escape"); pg.wait_for_timeout(300)
    pg.goto(f"{B}/"); pg.wait_for_selector("#tree .text"); pg.wait_for_timeout(300)
    pg.evaluate("document.activeElement?.blur()"); run("review"); pg.wait_for_selector("[data-f=q]")
    check("홈: 묻지 않고 바로 전체 복습 (남은 한 장 + 다른 곳의 접힌 카드)", pg.locator(".wfx-dialog h3:has-text('1 / 2')").count() == 1, pg.inner_text(".wfx-dialog h3"))
    pg.keyboard.press("Escape"); pg.wait_for_timeout(400)
    pg.evaluate(f"document.querySelector('#tree .text[data-id=\"{box}\"]').focus()"); run("review"); pg.wait_for_selector("[data-f=q]")
    check("홈: 커서가 항목에 있어도 전체 복습", pg.locator(".wfx-dialog h3:has-text('1 / 2')").count() == 1, pg.inner_text(".wfx-dialog h3"))
    pg.keyboard.press("Escape"); pg.wait_for_timeout(300)
    pg.goto(f"{B}/#{deck}"); pg.wait_for_selector("#title"); pg.wait_for_timeout(300)
    pg.evaluate("document.activeElement?.blur()"); review_opts(); pg.locator(".wfx-dialog .wfx-btn", has_text="밀린 카드").click(); pg.wait_for_selector("[data-f=q]")
    pg.keyboard.press("g"); pg.wait_for_timeout(800)
    check("G = 그 항목으로 가기 (복습은 멈춤)", pg.locator("[data-f=q]").count() == 0 and pg.evaluate("document.activeElement?.textContent") in ("질문하나", "질문둘"), (pg.evaluate("location.hash.split('/')[0]"), pg.evaluate("document.activeElement?.textContent")))
    pg.goto(f"{B}/#{box}"); pg.wait_for_selector("#title"); pg.wait_for_timeout(300)
    pg.evaluate("document.activeElement?.blur()"); review_opts(); pg.locator(".wfx-dialog .wfx-btn", has_text="밀린 카드").click(); pg.wait_for_selector("[data-f=q]")
    check("하위: 접힌 곳의 카드까지", pg.inner_text("[data-f=q]") == "바깥질문", pg.inner_text("[data-f=q]"))
    pg.keyboard.press(" "); pg.keyboard.press("3"); pg.wait_for_timeout(1000)
    check("하위: 안 불러온 카드도 .fsrs 하나에 기록 (새로 안 붙임)", requests.get(f"{B}/api/search", params={"q": "^\\.fsrs$", "regex": "1", "scope": outside}).json()["results"].__len__() == 1)
    # 태그를 누르면: 태그로 켠 명령이 둘이면 명령 이름 메뉴 (예외 이름 없이)
    pg.goto(f"{B}/#{root}"); pg.wait_for_selector("#tree .text"); pg.wait_for_timeout(300)
    pg.keyboard.press("ControlOrMeta+/"); pg.wait_for_selector(".cmdl-dlg [data-f=search]"); toggle("jump", "태그"); pg.keyboard.press("Escape"); pg.keyboard.press("Escape"); pg.wait_for_timeout(300)
    pos = pg.evaluate("""() => { for (const el of document.querySelectorAll('#tree .text')) for (const t of el.childNodes) if (t.nodeType === 3 && t.nodeValue.includes('#회의록')) {
        const i = t.nodeValue.indexOf('#회의록'); const r = new Range(); r.setStart(t, i); r.setEnd(t, i + 4); const q = r.getBoundingClientRect(); return {x: q.left + q.width / 2, y: q.top + q.height / 2}; } return null; }""")
    pg.mouse.click(pos["x"], pos["y"]); pg.wait_for_selector(".tag-menu")
    names = pg.eval_on_selector_all(".tag-menu .fmt-btn", "e => e.map(x => x.textContent)")
    check("태그 메뉴: 명령 이름 그대로 (find · jump)", sorted(names) == ["find", "jump"], names)
    pg.locator(".tag-menu .fmt-btn", has_text="find").click(); pg.wait_for_selector(".dlg-ov:not(.out) .palette [data-f=search]")
    check("태그 메뉴 → 그 명령이 태그를 받아요", pg.input_value(".dlg-ov:not(.out) .palette [data-f=search]") == "#회의록")
    pg.keyboard.press("Escape"); pg.wait_for_timeout(200)
    check("페이지 오류 없음", not errors, errors)
    br.close()
print("\n" + ("모두 통과" if not fails else f"실패 {len(fails)}개: {fails}"))
sys.exit(1 if fails else 0)
