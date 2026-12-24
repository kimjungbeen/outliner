"""아이폰 HEIC · HEIF 사진 보기: 올리기(이미지로) · 항목 안 그림 · 이미지 보기 · 마크업 저장(JPEG) · 인쇄 틀 · AI용 JPEG 바꾸기. 사용: python3 tests/heic_test.py <앱 포트>
크로미움은 HEIC를 바로 못 열어서 바꾸는 길(heic.js · heicworker.js · vendor/libheif)을 지나요
시험 파일(tests/data/사진.heic): 1200 × 900, 흰 바탕에 세로 띠, 가운데 주황 동그라미"""
import os, sys, requests
import _routes  # noqa: F401 — 예전 항목 주소 → /api/read · /api/apply (tests/_routes.py)
from playwright.sync_api import sync_playwright

B = f"http://127.0.0.1:{sys.argv[1]}"
HERE = os.path.dirname(os.path.abspath(__file__))
SHOT = os.environ.get("SHOT_DIR", "")
fails = []
def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else f" {info}"))
    if not ok: fails.append(name)

raw = open(os.path.join(HERE, "data", "사진.heic"), "rb").read()
u = requests.post(B + "/api/upload", files={"file": ("사진.heic", raw)}).json()
check("올리기: .heic를 이미지로 받아요", u.get("url", "").endswith(".heic") and u.get("markdown", "").startswith("!["), u)
uf = requests.post(B + "/api/upload", files={"file": ("사진.HEIF", raw)}).json()
check("올리기: .HEIF도 (대문자)", uf.get("url", "").endswith(".heif"), uf)
r = requests.get(B + u["url"])
check("파일은 원본 그대로 · image/heic", r.content == raw and r.headers.get("Content-Type", "").startswith("image/heic"), r.headers.get("Content-Type"))
w = requests.get(B + "/vendor/libheif/libheif.wasm", stream=True)
check("푸는 도구는 application/wasm", w.headers.get("Content-Type", "").startswith("application/wasm"), w.headers.get("Content-Type"))
root = requests.post(B + "/api/nodes", json={"parent_id": None, "position": 0, "content": "HEIC 시험"}).json()["id"]
top = requests.post(B + "/api/nodes", json={"parent_id": root, "content": "여기"}).json()["id"]
nid = requests.post(B + "/api/nodes", json={"parent_id": root, "content": u["markdown"]}).json()["id"]
content = lambda: next(n["content"] for n in requests.post(B + "/api/read", json={"what": "children", "parent": root, "limit": 9}).json()["nodes"] if n["id"] == nid)

# 가운데(동그라미) · 왼쪽 위(띠) 색 — 그림 요소를 캔버스에 그려 읽어요
PIX = """(im) => { const c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight; const g = c.getContext('2d'); g.drawImage(im, 0, 0);
  return [im.naturalWidth, im.naturalHeight, [...g.getImageData(600, 450, 1, 1).data.slice(0, 3)], [...g.getImageData(10, 10, 1, 1).data.slice(0, 3)]]; }"""
orange = lambda p: p[0] > 220 and 50 < p[1] < 120 and p[2] < 40

