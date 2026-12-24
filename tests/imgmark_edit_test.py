"""북마크 영역 고치기 (이미지 · PDF · Word): 북마크 칸을 열면 상자를 끌어 옮기고 · 모서리 · 변을 끌어 크기를 바꿔요 (이미지 밖으로는 안 나가요) · 놓으면 저장.
사용: 새 DB 서버를 띄운 뒤 python3 tests/imgmark_edit_test.py <포트>"""
import struct, sys, zlib, requests
import _routes  # noqa: F401 — 예전 항목 주소 → /api/read · /api/apply (tests/_routes.py)
from playwright.sync_api import sync_playwright

B = f"http://127.0.0.1:{sys.argv[1] if len(sys.argv) > 1 else '5101'}"
fails, errors = [], []
def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else f"  {info}"))
    if not ok: fails.append(name)

def png(w, h):  # 회색 그림 하나 (PIL 없이)
    chunk = lambda t, d: struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xFFFFFFFF)
    raw = b"".join(b"\0" + b"\xc8\xc8\xc8" * w for _ in range(h))
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b"")

u = requests.post(B + "/api/upload", files={"file": ("판.png", png(1000, 500))}).json()
root = requests.post(B + "/api/nodes", json={"parent_id": None, "position": 0, "content": "영역 고치기"}).json()["id"]
requests.post(B + "/api/nodes", json={"parent_id": root, "content": u["markdown"]})
requests.put(B + "/api/plugin-data/core/img_marks", json={"value": {u["url"]: [{"id": "m1", "name": "가", "r": [0.2, 0.2, 0.2, 0.2]}]}})
mark = lambda: requests.get(B + "/api/plugin-data/core/img_marks").json()["value"][u["url"]][0]
close = lambda a, b: all(abs(x - y) < 0.012 for x, y in zip(a, b))

