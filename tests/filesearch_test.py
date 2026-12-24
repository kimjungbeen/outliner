"""jump의 범위: 파일 내용(PDF · Word · 엑셀의 글을 찾아 그 자리로) · 파일 북마크 · Tab으로 바꾸기. 사용: python3 tests/filesearch_test.py <앱 포트>"""
import io, json, os, shutil, subprocess, sys, tempfile, zipfile, requests
import _routes  # noqa: F401 — 예전 항목 주소 → /api/read · /api/apply (tests/_routes.py)
from playwright.sync_api import sync_playwright

B = f"http://127.0.0.1:{sys.argv[1]}"
fails = []
SHOT = os.environ.get("SHOT_DIR", "")
def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else f" {info}"))
    if not ok: fails.append(name)
def zipped(parts):
    b = io.BytesIO()
    with zipfile.ZipFile(b, "w") as z:
        for k, v in parts.items(): z.writestr(k, v)
    return b.getvalue()
PKG = "http://schemas.openxmlformats.org/package/2006"
OFF = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
paras = ["첫 문단 사과", "둘째 문단은 그냥 글", "셋째 문단 사과 하나 사과 둘", "넷째 문단 포도 사과"]
docx = zipped({
    "[Content_Types].xml": f'<Types xmlns="{PKG}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
    "_rels/.rels": f'<Relationships xmlns="{PKG}/relationships"><Relationship Id="rId1" Type="{OFF}/officeDocument" Target="word/document.xml"/></Relationships>',
    "word/document.xml": f'<w:document xmlns:w="{W}"><w:body>' + "".join(f"<w:p><w:r><w:t>{p}</w:t></w:r></w:p>" for p in paras) + "</w:body></w:document>",
})
SS = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
xlsx = zipped({
    "[Content_Types].xml": f'<Types xmlns="{PKG}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
    "_rels/.rels": f'<Relationships xmlns="{PKG}/relationships"><Relationship Id="rId1" Type="{OFF}/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    "xl/workbook.xml": f'<workbook xmlns="{SS}" xmlns:r="{OFF}"><sheets><sheet name="앞시트" sheetId="1" r:id="rId1"/><sheet name="뒤시트" sheetId="2" r:id="rId2"/></sheets></workbook>',
    "xl/_rels/workbook.xml.rels": f'<Relationships xmlns="{PKG}/relationships"><Relationship Id="rId1" Type="{OFF}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="{OFF}/worksheet" Target="worksheets/sheet2.xml"/></Relationships>',
    "xl/worksheets/sheet1.xml": f'<worksheet xmlns="{SS}"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>제목</t></is></c></row></sheetData></worksheet>',
    "xl/worksheets/sheet2.xml": f'<worksheet xmlns="{SS}"><sheetData><row r="3"><c r="B3" t="inlineStr"><is><t>사과 값</t></is></c><c r="C3"><v>1200</v></c></row></sheetData></worksheet>',
})
up = lambda name, data: requests.post(B + "/api/upload", files={"file": (name, data)}).json()
ud, ux = up("보고서.docx", docx), up("가격표.xlsx", xlsx)
root = requests.post(B + "/api/nodes", json={"parent_id": None, "position": 0, "content": "파일 찾기 시험"}).json()["id"]
top = requests.post(B + "/api/nodes", json={"parent_id": root, "content": "여기서 찾아요 사과나무"}).json()["id"]
nd = requests.post(B + "/api/nodes", json={"parent_id": root, "content": ud["markdown"]}).json()["id"]
nx = requests.post(B + "/api/nodes", json={"parent_id": root, "content": ux["markdown"]}).json()["id"]
# 자막이 든 영상 · 자막이 없는 영상 (ffmpeg로 만들어요 — 없으면 이 부분만 건너뛰어요)
def clip(srt):
    d = tempfile.mkdtemp(); out = os.path.join(d, "v.mp4")
    a = ["ffmpeg", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "color=c=black:s=64x64:d=12"]
    if srt:
        open(os.path.join(d, "s.srt"), "w", encoding="utf-8").write(srt)
        a += ["-i", os.path.join(d, "s.srt"), "-c:s", "mov_text"]
    subprocess.run(a + ["-c:v", "libx264", "-pix_fmt", "yuv420p", out], check=True)
    return open(out, "rb").read()
