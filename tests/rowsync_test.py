"""다시 그릴 때 그대로인 줄은 되써요 (rowsync.js): 바뀐 줄만 새로 만들고, 결과는 처음부터 그린 것과 같고, 보던 자리 · 커서도 그대로. 사용: python3 tests/rowsync_test.py <앱 포트>"""
import base64
import random
import sys
import requests
from playwright.sync_api import sync_playwright

B = f"http://127.0.0.1:{sys.argv[1]}"
N = 1500
fails = []
rnd = random.Random(7)  # 늘 같은 차례로 바꿔서, 틀리면 다시 해 볼 수 있게


def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else f"  {info}"))
    if not ok: fails.append(name)


def apply(*ops):
    r = requests.post(B + "/api/apply", json={"ops": list(ops), "record": False}).json()
    assert not r.get("error"), r
    return r.get("made")


def kids(pid): return [n["id"] for n in requests.post(B + "/api/read", json={"what": "children", "parent": pid, "offset": 0, "limit": 5000}).json()["nodes"]]


# 그려진 것 전부: 깊이 · 항목 · 글의 생김새 · 펼침 단추 · 점 · 첨부
SHAPE = """() => [...document.querySelectorAll('#tree .node')].map((w) => { const q = (s) => w.querySelector(':scope > ' + s);
  let d = 0; for (let p = w.parentElement; p.id !== 'tree'; p = p.parentElement) d++;
  return [d, w.dataset.nid, q('.row > .text').dataset.md ?? '', q('.row > .text').innerHTML, q('.row > .chev').getAttribute('aria-expanded'), q('.row > .bullet').className,
    q('.attach')?.dataset.sig ?? '', q('.attach')?.querySelectorAll('img').length ?? 0, !!q('.children')].join('|'); })"""
MARK = "() => { window.old = new Set(document.querySelectorAll('#tree .node')); }"
FRESH = "() => [...document.querySelectorAll('#tree .node')].filter((x) => !window.old.has(x)).length"
TOP = "(id) => document.querySelector(`#tree .row[data-id='${id}']`)?.getBoundingClientRect().top"
SEEN = "() => +[...document.querySelectorAll('#tree .row')].find((r) => r.getBoundingClientRect().top > 100).dataset.id"

png = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==")
img = requests.post(B + "/api/upload", files={"file": ("p.png", png, "image/png")}).json()["url"]
root = apply({"create": {"parent_id": None, "content": "되쓰기"}})[0]
# 높이가 서로 다른 줄들 (어림한 높이로 맞추면 자리가 튀어요)
apply({"import": {"parent_id": root, "items": [{"depth": 0, "text": f"줄 {i} " + "긴 글 " * (i * 7 % 120)} for i in range(N)]}})
small = apply({"create": {"parent_id": None, "content": "섞기"}})[0]
apply({"import": {"parent_id": small, "items": [{"depth": (0, 1, 2, 1, 0)[i % 5], "text": (f"글 {i}", f"**굵게** {i} #태그", f"![그림]({img})", f"# 제목 {i}")[i % 4]} for i in range(60)]}})

