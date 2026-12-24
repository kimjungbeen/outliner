"""설정(단축키 · 명령 자리 ★ 막대 글자 태그 메뉴 · 매크로)을 파일 하나로: export로 받아 import로 넣기 (있던 것에 더하기 · 같은 이름 · 매크로 파일 · 보통 JSON은 그대로 항목으로).
사용: 새 DB 서버를 띄운 뒤 python tests/settings_io_test.py [포트]"""
import json, sys
import requests
from playwright.sync_api import sync_playwright

B = f"http://127.0.0.1:{sys.argv[1] if len(sys.argv) > 1 else '5101'}"
fails, errors = [], []
def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else f"  {info}"))
    if not ok: fails.append(name)
get = lambda k: requests.get(f"{B}/api/plugin-data/{k}").json()["value"]
put = lambda k, v: requests.put(f"{B}/api/plugin-data/{k}", json={"value": v})
names = lambda: [m["name"] for m in get("macro/macros")]
MAC = [{"name": "접기", "keys": "Alt+C", "lines": "pick level=2+\nkey Mod+Up\n"}, {"name": "할 일로", "lines": "todo", "category": "내 것"}]
KEYS = {"map": {"Ctrl+Alt+J": "todo", "Ctrl+Alt+M": "macro:할 일로"}, "off": ["export"]}
PLACES = {"favs": ["todo", "find"], "bar": {"bold": True, "join": False}, "text": {"todo": True}, "tag": {"jump": False}, "menu": [["todo", True], ["vault", False]]}
def put_places(v):
    for k, x in v.items(): put(f"core/cmd_{k}", x)
places = lambda: {k: get(f"core/cmd_{k}") for k in PLACES}
EMPTY = {"favs": [], "bar": {}, "text": {}, "tag": {}, "menu": []}

