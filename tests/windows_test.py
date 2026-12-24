"""python -m outliner(src/__main__.py) · 여러 창 · 다른 사이트 요청 막기 테스트. 사용: python3 tests/windows_test.py   (스스로 서버를 켜고 꺼요)"""
import os
import signal
import subprocess
import sys
import tempfile
import time
import requests
import _routes  # noqa: F401 — 예전 항목 주소 → /api/read · /api/apply (tests/_routes.py)
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
fails = []


def check(name, cond, extra=""):
    print(("PASS " if cond else "FAIL ") + name, "" if cond else extra)
    if not cond:
        fails.append(name)


tmp = tempfile.mkdtemp()
env = dict(os.environ, OUTLINER_DB=os.path.join(tmp, "app.db"), CODESPACE_NAME="test-name")
PORT = 5461
B = f"http://127.0.0.1:{PORT}"
owner = subprocess.Popen([sys.executable, "src/__main__.py", "--port", str(PORT)], cwd=HERE, env=env, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True)
first = ""
first = owner.stdout.readline().strip()  # 맨 앞 줄 = 접속 주소
check("1) 서버 켜짐 · 맨 앞에 접속 주소", first == f"▶ 접속: {B}", first)
for _ in range(100):  # 주소를 먼저 보여 주고 서버를 켜요 → 받을 때까지 잠깐
    try: info = requests.get(B + "/api/ping").json(); break
    except requests.ConnectionError: time.sleep(0.05)
check("ping: 이 앱 + DB 경로", info["app"] == "outliner" and info["db"].endswith("app.db"), str(info))

again = subprocess.run([sys.executable, "src/__main__.py", "--port", str(PORT)], cwd=HERE, env=env, capture_output=True, text=True, timeout=30)
check("2) 한 번 더 실행 → 새 서버 없이 주소 · PID만", again.stdout.strip() == f"이미 켜져 있어요 — 접속: {B} (PID {owner.pid} · 끄기: kill {owner.pid})", again.stdout + again.stderr)
other = subprocess.run([sys.executable, "src/__main__.py", "--port", str(PORT)], cwd=HERE, env=dict(env, OUTLINER_DB=os.path.join(tmp, "other", "app.db")), capture_output=True, text=True, timeout=30)
check("   다른 보관함으로 같은 포트 → 포트를 바꾸지 않고 PID와 함께 알려 주고 끝", other.returncode != 0 and f"PID {owner.pid}" in other.stderr and "kill" in other.stderr and not requests.get(B + "/api/ping").json()["db"].endswith(os.path.join("other", "app.db")), other.stdout + other.stderr)

# 다른 사이트에서 온 요청 막기
r = requests.post(B + "/api/nodes", json={"parent_id": None, "content": "x"}, headers={"Origin": "https://evil.example"})
check("3) 다른 Origin의 쓰기 요청 → 403", r.status_code == 403, str(r.status_code))
r = requests.post(B + "/api/import/db", files={"file": ("x.db", b"x")}, data={"mode": "replace"}, headers={"Sec-Fetch-Site": "cross-site"})
check("   다른 사이트 폼(통째로 바꾸기) → 403", r.status_code == 403, str(r.status_code))
r = requests.get(B + "/api/children", headers={"Host": "evil.example:5461"})
check("   다른 이름(Host)으로 접속 → 403", r.status_code == 403, str(r.status_code))
PUB, LOC = f"test-name-{PORT}.app.github.dev", f"localhost:{PORT}"
for h, o in [(PUB, "https://" + PUB), (PUB, "http://" + LOC), (LOC, "https://" + PUB)]:
    r = requests.post(B + "/api/nodes", json={"parent_id": None, "content": "ok"}, headers={"Host": h, "Origin": o})
    check(f"   Codespace 주소로 접속 → 됨 (Host {h} · Origin {o})", r.status_code == 200, str(r.status_code))
for h, o in [(PUB, "https://evil.example"), (PUB, "http://localhost:9999"), ("other-name-5461.app.github.dev", "https://other-name-5461.app.github.dev")]:
    r = requests.post(B + "/api/nodes", json={"parent_id": None, "content": "x"}, headers={"Host": h, "Origin": o})
    check(f"   남의 주소 → 403 (Host {h} · Origin {o})", r.status_code == 403, str(r.status_code))
r = requests.post(B + "/api/nodes", json={"parent_id": None, "content": "ok"}, headers={"Origin": B})
check("   같은 주소의 요청은 그대로", r.status_code == 200, str(r.status_code))

with sync_playwright() as p:
    br = p.chromium.launch()
    ctx = br.new_context(viewport={"width": 1000, "height": 700})
    page = ctx.new_page()
    errors = []; page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(B); page.wait_for_selector("#tree .text"); page.wait_for_timeout(500)
    check("4) 창 1개 → clients 1", requests.get(B + "/api/ping").json()["clients"] == 1)
    page.locator("#tree .text").first.click()
    with ctx.expect_page() as pop:
        page.evaluate("window.open(location.origin + '/', '_blank', 'popup')")  # 새 창 (예전 new-window 명령이 하던 것)
    w2 = pop.value; w2.wait_for_selector("#tree .text"); w2.wait_for_timeout(500)
    check("5) '새 창' → 같은 서버의 창이 하나 더 (실시간 연결은 브라우저당 하나)", w2.url.startswith(B) and requests.get(B + "/api/ping").json()["clients"] == 1, w2.url)
    page.locator("#tree .text").first.click(); page.keyboard.press("End"); page.keyboard.type(" 동기화"); page.wait_for_timeout(1500)
    check("   두 창이 실시간 반영", "동기화" in w2.inner_text("#tree"))
    page.close()
    for _ in range(30):  # 닫힌 창의 연결은 서버가 알아채는 데 몇 초 걸려요 (그동안은 잠깐 2)
        time.sleep(0.5)
        if requests.get(B + "/api/ping").json()["clients"] == 1: break
    check("6) 첫 창(연결 담당)을 닫아도 다른 창이 이어받아요", requests.get(B + "/api/ping").json()["clients"] == 1)
    w2.locator("#tree .text").first.click(); w2.keyboard.press("End"); w2.keyboard.type("!"); w2.wait_for_timeout(300)
    requests.post(B + "/api/nodes", json={"parent_id": None, "position": 0, "content": "밖에서 추가"}); w2.wait_for_timeout(1500)
    check("   이어받은 뒤에도 실시간 반영", "밖에서 추가" in w2.inner_text("#tree"))
    check("페이지 오류 없음", not errors, str(errors))
    w2.close(); br.close()

time.sleep(8)
check("7) 창을 모두 닫아도 서버는 그대로 (끄기는 Ctrl+C)", owner.poll() is None and requests.get(B + "/api/ping").ok)
owner.send_signal(signal.SIGINT)
try:
    owner.wait(timeout=10)
except subprocess.TimeoutExpired:
    owner.kill()
check("8) Ctrl+C로 꺼짐", owner.returncode is not None)

print("\n" + ("모두 통과" if not fails else f"실패 {len(fails)}개: {fails}"))
sys.exit(1 if fails else 0)
