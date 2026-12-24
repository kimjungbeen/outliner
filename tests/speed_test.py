"""느려지지 않게 지키는 것: 긴 목록 스크롤 · 앱 다시 켜기. 사용: python3 tests/speed_test.py <앱 포트>
컴퓨터마다 빠르기가 달라서 시간은 넉넉히만 보고, 느려지는 원인(줄을 다시 만들기 · 줄마다 재기 · 파일마다 묻기)이 되살아났는지를 봐요."""
import os
import re
import sys
import time
import requests
from playwright.sync_api import sync_playwright

B = f"http://127.0.0.1:{sys.argv[1]}"
STATIC = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "src", "static")
N = 3000
fails = []


def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else f"  {info}"))
    if not ok: fails.append(name)


def apply(*ops): return requests.post(B + "/api/apply", json={"ops": list(ops), "record": False}).json()["made"]


root = apply({"create": {"parent_id": None, "content": "긴 목록"}})[0]
apply({"import": {"parent_id": root, "items": [{"depth": 0, "text": f"줄 {i + 1}"} for i in range(N)]}})
nested = apply({"create": {"parent_id": None, "content": "겹친 목록"}})[0]
apply({"import": {"parent_id": nested, "items": [{"depth": 1 if i % 10 else 0, "text": f"속 {i}"} for i in range(600)]}})
rows = "document.querySelectorAll('#tree .row').length"
# 맨 위에 보이는 줄: 앱의 답(scrollAnchor)과 처음부터 하나씩 잰 답
TOP = """async () => { const { scrollAnchor } = await import('/anchor.js'); document.activeElement?.blur?.();
  const mine = scrollAnchor().id, r = [...document.querySelectorAll('#tree .row')].find((x) => x.getBoundingClientRect().bottom > 0);
  return [mine, r?.dataset.id]; }"""

