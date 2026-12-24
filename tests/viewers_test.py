"""파일 보기들이 같이 쓰는 뼈대(viewcard · findbar · kit/drag …)로 하는 일: 펜으로 긋고 저장 · 영역 북마크 · 글 · 칸 고쳐 저장 · 찾기 · 팝업과 재생 막대 끌어 붙이기.
사용: 새 DB 서버를 띄운 뒤 python3 tests/viewers_test.py <앱 포트>"""
import io, os, re, struct, subprocess, sys, tempfile, wave, zipfile, zlib
import requests
import _routes  # noqa: F401 — 예전 항목 주소 → /api/read · /api/apply (tests/_routes.py)
from playwright.sync_api import sync_playwright
from reportlab.pdfgen import canvas

B = f"http://127.0.0.1:{sys.argv[1]}"
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
fails, errors = [], []
def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else f"  {info}"))
    if not ok: fails.append(name)

# ---- 시험 파일들 ----
def pdf():
    buf = io.BytesIO(); c = canvas.Canvas(buf)
    for k in (1, 2): c.setFont("Helvetica", 40); c.drawString(100, 700, f"Page {k}"); c.showPage()
    c.save(); return buf.getvalue()
def docx():
    W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'
    paras = "".join(f"<w:p><w:r><w:t>{t}</w:t></w:r></w:p>" for t in ("하나 사과", "둘 바나나", "셋 사과"))
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("[Content_Types].xml", '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>')
        z.writestr("_rels/.rels", '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>')
        z.writestr("word/document.xml", f'<?xml version="1.0"?><w:document {W}><w:body>{paras}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/></w:sectPr></w:body></w:document>')
    return buf.getvalue()
def xlsx():
    f = os.path.join(tempfile.mkdtemp(), "a.xlsx")
    subprocess.run(["node", "-e", """const X = require(process.argv[1]); (async () => { const wb = new X.Workbook();
      wb.addWorksheet('가').addRow(['사과', 1]); const b = wb.addWorksheet('나'); b.addRow(['배', 2]); b.addRow(['풋사과', 3]);
      require('fs').writeFileSync(process.argv[2], Buffer.from(await wb.xlsx.writeBuffer())); })();""", os.path.join(ROOT, "src/static/vendor/exceljs/exceljs.min.js"), f], check=True)
    return open(f, "rb").read()
def png(w, h):
    chunk = lambda t, d: struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xFFFFFFFF)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(b"".join(b"\0" + b"\xc8\xc8\xc8" * w for _ in range(h)))) + chunk(b"IEND", b"")
def wav():
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w: w.setnchannels(1); w.setsampwidth(1); w.setframerate(8000); w.writeframes(b"\x80" * 8000 * 20)
    return buf.getvalue()

def put(name, data):  # 항목 하나 + 그 아래 첨부 → (들어갈 항목, 첨부 항목, 주소)
    u = requests.post(B + "/api/upload", files={"file": (name, data)}).json()
    root = requests.post(B + "/api/nodes", json={"parent_id": None, "position": 0, "content": name}).json()["id"]
    return root, requests.post(B + "/api/nodes", json={"parent_id": root, "content": u["markdown"]}).json()["id"], u["url"]
def url_of(root):  # 그 항목 글에 적힌 첨부 주소
    return re.search(r"/files/[\w.]+", requests.get(f"{B}/api/view?parent={root}").json()["nodes"][0]["content"])[0]
data = lambda key: (requests.get(f"{B}/api/plugin-data/core/{key}").json() or {}).get("value") or {}

