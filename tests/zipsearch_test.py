"""jump의 '파일 내용' — 압축(.zip) 안까지: 안의 파일 이름 · 글 파일 · 안에 든 Word · 엑셀 · PDF의 글. 고르면 압축 카드에서 그 파일로. 사용: python3 tests/zipsearch_test.py <앱 포트>"""
import io, json, os, sys, zipfile, requests
import _routes  # noqa: F401 — 예전 항목 주소 → /api/read · /api/apply (tests/_routes.py)
from playwright.sync_api import sync_playwright
from reportlab.pdfgen import canvas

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
docx = zipped({
    "[Content_Types].xml": f'<Types xmlns="{PKG}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
    "_rels/.rels": f'<Relationships xmlns="{PKG}/relationships"><Relationship Id="rId1" Type="{OFF}/officeDocument" Target="word/document.xml"/></Relationships>',
    "word/document.xml": f'<w:document xmlns:w="{W}"><w:body><w:p><w:r><w:t>회의록 첫 줄</w:t></w:r></w:p><w:p><w:r><w:t>안건은 귤 따기</w:t></w:r></w:p></w:body></w:document>',
})
SS = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
xlsx = zipped({
    "[Content_Types].xml": f'<Types xmlns="{PKG}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
    "_rels/.rels": f'<Relationships xmlns="{PKG}/relationships"><Relationship Id="rId1" Type="{OFF}/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    "xl/workbook.xml": f'<workbook xmlns="{SS}" xmlns:r="{OFF}"><sheets><sheet name="시트" sheetId="1" r:id="rId1"/></sheets></workbook>',
    "xl/_rels/workbook.xml.rels": f'<Relationships xmlns="{PKG}/relationships"><Relationship Id="rId1" Type="{OFF}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
    "xl/worksheets/sheet1.xml": f'<worksheet xmlns="{SS}"><sheetData><row r="2"><c r="C2" t="inlineStr"><is><t>귤 상자</t></is></c></row></sheetData></worksheet>',
})
pb = io.BytesIO(); c = canvas.Canvas(pb); c.drawString(72, 720, "first page"); c.showPage(); c.drawString(72, 720, "tangerine farm"); c.save()
TXT = "첫 줄\n" + "\n".join(f"채움 {i}" for i in range(80)) + "\n여기에 귤이 있어요\n끝"
HERE = os.path.dirname(os.path.abspath(__file__))
DATA = lambda n: open(os.path.join(HERE, "data", n), "rb").read()
bundle = zipped({
    "자료/메모.txt": TXT.encode("utf-8"),
    "자료/회의.docx": docx,
    "값/가격.xlsx": xlsx,
    "값/report.pdf": pb.getvalue(),
    "사진/귤나무.png": b"\x89PNG\r\n\x1a\nnot really",
    "__MACOSX/자료/._메모.txt": "junk 귤".encode(),
    "속/안.zip": zipped({"귤.txt": "안의 안"}),
    "문서/회의록.hwp": DATA("회의록.hwp"),
    "문서/회의록.hwpx": DATA("회의록.hwpx"),
    "문서/보고.pptx": DATA("보고.pptx"),
})
up = lambda name, data: requests.post(B + "/api/upload", files={"file": (name, data)}).json()
uz = up("묶음.zip", bundle)
root = requests.post(B + "/api/nodes", json={"parent_id": None, "position": 0, "content": "압축 찾기 시험"}).json()["id"]
top = requests.post(B + "/api/nodes", json={"parent_id": root, "content": "여기서 찾아요"}).json()["id"]
nz = requests.post(B + "/api/nodes", json={"parent_id": root, "content": uz["markdown"]}).json()["id"]
away = requests.post(B + "/api/nodes", json={"parent_id": None, "position": 1, "content": "딴 화면"}).json()["id"]
awayk = requests.post(B + "/api/nodes", json={"parent_id": away, "content": "딴 화면 글"}).json()["id"]
requests.put(B + "/api/plugin-data/core/cmd_keys", json={"value": {"map": {"Alt+Shift+J": "jump"}, "off": []}})

