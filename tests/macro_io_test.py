"""매크로 내보내기 · 불러오기: 창의 단추로 .json 내려받기(하나 · 모두) · .json/.txt 불러오기 · 같은 이름(둘 다 두기 · 덮어쓰기 · 건너뛰기).
사용: 새 DB 서버를 띄운 뒤 python3 tests/macro_io_test.py [포트]"""
import json, os, sys, tempfile
import requests
from playwright.sync_api import sync_playwright

PORT = sys.argv[1] if len(sys.argv) > 1 else "5101"
B = f"http://127.0.0.1:{PORT}"
fails, errors = [], []
def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else f"  {info}"))
    if not ok: fails.append(name)

U = B + "/api/plugin-data/macro/macros"
requests.put(U, json={"value": [{"name": "가", "lines": "pick level=2+\n", "category": "내 갈래"}, {"name": "나", "lines": "key Mod+Up\n", "keys": "Alt+C"}]})
names = lambda: [m["name"] for m in requests.get(U).json()["value"]]
tmp = tempfile.mkdtemp()

with sync_playwright() as p:
    br = p.chromium.launch(); pg = br.new_page(viewport={"width": 1400, "height": 900}, accept_downloads=True)
    pg.on("pageerror", lambda e: errors.append(str(e)))
    pg.goto(B); pg.wait_for_selector("#tree .text")
    pg.evaluate("async () => { const m = await import('/api.js'); window.A = m.apiFor('t'); }")
    pg.wait_for_timeout(500)
    pg.evaluate("() => { A.commands.run('macro'); }"); pg.wait_for_timeout(800)
    pg.keyboard.type("매크로 고치기"); pg.wait_for_timeout(300); pg.keyboard.press("Enter"); pg.wait_for_timeout(600)
    pg.keyboard.press("1"); pg.wait_for_selector(".wfx-dialog [data-f=more]", timeout=8000); pg.click(".wfx-dialog [data-f=more] summary")
    pg.wait_for_selector(".wfx-dialog [data-f=export]", timeout=8000); pg.wait_for_timeout(300)
    dlg = lambda: pg.locator(".wfx-dialog").last
    msg = lambda: pg.inner_text(".wfx-dialog [data-f=msg]")
    # 내보내기: 고른 것 하나
    pg.click(".wfx-dialog [data-f=export]"); pg.wait_for_timeout(400)
    with pg.expect_download() as d: dlg().locator("button", has_text="‘가’만").click()
    f = os.path.join(tmp, d.value.suggested_filename); d.value.save_as(f); data = json.load(open(f, encoding="utf-8"))
    check("하나만 내보내기 → 가.json", d.value.suggested_filename == "가.json" and data == {"outliner": "macros", "version": 1, "macros": [{"name": "가", "lines": "pick level=2+\n", "category": "내 갈래"}]}, (d.value.suggested_filename, data))
    pg.wait_for_timeout(300)
    # 모두 (단추 글은 빼요)
    pg.click(".wfx-dialog [data-f=export]"); pg.wait_for_timeout(400)
    with pg.expect_download() as d: dlg().locator("button", has_text="모두").click()
    allf = os.path.join(tmp, "all.json"); d.value.save_as(allf); data = json.load(open(allf, encoding="utf-8"))
    check("모두 내보내기 · 단축키는 빼요", [m["name"] for m in data["macros"]] == ["가", "나"] and "keys" not in data["macros"][1], data)
    pg.wait_for_timeout(300)
    def load(path):
        with pg.expect_file_chooser() as fc: pg.click(".wfx-dialog [data-f=import]")
        fc.value.set_files(path); pg.wait_for_timeout(600)
    # 똑같은 것을 불러오면 그대로
    load(allf)
    check("같은 매크로는 그대로", names() == ["가", "나"] and "이미" in msg(), (names(), msg()))
    # 이름이 같고 줄이 다르면 묻기 → 둘 다 두기
    data["macros"][0]["lines"] = "pick level=3\n"; data["macros"].append({"name": "다", "lines": "nocmd x=1\n"})
    json.dump(data, open(allf, "w", encoding="utf-8"), ensure_ascii=False)
    load(allf)
    check("같은 이름 → 묻는 창", "가" in dlg().inner_text() and dlg().locator("button", has_text="둘 다 두기").count() == 1, dlg().inner_text())
    dlg().locator("button", has_text="둘 다 두기").click(); pg.wait_for_timeout(600)
    check("둘 다 두기 → '가 2' · 새 '다'", sorted(names()) == sorted(["가", "가 2", "다", "나"]), names())
    check("틀린 줄이 있는 매크로를 알려요", "다" in msg() and "틀린 순서" in msg(), msg())
    check("불러온 첫 매크로를 창에", pg.input_value(".wfx-dialog [data-f=name]") == "가 2", pg.input_value(".wfx-dialog [data-f=name]"))
    # 덮어쓰기: 단축키는 그대로
    json.dump({"name": "나", "lines": "key Mod+Down\n"}, open(os.path.join(tmp, "one.json"), "w", encoding="utf-8"), ensure_ascii=False)
    load(os.path.join(tmp, "one.json"))
    dlg().locator("button", has_text="덮어쓰기").click(); pg.wait_for_timeout(600)
    na = [m for m in requests.get(U).json()["value"] if m["name"] == "나"]
    check("덮어쓰기 · 단축키 그대로", len(na) == 1 and na[0]["lines"] == "key Mod+Down\n" and na[0].get("keys") == "Alt+C", na)
    # .txt: 파일 이름 = 매크로 이름
    open(os.path.join(tmp, "접기3.txt"), "w", encoding="utf-8").write("// 설명\r\npick level=3+\r\nkey Mod+Up\r\n")
    load(os.path.join(tmp, "접기3.txt"))
    m = [m for m in requests.get(U).json()["value"] if m["name"] == "접기3"]
    check(".txt 불러오기", len(m) == 1 and m[0]["lines"] == "// 설명\npick level=3+\nkey Mod+Up\n", m)
    check("⌘/ 명령으로 생겨요", pg.evaluate("() => A.commands.list().commands.some((c) => c.name === 'macro:접기3')"))
    # 망가진 파일
    open(os.path.join(tmp, "bad.json"), "w").write("{oops")
    load(os.path.join(tmp, "bad.json"))
    check("망가진 JSON은 알려요", "JSON" in msg(), msg())
    check("페이지 오류 없음", not errors, errors)
    br.close()

print("\n" + ("모두 통과" if not fails else f"실패 {len(fails)}개: {fails}"))
sys.exit(1 if fails else 0)
