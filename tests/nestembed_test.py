"""임베드 안의 임베드: 몇 겹이든 화면, 자기 자신 · 조상 임베드(자기 반복)만 카드. 사용: python3 tests/nestembed_test.py <앱 포트>"""
import sys
import requests
import _routes  # noqa: F401
from playwright.sync_api import sync_playwright

B = f"http://127.0.0.1:{sys.argv[1]}"
for r in requests.get(B + "/api/children").json().get("nodes", []):
    requests.delete(B + f"/api/nodes/{r['id']}")
add = lambda c, p=None: requests.post(B + "/api/nodes", json={"parent_id": p, "position": None, "content": c}).json()["id"]
c = add("씨")
b = add("비")
a = add("에이")
a1 = add(f"![]({B}/#{b})", a)       # A 안 → B 임베드
b1 = add(f"![]({B}/#{c})", b)       # B 안 → C 임베드 (두 겹째)
c1 = add(f"![]({B}/#{a})", c)       # C 안 → A 임베드: A는 바깥에서 이미 펼쳐 보임 → 카드
selfn = add("나")
s1 = add(f"![]({B}/#{selfn})", selfn)  # 하위에서 자기 위 항목
me = add("")
requests.patch(B + f"/api/nodes/{me}", json={"content": f"![]({B}/#{me})"})  # 자기 자신
fails = []


def check(n, ok, extra=""):
    print(("PASS " if ok else "FAIL ") + n, "" if ok else extra)
    if not ok: fails.append(n)


with sync_playwright() as p:
    br = p.chromium.launch(); pg = br.new_page(viewport={"width": 1100, "height": 900}); errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto(B); pg.wait_for_selector("#tree .text"); pg.wait_for_timeout(800)
    N = lambda root, i: root.locator(f'#tree .node[data-nid="{i}"] > .attach')
    check("자기 자신 임베드 → 카드", N(pg, me).locator(".att-embed").count() == 1 and N(pg, me).locator("iframe").count() == 0)
    check("위 항목 임베드 → 카드", N(pg, s1).locator(".att-embed").count() == 1 and N(pg, s1).locator("iframe").count() == 0)
    N(pg, a1).scroll_into_view_if_needed()
    f1 = pg.frame_locator(f'#tree .node[data-nid="{a1}"] > .attach iframe')
    f1.locator(f'#tree .node[data-nid="{b1}"] > .attach iframe').wait_for(timeout=15000)
    check("한 겹 안의 임베드도 화면 (B 안의 C)", True)
    f2 = f1.frame_locator(f'#tree .node[data-nid="{b1}"] > .attach iframe')
    f2.locator(f'#tree .node[data-nid="{c1}"] > .attach .att-embed').wait_for(timeout=15000)
    check("두 겹 안에서 바깥에 이미 보이는 A를 다시 → 카드", f2.locator(f'#tree .node[data-nid="{c1}"] > .attach iframe').count() == 0)
    check("오류 없음", not errs, str(errs))
    br.close()
print("FAIL" if fails else "PASS", "nestembed_test", fails or "")
sys.exit(1 if fails else 0)