with sync_playwright() as p:
    br = p.chromium.launch(); pg = br.new_page(viewport={"width": 1000, "height": 700}); errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))

    def after(change, pg=pg):
        """change를 하고, 이 창에 반영될 때까지 기다려요"""
        with pg.expect_response(lambda r: "/api/read" in r.url and '"view"' in (r.request.post_data or "")): change()
        pg.wait_for_timeout(1100)  # 그린 뒤 자리를 몇 번 더 맞춰요 (sync.js)

    # ---- 긴 목록: 바뀐 줄만 새로 · 보던 자리 그대로 ----
    pg.goto(f"{B}/#{root}"); pg.wait_for_selector("#tree .row")
    for _ in range(200):
        if pg.evaluate("document.querySelectorAll('#tree .row').length") == N: break
        pg.evaluate("scrollTo(0, document.body.scrollHeight)"); pg.wait_for_timeout(50)
    pg.evaluate("document.querySelectorAll('#tree .row')[900].scrollIntoView()"); pg.wait_for_timeout(500)
    ids = kids(root)
    for name, change, most in (
        ("위쪽에 새 항목", lambda: apply({"create": {"parent_id": root, "position": 2, "content": "새 줄 " * 90}}), 1),
        ("위쪽 항목 지우기", lambda: apply({"id": ids[10], "delete": True}), 1),  # 하나는 '더 보기' 뒤에서 올라온 줄
        ("맨 끝 항목을 맨 앞으로", lambda: apply({"id": ids[-1], "parent_id": root, "position": 0}), 1),
        ("위쪽 항목을 아래로", lambda: apply({"id": ids[20], "parent_id": root, "position": 1300}), 1),
    ):
        seen = pg.evaluate(SEEN); y = pg.evaluate(TOP, seen); pg.evaluate(MARK)
        after(change)
        check(f"{name}: 바뀐 줄만 새로 만들어요", pg.evaluate(FRESH) <= most, pg.evaluate(FRESH))
        moved = pg.evaluate(TOP, seen) - y
        check(f"{name}: 보던 줄이 제자리", abs(moved) < 2, moved)
        got = pg.evaluate("[...document.querySelectorAll('#tree .node')].map((x) => +x.dataset.nid)")
        check(f"{name}: 차례가 맞아요", len(got) >= N - 1 and got == kids(root)[:len(got)], len(got))

    # ---- 내가 고칠 때: 커서 · 자리 그대로 ----
    me = pg.evaluate(SEEN); pg.locator(f"#tree .text[data-id='{me}']").click(); pg.keyboard.type("가나")
    for keys in ("Tab", "Shift+Tab"):
        y = pg.evaluate(TOP, me); pg.evaluate(MARK); pg.keyboard.press(keys); pg.wait_for_timeout(700)
        check(f"{keys}: 그 줄과 부모만 새로", pg.evaluate(FRESH) <= 2, pg.evaluate(FRESH))
        check(f"{keys}: 커서 줄이 제자리", abs(pg.evaluate(TOP, me) - y) < 2)
    pg.keyboard.type("다")
    check("옮긴 뒤에도 커서 자리에 이어 써져요", pg.locator(f"#tree .text[data-id='{me}']").text_content().count("가나다") == 1)
    pg.wait_for_timeout(700)
    y = pg.evaluate(TOP, me)
    after(lambda: apply({"create": {"parent_id": root, "position": 1, "content": "남이 넣음 " * 80}}))
    pg.keyboard.type("라")
    check("쓰는 중에 다른 창이 위에 넣어도 커서 · 자리 그대로", abs(pg.evaluate(TOP, me) - y) < 2 and pg.locator(f"#tree .text[data-id='{me}']").text_content().count("가나다라") == 1)
    pg.wait_for_timeout(700)

    # ---- 섞어서 바꾸기: 되쓴 화면 = 처음부터 그린 화면 ----
    pg.goto(f"{B}/#{small}"); pg.wait_for_selector("#tree .row"); pg.wait_for_timeout(500)
    new = br.new_page(viewport={"width": 1000, "height": 700})
    bad = []
    for step in range(12):
        tree = [small]; inside = {}
        for x in tree:
            inside[x] = kids(x); tree += inside[x]
        def under(x): return [x] + [z for c in inside[x] for z in under(c)]
        ops = []
        for x in rnd.sample(tree[1:], 3):
            to = rnd.choice([t for t in tree if t not in under(x)])
            ops.append(rnd.choice((
                {"id": x, "content": rnd.choice((f"고침 {step}", f"~~줄~~ [링크](https://a.b/{step})", f"![그림]({img}) {step}", "- [ ] 할 일"))},
                {"id": x, "parent_id": to, "position": 0}, {"id": x, "collapsed": rnd.randint(0, 1)},
                {"create": {"parent_id": x, "position": 0, "content": f"새 {step}"}})))
        try: after(lambda: [apply(o) for o in ops])
        except AssertionError: continue  # 앞 바꾸기 때문에 자기 안으로 옮기게 된 것
        new.goto(f"{B}/?n={step}#{small}"); new.wait_for_selector("#tree .row"); new.wait_for_timeout(400)
        a, b = pg.evaluate(SHAPE), new.evaluate(SHAPE)
        if a != b: bad.append((step, ops, [z for z in zip(a, b) if z[0] != z[1]][:2], len(a), len(b)))
    check("어떻게 바꿔도 처음부터 그린 화면과 같아요", not bad, bad[:2])

    # ---- 같은 파일을 여러 항목에서 쓸 때: 새 줄이 카드를 가져갔다 지워지면 남은 줄에 돌아와요 ----
    one = apply({"create": {"parent_id": None, "content": "파일"}})[0]
    apply({"create": {"parent_id": one, "content": f"![소리]({img.replace('.png', '.mp3')})"}})
    pg.goto(f"{B}/#{one}"); pg.wait_for_selector("#tree .att-audio")
    made = []
    after(lambda: made.extend(apply({"create": {"parent_id": one, "content": f"![소리]({img.replace('.png', '.mp3')})"}})))
    after(lambda: apply({"id": made[0], "delete": True}))
    check("지운 뒤 남은 줄에 재생 카드가 있어요", pg.locator("#tree .att-audio").count() == 1, pg.locator("#tree .att-audio").count())
    check("오류 없음", not errs, errs)
    br.close()
print("\n" + ("모두 통과" if not fails else f"실패 {len(fails)}개: {fails}"))
sys.exit(1 if fails else 0)
