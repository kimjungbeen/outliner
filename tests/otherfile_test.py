"""보기로 열 수 없는 파일도 첨부로: 이름 · 크기 · 내려받기 카드. 사용: python3 tests/otherfile_test.py <앱 포트>
.key · 확장자 없는 파일 · 이상한 확장자 → .bin으로 저장(브라우저가 열지 않고 내려받아요), 글의 [이름]에 원래 이름(확장자 포함)"""
import os, sys, tempfile, requests
import _routes  # noqa: F401
from playwright.sync_api import sync_playwright

B = f"http://127.0.0.1:{sys.argv[1]}"
SHOT = os.environ.get("SHOT_DIR", "")
fails = []
def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else f" {info}"))
    if not ok: fails.append(name)

raw = os.urandom(3000)
u = requests.post(B + "/api/upload", files={"file": ("발표 자료.key", raw)}).json()
check("올리기: 보기가 없는 .key도 받아요 (kind file · .bin)", u.get("kind") == "file" and u.get("url", "").endswith(".bin"), u)
check("글: ![원래 이름.key](…) — 느낌표(보기 카드)", u.get("markdown", "").startswith("![발표 자료.key](/files/"), u)
r = requests.get(B + u["url"])
check("파일은 그대로 · application/octet-stream", r.content == raw and r.headers.get("Content-Type", "").startswith("application/octet-stream"), r.headers.get("Content-Type"))
n = requests.post(B + "/api/upload", files={"file": ("README", b"hello")}).json()
check("확장자 없는 파일도", n.get("url", "").endswith(".bin") and n["markdown"].startswith("![README]("), n)
w = requests.post(B + "/api/upload", files={"file": ("이상.확장자임", b"x")}).json()
check("한글 · 긴 확장자도", w.get("url", "").endswith(".bin") and w["markdown"].startswith("![이상.확장자임]("), w)

root = requests.post(B + "/api/nodes", json={"parent_id": None, "position": 0, "content": "파일 시험"}).json()["id"]
top = requests.post(B + "/api/nodes", json={"parent_id": root, "content": "여기"}).json()["id"]
nid = requests.post(B + "/api/nodes", json={"parent_id": root, "content": u["markdown"]}).json()["id"]
requests.post(B + "/api/nodes", json={"parent_id": root, "content": n["markdown"]})
name = u["url"].split("/")[-1]
d = requests.get(B + f"/api/attachments/download?names={name}")
cd = d.headers.get("Content-Disposition", "")
check("내려받기 이름은 원래 이름 (.bin 안 붙음)", "%EB%B0%9C%ED%91%9C%20%EC%9E%90%EB%A3%8C.key" in cd and ".bin" not in cd, cd)
d2 = requests.get(B + f"/api/attachments/download?names={n['url'].split('/')[-1]}")
check("확장자 없던 파일은 .bin으로 받아요", "README.bin" in d2.headers.get("Content-Disposition", ""), d2.headers.get("Content-Disposition"))
lst = requests.get(B + "/api/attachments").json()["files"]
check("첨부 관리 목록: 종류 file", any(f["name"] == name and f["kind"] == "file" for f in lst))

with sync_playwright() as p:
    br = p.chromium.launch(executable_path="/opt/pw-browsers/chromium") if os.path.exists("/opt/pw-browsers/chromium") else p.chromium.launch()
    pg = br.new_page(viewport={"width": 1100, "height": 800}, accept_downloads=True)
    errors = []; pg.on("pageerror", lambda e: errors.append(str(e)))
    pg.goto(f"{B}/#{root}"); pg.wait_for_selector(f'#tree .text[data-id="{top}"]')
    card = pg.locator(f'#tree .node[data-nid="{nid}"] .att-file')
    card.wait_for(timeout=5000)
    check("카드: 이름", card.locator(".att-name").inner_text() == "발표 자료.key", card.locator(".att-name").inner_text())
    pg.wait_for_function(f"document.querySelector('#tree .node[data-nid=\"{nid}\"] .att-filesize').textContent !== ''", timeout=5000)
    check("카드: 크기 (3 KB)", card.locator(".att-filesize").inner_text() == "3 KB", card.locator(".att-filesize").inner_text())
    with pg.expect_download() as dl:
        card.locator('button[aria-label="내려받기"]').click()
    check("카드: 내려받기 → 원래 이름", dl.value.suggested_filename == "발표 자료.key", dl.value.suggested_filename)
    if SHOT: pg.locator(f'#tree .node[data-nid="{nid}"]').screenshot(path=os.path.join(SHOT, "file-card.png"))

    # 파일 고르기 · 끌어놓기: 거절하지 않고 첨부로
    tmp = tempfile.mkdtemp(); f1 = os.path.join(tmp, "설계.dwg"); open(f1, "wb").write(b"AC1032" + b"0" * 100)
    pg.click(f'#tree .text[data-id="{top}"]')
    pg.set_input_files("#importfile", [f1]); pg.wait_for_timeout(1500)
    check("파일 고르기: .dwg도 파일 카드로", pg.locator(".att-file .att-name", has_text="설계.dwg").count() == 1, pg.eval_on_selector_all(".att-name", "els => els.map(e => e.textContent)"))
    pg.evaluate("""() => { const dt = new DataTransfer(); dt.items.add(new File([new Uint8Array([1, 2, 3])], '모델.blend'));
        document.querySelector('#tree .row .text').dispatchEvent(new DragEvent('drop', {dataTransfer: dt, bubbles: true, cancelable: true})); }""")
    pg.wait_for_timeout(1500)
    check("끌어놓기: .blend도 파일 카드로", pg.locator(".att-file .att-name", has_text="모델.blend").count() == 1, pg.inner_text("#toast"))
    check("넣을 수 없다는 안내가 없어요", "넣을 수 없" not in pg.inner_text("#toast") and "첨부할 수 없" not in pg.inner_text("#toast"), pg.inner_text("#toast"))
    check("페이지 오류 없음", not errors, errors)
    br.close()

print(f"\n{'실패 ' + str(len(fails)) + '개: ' + ', '.join(fails) if fails else '모두 통과'}")
sys.exit(1 if fails else 0)
