"""매크로에서 jump · find: 직접 고를 때처럼 그 항목으로 가요 (then=go 기본) · then=copy 주소 복사 · then=list 목록 글.
사용: 새 DB 서버를 띄운 뒤 python tests/macro_jump_test.py [포트]"""
import sys
import requests
from playwright.sync_api import sync_playwright

PORT = sys.argv[1] if len(sys.argv) > 1 else "5101"
B = f"http://127.0.0.1:{PORT}"
fails, errors = [], []
def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else f"  {info}"))
    if not ok: fails.append(name)

P = lambda o: requests.post(B + "/api/apply", json=o).json()
P({"ops": [{"id": r["id"], "delete": True} for r in requests.post(B + "/api/read", json={"what": "children"}).json()["nodes"]]})
P({"ops": [{"import": {"parent_id": None, "position": None, "items": [{"depth": d, "text": t} for d, t in [(0, "가방"), (1, "사과 상자"), (2, "속 하나"), (0, "책상"), (1, "서랍"), (2, "연필 통"), (3, "연필 하나")]]}}]})
requests.put(B + "/api/plugin-data/macro/macros", json={"value": [
    {"name": "사과로", "lines": "jump query=사과\n"},
    {"name": "사과 주소", "lines": "jump query=사과 then=copy\n"},
    {"name": "사과 목록", "lines": "jump query=사과 then=list\n"},
    {"name": "연필 찾기", "lines": "find query=연필\n"},
]})

with sync_playwright() as p:
    br = p.chromium.launch(); ctx = br.new_context(viewport={"width": 1400, "height": 900}); ctx.grant_permissions(["clipboard-read", "clipboard-write"], origin=B)
    pg = ctx.new_page()
    pg.on("pageerror", lambda e: errors.append(str(e)))
    pg.goto(B); pg.wait_for_selector("#tree .text")
    pg.evaluate("async () => { const m = await import('/api.js'); window.A = m.apiFor('t'); }")
    pg.wait_for_timeout(500)
    zoomText = lambda: pg.evaluate("() => { const z = A.view.zoomId(); return z == null ? null : A.nodes.get(z)?.content }")
    # 매크로에서 jump → 그 항목 안으로
    r = pg.evaluate("async () => A.commands.perform('macro', { name: '사과로' })")
    pg.wait_for_timeout(600)
    check("매크로 jump → 찾은 항목 안으로 가요", r["ok"] and zoomText() == "사과 상자", (r, zoomText()))
    # 실행 (⌘/에서 고른 것처럼) → 결과 창이 뜨지 않아요
    pg.evaluate("() => A.view.zoomTo(null)"); pg.wait_for_timeout(500)
    pg.evaluate("() => { A.commands.run('macro:사과로'); }"); pg.wait_for_timeout(1200)
    check("직접 실행해도 가요 · 결과 글 창은 안 떠요", zoomText() == "사과 상자" and pg.locator(".wfx-dialog").count() == 0, (zoomText(), pg.locator(".wfx-dialog").count()))
    # then=copy
    pg.evaluate("() => A.view.zoomTo(null)"); pg.wait_for_timeout(500)
    r = pg.evaluate("async () => A.commands.perform('macro', { name: '사과 주소' })"); pg.wait_for_timeout(400)
    clip = pg.evaluate("() => navigator.clipboard.readText()")
    check("then=copy → 링크 복사 (![항목](주소)), 이동은 안 해요", r["ok"] and clip.startswith("![사과 상자](" + B + "/#") and zoomText() is None, (r, clip, zoomText()))
    # then=list → 예전처럼 목록 글
    r = pg.evaluate("async () => A.commands.perform('macro', { name: '사과 목록' })")
    check("then=list → 찾은 목록 글", r["ok"] and "사과 상자" in r["message"] and zoomText() is None, (r, zoomText()))
    # 매크로 밖(AI 등)에서는 그대로 목록 글
    r = pg.evaluate("async () => A.commands.perform('jump', { query: '사과' })")
    check("매크로 밖에서는 기본이 목록 글", r["ok"] and "1개" in r["message"] and zoomText() is None, (r, zoomText()))
    r = pg.evaluate("async () => A.commands.perform('jump', { query: '사과', then: 'go' })"); pg.wait_for_timeout(500)
    check("then=go는 매크로 밖에서도 가요", r["ok"] and zoomText() == "사과 상자", (r, zoomText()))
    # find → 이 화면에서 펼쳐 커서
    pg.evaluate("() => A.view.zoomTo(null)"); pg.wait_for_timeout(500)
    P({"ops": [{"id": n["id"], "collapsed": 1} for n in requests.post(B + "/api/read", json={"what": "children"}).json()["nodes"]]}); pg.reload(); pg.wait_for_selector("#tree .text")
    pg.evaluate("async () => { const m = await import('/api.js'); window.A = m.apiFor('t'); }"); pg.wait_for_timeout(500)
    r = pg.evaluate("async () => A.commands.perform('macro', { name: '연필 찾기' })"); pg.wait_for_timeout(800)
    cur = pg.evaluate("() => document.activeElement?.closest?.('.text') ? document.activeElement.textContent : document.activeElement?.className")
    check("매크로 find → 화면은 그대로, 펼쳐서 커서", r["ok"] and zoomText() is None and cur == "연필 통" and pg.locator("#tree .text", has_text="연필 통").is_visible(), (r, zoomText(), cur))
    # 못 찾으면 멈춰요
    requests.put(B + "/api/plugin-data/macro/macros", json={"value": [{"name": "없음", "lines": "jump query=없는글자\n"}]})
    r = pg.evaluate("async () => A.commands.perform('macro', { name: '없음' })")
    check("못 찾으면 그 줄에서 멈춰요", not r["ok"] and "찾지 못했어요" in r["message"], r)
    # 매크로 창 '할 일 넣기': then 단추
    pg.evaluate("() => { A.commands.run('macro'); }"); pg.wait_for_timeout(800)
    pg.locator("[data-f=hit]", has_text="새 매크로 만들기").click(); pg.wait_for_selector(".wfx-dialog [data-f=add]", timeout=8000); pg.wait_for_timeout(300)
    pg.click(".wfx-dialog [data-f=add]"); pg.wait_for_timeout(500); pg.keyboard.type("jump"); pg.wait_for_timeout(400); pg.keyboard.press("Enter"); pg.wait_for_timeout(600)
    t = pg.locator(".wfx-dialog").last.inner_text()
    check("넣기 창에 '찾아서 이동하기 · 주소 복사하기' 단추", "찾아서 이동하기" in t and "주소 복사하기" in t, t[:300])
    br.close()

check("페이지 오류 없음", not errors, errors)
print("\n" + ("모두 통과" if not fails else f"실패 {len(fails)}개: {fails}"))
sys.exit(1 if fails else 0)
