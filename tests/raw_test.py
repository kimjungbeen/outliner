"""카메라 RAW 사진: 다른 사진과 같은 이미지 카드 · 이미지 보기 (kind image, LibRaw로 풀어 JPEG로 갈아 끼우기 · 방향) ·
이미지 보기의 '보정' 단추 → 보정 화면(노출 · 색온도 · 스포이트 · 자동 · 보정 전 · 되돌리기) · 저장 · 다시 열기 · 돌리기 · 자르기(1:1) ·
닫으면 화면의 사진이 보정대로 · JPEG 내보내기 · AI용 JPEG · 못 푸는 파일은 안의 JPEG로. 사용: python3 tests/raw_test.py <앱 포트>
시험 파일(tests/data/사진.dng): 600 × 400 DNG(RGGB 16비트, 방향 6 = 세로로 돌려 보기) — 위쪽 회색 계단 6칸(파랗게 찍힘 → 촬영 시 화이트밸런스로 회색),
아래 하늘색, 가운데 주황 동그라미. 세로로 돌리면 400 × 600, 회색 계단은 오른쪽 세로 띠"""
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

raw = open(os.path.join(HERE, "data", "사진.dng"), "rb").read()
u = requests.post(B + "/api/upload", files={"file": ("사진.dng", raw)}).json()
check("올리기: .dng를 이미지로 (![사진])", u.get("kind") == "image" and u.get("markdown", "").startswith("![사진]"), u)
u2 = requests.post(B + "/api/upload", files={"file": ("IMG_0001.CR3", b"x" * 100)}).json()
check("올리기: .CR3도 (대문자)", u2.get("kind") == "image" and u2.get("url", "").endswith(".cr3"), u2)
w = requests.get(B + "/vendor/libraw/libraw.wasm", stream=True)
check("푸는 도구는 application/wasm", w.headers.get("Content-Type", "").startswith("application/wasm"), w.headers.get("Content-Type"))
def jpeg_size(b):
    """JPEG 머리(SOF)에서 너비 · 높이"""
    i = 2
    while i < len(b):
        mk, ln = b[i + 1], int.from_bytes(b[i + 2:i + 4], "big")
        if mk in (0xC0, 0xC1, 0xC2): return int.from_bytes(b[i + 7:i + 9], "big"), int.from_bytes(b[i + 5:i + 7], "big")
        i += 2 + ln
    return None

root = requests.post(B + "/api/nodes", json={"parent_id": None, "position": 0, "content": "RAW 시험"}).json()["id"]
top = requests.post(B + "/api/nodes", json={"parent_id": root, "content": "여기"}).json()["id"]
nid = requests.post(B + "/api/nodes", json={"parent_id": root, "content": u["markdown"]}).json()["id"]
requests.put(B + "/api/plugin-data/core/raw_edit", json={"value": {}})  # 같은 서버로 다시 돌려도 처음부터
u3 = None  # 못 푸는 RAW (아래에서 브라우저로 만들어 올려요)
edits = lambda: (requests.get(B + "/api/plugin-data/core/raw_edit").json().get("value") or {}).get(u["url"])

IMG = f'#tree .node[data-nid="{nid}"] .att-img img'
C = '.raw-ed'
NAT = "(i) => [i.naturalWidth, i.naturalHeight, i.src.startsWith('blob:')]"
# 캔버스의 (가로 비율, 세로 비율) 자리 색
PIX = """([c, fx, fy]) => { const g = c.getContext('2d'); return [...g.getImageData(Math.floor(c.width * fx), Math.floor(c.height * fy), 1, 1).data.slice(0, 3)]; }"""
gray = lambda p, tol=10: max(p) - min(p) <= tol
lum = lambda p: sum(p) / 3

