"""보관함 바꾸기(vault): 쓰던 보관함 · 폴더 고르기 · 새 폴더 · 옮겨 가기 · 새로 시작 · 다시 켜기. 사용: python3 tests/vault_test.py [그림을 남길 폴더]
보관함이 정해진 실행(OUTLINER_DB)은 바꿀 수 없어서, 앱을 임시 폴더에 복사해 스스로 서버를 켜요 (지금 쓰는 보관함은 건드리지 않아요)"""
import os, shutil, subprocess, sys, tempfile, time, requests
import _routes  # noqa: F401
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHOTS = sys.argv[1] if len(sys.argv) > 1 else None
PORT = 5217; B = f"http://127.0.0.1:{PORT}"
tmp = os.path.realpath(tempfile.mkdtemp()); app = os.path.join(tmp, "app"); docs = os.path.join(tmp, "문서"); home = os.path.join(app, "data")
shutil.copytree(os.path.join(ROOT, "src"), os.path.join(app, "src")); shutil.copy(os.path.join(ROOT, "pyproject.toml"), app)
for d in ("일기", "사진", ".숨음"): os.makedirs(os.path.join(docs, d))
env = {k: v for k, v in os.environ.items() if k != "OUTLINER_DB"} | {"OUTLINER_PORT": str(PORT), "OUTLINER_NO_BROWSER": "1", "HOME": tmp}
srv = subprocess.Popen([sys.executable, os.path.join(app, "src/server.py")], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
fails = []
def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else f" {info}"))
    if not ok: fails.append(name)
get = lambda: requests.get(B + "/api/vault").json()
try:
    for _ in range(100):
        try: requests.get(B + "/api/ping", timeout=1); break
        except requests.RequestException: time.sleep(0.1)
    requests.post(B + "/api/nodes", json={"parent_id": None, "content": "옮길 글"})
    with sync_playwright() as p:
        br = p.chromium.launch(); pg = br.new_page(viewport={"width": 1100, "height": 800}); pg.set_default_timeout(8000)
        errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
        f = lambda n: pg.locator(f".wfx-dialog [data-f={n}]")
        def ready(): pg.goto("about:blank"); pg.goto(B); pg.wait_for_selector("#tree .text"); pg.wait_for_timeout(300)
        def run(): pg.evaluate("() => { import('/api.js').then((m) => m.apiFor('t').commands.run('vault')); }"); f("now").wait_for()
        def shot(name):
            if not SHOTS: return
            for tag, w, h, sch in (("pc", 1100, 800, "light"), ("dk", 1100, 800, "dark"), ("ph", 390, 800, "light")):
                pg.set_viewport_size({"width": w, "height": h}); pg.emulate_media(color_scheme=sch); pg.wait_for_timeout(350); pg.screenshot(path=f"{SHOTS}/{tag}-{name}.png")
            pg.set_viewport_size({"width": 1100, "height": 800}); pg.emulate_media(color_scheme="light")
        ready(); run()
        check("처음: 지금 보관함이 보이고 쓰던 곳은 없어요", home in f("now").inner_text() and f("known").count() == 0, f("now").inner_text())
        f("browse").click(); f("cwd").wait_for()
        f("cwd").fill(docs); f("cwd").press("Enter"); pg.wait_for_timeout(400)
        check("경로를 적고 Enter면 그 폴더로 · 숨은 폴더는 빼고", f("dir").all_inner_texts() == ["사진", "일기"], f("dir").all_inner_texts())
        f("hidden").click(); pg.wait_for_timeout(300)
        check("숨은 폴더 보기", f("dir").count() == 3); f("hidden").click(); pg.wait_for_timeout(300)
        shot("browse")
        f("dir").nth(1).click(); pg.wait_for_timeout(300)
        check("폴더를 누르면 안으로", f("cwd").input_value() == os.path.join(docs, "일기"), f("cwd").input_value())
        f("up").click(); pg.wait_for_timeout(300); f("new").click()
        check("새 폴더: 이름을 적어야 쓸 수 있어요", f("pick").is_disabled()); f("name").fill("새 보관함"); f("pick").click()
        f("move").wait_for(); shot("move")
        f("back").click(); f("cwd").wait_for(); f("pick").click(); f("move").click(); f("later").wait_for()
        new = os.path.join(docs, "새 보관함")
        check("뒤로 갔다 와도 적던 새 폴더 그대로 · 옮겨 가기로 정함", get()["next"] == new and get()["move"] is True, get())
        shot("done"); f("later").click(); pg.wait_for_timeout(300)
        run(); check("나중에: 다시 켜면 바뀐다고 알려요", "새 보관함" in f("next").inner_text(), f("next").inner_text()); shot("next")
        f("keep").click(); pg.wait_for_timeout(500)
        check("취소하면 지금 보관함 그대로", get()["next"] is None, get())
        run(); f("known").filter(has_text="새 보관함").click(); f("move").click()
        f("restart").click()
        for _ in range(100):
            time.sleep(0.2)
            try:
                if requests.get(B + "/api/vault", timeout=1).json()["path"] == new: break
            except (requests.RequestException, ValueError): pass
        check("지금 다시 켜기: 글을 옮긴 새 보관함으로", get()["path"] == new and os.path.isfile(os.path.join(new, "app.db")), get())
        pg.wait_for_timeout(2500); pg.wait_for_selector("#tree .text")
        check("화면을 새로 열어 옮긴 글이 보여요", "옮길 글" in pg.inner_text("#tree"))
        # 글이 있는 다른 보관함
        old = os.path.join(docs, "일기"); shutil.copy(os.path.join(new, "app.db"), old)
        ready(); run(); shot("home"); f("browse").click(); f("cwd").wait_for(); f("cwd").fill(docs); f("cwd").press("Enter"); pg.wait_for_timeout(400)
        check("글이 있는 폴더는 '보관함' 표시", "보관함" in f("dir").filter(has_text="일기").inner_text())
        f("dir").filter(has_text="일기").click(); pg.wait_for_timeout(300); f("pick").click(); f("use").wait_for(); shot("use"); f("use").click(); f("later").click()
        check("글이 있는 폴더는 그 글을 써요 (옮기지 않아요)", get()["next"] == old and get()["move"] is False, get())
        run(); f("browse").click(); f("cwd").wait_for(); f("cwd").fill("상대/경로"); f("cwd").press("Enter"); f("error").wait_for()
        check("잘못된 경로는 창 안에서 알려요", f("error").inner_text() != "" and f("cwd").is_visible())
        check("오류 없음", not errs, errs)
        br.close()
finally:
    subprocess.run(["pkill", "-f", os.path.join(app, "src/server.py")])
    srv.terminate(); shutil.rmtree(tmp, True)
print("\n" + ("모두 통과" if not fails else f"실패 {len(fails)}개: {fails}"))
sys.exit(1 if fails else 0)
