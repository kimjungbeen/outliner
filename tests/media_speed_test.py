"""재생 속도: 조작부의 속도 칸, 파일마다 기억, 재생 막대로 넘겨도 그대로. 사용: python3 tests/media_speed_test.py <앱 포트>"""
import io
import struct
import sys
import wave
import requests
import _routes  # noqa: F401 — 예전 항목 주소 → /api/read · /api/apply (tests/_routes.py)
from playwright.sync_api import sync_playwright

B = f"http://127.0.0.1:{sys.argv[1]}"
for r in requests.get(B + "/api/children").json().get("nodes", []):
    requests.delete(B + f"/api/nodes/{r['id']}")
buf = io.BytesIO()
with wave.open(buf, "wb") as w:
    w.setnchannels(1); w.setsampwidth(2); w.setframerate(8000); w.writeframes(struct.pack("<h", 0) * 8000 * 5)
up = lambda name, extra=b"": requests.post(B + "/api/upload", files={"file": (name, buf.getvalue() + extra)}).json()["markdown"]  # 내용이 같으면 한 파일이 돼요
add = lambda c, parent=None: requests.post(B + "/api/nodes", json={"parent_id": parent, "position": None, "content": c}).json()["id"]
root = add("목록"); a = add(up("하나.wav"), root); b = add(up("둘.wav", b"\0\0"), root)
fails = []


def check(n, ok, extra=""):
    print(("PASS " if ok else "FAIL ") + n, "" if ok else extra)
    if not ok:
        fails.append(n)


with sync_playwright() as p:
    br = p.chromium.launch(); pg = br.new_page(viewport={"width": 1000, "height": 800}); errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))

    def load():
        pg.goto(B); pg.wait_for_selector(".att-audio .mp-speed"); pg.wait_for_timeout(600)
    load()
    A, S = pg.locator(".att-audio audio").first, pg.locator(".att-audio .mp-speed").first
    rate = lambda el: el.evaluate("e => e.playbackRate")
    check("처음엔 1배", S.input_value() == "1" and rate(A) == 1, S.input_value())
    S.select_option("1.5"); pg.wait_for_timeout(300)
    check("고르면 그 속도로", rate(A) == 1.5, str(rate(A)))
    check("1배가 아니면 켜진 모양", "on" in S.get_attribute("class"))
    check("다른 파일은 그대로 1배", rate(pg.locator(".att-audio audio").nth(1)) == 1)
    load()
    A, S = pg.locator(".att-audio audio").first, pg.locator(".att-audio .mp-speed").first
    check("다시 열어도 그 파일의 속도", rate(A) == 1.5 and S.input_value() == "1.5", f"{rate(A)} {S.input_value()}")
    pg.locator(f'#tree .text[data-id="{root}"]').click(); pg.keyboard.press("ControlOrMeta+/"); pg.wait_for_selector(".cmdl-dlg [data-f=search]"); pg.keyboard.type("play")
    pg.wait_for_selector(".cmdl-row .cmdl-name:text-is('play')"); pg.wait_for_timeout(350); pg.keyboard.press("Enter"); pg.wait_for_selector(".mplayer:not([hidden])"); pg.wait_for_timeout(800)
    check("재생 막대로 틀어도 그 속도", pg.locator(".mplayer .mp-video").evaluate("e => e.playbackRate") == 1.5 and pg.locator(".mplayer .mp-speed").input_value() == "1.5")
    check("페이지 오류 없음", not errs, str(errs))
    br.close()
print("\n" + ("모두 통과" if not fails else f"실패 {len(fails)}개: {fails}"))
sys.exit(1 if fails else 0)