with sync_playwright() as p:
    br = p.chromium.launch(); pg = br.new_page(viewport={"width": 1200, "height": 900})
    pg.on("pageerror", lambda e: errors.append(str(e)))
    pg.goto(f"{B}/#{root}"); pg.wait_for_selector("#tree .att-img img")
    pg.locator("#tree .att-img img").first.click()
    pg.wait_for_function("(() => { const i = document.querySelector('.imgview-img'); return i && i.complete && i.naturalWidth === 1000; })()")
    box = pg.locator(".imgview-boxes .att-pdfmark")
    check("북마크 칸을 닫으면 상자는 안 보여요", not box.is_visible())
    pg.locator('.imgview button[aria-label^="북마크"]').first.click(); pg.wait_for_timeout(300)
    check("북마크 칸을 열면 상자 · 손잡이 8개", box.is_visible() and pg.locator(".att-markh").count() == 8)
    iw = pg.locator(".imgview-img").bounding_box()["width"]  # 그림이 화면에서 차지하는 너비 → 1 = iw 픽셀

    def drag(sel, dx, dy):
        b = pg.locator(sel).bounding_box(); x, y = b["x"] + b["width"] / 2, b["y"] + b["height"] / 2
        pg.mouse.move(x, y); pg.mouse.down(); pg.mouse.move(x + dx, y + dy, steps=6); pg.mouse.up(); pg.wait_for_timeout(500)

    def wait_r(want):
        for _ in range(20):
            r = mark()["r"]
            if close(r, want): return r
            pg.wait_for_timeout(150)
        return mark()["r"]

    drag(".imgview-boxes .att-pdfmark", iw * 0.1, iw * 0.05)  # 가로 0.1 · 세로 0.1(높이 500이라 두 배)
    r = wait_r([0.3, 0.3, 0.2, 0.2])
    check("상자를 끌면 옮겨져요 (크기 그대로)", close(r, [0.3, 0.3, 0.2, 0.2]), r)
    drag(".att-markh.se", iw * 0.1, iw * 0.05)
    r = wait_r([0.3, 0.3, 0.3, 0.3])
    check("오른쪽 아래 모서리: 크기만 커져요", close(r, [0.3, 0.3, 0.3, 0.3]), r)
    drag(".att-markh.w", -iw * 0.1, 0)
    r = wait_r([0.2, 0.3, 0.4, 0.3])
    check("왼쪽 변: 왼쪽으로만 넓어져요", close(r, [0.2, 0.3, 0.4, 0.3]), r)
    drag(".imgview-boxes .att-pdfmark", iw, iw)
    r = wait_r([0.6, 0.7, 0.4, 0.3])
    check("이미지 밖으로는 안 나가요", close(r, [0.6, 0.7, 0.4, 0.3]), r)
    check("이름 · id는 그대로", mark()["name"] == "가" and mark()["id"] == "m1")
    pg.reload(); pg.wait_for_selector("#tree .att-img img"); pg.locator("#tree .att-img img").first.click(); pg.wait_for_timeout(800)
    pg.locator('.imgview button[aria-label^="북마크"]').first.click(); pg.wait_for_timeout(300)
    b = box.bounding_box(); im = pg.locator(".imgview-img").bounding_box()
    check("새로고침해도 고친 자리에", abs((b["x"] - im["x"]) / im["width"] - 0.6) < 0.015, (b, im))
    # '영역 지정' 중에는 상자를 건드리지 않아요 (새 영역을 그 위에 그릴 수 있게)
    pg.locator(".imgview .att-markadd").click(); pg.wait_for_timeout(100)
    check("영역 지정 중에는 상자를 끌 수 없어요", box.evaluate("(e) => getComputedStyle(e).pointerEvents") == "none")

    # PDF · Word: 쪽 안의 영역 상자도 같은 방법으로 (빈 파일을 앱이 만들어 올려요)
    pg.goto(f"{B}/?x=1#{root}"); pg.wait_for_selector("#tree .att-img img", state="attached")
    pg.evaluate("async () => { const m = await import('/api.js'); window.A = m.apiFor('t'); }")
    made = pg.evaluate("""async () => {
      const pdf = await A.files.upload(new Blob([await A.files.notePdf({ pages: 1 })], { type: 'application/pdf' }), '노트.pdf');
      const doc = await A.files.upload(await A.files.blankDoc(), '문서.docx');
      return [pdf.url, pdf.markdown, doc.url, doc.markdown]; }""")
    pdfU, pdfMd, docU, docMd = made
    for kind, url in (("pdf", pdfU), ("doc", docU)):
        requests.put(f"{B}/api/plugin-data/core/{kind}_marks", json={"value": {url: [{"id": "p1", "name": "나", "page": 1, "r": [0.2, 0.2, 0.2, 0.2]}]}})
    requests.post(B + "/api/nodes", json={"parent_id": root, "content": pdfMd})
    requests.post(B + "/api/nodes", json={"parent_id": root, "content": docMd})
    for kind, url, card, page in (("pdf", pdfU, ".att-pdf:not(.imgview)", ".att-pdfpg"), ("doc", docU, ".att-doc", "section.docx")):
        pg.reload(); pg.wait_for_selector(f"#tree {card}", state="attached"); pg.locator(f"#tree {card}").first.scroll_into_view_if_needed()
        pg.wait_for_selector(f"#tree {card} {page}", timeout=30000); pg.wait_for_timeout(800)
        c = pg.locator(f"#tree {card}").first
        c.locator('button[aria-label^="북마크"]').first.click(); pg.wait_for_timeout(400)
        bx = c.locator(".att-pdfmark.editable").first
        check(f"{kind}: 북마크 칸을 열면 손잡이 8개", bx.is_visible() and bx.locator(".att-markh").count() == 8)
        bx.scroll_into_view_if_needed(); pg.wait_for_timeout(200)
        pw = c.locator(page).first.bounding_box()
        b = bx.bounding_box(); x, y = b["x"] + b["width"] / 2, b["y"] + b["height"] / 2
        pg.mouse.move(x, y); pg.mouse.down(); pg.mouse.move(x + pw["width"] * 0.1, y + pw["height"] * 0.1, steps=6); pg.mouse.up(); pg.wait_for_timeout(300)
        h = bx.locator(".att-markh.se").bounding_box(); x, y = h["x"] + h["width"] / 2, h["y"] + h["height"] / 2
        pg.mouse.move(x, y); pg.mouse.down(); pg.mouse.move(x + pw["width"] * 0.1, y + pw["height"] * 0.1, steps=6); pg.mouse.up(); pg.wait_for_timeout(600)
        m = requests.get(f"{B}/api/plugin-data/core/{kind}_marks").json()["value"][url][0]
        check(f"{kind}: 옮기고 크기 바꾼 영역 · 쪽 · 이름 그대로", close(m["r"], [0.3, 0.3, 0.3, 0.3]) and m["page"] == 1 and m["name"] == "나", m)
    br.close()

check("화면 오류 없음", not errors, errors[:3])
print("\n" + ("모두 통과" if not fails else f"실패 {len(fails)}개: {fails}"))
sys.exit(1 if fails else 0)