with sync_playwright() as p:
    br = p.chromium.launch(executable_path="/opt/pw-browsers/chromium") if os.path.exists("/opt/pw-browsers/chromium") else p.chromium.launch()
    pg = br.new_page(viewport={"width": 1100, "height": 900})
    errors = []; pg.on("pageerror", lambda e: errors.append(str(e)))
    pg.goto(f"{B}/#{root}"); pg.wait_for_selector(f'#tree .text[data-id="{top}"]')
    sel = f'#tree .node[data-nid="{nid}"] .att-img img'
    pg.wait_for_function(f"document.querySelector('{sel}')?.src.startsWith('blob:') && document.querySelector('{sel}').complete", timeout=30000)
    im = pg.locator(sel)
    check("항목 안: 바꾼 그림으로 (blob: 주소)", im.evaluate("(i) => i.src").startswith("blob:"))
    w_, h_, mid, corner = im.evaluate(PIX)
    check("항목 안: 크기 1200 × 900 · 가운데 주황", (w_, h_) == (1200, 900) and orange(mid), (w_, h_, mid, corner))
    check("항목 안: 기다림 표시를 지워요", "heic-wait" not in (im.get_attribute("class") or ""))
    check("글은 그대로 (원래 .heic 주소)", u["url"] in content())
    if SHOT: pg.locator(f'#tree .node[data-nid="{nid}"]').screenshot(path=os.path.join(SHOT, "heic-card.png"))

    # 이미지 보기: 같은 그림 (확대 · 북마크 · 마크업이 그대로)
    im.click()
    pg.wait_for_function("(() => { const i = document.querySelector('.imgview-img'); return i && i.complete && i.naturalWidth === 1200; })()", timeout=15000)
    check("이미지 보기: 1200 × 900", pg.locator(".imgview-img").evaluate("(i) => [i.naturalWidth, i.naturalHeight]") == [1200, 900])
    if SHOT: pg.screenshot(path=os.path.join(SHOT, "heic-view.png"))

    # 마크업 저장 → JPEG로
    pg.locator('.imgview button[aria-label^="마크업"]').click(); pg.wait_for_timeout(200)
    box = pg.locator(".imgview-stage").bounding_box()
    x0, y0 = box["x"] + box["width"] * .3, box["y"] + box["height"] * .3
    pg.mouse.move(x0, y0); pg.mouse.down(); pg.mouse.move(x0 + 120, y0 + 60, steps=8); pg.mouse.up(); pg.wait_for_timeout(150)
    pg.locator('.imgview-bar button[aria-label="저장"]').click()
    pg.wait_for_function(f"!document.querySelector('.imgview-img').getAttribute('src').startsWith('blob:') && document.querySelector('.imgview-img').complete", timeout=15000)
    c = content()
    check("마크업 저장: 새 첨부는 JPEG", ".jpg)" in c and u["url"] not in c, c)
    check("마크업 저장: 크기 그대로", pg.locator(".imgview-img").evaluate("(i) => [i.naturalWidth, i.naturalHeight]") == [1200, 900])
    # 다시 마크업을 켜면 HEIC 원본 위에 그린 것이 되살아나요
    pg.locator('.imgview button[aria-label^="마크업"]').click()
    pg.wait_for_function("document.querySelector('.imgview-img').getAttribute('src').startsWith('blob:') || document.querySelector('.imgview-img').getAttribute('src').endsWith('.heic')", timeout=15000)
    pg.wait_for_function("document.querySelector('.imgview-img').src.startsWith('blob:') && document.querySelector('.imgview-img').complete", timeout=15000)
    check("다시 마크업: HEIC 원본 위에 그린 것 하나", pg.locator(".imgview-ink path").count() >= 1, pg.locator(".imgview-ink path").count())
    pg.locator('.imgview-bar button[aria-label="취소"]').click(); pg.keyboard.press("Escape"); pg.wait_for_timeout(200)

    # 인쇄 · PDF 미리 보기 틀: 다 불러온 뒤에 쓰는 문서라 먼저 바꿔 둬요
    got = pg.evaluate(f"""async () => {{
      const {{ heicImages }} = await import('/heic.js');
      const fr = document.createElement('iframe'); document.body.append(fr);
      const d = fr.contentDocument; d.open(); d.write('<img src="{u["url"]}">'); d.close();
      await heicImages(d); const i = d.images[0]; await (i.complete ? 0 : new Promise((r) => {{ i.onload = i.onerror = r; }}));
      const out = [i.src.startsWith('blob:'), i.naturalWidth]; fr.remove(); return out; }}""")
    check("인쇄 틀: 바꾼 그림으로", got == [True, 1200], got)

    # AI에게 보낼 때 (api.files.heicToJpeg): 파일(Blob) → JPEG
    got = pg.evaluate(f"""async () => {{
      const {{ heicToJpeg }} = await import('/heic.js');
      const b = await heicToJpeg(await (await fetch('{u["url"]}')).blob());
      const bm = await createImageBitmap(b); return [b.type, bm.width, bm.height]; }}""")
    check("AI용: Blob → image/jpeg 1200 × 900", got == ["image/jpeg", 1200, 900], got)
    got = pg.evaluate("""async () => { const { heicToJpeg } = await import('/heic.js');
      try { await heicToJpeg(new Blob(['not a heic'])); return 'ok?'; } catch (e) { return e.message; } }""")
    check("HEIC가 아니면 알아들을 수 있는 오류", isinstance(got, str) and got.startswith("HEIC 사진을 열지 못했어요"), got)

    check("페이지 오류 없음", not errors, errors)
    br.close()

print(f"\n{'실패 ' + str(len(fails)) + '개: ' + ', '.join(fails) if fails else '모두 통과'}")
sys.exit(1 if fails else 0)