with sync_playwright() as p:
    br = p.chromium.launch(executable_path="/opt/pw-browsers/chromium") if os.path.exists("/opt/pw-browsers/chromium") else p.chromium.launch()
    pg = br.new_page(viewport={"width": 1200, "height": 900}, accept_downloads=True)
    errors = []; pg.on("pageerror", lambda e: errors.append(str(e)))
    pg.goto(f"{B}/#{root}"); pg.wait_for_selector(f'#tree .text[data-id="{top}"]')
    # 항목 안: 보통 사진처럼 (보정 전이라 원래 모양 · 세로)
    pg.wait_for_function(f"(() => {{ const i = document.querySelector('{IMG}'); return i && i.src.startsWith('blob:') && i.complete && i.naturalWidth > 0; }})()", timeout=30000)
    w0, h0, _ = pg.locator(IMG).evaluate(NAT)
    check("항목 안: 이미지 카드 · 바꾼 그림 · 방향 6이라 세로 (2:3)", w0 > 0 and abs(h0 / w0 - 1.5) < 0.02, (w0, h0))
    check("RAW만의 카드는 없어요", pg.locator(".att-raw").count() == 0)
    if SHOT: pg.locator(f'#tree .node[data-nid="{nid}"]').screenshot(path=os.path.join(SHOT, "raw-card.png"))
    # 이미지 보기 → 보정 단추
    pg.locator(IMG).click()
    pg.wait_for_function("(() => { const i = document.querySelector('.imgview-img'); return i && i.complete && i.naturalWidth > 0 && Math.abs(i.naturalHeight / i.naturalWidth - 1.5) < 0.02; })()", timeout=15000)
    rawB = pg.locator('.imgview button[aria-label^="보정 (RAW"]')
    check("이미지 보기: RAW면 보정 단추", rawB.is_visible())
    def open_editor():
        pg.locator('.imgview button[aria-label^="보정 (RAW"]').click()
        pg.wait_for_selector(C + " .raw-canvas", timeout=30000); pg.wait_for_timeout(300)
    open_editor()
    card = pg.locator(C)
    cv = pg.locator(C + " .raw-canvas")
    px = lambda fx, fy: pg.evaluate("(a) => (" + PIX + ")([document.querySelector(a[0]), a[1], a[2]])", [C + " .raw-canvas", fx, fy])
    size = lambda: cv.evaluate("(c) => [c.width, c.height]")
    cw, ch = size()
    check("카드: 방향 6이라 세로로 (높이 > 너비)", ch > cw * 1.4, (cw, ch))
    g0 = px(0.86, 0.58)  # 회색 계단(0.5)
    check("촬영 시 화이트밸런스: 회색 계단이 회색", gray(g0), g0)
    sky = px(0.1, 0.1)
    check("하늘은 파랑이 가장 셈", sky[2] > sky[1] > sky[0], sky)
    org = px(0.375, 0.5)
    check("가운데 주황 동그라미", org[0] > 200 and org[0] > org[1] > org[2], org)
    check("보정 화면: 자르기 단추는 그림이 나온 뒤 켜져요", not card.locator('button[aria-label^="자르기 ·"]').is_disabled())

    # 보정 패널 (늘 보여요)
    check("패널: 촬영 정보", "Outliner Test DNG" in card.locator(".raw-info").inner_text(), card.locator(".raw-info").inner_text())
    hist = card.locator(".raw-hist").evaluate("(c) => { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] + d[i+1] + d[i+2] > 0) n++; return n; }")
    check("패널: 히스토그램을 그려요", hist > 300, hist)
    def slide(key, v):  # 밀대를 v로 (끄는 것처럼 input → change)
        card.locator(f".raw-row:has(.raw-lbl:text-is('{key}')) input").evaluate("(i, v) => { i.value = v; i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); }", v)
        pg.wait_for_timeout(250)
    slide("노출", 1)
    g1 = px(0.86, 0.58)
    check("노출 +1: 밝아져요", lum(g1) > lum(g0) + 25, (g0, g1))
    check("노출 값 표시 +1.00", card.locator(".raw-row:has(.raw-lbl:text-is('노출')) .raw-val").inner_text() == "+1.00")
    slide("색온도", 60)
    g2 = px(0.86, 0.58)
    check("색온도 +60: 따뜻하게 (빨강 > 파랑)", g2[0] > g2[2] + 20, g2)
    check("화이트 밸런스 고르기: 사용자", card.locator(".raw-group select").first.input_value() == "custom")
    pg.wait_for_timeout(600)
    e = edits()
    check("저장: 기본과 다른 값만 (노출 1 · 색온도 60)", e == {"exp": 1, "temp": 60}, e)

    # 보정 전 (\) · 되돌리기
    card.locator('button[aria-label^="보정 전"]').click(); pg.wait_for_timeout(250)
    gb = px(0.86, 0.58)
    check("보정 전: 원래 색 · 밝기", gray(gb) and abs(lum(gb) - lum(g0)) < 6, (gb, g0))
    pg.keyboard.press("Backslash"); pg.wait_for_timeout(250)
    check("\\ 로 다시 보정한 것", px(0.86, 0.58) == g2)
    cv.click(position={"x": 5, "y": 5})  # 사진 칸에 커서
    pg.keyboard.press("Control+z"); pg.wait_for_timeout(250)
    g3 = px(0.86, 0.58)
    check("되돌리기: 색온도만 0으로 (노출 +1은 그대로)", gray(g3) and abs(lum(g3) - lum(g1)) < 6, g3)
    pg.keyboard.press("Control+Shift+z"); pg.wait_for_timeout(250)
    check("다시 하기: 색온도 60", px(0.86, 0.58) == g2)

    # 스포이트: 회색 계단을 누르면 다시 회색
    card.locator('button[aria-label^="스포이트"]').click()
    box = cv.bounding_box(); cv.click(position={"x": box["width"] * 0.86, "y": box["height"] * 0.58}); pg.wait_for_timeout(700)
    g4 = px(0.86, 0.58)
    check("스포이트: 누른 곳이 회색으로", gray(g4, 6), g4)
    check("스포이트: 색온도가 0 가까이", abs(edits().get("temp", 0)) <= 3, edits())

    # 자동 톤
    card.locator("button.raw-auto").click(); pg.wait_for_timeout(700)
    e = edits()
    check("자동: 노출을 바꿔요", "exp" in e and e["exp"] != 1, e)

    # 다시 열기: 저장된 값으로
    pg.reload(); pg.wait_for_function(f"(() => {{ const i = document.querySelector('{IMG}'); return i && i.src.startsWith('blob:') && i.complete; }})()", timeout=30000)
    pg.locator(IMG).click(); pg.wait_for_selector(".imgview-img", timeout=15000); pg.wait_for_timeout(300)
    open_editor()
    v = card.locator(".raw-row:has(.raw-lbl:text-is('노출')) input").input_value()
    check("다시 열면 저장된 보정 그대로", float(v) == e["exp"], (v, e))

    # 초기화 → 돌리기 → 자르기 1:1
    card.locator(".raw-foot button", has_text="초기화").click(); pg.wait_for_timeout(500)
    check("초기화: 저장값 없음", not edits(), edits())
    card.locator('button[aria-label^="오른쪽으로 90°"]').click(); pg.wait_for_timeout(300)
    cw, ch = size()
    check("오른쪽으로 90°: 가로로", cw > ch * 1.4, (cw, ch))
    card.locator('button[aria-label^="자르기 ·"]').click(); pg.wait_for_timeout(300)
    check("자르기: 손잡이 칸이 보여요", card.locator(".raw-crop").is_visible())
    card.locator(".raw-group select").nth(1).select_option("1:1"); pg.wait_for_timeout(300)
    cb = card.locator(".raw-crop").bounding_box()
    check("1:1: 자르기 칸이 정사각형", abs(cb["width"] - cb["height"]) < 3, cb)
    h = card.locator(".raw-h-se").bounding_box()
    pg.mouse.move(h["x"] + 7, h["y"] + 7); pg.mouse.down(); pg.mouse.move(h["x"] - 60, h["y"] - 20, steps=6); pg.mouse.up(); pg.wait_for_timeout(200)
    cb2 = card.locator(".raw-crop").bounding_box()
    check("손잡이로 줄여도 정사각형", cb2["width"] < cb["width"] - 30 and abs(cb2["width"] - cb2["height"]) < 3, cb2)
    if SHOT: card.screenshot(path=os.path.join(SHOT, "raw-crop.png"))
    pg.keyboard.press("Enter"); pg.wait_for_timeout(300)
    cw, ch = size()
    check("Enter: 자른 그림 (정사각형)", abs(cw - ch) <= 2 and not card.locator(".raw-crop").is_visible(), (cw, ch))
    e = edits()
    check("저장: 돌리기 1 · 비율 1:1 · 자른 곳", e.get("rot") == 1 and e.get("aspect") == "1:1" and e.get("crop"), e)
    slide("수평", 8); slide("비네팅", -60)
    if SHOT: pg.screenshot(path=os.path.join(SHOT, "raw-edit.png"))

    # JPEG 내보내기: 원래 크기로 풀어 자른 크기 그대로
    with pg.expect_download(timeout=60000) as dl:
        card.locator('button[aria-label^="JPEG로 내보내기"]').click()
    data = open(dl.value.path(), "rb").read(); jw, jh = jpeg_size(data) or (0, 0)
    check("내보내기: 이름 사진.jpg · JPEG", dl.value.suggested_filename == "사진.jpg" and data[:2] == b"\xff\xd8", dl.value.suggested_filename)
    check("내보내기: 정사각형, 원래 크기 쪽 (150~400픽셀)", abs(jw - jh) <= 2 and 150 < jw <= 400, (jw, jh))
    check("원본 파일은 그대로", requests.get(B + u["url"]).content == raw)
    # AI 창 · 인쇄용 JPEG (저장된 보정대로)
    got = pg.evaluate("async (url) => { const m = await import('/raw.js'); const b = await m.rawToJpeg(url, 100); const i = await createImageBitmap(b); return [b.type, i.width, i.height]; }", u["url"])
    check("rawToJpeg: 저장된 보정대로 (정사각형 · 긴 변 100)", got[0] == "image/jpeg" and max(got[1:]) == 100 and abs(got[1] - got[2]) <= 2, got)

    # 닫으면 (Esc) 이미지 보기 · 항목 안 사진이 보정대로 (자른 정사각형)
    cv.click(position={"x": 5, "y": 5}); pg.keyboard.press("Escape")
    pg.wait_for_selector(C, state="detached", timeout=5000)
    check("Esc: 보정 화면만 닫혀요 (이미지 보기는 그대로)", pg.locator(".imgview:not([hidden])").count() == 1)
    pg.wait_for_function("(() => { const i = document.querySelector('.imgview-img'); return i.complete && Math.abs(i.naturalWidth - i.naturalHeight) <= 2; })()", timeout=15000)
    check("이미지 보기: 보정한 그림 (정사각형)", True)
    pg.keyboard.press("Escape"); pg.wait_for_timeout(300)
    wi, hi, _ = pg.locator(IMG).evaluate(NAT)
    check("항목 안 사진도 보정대로 (정사각형)", abs(wi - hi) <= 2 and wi > 0, (wi, hi))

    # 못 푸는 RAW → 안에 든 JPEG로: 머리는 엉터리, 안에 카메라 JPEG 미리 보기만 (주황 한 색 320 × 200)
    u3 = pg.evaluate("""async () => { const c = new OffscreenCanvas(320, 200), g = c.getContext('2d'); g.fillStyle = 'rgb(240,120,30)'; g.fillRect(0, 0, 320, 200);
      const j = new Uint8Array(await (await c.convertToBlob({ type: 'image/jpeg', quality: 0.9 })).arrayBuffer());
      const fd = new FormData(); fd.append('file', new File([new TextEncoder().encode('FUJIFILMCCD-RAW 0201'), new Uint8Array(3000), j, new Uint8Array(500)], '후지.raf'));
      return (await fetch('/api/upload', { method: 'POST', body: fd })).json(); }""")
    n3 = requests.post(B + "/api/nodes", json={"parent_id": root, "content": u3["markdown"]}).json()["id"]
    I3 = f'#tree .node[data-nid="{n3}"] .att-img img'
    pg.wait_for_function(f"(() => {{ const i = document.querySelector('{I3}'); return i && i.src.startsWith('blob:') && i.complete && i.naturalWidth > 0; }})()", timeout=30000)
    c3 = pg.locator(I3).evaluate("(i) => { const c = document.createElement('canvas'); c.width = i.naturalWidth; c.height = i.naturalHeight; const g = c.getContext('2d'); g.drawImage(i, 0, 0); return [i.naturalWidth, i.naturalHeight, [...g.getImageData(160, 100, 1, 1).data.slice(0, 3)]]; }")
    check("못 푸는 파일: 안의 JPEG 미리 보기로 (320 × 200 · 주황)", c3[:2] == [320, 200] and c3[2][0] > 200 and c3[2][2] < 80, c3)
    pg.locator(I3).click(); pg.wait_for_selector(".imgview-img", timeout=15000); pg.wait_for_timeout(300)
    open_editor()
    check("못 푸는 파일: 보정 화면에 안내", pg.locator(C + " .raw-note").is_visible())
    check("화면 오류 없음", not errors, errors)
    br.close()

print("\n" + ("모두 통과" if not fails else f"실패 {len(fails)}개: {fails}"))
sys.exit(1 if fails else 0)
