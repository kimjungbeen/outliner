"""이미지 마크업 레이어 + 기준선 · 재기 도구 (예전 '거리 재기'가 마크업 도구가 됐어요):
 · 예전 축척(img_scale) · 경로(img_paths)는 마크업 기록(img_ink)의 숨긴 '측정' 레이어로 옮겨져요
 · 기준선은 레이어마다 하나 — 재기 경로는 자기 레이어의 기준선으로만 길이를 계산해요 (없으면 선만)
 · 재기 고치기: 빈 곳 끌기 = 새 경로 · 빈 곳 누르기 = 점 잇기 · 점 끌기 · 선 끌어 점 넣기 · 첫 점 = 닫기(넓이) · Alt+누르기 · Delete · ⌘Z
 · 레이어: 더하기 · 고르기 · 숨기기 · 위아래 · 지우기 / 저장 = 보이는 레이어만 그림에, 레이어는 전부 기억 / 내보내기 = 고른 레이어만
사용: 새 DB 서버를 띄운 뒤 python3 tests/imglayers_test.py <포트>"""
import io, struct, sys, zlib, requests
import _routes  # noqa: F401 — 예전 항목 주소 → /api/read · /api/apply (tests/_routes.py)
from PIL import Image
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

content = lambda: next(n["content"] for n in requests.post(B + "/api/read", json={"what": "children", "parent": root, "limit": 9}).json()["nodes"] if n["id"] == item)
get = lambda k: requests.get(B + f"/api/plugin-data/core/{k}").json().get("value")
u = requests.post(B + "/api/upload", files={"file": ("지도.png", png(1000, 500))}).json()
URL = u["url"]
root = requests.post(B + "/api/nodes", json={"parent_id": None, "position": 0, "content": "레이어"}).json()["id"]
item = requests.post(B + "/api/nodes", json={"parent_id": root, "content": u["markdown"]}).json()["id"]

# ---- 예전 데이터 옮기기: 기준선 (100,100)~(300,100) = 2 m, 경로 (100,300)~(400,300) = 3 m ----
requests.put(B + "/api/plugin-data/core/img_scale", json={"value": {URL: {"per": 0.01, "value": 2, "unit": "m", "a": [100, 100], "b": [300, 100]}}})
requests.put(B + "/api/plugin-data/core/img_paths", json={"value": {URL: [[[100, 300], [400, 300]], {"pts": [[600, 100], [800, 100], [800, 200]], "closed": True}]}})
get("cmd_keys")  # 명령 설정을 읽을 때 옮겨요 (켤 때도)
ink = get("img_ink") or {}
L0 = ((ink.get(URL) or {}).get("layers") or [{}])[0]
check("옮기기: 숨긴 '측정' 레이어 하나", ink.get(URL, {}).get("base") == URL and L0.get("name") == "측정" and L0.get("hidden") is True, ink)
check("옮기기: 기준선 · 열린 경로 · 닫힌 경로", [m.get("t") for m in L0.get("items", [])] == ["ref", "path", "path"] and L0["items"][2].get("closed") is True, L0)
check("옮기기: 예전 칸은 지우고 img_measure_old에 남겨요", get("img_scale") is None and get("img_paths") is None and URL in (get("img_measure_old") or {}).get("img_paths", {}))

def wait(fn, want, n=25):
    for _ in range(n):
        got = fn()
        if want(got): return got
        pg.wait_for_timeout(120)
    return fn()