with sync_playwright() as p:
    br = p.chromium.launch(); pg = br.new_page(viewport={"width": 1200, "height": 900})
    pg.set_default_timeout(8000)
    pg.on("pageerror", lambda e: errors.append(str(e)))
    def until(fn, ms=8000):
        for _ in range(ms // 100):
            v = fn()
            if v: return v
            pg.wait_for_timeout(100)
        return fn()
    def open_(root, sel):
        pg.goto("about:blank"); pg.goto(f"{B}/#{root}"); pg.wait_for_selector(sel, timeout=15000); pg.wait_for_timeout(300)
    def drag(box, *pts, end=True):  # box 안의 비율 자리들을 따라 끌기
        at = [(box["x"] + box["width"] * x, box["y"] + box["height"] * y) for x, y in pts]
        pg.mouse.move(*at[0]); pg.mouse.down()
        for q in at[1:]: pg.mouse.move(*q, steps=5)
        if end: pg.mouse.up()
        pg.wait_for_timeout(200)
    def ok(): pg.locator(".dlg-ov:not(.out) .primary").click()  # 묻는 창의 만들기 · 넣기
    near = lambda a, b: a and all(abs(x - y) < 0.02 for x, y in zip(a, b))
    btn = lambda card, label: pg.locator(f'{card} .att-pdfhead button[aria-label^="{label}"]').first

    # ---- PDF ----
    root, _, url = put("쪽.pdf", pdf()); P1 = ".att-pdfpg[data-page='1']"
    open_(root, f"{P1} canvas")
    btn(".att-pdf", "북마크").click(); pg.locator(".att-pdf .att-markadd").click(); pg.wait_for_timeout(700)  # 북마크 칸이 열린 너비로 다시 맞춘 뒤
    b1 = pg.locator(P1).bounding_box(); drag(b1, (0.1, 0.05), (0.5, 0.15))
    pg.wait_for_selector(".dlg-ov:not(.out)"); pg.keyboard.type("첫 자리"); ok()
    m = (until(lambda: data("pdf_marks").get(url)) or [{}])[0]
    check("PDF: 영역 북마크 (이름 · 자리)", m.get("name") == "첫 자리" and m["page"] == 1 and near(m["r"], [0.1, 0.05, 0.4, 0.1]), m)
    pg.locator(".att-pdf .att-markadd").click(); drag(b1, (0.6, 0.1), (0.601, 0.1))
    check("PDF: 너무 작게 끌면 안 만들어요", "조금 더 크게" in pg.inner_text("#toast") and len(data("pdf_marks")[url]) == 1)
    pg.keyboard.press("Escape")
    btn(".att-pdf", "편집").click(); pg.wait_for_selector(".att-pdf.editing.full"); pg.wait_for_selector(f"{P1} canvas"); pg.wait_for_timeout(700)
    pg.locator('.att-pdf [data-tool="pen"]').click(); pg.locator(".att-pdf .att-swatch").nth(2).click(); pg.locator(".att-pdf .att-width").nth(2).click()
    b1 = pg.locator(P1).bounding_box()
    drag(b1, (0.2, 0.05), (0.4, 0.1), (0.6, 0.05)); drag(b1, (0.2, 0.15), (0.3, 0.17))
    ink = pg.locator(f"{P1} .att-pdfink path")
    check("PDF: 펜 두 획 · 고른 색 · 굵기", ink.count() == 2 and ink.first.get_attribute("stroke") == "rgb(31,97,230)" and float(ink.first.get_attribute("stroke-width")) > 3, [ink.count(), ink.first.get_attribute("stroke")])
    drag(b1, (0.2, 0.2), (0.4, 0.21), (0.5, 0.25), end=False); pg.wait_for_timeout(700)
    d = pg.locator(".att-pdfink.live path").get_attribute("d"); pg.mouse.up(); pg.wait_for_timeout(200)
    check("PDF: 긋다가 멈추면 곧은 선", d.count("L") == 1 and "Q" not in d, d)
    pg.locator('.att-pdf [data-tool="erase"]').click(); drag(b1, (0.24, 0.12), (0.25, 0.185))
    check("PDF: 지우개로 한 획", until(lambda: ink.count() == 2), ink.count())
    pg.locator('.att-pdf [data-tool="text"]').click(); pg.mouse.click(b1["x"] + b1["width"] * 0.3, b1["y"] + b1["height"] * 0.3)
    pg.wait_for_selector(".dlg-ov:not(.out) textarea"); pg.keyboard.type("글자"); ok()
    check("PDF: 누른 자리에 글자", until(lambda: pg.locator(f"{P1} .att-pdftext").count() == 1))
    pg.locator(".att-pdf .att-pdfacts .primary").click()
    new = until(lambda: url_of(root) != url and url_of(root))
    check("PDF: 저장 → 항목이 고친 파일로 · 북마크도 같이", new and data("pdf_marks").get(new, [{}])[0].get("name") == "첫 자리", new)

    # ---- 팝업 끌어 붙이기 ----
    pg.wait_for_selector(f"{P1} canvas"); btn(".att-pdf", "팝업").click(); pg.wait_for_selector(".vf-grip"); pg.wait_for_timeout(300)
    g = pg.locator(".vf-grip").bounding_box(); x, y = g["x"] + g["width"] / 2, g["y"] + g["height"] / 2
    pg.mouse.move(x, y); pg.mouse.down(); pg.mouse.move(60, 30, steps=8); pg.mouse.up(); pg.wait_for_timeout(300)
    check("팝업: 모서리 가까이 놓으면 붙고 기억해요", pg.evaluate("JSON.parse(localStorage.getItem('outliner.pop.pos.pdf')).a") in ("tl", "l", "t"), pg.evaluate("localStorage.getItem('outliner.pop.pos.pdf')"))

    # ---- Word ----
    root, _, url = put("글.docx", docx()); S = ".att-doc section.docx"
    open_(root, S)
    btn(".att-doc", "문서 안에서 찾기").click(); pg.keyboard.type("사과")
    n = lambda: pg.inner_text(".att-pdffindn")
    check("Word: 찾기 · 다음 · 정규식 · 틀린 정규식", until(lambda: n() == "1 / 2"), n())
    pg.keyboard.press("Enter"); check("Word: 다음 결과", n() == "2 / 2", n())
    pg.locator(".att-doc .att-pdfrx").click(); pg.fill(".att-doc .att-pdffindq", "^둘"); check("Word: 정규식", until(lambda: n() == "1 / 1"), n())
    pg.fill(".att-doc .att-pdffindq", "("); check("Word: 틀린 정규식", until(lambda: n() == "정규식 오류"), n())
    pg.locator(".att-doc .att-pdffindq").press("Escape"); check("Word: Esc로 찾기 닫기", pg.locator(".att-doc .att-pdffind").is_hidden())
    btn(".att-doc", "북마크").click(); pg.locator(".att-doc .att-markadd").click(); pg.wait_for_timeout(700)
    s1 = pg.locator(S).first.bounding_box(); drag(s1, (0.1, 0.05), (0.5, 0.15))
    ok()
    m = (until(lambda: data("doc_marks").get(url)) or [{}])[0]
    check("Word: 영역 북마크", near(m.get("r"), [0.1, 0.05, 0.4, 0.1]), m)
    btn(".att-doc", "북마크").click(); btn(".att-doc", "마크업").click(); pg.locator('.att-doc [data-tool="pen"]').click() if pg.locator('.att-doc [data-tool="pen"][aria-pressed="true"]').count() == 0 else None
    pg.wait_for_timeout(300); s1 = pg.locator(S).first.bounding_box(); drag(s1, (0.2, 0.2), (0.4, 0.22), (0.6, 0.2))
    check("Word: 펜 자국을 앱에 저장", until(lambda: len(data("doc_ink").get(url, [])) == 1), data("doc_ink"))
    pg.locator(".att-doc .att-pdfbar .primary").click(); pg.locator('.att-doc button[aria-label^="글자 고치기"], .att-doc button[aria-label^="편집"]').first.click()
    para = pg.locator(".att-doc article p", has_text="둘 바나나"); para.click(); pg.keyboard.press("End"); pg.keyboard.type("!!")
    pg.locator(".att-doc .att-docbar .primary").click()
    new = until(lambda: url_of(root) != url and url_of(root))
    xml = zipfile.ZipFile(io.BytesIO(requests.get(B + new).content)).read("word/document.xml").decode() if new else ""
    check("Word: 글자를 고쳐 저장 · 북마크와 자국도 고친 파일로", "둘 바나나!!" in xml and until(lambda: data("doc_marks").get(new) and data("doc_ink").get(new)), new)

    # ---- 엑셀 ----
    root, _, url = put("표.xlsx", xlsx()); open_(root, ".att-sheet table.xl")
    btn(".att-sheet", "표 안에서 찾기").click(); pg.keyboard.type("사과")
    check("엑셀: 모든 시트에서 찾기", until(lambda: n() == "1 / 2"), n())
    pg.keyboard.press("Enter"); pg.wait_for_timeout(200)
    check("엑셀: 다음 결과 → 그 시트로", n() == "2 / 2" and pg.inner_text(".xl-tab[aria-pressed=true]") == "나" and pg.inner_text("td.xl-hitcur") == "풋사과", n())
    pg.keyboard.press("Escape"); check("엑셀: 찾기를 닫으면 칠을 지워요", pg.locator("td.xl-hitcur, td.xl-hit").count() == 0)
    btn(".att-sheet", "북마크").click(); pg.locator(".att-sheet .att-markadd").click(); ok()
    m = (until(lambda: data("sheet_marks").get(url)) or [{}])[0]
    check("엑셀: 고른 칸 북마크", m.get("s") == "나" and m.get("c") == "A2" and m.get("name") == "나!A2", m)
    pg.locator('.att-sheet button[aria-label*="고치기"], .att-sheet button[aria-label^="편집"]').first.click(); pg.wait_for_selector(".att-sheet.editing")
    pg.locator('td[data-r="1"][data-c="2"]').click(); pg.keyboard.type("77"); pg.keyboard.press("Enter")
    pg.locator(".att-sheet .att-docbar .att-btn.primary").click()
    new = until(lambda: url_of(root) != url and url_of(root))
    xml = zipfile.ZipFile(io.BytesIO(requests.get(B + new).content)).read("xl/worksheets/sheet2.xml").decode() if new else ""
    check("엑셀: 칸을 고쳐 저장 · 북마크도 같이", "<v>77</v>" in xml and until(lambda: data("sheet_marks").get(new)), new)

    # ---- 이미지 ----
    root, _, url = put("그림.png", png(1000, 500)); open_(root, "#tree .att-img img"); pg.locator("#tree .att-img img").first.click()
    pg.wait_for_function("(() => { const i = document.querySelector('.imgview-img'); return i && i.complete && i.naturalWidth === 1000; })()"); pg.wait_for_timeout(300)
    btn(".imgview", "북마크").click(); pg.wait_for_timeout(300); pg.locator(".imgview .att-markadd").click()
    b1 = pg.locator(".imgview-img").bounding_box(); drag(b1, (0.2, 0.2), (0.6, 0.5))
    ok()
    m = (until(lambda: data("img_marks").get(url)) or [{}])[0]
    check("이미지: 영역 북마크", near(m.get("r"), [0.2, 0.2, 0.4, 0.3]), m)
    btn(".imgview", "마크업").click(); pg.wait_for_selector(".imgview.editing"); pg.wait_for_timeout(300)
    b1 = pg.locator(".imgview-img").bounding_box(); drag(b1, (0.2, 0.7), (0.4, 0.8), (0.6, 0.7))
    pg.locator('.imgview [data-tool="text"]').click()
    check("이미지: 글자 도구면 굵기 대신 크기", pg.locator(".imgview .att-width").first.get_attribute("aria-label") == "작게")
    check("이미지: 펜 한 획", pg.locator(".imgview-ink g.cur path").count() == 1)
    pg.locator(".imgview-bar .att-btn.primary").click()
    new = until(lambda: url_of(root) != url and url_of(root))
    check("이미지: 저장 → 새 그림 · 북마크 · 레이어", new and until(lambda: data("img_marks").get(new) and data("img_ink").get(new, {}).get("base") == url), new)

    # ---- 재생 막대 ----
    root, _, _ = put("소리.wav", wav()); open_(root, "#tree .node")
    pg.evaluate(f"import('/media.js').then((m) => m.playUnder(false))"); shown = until(lambda: pg.locator(".mplayer").count() and pg.locator(".mplayer").is_visible())
    if shown:
        pg.wait_for_timeout(600); b1 = pg.locator(".mplayer .mp-count").bounding_box(); pg.mouse.move(b1["x"] + b1["width"] / 2, b1["y"] + b1["height"] / 2); pg.mouse.down(); pg.mouse.move(80, 60, steps=8); pg.mouse.up(); pg.wait_for_timeout(500)
    check("재생 막대: 끌면 가까운 모서리에 붙고 기억해요", shown and pg.evaluate("[document.querySelector('.mplayer').dataset.corner, localStorage.getItem('outliner.mplayer.corner'), document.querySelector('.mplayer').classList.contains('dragging')]") == ["tl", "tl", False], [shown, pg.inner_text("#toast"), shown and pg.evaluate("document.querySelector('.mplayer').outerHTML.slice(0, 300)")])
    br.close()

check("화면 오류 없음", not errors, errors[:5])
print("\n" + ("모두 통과" if not fails else f"실패 {len(fails)}개: {fails}"))
sys.exit(1 if fails else 0)