FF = shutil.which("ffmpeg")
if FF:
    uv = up("강의.mp4", clip("1\n00:00:01,000 --> 00:00:02,000\n첫 인사\n\n2\n00:00:07,500 --> 00:00:09,000\n오늘은 포도밭 이야기\n"))
    un = up("무자막.mp4", clip(""))
    requests.post(B + "/api/nodes", json={"parent_id": root, "content": uv["markdown"]})
    requests.post(B + "/api/nodes", json={"parent_id": root, "content": un["markdown"]})
away = requests.post(B + "/api/nodes", json={"parent_id": None, "position": 1, "content": "딴 화면"}).json()["id"]
awayk = requests.post(B + "/api/nodes", json={"parent_id": away, "content": "딴 화면 글"}).json()["id"]
requests.put(B + "/api/plugin-data/core/cmd_keys", json={"value": {"map": {"Alt+Shift+J": "jump"}, "off": []}})

with sync_playwright() as p:
    br = p.chromium.launch(args=["--autoplay-policy=no-user-gesture-required"])
    pg = br.new_page(viewport={"width": 1100, "height": 860})
    errors = []; pg.on("pageerror", lambda e: errors.append(str(e)))
    O = ".dlg-ov:not(.out) "
    def jump():
        pg.click(f'#tree .text[data-id="{top}"]'); pg.keyboard.press("Alt+Shift+J"); pg.wait_for_selector(O + "[data-f=search]"); pg.wait_for_timeout(200)
    on = lambda: pg.locator(O + "[data-f=scope] button.on").inner_text()
    info = lambda: pg.inner_text(O + "[data-f=info]")
    pg.goto(f"{B}/#{root}"); pg.wait_for_selector(f'#tree .text[data-id="{top}"]'); pg.wait_for_timeout(400)
    for i in range(8):  # 창을 열자마자 쳐도 첫 글자가 사라지지 않아요
        pg.click(f'#tree .text[data-id="{top}"]'); pg.keyboard.press("Alt+Shift+J"); pg.wait_for_selector(O + "[data-f=search]"); pg.keyboard.type("가나다")
        v = pg.input_value(O + "[data-f=search]"); pg.keyboard.press("Escape"); pg.wait_for_timeout(250)
        if v != "가나다": break
    check("창을 열자마자 쳐도 글자가 그대로", v == "가나다", v)
    check("두 명령은 없어졌어요", pg.evaluate("import('/commands.js').then((P) => !P.paletteCommands.has('pdfsearch') && !P.paletteCommands.has('bookmarks'))"))
    jump()
    check("범위 단추: 항목이 기본", on() == "항목", on())
    pg.keyboard.type("사과"); pg.wait_for_selector(O + "[data-kind=hit]")
    check("항목 범위: 항목만", pg.locator(O + "[data-kind=fh]").count() == 0 and "사과나무" in pg.inner_text(O + "[data-kind=hit]"))
    pg.keyboard.press("Tab"); pg.wait_for_timeout(200)
    check("Tab → 파일 북마크 · 글자는 그대로", on() == "파일 북마크" and pg.input_value(O + "[data-f=search]") == "사과", on())
    check("파일 북마크에는 정규식 단추가 없어요", pg.locator(O + "[data-f=regex]").count() == 0)
    pg.keyboard.press("Tab"); pg.wait_for_selector(O + "[data-kind=fh]")
    check("Tab → 파일 내용", on() == "파일 내용", on())
    pg.wait_for_function(f"document.querySelector('{O}[data-f=info]').textContent.startsWith('5개 · 파일 2개')", timeout=15000)
    rows = lambda: [(pg.locator(O + "[data-kind=fh]").nth(i).locator("[data-f=hit-path]").inner_text(), pg.locator(O + "[data-kind=fh]").nth(i).locator("[data-f=hit-text]").inner_text()) for i in range(pg.locator(O + "[data-kind=fh]").count())]
    rs = rows()
    check("표: 시트 · 칸 / 문서: 찾은 문단 · 곳 수", rs[0] == ("표 · 가격표 · 뒤시트!B3", "사과 값") and rs[1] == ("문서 · 보고서", "첫 문단 사과") and rs[2][0] == "문서 · 보고서 · 2곳" and len(rs) == 4, rs)
    check("찾은 글 강조", pg.locator(O + "[data-kind=fh]").nth(2).locator("mark").count() == 2)
    pg.keyboard.press("Shift+Tab"); pg.wait_for_timeout(150); pg.keyboard.press("Tab"); pg.wait_for_selector(O + "[data-kind=fh]")
    check("⇧Tab으로 되돌렸다 와도 결과가 그대로", len(rows()) == 4 and on() == "파일 내용", rows())
    # 문서: 넷째 줄(문단) → 찾기 칠하고 4번째 결과로
    pg.keyboard.press("ArrowDown"); pg.keyboard.press("ArrowDown"); pg.keyboard.press("ArrowDown"); pg.keyboard.press("Enter")
    card = pg.locator(f".att-doc[data-url='{ud['url']}']")
    pg.wait_for_function(f"(() => {{ const c = document.querySelector(\".att-doc[data-url='{ud['url']}']\"); return c && /^4 \\/ 4$/.test(c.querySelector('.att-pdffindn, [class*=findn]')?.textContent || ''); }})()", timeout=15000)
    check("문서: 고르면 찾기 칸에 검색어 · 그 결과로", "사과" == card.locator("input[type=search], .att-pdffindq").first.input_value(), card.locator("input").first.input_value())
    cached = requests.get(f"{B}/api/file-text/{ud['url'].split('/')[-1]}").json().get("pages")
    check("문서: 꺼낸 글을 서버에 남겨요", cached == paras, cached)
    cached = requests.get(f"{B}/api/file-text/{ux['url'].split('/')[-1]}").json().get("pages") or []
    check("표: 꺼낸 글을 서버에 남겨요", any(json.loads(c) == ["뒤시트", "B3", "사과 값"] for c in cached), cached)
    pg.keyboard.press("Escape"); pg.wait_for_timeout(200)
    # 표: 다른 화면에서 고르면 그 항목 안 · 그 시트 · 그 칸
    pg.goto(f"{B}/#{away}"); pg.wait_for_selector(f'#tree .text[data-id="{awayk}"]'); pg.wait_for_timeout(400)
    pg.click(f'#tree .text[data-id="{awayk}"]'); pg.keyboard.press("Alt+Shift+J"); pg.wait_for_selector(O + "[data-f=search]"); pg.wait_for_timeout(200)
    pg.keyboard.press("Tab"); pg.keyboard.press("Tab"); pg.keyboard.type("사과 값"); pg.wait_for_selector(O + "[data-kind=fh]"); pg.wait_for_timeout(300)
    check("띄어쓰기도 찾아요", pg.locator(O + "[data-kind=fh]").count() == 1, info())
    pg.keyboard.press("Enter")
    pg.wait_for_selector(f".att-sheet[data-url='{ux['url']}'] td[data-r='3'][data-c='2']", timeout=15000); pg.wait_for_timeout(400)
    sel = pg.evaluate(f"(() => {{ const c = document.querySelector(\".att-sheet[data-url='{ux['url']}']\"), t = c.querySelector(\"td[data-r='3'][data-c='2']\"); return [location.hash, t.textContent, t.className]; }})()")
    check("표: 그 항목 안 · 뒤시트 · B3이 골라져요", sel[0] == f"#{nx}" and sel[1] == "사과 값" and "xl-cur" in sel[2], sel)
    # 정규식 · 잘못된 정규식 · 찾기(find)에는 범위가 없어요
    pg.keyboard.press("Escape"); jumpFrom = f'#tree .text[data-id="{awayk}"]'
    pg.goto(f"{B}/#{away}"); pg.wait_for_selector(jumpFrom); pg.wait_for_timeout(300)
    pg.click(jumpFrom); pg.keyboard.press("Alt+Shift+J"); pg.wait_for_selector(O + "[data-f=search]"); pg.wait_for_timeout(200)
    pg.locator(O + "[data-f=scope] button", has_text="파일 내용").click(); pg.wait_for_timeout(200)
    check("범위 단추를 눌러도 입력 칸 커서는 그대로", pg.evaluate("document.activeElement?.dataset?.f") == "search" or pg.evaluate("document.activeElement?.tagName") == "INPUT")
    pg.screenshot(path=SHOT + "/jump-files.png") if SHOT else None
    pg.keyboard.type("포도|제목"); pg.locator(O + "[data-f=regex]").click(); pg.wait_for_selector(O + "[data-kind=fh]")
    pg.wait_for_function(f"document.querySelector('{O}[data-f=info]').textContent.startsWith('{3 if FF else 2}개')", timeout=8000)
    check("정규식", pg.locator(O + "[data-kind=fh]").count() == (3 if FF else 2), info())
    pg.fill(O + "[data-f=search]", "("); pg.wait_for_function(f"document.querySelector('{O}[data-f=info]').textContent.startsWith('정규식 오류')", timeout=5000)
    check("잘못된 정규식은 안내", pg.locator(O + "[data-kind=fh]").count() == 0)
    pg.keyboard.press("Escape"); pg.wait_for_timeout(300)
    if FF:
        pg.goto(f"{B}/#{away}"); pg.wait_for_selector(jumpFrom); pg.wait_for_timeout(300)
        pg.click(jumpFrom); pg.keyboard.press("Alt+Shift+J"); pg.wait_for_selector(O + "[data-f=search]"); pg.wait_for_timeout(200)
        pg.keyboard.press("Tab"); pg.keyboard.press("Tab"); pg.keyboard.type("포도밭"); pg.wait_for_selector(O + "[data-kind=fh]", timeout=15000)
        pg.wait_for_function(f"!document.querySelector('{O}[data-f=info]').textContent.includes('읽음')", timeout=15000)
        try: pg.wait_for_function(f"document.querySelectorAll('{O}[data-kind=fh]').length === 1", timeout=15000)  # 치는 중간('포도')의 결과가 바뀔 때까지
        except Exception: pass
        r = pg.locator(O + "[data-kind=fh]")
        check("자막: 영상 · 이름 · 시간 / 그 줄", r.count() == 1 and r.locator("[data-f=hit-path]").inner_text() == "영상 · 강의 · 0:07" and r.locator("[data-f=hit-text]").inner_text() == "오늘은 포도밭 이야기", r.all_inner_texts())
        check("자막: 꺼낸 줄을 서버에 남겨요", len(requests.get(f"{B}/api/file-text/{uv['url'].split('/')[-1]}").json().get("pages") or []) == 2)
        check("자막 없는 영상은 빈 목록으로 기억해요 (다시 읽지 않게)", requests.get(f"{B}/api/file-text/{un['url'].split('/')[-1]}").json().get("pages") == [])
        pg.keyboard.press("Enter")
        pg.wait_for_function("(() => { const v = [...document.querySelectorAll('video')].find((x) => x.currentTime > 7); return !!v; })()", timeout=15000)
        check("자막: 고르면 그 시간부터 재생 (화면은 그대로)", pg.evaluate("location.hash.split('/')[0]") == f"#{away}", pg.evaluate("location.hash.split('/')[0]"))
        pg.evaluate("document.querySelectorAll('video').forEach((v) => v.pause())")
    pg.keyboard.press("ControlOrMeta+/"); pg.wait_for_selector(".cmdl-dlg [data-f=search]"); pg.keyboard.type("find"); pg.wait_for_timeout(200); pg.keyboard.press("Enter"); pg.wait_for_selector(O + "[data-f=search]")
    check("find에는 범위 단추가 없어요", pg.locator(O + "[data-f=scope]").count() == 0)
    pg.keyboard.press("Escape")
    check("페이지 오류 없음", not errors, errors)
    br.close()

print("\n" + ("모두 통과" if not fails else f"실패 {len(fails)}개: {fails}"))
sys.exit(1 if fails else 0)
