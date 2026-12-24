"""바깥 이미지 ![설명](https://주소)는 항목 아래에 미리보기 — 늦게 불러오기 · 고치면 바뀜 · 못 받으면 한 줄. 사용: python3 tests/webimg_test.py <앱 포트>"""
import base64
import sys
import requests
import _routes  # noqa: F401 — 예전 항목 주소 → /api/read · /api/apply (tests/_routes.py)
from playwright.sync_api import sync_playwright

B = f"http://127.0.0.1:{sys.argv[1]}"
for r in requests.get(B + "/api/children").json().get("nodes", []):
    requests.delete(B + f"/api/nodes/{r['id']}")
add = lambda c: requests.post(B + "/api/nodes", json={"parent_id": None, "position": None, "content": c}).json()["id"]
PNG = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==")
empty = add("앞 ![](https://img.test/a_b_c.png) 뒤")
named = add("![고양이](https://img.test/cat.png)")
link = add("[그냥 링크](https://img.test/page)")
bad = add("![없는 그림](https://img.test/missing.png)")
# 앱 안 링크: 이미지 북마크는 그 영역만 · PDF 북마크 · 항목 주소는 카드
import io, struct, zlib
def png(w, h):
    raw = b"".join(b"\0" + b"\xff\x00\x00" * w for _ in range(h))
    ch = lambda t, d: struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d))
    return b"\x89PNG\r\n\x1a\n" + ch(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) + ch(b"IDAT", zlib.compress(raw)) + ch(b"IEND", b"")
up = requests.post(B + "/api/upload", files={"file": ("a.png", io.BytesIO(png(400, 200)), "image/png")}).json()["url"]
target = add("가 볼 항목")
long = add("긴 항목 " + "가나다라마바사 " * 12 + "[괄호]\n둘째 줄 [링크](https://x.test) 끝")  # jump 링크 복사는 글 전체 (자르지 않음)
crop = add(f"![영역]({B}/?img={up}&r=0.25,0.25,0.5,0.5)")
pdf = add(f"![머리말]({B}/?pdf=/files/{'0' * 24}.pdf&p=3&r=0,0,1,1)")
item = add(f"![]({B}/#{target})")
web = add("![사이트](https://img.test/page)")
plainf = add(f"[그림 파일]({up})")  # 느낌표 없는 첨부: 링크만
bangf = add(f"![그림 파일]({up})")
yt = add("![영상](https://youtu.be/abc123?t=42)")
vid = add("![영상 파일](https://img.test/v.mp4)")
blocked = add("![막는 사이트](https://img.test/blocked)")  # iframe을 막는 사이트: 미리보기 카드
noext = add("![](https://img.test/photo?id=1)")  # 확장자 없는 그림 주소: 서버가 보니 그림
fails = []


def check(n, ok, extra=""):
    print(("PASS " if ok else "FAIL ") + n, "" if ok else extra)
    if not ok:
        fails.append(n)