with sync_playwright() as p:
    br = p.chromium.launch(); pg = br.new_page(viewport={"width": 1000, "height": 700}); errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))

    # ---- 긴 목록 스크롤 ----
    pg.goto(f"{B}/#{root}"); pg.wait_for_selector("#tree .row"); pg.wait_for_timeout(500)
    pg.evaluate("""() => { window.first = document.querySelector('#tree .row'); window.measured = 0; window.stalls = [0];
      const real = Element.prototype.getBoundingClientRect;
      Element.prototype.getBoundingClientRect = function () { if (this.classList.contains('row')) window.measured++; return real.call(this); };
      new PerformanceObserver((l) => { for (const e of l.getEntries()) window.stalls.push(e.duration); }).observe({ type: 'longtask' }); }""")
    end = time.time() + 60
    while pg.evaluate(rows) < N and time.time() < end:
        pg.evaluate("scrollBy(0, 2000)"); pg.wait_for_timeout(40)
    check("끝까지 불러와요", pg.evaluate(rows) == N, pg.evaluate(rows))
    check("'더 보기'는 이미 그린 줄을 다시 만들지 않아요", pg.evaluate("window.first.isConnected"))
    pg.wait_for_timeout(600)
    check("스크롤하는 동안 줄을 하나씩 재지 않아요", pg.evaluate("window.measured") < N, pg.evaluate("window.measured"))
    check("오래 멈추지 않아요 (1초 안)", pg.evaluate("Math.max(...window.stalls)") < 1000, pg.evaluate("window.stalls"))
    texts = pg.evaluate("[...document.querySelectorAll('#tree .text')].map((e) => e.textContent)")
    check("차례 그대로 · 겹치거나 빠진 줄 없음", texts == [f"줄 {i + 1}" for i in range(N)])

    # ---- 보던 자리: 빠르게 찾은 줄 = 하나씩 재서 찾은 줄 ----
    for name, item in (("한 단계", root), ("겹친", nested)):
        pg.goto(f"{B}/#{item}"); pg.wait_for_selector("#tree .row"); pg.wait_for_timeout(500)
        got = []
        for y in (0, 333, 1717, 4321):
            pg.evaluate(f"scrollTo(0, {y})"); pg.wait_for_timeout(150); got.append(pg.evaluate(TOP))
        check(f"맨 위에 보이는 줄을 맞게 찾아요 ({name} 목록)", all(a == b for a, b in got), got)

    # ---- 커서를 둔 채 더 불러와도 쓰던 글 · 커서 그대로 ----
    pg.goto(f"{B}/#{root}"); pg.reload(); pg.wait_for_selector("#tree .row"); pg.wait_for_timeout(400)
    pg.locator("#tree .text").first.click(); pg.keyboard.press("End"); pg.keyboard.type(" 고침")
    pg.evaluate("scrollTo(0, document.body.scrollHeight)"); pg.wait_for_function(f"{rows} > 300"); pg.keyboard.type("!")
    check("더 불러오는 동안에도 이어서 써져요", pg.locator("#tree .text").first.text_content() == "줄 1 고침!", pg.locator("#tree .text").first.text_content())

    # 한글 조합 중에 더 불러와도 조합이 끊기지 않아요 (이미 그린 줄을 건드리지 않으니까)
    pg.reload(); pg.wait_for_selector("#tree .row"); pg.wait_for_timeout(400)
    pg.locator("#tree .text").nth(1).click(); pg.keyboard.press("End")
    ime = pg.context.new_cdp_session(pg)
    ime.send("Input.imeSetComposition", {"text": "하", "selectionStart": 1, "selectionEnd": 1})
    pg.evaluate("scrollTo(0, document.body.scrollHeight)"); pg.wait_for_function(f"{rows} > 300")
    ime.send("Input.imeSetComposition", {"text": "한", "selectionStart": 1, "selectionEnd": 1}); ime.send("Input.insertText", {"text": "한"})
    check("한글을 조합하는 중에 더 불러와도 그대로", pg.locator("#tree .text").nth(1).text_content() == "줄 2한", pg.locator("#tree .text").nth(1).text_content())

    # ---- 앱 다시 켜기: 안 바뀐 화면 코드는 서버에 묻지 않아요 ----
    seen = requests.get(B + "/").text
    check("화면 코드 주소에 고친 시각이 붙어요", '"/base.js": "/base.js?v=' in seen and re.search(r'src="/main\.js\?v=', seen) and re.search(r'href="/style\.css\?v=', seen))
    url = re.search(r'"/base\.js": "([^"]+)"', seen)[1]
    keep = lambda u: requests.get(B + u).headers.get("Cache-Control", "")
    check("그 주소는 저장해 두고 써요", "immutable" in keep(url), keep(url))
    check("옛 v · v 없는 주소는 매번 물어봐요", all("immutable" not in keep(u) for u in ("/base.js?v=old", "/base.js")))
    check("쓸 때만 필요한 파일은 미리 받지 않아요", 'modulepreload" href="/heicworker.js' not in seen and 'modulepreload" href="/base.js' in seen)
    loaded = pg.evaluate("performance.getEntriesByType('resource').filter((e) => /\\.js(\\?|$)/.test(e.name)).map((e) => new URL(e.name).pathname)")
    check("같은 파일을 두 주소로 두 번 읽지 않아요", len(loaded) == len(set(loaded)), sorted(x for x in set(loaded) if loaded.count(x) > 1))
    moved = pg.evaluate("performance.getEntriesByType('resource').filter((e) => /\\.(js|css)(\\?|$)/.test(e.name) && e.transferSize > 0).map((e) => e.name)")
    check("새로고침하면 화면 코드를 다시 받지도 묻지도 않아요", len(loaded) > 60 and not moved, moved[:5])

    # ---- 고친 파일은 새로고침하면 바로 ----
    f = os.path.join(STATIC, "base.js"); was = os.stat(f)
    try:
        os.utime(f, ns=(was.st_atime_ns, was.st_mtime_ns + 5_000_000_000))
        check("파일을 고치면 주소가 바뀌어요", url not in requests.get(B + "/").text)
    finally:
        os.utime(f, ns=(was.st_atime_ns, was.st_mtime_ns))
    check("오류 없음", not errs, errs)
    br.close()
print("\n" + ("모두 통과" if not fails else f"실패 {len(fails)}개: {fails}"))
sys.exit(1 if fails else 0)