with sync_playwright() as p:
    br = p.chromium.launch(); pg = br.new_page(viewport={"width": 1300, "height": 900}, accept_downloads=True)
    pg.on("pageerror", lambda e: errors.append(str(e)))
    pg.goto(f"{B}/#{root}")
    pg.wait_for_selector("#tree .att-img img")
    pg.locator("#tree .att-img img").first.click()
    pg.wait_for_function("(() => { const i = document.querySelector('.imgview-img'); return i && i.complete && i.naturalWidth === 1000; })()")
    check("거리 재기 단추는 없어요 (마크업 도구로)", pg.locator('.imgview .att-pdfhead button[aria-label^="거리 재기"]').count() == 0)
    pg.locator('.imgview button[aria-label^="마크업"]').click(); pg.wait_for_timeout(300)

    st = lambda: pg.evaluate("import('/imgview.js').then((m) => m.imgViewer.layers())")
    def items(i=None):
        s = st(); return s["layers"][s["cur"] if i is None else i]["items"]
    def at(x, y):  # 이미지 픽셀 → 화면
        b = pg.locator(".imgview-img").bounding_box()
        return b["x"] + x / 1000 * b["width"], b["y"] + y / 500 * b["height"]
    def drag(a, b, mods=()):
        for m in mods: pg.keyboard.down(m)
        pg.mouse.move(*at(*a)); pg.mouse.down(); pg.mouse.move(*at(*b), steps=8); pg.mouse.up()
        for m in mods: pg.keyboard.up(m)
        pg.wait_for_timeout(200)
    def click(a, mods=()):
        for m in mods: pg.keyboard.down(m)
        pg.mouse.move(*at(*a)); pg.mouse.down(); pg.mouse.up()
        for m in mods: pg.keyboard.up(m)
        pg.wait_for_timeout(200)
    tool = lambda name: pg.locator(f'.imgview-bar button[data-tool="{name}"]').click()
    info = lambda: pg.locator(".imgview-bar .att-pdfinfo").inner_text()
    labels = lambda li: pg.locator(f".imgview-ink > g:nth-child({li + 1}) text[text-anchor]").evaluate_all("(els) => els.map((e) => e.textContent)")
    near = lambda a, b, t=3: len(a) == len(b) and all(abs(p[0] - q[0]) <= t and abs(p[1] - q[1]) <= t for p, q in zip(a, b))

    rows = pg.locator(".imgview-layers .imgview-layer")
    check("레이어 칸: 옮겨진 '측정' 레이어 (숨김)", rows.count() == 1 and "측정" in rows.first.inner_text() and "off" in rows.first.get_attribute("class"))
    check("숨긴 레이어는 그리지 않아요", pg.locator(".imgview-ink > g:nth-child(1) > *").count() == 0)
    rows.first.locator("button").first.click(); pg.wait_for_timeout(150)  # 눈
    check("눈을 누르면 보여요: 3 m · 기준 2 m · 넓이", "3 m" in labels(0) and "기준 2 m" in labels(0) and any("m²" in t for t in labels(0)), labels(0))

    # ---- 새 레이어: 기준선 없이 재면 선만 ----
    pg.locator('.imgview-layers button[aria-label="새 레이어"]').click(); pg.wait_for_timeout(150)
    s = st()
    check("새 레이어 '레이어 1'이 위에 · 골라져요", len(s["layers"]) == 2 and s["cur"] == 1 and s["layers"][1]["name"] == "레이어 1" and "레이어 1" in rows.first.inner_text(), s)
    tool("measure")
    drag((100, 400), (600, 400))
    check("기준선 없는 레이어: 경로만 (글 없음)", len(items()) == 1 and items()[0]["t"] == "path" and labels(1) == [], (items(), labels(1)))
    check("상태 줄: 기준선을 먼저", "기준선이 없어요" in info(), info())

    # ---- 기준선: 이 레이어만의 축척 ----
    tool("ref")
    drag((100, 450), (200, 450))
    pg.wait_for_selector(".pdf-line"); pg.locator(".pdf-line").fill("1 m"); pg.keyboard.press("Enter"); pg.wait_for_timeout(250)
    refs = [m for m in items() if m["t"] == "ref"]
    check("기준선은 이 레이어에 (100 px = 1 m)", len(refs) == 1 and refs[0]["value"] == 1 and refs[0]["unit"] == "m", items())
    check("기준선을 그으면 재기 도구로", pg.locator('.imgview-bar button[data-tool="measure"]').get_attribute("aria-pressed") == "true")
    check("이 레이어 경로: 500 px = 5 m", "5 m" in labels(1), labels(1))
    check("다른 레이어는 자기 기준선 그대로 (3 m)", "3 m" in labels(0), labels(0))
    tool("ref")
    drag((100, 470), (300, 470))
    pg.wait_for_selector(".pdf-line"); pg.locator(".pdf-line").fill("1 m"); pg.keyboard.press("Enter"); pg.wait_for_timeout(250)
    check("다시 그으면 기준선을 바꿔요 (레이어마다 하나) → 2.5 m", len([m for m in items() if m["t"] == "ref"]) == 1 and "2.5 m" in labels(1), (items(), labels(1)))
    pg.keyboard.press("Control+z"); pg.wait_for_timeout(150)
    check("⌘Z: 기준선도 되돌려요 → 5 m", "5 m" in labels(1), labels(1))

    # ---- 재기 고치기 ----
    path = lambda: [m for m in items() if m["t"] == "path"]
    click((600, 400))  # 끝점을 골라요
    click((600, 300))
    check("고른 경로: 빈 곳을 누르면 점이 이어 붙어요", near(path()[0]["pts"], [[100, 400], [600, 400], [600, 300]]), path())
    check("꺾인 경로 합 6 m", "6 m" in labels(1), labels(1))
    drag((600, 300), (700, 300))
    check("점을 끌면 옮겨져요", near(path()[0]["pts"], [[100, 400], [600, 400], [700, 300]]), path())
    drag((350, 400), (350, 350))
    check("선 가운데를 끌면 점을 넣어요", len(path()[0]["pts"]) == 4 and near([path()[0]["pts"][1]], [[350, 350]]), path())
    click((350, 350), ["Alt"])
    check("Alt+누르기: 그 점을 지워요", len(path()[0]["pts"]) == 3, path())
    click((100, 400))  # 첫 점 → 닫혀요
    check("첫 점을 누르면 닫혀서 넓이", path()[0].get("closed") is True and "넓이" in info(), (path(), info()))
    pg.keyboard.press("Delete"); pg.wait_for_timeout(150)
    check("Delete: 고른 경로를 지워요", path() == [], items())
    pg.keyboard.press("Control+z"); pg.wait_for_timeout(150)
    check("⌘Z: 다시 살아나요", len(path()) == 1, items())
    pg.keyboard.press("Escape"); pg.wait_for_timeout(150)
    check("Esc: 고른 것만 풀고 마크업은 그대로", pg.locator(".imgview-bar").is_visible())

    lh = lambda: pg.locator(".imgview-ink > g:nth-child(2) text[text-anchor]").first.bounding_box()["height"]
    h0 = lh(); pg.keyboard.press("+"); pg.keyboard.press("+"); pg.wait_for_timeout(250); h1 = lh()
    check("재기 글은 확대해도 화면에서 같은 크기", abs(h1 - h0) <= h0 * 0.1, (h0, h1))
    pg.keyboard.press("0"); pg.wait_for_timeout(200)
    # ---- 펜 + 레이어 순서 · 지우개 ----
    tool("pen")
    drag((850, 300), (950, 450))
    check("펜 자국도 지금 레이어에", [m["t"] for m in items()] == ["path", "ref", "ink"] or sorted(m["t"] for m in items()) == ["ink", "path", "ref"], items())
    pg.locator('.imgview-layers button[aria-label^="아래로"]').click(); pg.wait_for_timeout(150)
    s = st()
    check("아래로: 레이어 순서가 바뀌어요", s["layers"][0]["name"] == "레이어 1" and s["cur"] == 0, [x["name"] for x in s["layers"]])
    pg.keyboard.press("Control+z"); pg.wait_for_timeout(150)
    check("⌘Z: 순서도 되돌려요", st()["layers"][1]["name"] == "레이어 1")

    # ---- 저장: 측정 레이어를 숨기고 → 그림에는 레이어 1만 ----
    rows.nth(1).locator("button").first.click(); pg.wait_for_timeout(150)  # 측정 숨기기 (목록은 위 레이어가 먼저)
    pg.screenshot(path=sys.argv[2] if len(sys.argv) > 2 else "/tmp/imglayers.png")
    pg.locator('.imgview-bar button[aria-label="저장"]').click()
    pg.wait_for_function(f"(() => {{ const i = document.querySelector('.imgview-img'); return i.getAttribute('src') !== '{URL}' && i.complete; }})()", timeout=15000)
    new = pg.locator(".imgview-img").get_attribute("src")
    rec = wait(lambda: (get("img_ink") or {}).get(new), lambda v: v)
    check("저장: 새 그림 · 원본과 레이어 둘 다 기억 (숨긴 것까지)", rec and rec["base"] == URL and [x["name"] for x in rec["layers"]] == ["측정", "레이어 1"] and rec["layers"][0].get("hidden"), rec)
    im = Image.open(io.BytesIO(requests.get(B + new).content)).convert("RGB")
    red = lambda xy: (lambda c: c[0] > 180 and c[1] < 120)(im.getpixel(xy))
    check("저장한 그림: 보이는 레이어의 재기 선 (빨강)", red((300, 400)), im.getpixel((300, 400)))
    check("저장한 그림: 숨긴 측정 레이어는 안 들어가요", not red((250, 300)), im.getpixel((250, 300)))
    check("항목 글이 새 그림으로", new in content())

    # ---- 다시 마크업: 원본 위에 레이어 그대로 ----
    pg.locator('.imgview button[aria-label^="마크업"]').click()
    pg.wait_for_function(f"document.querySelector('.imgview-img').getAttribute('src') === '{URL}' && document.querySelector('.imgview-img').complete", timeout=15000)
    pg.wait_for_timeout(200)
    s = st()
    check("다시 마크업: 원본 위에 레이어 두 개", [x["name"] for x in s["layers"]] == ["측정", "레이어 1"] and s["cur"] == 1, s)

    # ---- 내보내기: 측정만 골라요 ----
    pg.locator('.imgview-bar button[aria-label^="내보내기"]').click()
    pg.wait_for_selector(".imgview-exportrow")
    boxes = pg.locator(".imgview-exportrow:not(.all) input")
    check("내보내기 창: 레이어마다 칸 (보이는 것만 골라 둬요)", boxes.count() == 2 and boxes.nth(0).is_checked() and not boxes.nth(1).is_checked())
    boxes.nth(0).uncheck(); boxes.nth(1).check()
    with pg.expect_download() as dl:
        pg.locator(".pdf-foot .pdf-btn.primary").click()
    out = Image.open(dl.value.path()).convert("RGB")
    red2 = lambda xy: (lambda c: c[0] > 180 and c[1] < 120)(out.getpixel(xy))
    check("내보낸 그림: 고른 측정 레이어만", out.size == (1000, 500) and red2((250, 300)) and not red2((300, 400)), (out.getpixel((250, 300)), out.getpixel((300, 400))))
    check("내보내기는 저장과 따로 (바뀐 것 없음)", pg.locator('.imgview-bar button[aria-label="저장"]').is_disabled())

    # ---- 레이어 지우기 → 다 지우고 저장하면 원본으로 ----
    pg.locator('.imgview-layers button[aria-label^="레이어 지우기"]').click(); pg.wait_for_timeout(100)
    pg.locator('.imgview-layers button[aria-label^="레이어 지우기"]').click(); pg.wait_for_timeout(100)
    s = st()
    check("레이어는 늘 하나 이상 (빈 레이어)", len(s["layers"]) == 1 and s["layers"][0]["items"] == [], s)
    pg.locator('.imgview-bar button[aria-label="저장"]').click()
    pg.wait_for_function(f"document.querySelector('.imgview-img').getAttribute('src') === '{URL}' && !document.querySelector('.imgview.editing')", timeout=15000)
    check("다 지우고 저장: 원본으로 되돌려요", URL in content())
    br.close()

check("페이지 오류 없음", not errors, errors)
print("\n" + ("모두 통과" if not fails else f"실패 {len(fails)}개: {fails}"))
sys.exit(1 if fails else 0)