with sync_playwright() as p:
    br = p.chromium.launch(); pg = br.new_page(viewport={"width": 1000, "height": 900}); errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    seen = []

    def serve(route):
        seen.append(route.request.url)
        if route.request.url.endswith(("/page", "/blocked")):
            return route.fulfill(status=200, content_type="text/html; charset=utf-8", body="<h1 id=hi>바깥 페이지</h1>")
        if "missing" in route.request.url:
            return route.fulfill(status=404, body="")
        route.fulfill(status=200, content_type="image/png", body=PNG)
    pg.route("https://img.test/**", serve)
    import json, urllib.parse as up_

    def info(route):  # 서버의 /api/link-info 대신 (시험 주소는 서버가 못 가요)
        u = up_.parse_qs(up_.urlparse(route.request.url).query)["url"][0]
        body = {"url": u, "blocked": "blocked" in u, "type": "text/html", "title": "막는 사이트 제목" if "blocked" in u else "", "desc": "설명 한 줄", "image": "https://img.test/thumb.png", "icon": "", "site": "img.test"}
        route.fulfill(status=200, content_type="application/json", body=json.dumps(body))
    pg.route("**/api/link-info?**", info)
    pg.route("https://www.youtube-nocookie.com/**", lambda r: r.fulfill(status=200, content_type="text/html", body="yt"))
    pg.goto(B); pg.wait_for_selector("#tree .text"); pg.wait_for_timeout(800)
    T = lambda i: pg.locator(f'#tree .text[data-id="{i}"]')
    W = lambda i: pg.locator(f'#tree .node[data-nid="{i}"] > .attach .att-web')

    check("커서 없음: ![](주소)는 기호 · 주소가 안 보임", T(empty).inner_text() == "앞  뒤", repr(T(empty).inner_text()))
    check("설명은 보임", T(named).inner_text() == "고양이", T(named).inner_text())
    check("글은 그대로", T(empty).text_content() == "앞 ![](https://img.test/a_b_c.png) 뒤")
    check("이미지 미리보기가 항목 아래에", W(empty).count() == 1 and W(named).count() == 1)
    check("그냥 링크는 미리보기 없음", W(link).count() == 0)
    im = W(empty).locator("img")
    check("늦게 불러오기 · 바깥에 주소 안 알림", im.get_attribute("loading") == "lazy" and im.evaluate("i => i.referrerPolicy") == "no-referrer")
    check("이미지를 받았음", im.evaluate("i => i.complete && i.naturalWidth") == 1, str(seen))
    check("새 탭 링크", W(named).get_attribute("target") == "_blank" and W(named).get_attribute("href") == "https://img.test/cat.png")
    check("못 받은 그림: 한 줄 안내", "att-broken" in (W(bad).get_attribute("class") or ""), W(bad).get_attribute("class"))
    check("미리보기는 이미지 보기(첨부) 목록에 안 들어감", pg.evaluate("document.querySelectorAll('#tree .att-web.att-img, #tree .att-crop.att-img').length") == 0)

    C = lambda i, c: pg.locator(f'#tree .node[data-nid="{i}"] > .attach .{c}')
    check("이미지 북마크: 그 영역만 (비율 = 영역 200×100)", C(crop, "att-crop").count() == 1 and abs(C(crop, "att-crop").evaluate("a => a.getBoundingClientRect().width / a.getBoundingClientRect().height") - 2) < 0.05,
          C(crop, "att-crop").evaluate("a => a.style.cssText") if C(crop, "att-crop").count() else "")
    pf = C(pdf, "att-page")
    check("PDF 북마크: 그 자리로 연 앱 화면 (iframe)", pf.count() == 1 and "embed=" in pf.get_attribute("src") and "pdf=" in pf.get_attribute("src") and "p=3" in pf.get_attribute("src"), pf.get_attribute("src") if pf.count() else "")
    for i in (web, blocked):  # 바깥 사이트는 막든 안 막든 썸네일 카드만 — iframe은 Outliner 항목만 (사용자 결정)
        pg.locator(f'#tree .node[data-nid="{i}"] > .attach').scroll_into_view_if_needed()
        card = pg.locator(f'#tree .node[data-nid="{i}"] .att-site .site-card'); card.wait_for(timeout=5000)
        check(f"바깥 사이트 {i}: 썸네일 카드 (iframe · 자리 단추 없음, 누르면 새 탭)", card.get_attribute("target") == "_blank" and card.locator(".site-img").count() == 1
              and pg.locator(f'#tree .node[data-nid="{i}"] iframe').count() == 0 and pg.locator(f'#tree .node[data-nid="{i}"] .att-emb-bar').count() == 0)
    card = pg.locator(f'#tree .node[data-nid="{blocked}"] .site-card')
    check("카드: 제목 · 설명", card.locator(".site-title").inner_text() == "막는 사이트 제목" and card.locator(".site-desc").inner_text() == "설명 한 줄")
    pg.locator(f'#tree .node[data-nid="{noext}"] > .attach').scroll_into_view_if_needed()
    ni = W(noext).locator("img"); ni.wait_for(timeout=5000)
    check("확장자 없는 그림 주소: 그림으로", ni.get_attribute("src") == "https://img.test/photo?id=1" and pg.locator(f'#tree .node[data-nid="{noext}"] .site-card').count() == 0)
    check("느낌표 없는 첨부 = 링크만 (보기 없음 · 링크 색)", pg.locator(f'#tree .node[data-nid="{plainf}"] > .attach').count() == 0 and T(plainf).locator(".md-ltext").count() == 1)
    check("유튜브 주소 → 임베드용 주소 iframe", C(yt, "att-page").get_attribute("src") == "https://www.youtube-nocookie.com/embed/abc123?start=42", C(yt, "att-page").get_attribute("src"))
    check("바깥 영상 파일 → video 플레이어 (preload none)", C(vid, "att-webvid").count() == 1 and C(vid, "att-webvid").get_attribute("preload") == "none")
    check("느낌표 붙은 첨부 = 보기", pg.locator(f'#tree .node[data-nid="{bangf}"] > .attach .att-img').count() == 1)
    fr = pg.locator(f'#tree .node[data-nid="{item}"] > .attach > .att-emb.page iframe')
    check("항목 주소: 그 항목 화면 (iframe, 늦게 켜기)", fr.count() == 1 and fr.get_attribute("loading") == "lazy" and "?embed=" in fr.get_attribute("src") and __import__("urllib.parse").parse.unquote(fr.get_attribute("src")).endswith(f",{target}#{target}"))
    inner = pg.frame_locator(f'#tree .node[data-nid="{item}"] > .attach > .att-emb.page iframe')
    inner.locator("#title").wait_for(timeout=15000)
    check("임베드 화면: 그 항목 안 · 메뉴 막대 없음", inner.locator("#title").inner_text() == "가 볼 항목" and not inner.locator("#menubar").is_visible(), inner.locator("#title").inner_text())
    check("항목 화면에도 자리 단추 넷 + 새 탭", pg.locator(f'#tree .node[data-nid="{item}"] > .attach > .att-emb.page > .att-emb-bar button').count() == 5)  # + 새 탭
    E = lambda i: pg.locator(f'#tree .node[data-nid="{i}"] > .attach > .att-emb')
    check("그림 임베드: 자리 단추 넷 (임베드 · 팝업 · 분할 · 화면 가득)", E(empty).locator("button").count() == 4 and E(crop).locator("button").count() == 4 )
    E(crop).hover(); E(crop).locator("button").nth(1).click(); pg.wait_for_timeout(400)
    check("팝업으로 · 항목 자리엔 안내", pg.locator(".pop-host > .att-emb .att-crop").count() == 1 and pg.locator(f'#tree .node[data-nid="{crop}"] .att-split-here').count() == 1)
    pg.locator(".pop-host .att-emb button").nth(3).click(); pg.wait_for_timeout(300)
    check("화면 가득", pg.locator(".att-emb.full").count() == 1)
    pg.keyboard.press("Escape"); pg.wait_for_timeout(300)
    check("Esc → 그 전 자리(팝업)", pg.locator(".pop-host > .att-emb.pop").count() == 1)
    pg.locator(".pop-host .att-emb button").nth(0).click(); pg.wait_for_timeout(300)
    check("임베드로 돌아옴", E(crop).count() == 1 and pg.locator(".pop-host").count() == 0)
    P = pg.locator(f'#tree .node[data-nid="{item}"] > .attach > .att-emb.page')
    P.hover(); P.locator(".att-emb-bar button").nth(2).click(); pg.wait_for_timeout(500)
    check("항목 화면을 분할로", pg.locator(".att-emb.page.split iframe").count() == 1 and pg.locator(".att-emb.page.split").bounding_box()["height"] > 600)
    sb, mb = pg.locator(".att-emb.page.split").bounding_box(), pg.locator("main").bounding_box()
    check("분할 칸이 왼쪽 화면을 덮지 않음", abs(sb["x"] - (mb["x"] + mb["width"])) < 2, (sb, mb))
    pg.locator(".att-emb.page.split .att-emb-bar button").nth(0).click(); pg.wait_for_timeout(400)

    # 링크는 글자 위를 눌렀을 때만 열려요 (옆 여백은 그냥 커서)
    pg.evaluate("() => { window.__opened = []; window.open = (u) => { window.__opened.push(u); return null; }; Document.prototype.caretPositionFromPoint = undefined; }")  # 사파리처럼 caretRangeFromPoint만
    bx = T(link).bounding_box()
    pg.mouse.click(bx["x"] + bx["width"] - 20, bx["y"] + bx["height"] / 2); pg.wait_for_timeout(300)
    check("링크 옆 여백을 누르면 안 열리고 커서", pg.evaluate("window.__opened.length") == 0 and pg.evaluate("document.activeElement.dataset?.id") == str(link), pg.evaluate("window.__opened"))
    pg.keyboard.press("Escape"); pg.locator("body").click(position={"x": 5, "y": 300}); pg.wait_for_timeout(300)
    T(link).locator(".md-ltext").click(); pg.wait_for_timeout(300)
    check("링크 글자를 누르면 열림", pg.evaluate("window.__opened") == ["https://img.test/page"], pg.evaluate("window.__opened"))

    T(named).click(); pg.wait_for_timeout(200)
    check("커서가 들어오면 원문", T(named).inner_text() == "![고양이](https://img.test/cat.png)", T(named).inner_text())
    pg.keyboard.press("End")
    for _ in range(4):
        pg.keyboard.press("Backspace")
    pg.keyboard.type("gif)"); pg.wait_for_timeout(700)
    check("주소를 고치면 미리보기도 바뀜", W(named).get_attribute("href") == "https://img.test/cat.gif", W(named).get_attribute("href"))
    pg.keyboard.press("Control+a"); pg.keyboard.press("Backspace"); pg.keyboard.type("이제 글만"); pg.wait_for_timeout(700)
    check("지우면 미리보기도 사라짐", W(named).count() == 0)
    # jump 결과 줄의 링크 복사 → ![항목 글](주소) — 붙이면 카드
    pg.evaluate("navigator.clipboard.writeText = (t) => { window.__copied = t; return Promise.resolve(); }")
    pg.keyboard.press("Escape"); pg.locator("body").click(position={"x": 5, "y": 5})
    pg.evaluate("async () => { const m = await import('/api.js'); window.A = m.apiFor('t'); }")
    pg.evaluate("() => A.commands.run('jump')"); pg.wait_for_selector(".palette [data-f=search]"); pg.keyboard.type("가 볼"); pg.wait_for_timeout(700)
    row = pg.locator("[data-kind=hit]").first; row.hover(); row.locator("[data-f=hit-link]").click(); pg.wait_for_timeout(300)
    check("jump 링크 복사 = 임베드 모양", pg.evaluate("window.__copied || ''") == f"![가 볼 항목]({B}/#{target})", pg.evaluate("window.__copied || ''"))
    pg.keyboard.press("Escape"); pg.evaluate("() => A.commands.run('jump')"); pg.wait_for_selector(".palette [data-f=search]"); pg.keyboard.type("긴 항목"); pg.wait_for_timeout(700)
    row = pg.locator("[data-kind=hit]").first; row.hover(); row.locator("[data-f=hit-link]").click(); pg.wait_for_timeout(300)
    want = "긴 항목 " + "가나다라마바사 " * 12 + "괄호 둘째 줄 링크 끝"
    check("jump 링크 복사는 글 전체 (자르지 않음)", pg.evaluate("window.__copied || ''") == f"![{want}]({B}/#{long})", pg.evaluate("window.__copied || ''"))
    check("오류 없음", not errs, str(errs))
    br.close()

print("FAIL" if fails else "PASS", "webimg_test", fails or "")
sys.exit(1 if fails else 0)
