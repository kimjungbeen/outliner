"""매크로: 창에서 할 일을 골라 순서 만들기(넣기 · 고치기 · 자리 바꾸기 · 빼기) · {선택} · 예전 replace 줄 옮기기.
사용: 새 DB 서버를 띄운 뒤 python tests/macro_test.py [포트]"""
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
P({"ops": [{"import": {"parent_id": None, "position": None, "items": [{"depth": d, "text": t} for d, t in [(0, "사과 보고서"), (1, "보고서 하나"), (1, "둘"), (0, "배")]]}}]})
requests.put(B + "/api/plugin-data/macro/macros", json={"value": [{"name": "태그로", "lines": "each do=replace find={선택} to=\"#{선택}\"\n"}, {"name": "옛", "lines": "replace find=배 to=감\n"}]})
txt = lambda: requests.get(B + "/api/export?format=txt").text.split("\n")[:-1]

with sync_playwright() as p:
    br = p.chromium.launch(); pg = br.new_page(viewport={"width": 1400, "height": 900})
    pg.on("pageerror", lambda e: errors.append(str(e)))
    pg.goto(B); pg.wait_for_selector("#tree .text")
    pg.evaluate("async () => { const m = await import('/api.js'); window.A = m.apiFor('t'); }")
    pg.wait_for_timeout(500)
    # {선택}
    r = pg.evaluate("async () => A.commands.perform('macro:태그로', {})")
    check("{선택}이 있는데 하이라이트가 없으면 멈추고 알려요", not r["ok"] and "{선택}" in r["message"], r)
    pg.locator("#tree .text").first.click()
    pg.evaluate("""() => { const e = document.querySelector('#tree .text'), t = e.firstChild, i = e.textContent.indexOf('보고서'), r = document.createRange(); r.setStart(t, i); r.setEnd(t, i + 3); const s = getSelection(); s.removeAllRanges(); s.addRange(r); }""")
    pg.evaluate("() => A.commands.run('macro:태그로')"); pg.wait_for_timeout(1500)
    check("하이라이트한 글자가 {선택} 자리에", txt()[:2] == ["사과 #보고서", "\t#보고서 하나"], txt())
    r = pg.evaluate("async () => A.commands.perform('macro', { name: '태그로', text: '둘' })")
    check("text=로도 넘겨요", r["ok"] and txt()[2] == "\t#둘", (r, txt()))
    r = pg.evaluate("async () => A.commands.perform('macro', { name: '옛' })")
    lines = requests.get(B + "/api/plugin-data/macro/macros").json()["value"][1]["lines"]
    check("예전 replace 줄은 each do=replace로 옮겨 돌아요", r["ok"] and lines.startswith("each do=replace") and txt()[3] == "감", (r, lines, txt()))
    # "따옴표" 안의 \s 같은 정규식 이스케이프 · 할 것이 없는 줄은 멈추지 않고 넘어가요
    requests.put(B + "/api/plugin-data/macro/macros", json={"value": [{"name": "제목", "lines": 'each do=indent re="^### "\neach do=replace re=^#+ find="^#+\\s*" regex=true\n'}]})
    P({"ops": [{"id": r["id"], "delete": True} for r in requests.post(B + "/api/read", json={"what": "children"}).json()["nodes"]]})
    P({"ops": [{"import": {"parent_id": None, "position": None, "items": [{"depth": 0, "text": t} for t in ["## 가", "나"]]}}]})
    pg.wait_for_timeout(500)
    r = pg.evaluate("async () => A.commands.perform('macro', { name: '제목' })")
    check("\\s는 정규식 그대로 · 할 것 없는 줄은 넘어가요", r.get("ok") and txt() == ["가", "나"], (r, txt()))
    # 매크로 창: 할 일 넣기 → 고르는 목록 → 칸 채우는 창
    pg.evaluate("() => { A.commands.run('macro'); }"); pg.wait_for_timeout(800)
    pg.locator("[data-f=hit]", has_text="새 매크로 만들기").click()
    pg.wait_for_selector(".wfx-dialog [data-f=add]", timeout=8000); pg.wait_for_timeout(300)
    dlg = lambda: pg.locator(".wfx-dialog").last
    lines = lambda: pg.input_value(".wfx-dialog [data-f=lines]")
    steps = lambda: [t.split("\n")[1] for t in pg.locator("[data-f=step]").all_inner_texts()]
    def add(q):
        pg.click(".wfx-dialog [data-f=add]"); pg.wait_for_timeout(500); pg.keyboard.type(q); pg.wait_for_timeout(400); pg.keyboard.press("Enter"); pg.wait_for_timeout(600)
    add("each")
    check("할 일 넣기 → 칸 채우는 창", pg.locator(".wfx-dialog").count() == 2 and dlg().locator("[data-f=do]").count() == 1)
    check("find 칸은 바꾸기를 고를 때만", dlg().locator("[data-f=find]").count() == 0)
    dlg().locator("[data-f=do] button", has_text="찾아 바꾸기").click(); pg.wait_for_timeout(200)
    dlg().locator("[data-f=find]").fill("{선택}"); dlg().locator("[data-f=to]").fill("#{선택}"); pg.wait_for_timeout(200)
    check("하는 일을 쉬운 말로 보여줘요", "찾아 바꾸기 · 찾을 글 {선택}" in dlg().locator("[data-f=pv]").inner_text(), dlg().inner_text()[-200:])
    dlg().locator("[data-f=go]").click(); pg.wait_for_timeout(500)
    check("넣기 → 순서에", lines() == "each do=replace find={선택} to=#{선택}" and len(steps()) == 1, (lines(), steps()))
    pg.click(".wfx-dialog [data-f=more] summary"); pg.wait_for_timeout(200)
    pg.fill(".wfx-dialog [data-f=lines]", "each do=fold level=2+"); pg.wait_for_timeout(300)
    pg.locator(".wfx-dialog [data-f=edit]").first.click(); pg.wait_for_timeout(500)
    check("고치기 → 그 순서의 값이 칸에", dlg().locator("[data-f=level]").input_value() == "2+")
    dlg().locator("[data-f=level]").fill("3"); pg.wait_for_timeout(200); dlg().locator("[data-f=go]").click(); pg.wait_for_timeout(400)
    check("고친 값으로 바뀌어요", lines() == "each do=fold level=3", lines())
    add("들여쓰기")
    check("키는 하는 일 이름으로 골라 바로 들어가요", lines().endswith("\nkey Tab") and steps()[1] == "들여쓰기", (lines(), steps()))
    pg.locator("[data-f=step] [data-f=up]").nth(1).click(); pg.wait_for_timeout(200)
    check("위로 옮기기", lines() == "key Tab\neach do=fold level=3", lines())
    pg.locator("[data-f=step] [data-f=drop]").nth(1).click(); pg.wait_for_timeout(200)
    check("빼기", lines() == "key Tab", lines())
    pg.fill(".wfx-dialog [data-f=lines]", "nocmd\nkey Tab"); pg.wait_for_timeout(300)
    check("틀린 순서는 빨갛게 · 실행은 막아요", "명령은 없어요" in dlg().inner_text() and pg.locator(".wfx-dialog [data-f=run]").is_disabled())
    pg.fill(".wfx-dialog [data-f=lines]", "key Tab"); pg.fill(".wfx-dialog [data-f=name]", "밀기"); pg.click(".wfx-dialog [data-f=save]"); pg.wait_for_timeout(600)
    check("저장하면 ⌘/ 명령이 돼요", pg.evaluate("() => A.commands.list().commands.find((c) => c.name === 'macro:밀기')?.label") == "들여쓰기")
    check("페이지 오류 없음", not errors, errors)
    br.close()

print("\n" + ("모두 통과" if not fails else f"실패 {len(fails)}개: {fails}"))
sys.exit(1 if fails else 0)
