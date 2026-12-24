"""압축 파일(.zip) 보기: 첨부 카드 · 폴더째 목록 · 한글(CP949) 이름 · 글 파일 읽기 · 이름 찾기 · 꺼내기(또 누르면 그 항목으로) · 모두 꺼내기 · 파일 넣기로 넣은 ZIP. 사용: python3 tests/zip_test.py <앱 포트>
시험 ZIP은 여기서 만들어요: 회의/회의록.hwp · 회의/메모.txt · 그림/점.png · 그림/깊이/설명.md · 자료.bin · 윈도한글.txt(UTF-8 표시 없이 CP949 이름) · __MACOSX/… (숨겨요)"""
import io, os, sys, zipfile, base64, requests
import _routes  # noqa: F401 — 예전 항목 주소 → /api/read · /api/apply (tests/_routes.py)
from playwright.sync_api import sync_playwright

B = f"http://127.0.0.1:{sys.argv[1]}"
HERE = os.path.dirname(os.path.abspath(__file__))
SHOT = os.environ.get("SHOT_DIR", "")
fails = []
def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else f" {info}"))
    if not ok: fails.append(name)

PNG = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==")
def make_zip():
    b = io.BytesIO()
    cp = "윈도한글.txt".encode("cp949")
    hold = "W" * (len(cp) - 4) + ".txt"  # 같은 길이의 ASCII 이름으로 쓰고 바이트를 바꿔요 (파이썬은 한글 이름에 늘 UTF-8 표시를 달아서)
    with zipfile.ZipFile(b, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("회의/회의록.hwp", open(os.path.join(HERE, "data", "회의록.hwp"), "rb").read())
        z.writestr("회의/메모.txt", "사과 세 개\n둘째 줄")
        z.writestr("그림/점.png", PNG)
        z.writestr("그림/깊이/설명.md", "# 제목")
        z.writestr("자료.bin", b"\x00\x01\x02")
        z.writestr(hold, "윈도에서 만든 글".encode("cp949"))
        z.writestr("__MACOSX/._자료.bin", b"x")
        z.writestr(".DS_Store", b"x")
    return b.getvalue().replace(hold.encode(), cp)

data = make_zip()
check("시험 ZIP의 CP949 이름은 UTF-8 표시가 없어요", any(i.flag_bits & 0x800 == 0 and i.filename.encode("cp437") == "윈도한글.txt".encode("cp949") for i in zipfile.ZipFile(io.BytesIO(data)).infolist()))
u = requests.post(B + "/api/upload", files={"file": ("묶음.zip", data)}).json()
check("올리기: .zip 받아요 · 종류 zip", u.get("url", "").endswith(".zip") and u.get("kind") == "zip", u)
root = requests.post(B + "/api/nodes", json={"parent_id": None, "position": 0, "content": "압축 시험"}).json()["id"]
top = requests.post(B + "/api/nodes", json={"parent_id": root, "content": "위"}).json()["id"]
nz = requests.post(B + "/api/nodes", json={"parent_id": root, "content": u["markdown"]}).json()["id"]
kids = lambda: [n["content"] for n in requests.post(B + "/api/read", json={"what": "children", "parent": root, "limit": 99}).json()["nodes"]]

with sync_playwright() as p:
    br = p.chromium.launch()
    pg = br.new_page(viewport={"width": 1100, "height": 900}, accept_downloads=True)
    errors = []; pg.on("pageerror", lambda e: errors.append(str(e)))
    pg.goto(f"{B}/#{root}"); pg.wait_for_selector(f'#tree .text[data-id="{top}"]')
    c = pg.locator(f'.att-zip[data-url="{u["url"]}"]')
    pg.wait_for_selector(f'.att-zip[data-url="{u["url"]}"] .zip-list', timeout=20000)
    check("카드: 이름 · 파일 6개", "압축 · 묶음" in c.locator(".att-name").inner_text() and c.locator(".zip-info").inner_text().startswith("파일 6개"), c.locator(".zip-info").inner_text())
    names = c.locator(".zip-name").all_inner_texts()
    check("폴더 먼저 · 이름 차례 · 들여쓰기", names == ["그림", "깊이", "설명.md", "점.png", "회의", "메모.txt", "회의록.hwp", "윈도한글.txt", "자료.bin"], names)
    check("__MACOSX · .DS_Store는 숨겨요", not any("MACOSX" in n or "DS_Store" in n for n in names))
    check("CP949 이름도 한글로", "윈도한글.txt" in names)
    how = dict(zip(c.locator(".zip-file").evaluate_all("rs => rs.map(r => r.dataset.path)"), c.locator(".zip-file").evaluate_all("rs => rs.map(r => r.dataset.how)")))
    check("누르면: 볼 수 있는 파일은 꺼내기 · 글은 읽기 · 그 밖은 내려받기", how.get("회의/회의록.hwp") == "open" and how.get("그림/점.png") == "open" and how.get("회의/메모.txt") == "text" and how.get("자료.bin") == "down", how)
    if SHOT: c.screenshot(path=os.path.join(SHOT, "zip-card.png"))
    # 폴더 접기
    c.locator('.zip-dir[data-path="그림/"]').click()
    check("폴더를 누르면 접혀요", c.locator('.zip-file[data-path="그림/점.png"]').count() == 0 and c.locator('.zip-dir[data-path="그림/"]').get_attribute("aria-expanded") == "false")
    c.locator('.zip-dir[data-path="그림/"]').click()
    # 글 파일 읽기
    c.locator('.zip-file[data-path="회의/메모.txt"] .zip-main').click(); pg.wait_for_selector(".att-zip .zip-text")
    check("글 파일은 목록 안에서 읽어요", c.locator(".zip-text").inner_text() == "사과 세 개\n둘째 줄", c.locator(".zip-text").inner_text())
    c.locator('.zip-file[data-path="회의/메모.txt"] .zip-main').click()
    check("다시 누르면 닫혀요", c.locator(".zip-text").count() == 0)
    c.locator('.zip-file[data-path="윈도한글.txt"] .zip-main').click(); pg.wait_for_selector(".att-zip .zip-text")
    check("CP949 글도 한글로", c.locator(".zip-text").inner_text() == "윈도에서 만든 글", c.locator(".zip-text").inner_text())
    # 내려받기
    with pg.expect_download() as dl:
        c.locator('.zip-file[data-path="자료.bin"] .zip-main').click()
    d = dl.value
    check("열 수 없는 파일은 내려받아요 (이름 · 내용 그대로)", d.suggested_filename == "자료.bin" and open(d.path(), "rb").read() == b"\x00\x01\x02", d.suggested_filename)
    # 이름 찾기
    c.locator('.att-pdfhead button[aria-label^="압축 안에서 이름 찾기"]').click()
    c.locator(".att-pdffindq").fill("회의"); pg.wait_for_timeout(400)
    check("찾기: 경로에 그 말이 든 파일만", c.locator(".zip-name").all_inner_texts() == ["회의", "메모.txt", "회의록.hwp"] and c.locator(".att-pdffindn").inner_text() == "2개", c.locator(".zip-name").all_inner_texts())
    c.locator(".att-pdffindq").press("Escape")
    check("Esc로 찾기 닫기 · 목록 모두", c.locator(".zip-file").count() == 6)
    # 꺼내기
    before = len(kids())
    c.locator('.zip-file[data-path="회의/회의록.hwp"] .zip-main').click()
    pg.wait_for_selector(".att-hwp", timeout=20000); pg.wait_for_timeout(300)
    ks = kids()
    check("꺼내기: 바로 아래 새 항목 · 한글 보기가 열려요", len(ks) == before + 1 and ks[ks.index(u["markdown"]) + 1].startswith("![회의록](/files/") and ks[-1].endswith(".hwp)"), ks)
    c.locator('.zip-file[data-path="회의/회의록.hwp"] .zip-main').click(); pg.wait_for_timeout(800)
    check("또 누르면 새로 만들지 않고 그 항목으로", len(kids()) == before + 1, kids())
    pg.keyboard.press("Escape"); pg.keyboard.press("Control+z" if sys.platform != "darwin" else "Meta+z"); pg.wait_for_timeout(600)
    # 모두 꺼내기
    n0 = len(kids())
    c.locator('.att-pdfhead button[aria-label^="모두 꺼내기"]').click(); pg.wait_for_timeout(1500)
    ks = kids()
    added = [k for k in ks if "/files/" in k and k != u["markdown"]]
    check("모두 꺼내기: 볼 수 있는 파일(한글 · 그림)만 항목으로", any(k.endswith(".hwp)") for k in added) and any(k.endswith(".png)") for k in added) and not any(k.endswith((".txt)", ".bin)", ".md)")) for k in added), added)
    # 파일 넣기(끌어놓기 · 고르기)로 넣은 백업이 아닌 ZIP → 풀지 않고 압축 첨부로
    pg.click(f'#tree .text[data-id="{top}"]')
    pg.set_input_files("#importfile", files=[{"name": "둘째.zip", "mimeType": "application/zip", "buffer": data}])
    pg.wait_for_timeout(1500)
    check("파일 넣기로 넣은 ZIP은 압축 카드로", any(k.startswith("![둘째](/files/") and k.endswith(".zip)") for k in kids()), kids())
    check("페이지 오류 없음", not errors, errors)
    br.close()

print(f"\n{'모두 통과' if not fails else f'실패 {len(fails)}개'}")
sys.exit(1 if fails else 0)