with sync_playwright() as p:
    EXE = os.environ.get("PW_CHROMIUM") or (x if os.path.exists(x := "/opt/pw-browsers/chromium") else None)
    br = p.chromium.launch(**({"executable_path": EXE} if EXE else {}))
    pg = br.new_page(viewport={"width": 1100, "height": 860})
    errors = []; pg.on("pageerror", lambda e: errors.append(str(e)));
    O = ".dlg-ov:not(.out) "
    info = lambda: pg.inner_text(O + "[data-f=info]")
    rows = lambda: [(pg.locator(O + "[data-kind=fh]").nth(i).locator("[data-f=hit-path]").inner_text(), pg.locator(O + "[data-kind=fh]").nth(i).locator("[data-f=hit-text]").inner_text()) for i in range(pg.locator(O + "[data-kind=fh]").count())]
    def jump(q):
        pg.goto(f"{B}/#{away}"); pg.wait_for_selector(f'#tree .text[data-id="{awayk}"]'); pg.wait_for_timeout(300)
        pg.click(f'#tree .text[data-id="{awayk}"]'); pg.keyboard.press("Alt+Shift+J"); pg.wait_for_selector(O + "[data-f=search]"); pg.wait_for_timeout(200)
        pg.keyboard.press("Tab"); pg.keyboard.press("Tab"); pg.keyboard.type(q)
        pg.wait_for_timeout(500)
        pg.wait_for_function(f"(() => {{ const t = document.querySelector('{O}[data-f=info]')?.textContent || ''; return t && !t.includes('읽음') && !t.includes('받는 중'); }})()", timeout=30000)
    jump("귤")
    rs = rows()
    pg.screenshot(path=SHOT + "/zip-search.png") if SHOT else None
    check("압축 안까지 찾아요: 글 파일 · Word · 엑셀 · 파일 이름 (__MACOSX는 빼요)", sorted(rs) == sorted([
        ("압축 · 묶음 › 값/가격.xlsx · 시트!C2", "귤 상자"),
        ("압축 · 묶음 › 사진/귤나무.png · 파일 이름", "사진/귤나무.png"),
        ("압축 · 묶음 › 자료/메모.txt", "여기에 귤이 있어요"),
        ("압축 · 묶음 › 자료/회의.docx", "안건은 귤 따기"),
    ]), rs)
    check("안의 압축은 이름만 (안의 안은 읽지 않아요)", not any("안의 안" in r[1] for r in rs), rs)
    check("결과 줄 수 · 파일 1개", info().startswith("4개 · 파일 1개"), info())
    check("강조", pg.locator(O + "[data-kind=fh] mark").count() >= 4)
    cached = requests.get(f"{B}/api/file-text/{uz['url'].split('/')[-1]}").json().get("pages") or []
    kinds = {json.loads(x)[0]: json.loads(x)[1] for x in cached}
    check("꺼낸 글을 압축 파일 이름으로 서버에 남겨요", kinds == {"자료/메모.txt": "text", "자료/회의.docx": "doc", "값/가격.xlsx": "sheet", "값/report.pdf": "pdf", "사진/귤나무.png": "name", "속/안.zip": "name", "문서/회의록.hwp": "hwp", "문서/회의록.hwpx": "hwp", "문서/보고.pptx": "pptx"}, kinds)
    # 글 파일 줄을 고르면: 그 압축이 든 항목 안 · 그 파일만 보이게 · 펼쳐 칠해요
    i = [r[0] for r in rs].index("압축 · 묶음 › 자료/메모.txt")
    for _ in range(i): pg.keyboard.press("ArrowDown")
    pg.keyboard.press("Enter")
    card = f".att-zip[data-url='{uz['url']}']"
    pg.wait_for_selector(f"{card} .zip-text mark.zip-hit", timeout=15000); pg.wait_for_timeout(300)
    st = pg.evaluate(f"""(() => {{ const c = document.querySelector("{card}"); return [location.hash, c.querySelector('.att-pdffindq').value, [...c.querySelectorAll('.zip-file')].map((r) => r.dataset.path), c.querySelector('.zip-file.hit')?.dataset.path, c.querySelector('mark.zip-hit').textContent]; }})()""")
    check("글 파일: 그 항목 안 · 그 파일만 · 펼쳐 '귤'을 칠해요", st == [f"#{nz}", "자료/메모.txt", ["자료/메모.txt"], "자료/메모.txt", "귤"], st)
    vis = pg.evaluate(f"""(() => {{ const p = document.querySelector("{card} .zip-text"), m = p.querySelector('mark').getBoundingClientRect(), r = p.getBoundingClientRect(); return p.scrollTop > 0 && m.top >= r.top && m.bottom <= r.bottom; }})()""")
    check("칠한 곳까지 내려가 보여요", vis)
    pg.locator(card).screenshot(path=SHOT + "/zip-search-open.png") if SHOT else None
    # 영어 PDF · Word: 고르면 그 파일 줄로
    jump("tangerine")
    rs = rows()
    check("압축 안 PDF: 쪽까지", rs == [("압축 · 묶음 › 값/report.pdf · 2쪽", "tangerine farm")], rs)
    pg.keyboard.press("Enter")
    pg.wait_for_function(f"document.querySelector(\"{card} .zip-file.hit\")?.dataset.path === '값/report.pdf'", timeout=15000)
    check("PDF: 압축 카드에서 그 파일 줄 하나만", pg.evaluate(f"[...document.querySelectorAll(\"{card} .zip-file\")].map((r) => r.dataset.path)") == ["값/report.pdf"])
    jump("사과")
    ws = {r[0] for r in rows()}
    check("압축 안 한글(.hwp · .hwpx) · 파워포인트: 쪽 · 슬라이드까지", {"압축 · 묶음 › 문서/회의록.hwp · 1쪽", "압축 · 묶음 › 문서/회의록.hwpx · 2쪽", "압축 · 묶음 › 문서/보고.pptx · 1번 슬라이드", "압축 · 묶음 › 문서/보고.pptx · 3번 슬라이드"} <= ws, ws)
    pg.keyboard.press("Escape")
    jump("자료/")
    check("경로로도 찾아요", sorted(r[0] for r in rows()) == ["압축 · 묶음 › 자료/메모.txt · 파일 이름", "압축 · 묶음 › 자료/회의.docx · 파일 이름"], rows())
    pg.keyboard.press("Escape")
    check("페이지 오류 없음", not errors, errors)
    br.close()

print("\n" + ("모두 통과" if not fails else f"실패 {len(fails)}개: {fails}"))
sys.exit(1 if fails else 0)