with sync_playwright() as p:
    br = p.chromium.launch(); pg = br.new_page(viewport={"width": 1200, "height": 800})
    pg.on("pageerror", lambda e: errors.append(str(e)))
    put("macro/macros", MAC); put("core/cmd_keys", KEYS); put_places(PLACES)
    def load(): pg.goto(B); pg.reload(); pg.wait_for_selector("#tree .text"); pg.wait_for_timeout(600)
    WIN = ".wfx-dialog"
    def give(name, data): pg.set_input_files("#importfile", {"name": name, "mimeType": "application/json", "buffer": json.dumps(data).encode()}); pg.wait_for_timeout(500)
    def go(): pg.locator(f"{WIN} button", has_text="가져오기").last.click(); pg.wait_for_timeout(700)
    load()
    pg.locator("#tree .text").first.click(); pg.keyboard.press("Control+/"); pg.wait_for_timeout(300); pg.keyboard.type("export"); pg.wait_for_timeout(200); pg.keyboard.press("Enter"); pg.wait_for_timeout(400)
    with pg.expect_download() as dl: pg.keyboard.type("단축키"); pg.wait_for_timeout(300); pg.keyboard.press("Enter")
    data = json.load(open(dl.value.path(), encoding="utf-8")); pg.wait_for_timeout(300)
    check("파일에 단축키 · 명령 자리 · 매크로가 모두", data["outliner"] == "settings" and data["shortcuts"] == KEYS and data["places"] == PLACES and sorted(data["macros"], key=lambda m: m["name"]) == sorted(MAC, key=lambda m: m["name"]), data)
    check("몇 개인지 알려요", "단축키 3개" in pg.inner_text("#toast") and "매크로 2개" in pg.inner_text("#toast"), pg.inner_text("#toast"))

    # 다른 기기인 것처럼: 다른 단축키 · 다른 매크로가 있는 곳에
    put("macro/macros", [{"name": "내 매크로", "lines": "bold"}, {"name": "할 일로", "lines": "bold"}])
    put("core/cmd_keys", {"map": {"Ctrl+Alt+K": "todo", "Ctrl+Alt+B": "bold", "Ctrl+Alt+M": "italic"}, "off": ["sort"]}); put_places({"favs": ["find", "sort"], "bar": {"join": True, "sort": False}, "text": {}, "tag": {}, "menu": [["jump", False]]}); load()
    rows = pg.locator("#tree .text").count(); give("s.json", data)
    t = pg.inner_text(WIN)
    check("무엇이 들었는지 보여요 · 항목으로 넣지 않아요", "단축키 3개" in t and "매크로 2개" in t and "이름이 같은 매크로 1개" in t and pg.locator("#tree .text").count() == rows, t)
    go(); k = get("core/cmd_keys")
    check("단축키: 같은 명령 · 조합은 파일 것 · 나머지는 그대로", k["map"] == {"Ctrl+Alt+B": "bold", **KEYS["map"]} and sorted(k["off"]) == ["export", "sort"], k)
    check("명령 자리: ★은 더하고 · 같은 명령은 파일 것 · 나머지는 그대로", places() == {"favs": ["find", "sort", "todo"], "bar": {"join": False, "sort": False, "bold": True}, "text": {"todo": True}, "tag": {"jump": False}, "menu": [["jump", False], ["todo", True], ["vault", False]]}, places())
    bar = pg.inner_text("#menubar") if pg.locator("#menubar").count() else pg.inner_text("body").split("\n시작하기")[0]
    check("새로고침하지 않아도 메뉴바가 바뀌어요", "todo" in bar and "vault" not in bar and "jump" not in bar, bar)
    check("매크로: 있던 것에 더하고 겹치면 둘 다", sorted(names()) == sorted(["내 매크로", "할 일로", "할 일로 2", "접기"]), names())
    pg.locator("#tree .text").first.click(); before = pg.locator("#tree .text").first.inner_text(); pg.keyboard.press("Control+Alt+j"); pg.wait_for_timeout(700)
    check("새로고침하지 않아도 단축키가 돼요", "[ ]" in requests.get(B + "/api/export?format=txt").text.split("\n")[0], before)
    pg.keyboard.press("Control+/"); pg.wait_for_timeout(400)
    check("새로고침하지 않아도 매크로가 목록에", pg.locator(".cmdl-row[data-name='macro:접기']").count() == 1 and pg.locator(".cmdl-row[data-name='macro:할 일로 2']").count() == 1); pg.keyboard.press("Escape"); pg.wait_for_timeout(300)

    # 덮어쓰기 · 하나만 고르기 · 취소
    put("macro/macros", [{"name": "할 일로", "lines": "bold"}]); put("core/cmd_keys", {"map": {}, "off": []}); put_places(EMPTY); load()
    give("s.json", data); pg.keyboard.press("Escape"); pg.wait_for_timeout(500)
    check("취소하면 그대로", names() == ["할 일로"] and get("core/cmd_keys") == {"map": {}, "off": []})
    give("s.json", data); pg.locator(f"{WIN} label", has_text="단축키 3개").click(); pg.locator(f"{WIN} label", has_text="명령 자리").click(); pg.locator(f"{WIN} button", has_text="덮어쓰기").click(); go()
    check("매크로만 · 덮어쓰기", {m["name"]: m["lines"] for m in get("macro/macros")} == {m["name"]: m["lines"] for m in MAC} and get("core/cmd_keys")["map"] == {} and places() == EMPTY, (get("macro/macros"), get("core/cmd_keys")))
    give("예전.json", {k: v for k, v in data.items() if k != "places"}); check("명령 자리가 없는 예전 파일도", "단축키 3개" in pg.inner_text(WIN) and "명령 자리" not in pg.inner_text(WIN)); pg.keyboard.press("Escape"); pg.wait_for_timeout(500)
    # 매크로 창에서 내보낸 파일 · 보통 JSON
    give("매크로.json", {"outliner": "macros", "version": 1, "macros": [{"name": "굵게", "lines": "bold"}]}); go()
    check("매크로 창에서 내보낸 파일도", "굵게" in names(), names())
    give("이상한.json", {"outliner": "settings", "shortcuts": {"map": {"Ctrl+Alt+Q": 3}, "off": "x"}, "places": {"favs": 3, "bar": {"bold": "켬"}, "menu": [1, ["x"]]}, "macros": [{"name": 1}, None]})
    check("쓸 것이 없는 파일은 알려요", "없어요" in pg.inner_text("#toast") and pg.locator(WIN).count() == 0, pg.inner_text("#toast"))
    give("글.json", [{"content": "보통 항목"}]); pg.wait_for_timeout(500)
    check("보통 JSON은 예전처럼 항목으로", "보통 항목" in requests.get(B + "/api/export?format=txt").text)
    check("페이지 오류 없음", not errors, errors)
    br.close()
print("\n" + ("모두 통과" if not fails else f"실패 {len(fails)}개: {fails}"))
sys.exit(1 if fails else 0)
