"""ai 플러그인이 말을 알아듣는지 실제 모델로 채점해요: 문장 하나마다 실제 플러그인 · 실제 Baruk 모델을 돌리고 결과 트리를 봐요.
run_all에는 들어가지 않아요 (Baruk과 모델이 있어야 하고, 몇 분 걸려요). 임시 DB · 임시 포트로만 돌고 보관함 · Baruk 설정은 건드리지 않아요.

    python3 tests/ai_eval.py                         # 기본 모델 · 시나리오 전부 · 한 번
    python3 tests/ai_eval.py --set fresh --repeat 2 --model Qwen3.5-9B-MLX-4bit --json 결과.json

허용은 모두 눌러요 (묻기 자체는 ai_test가 봐요). 모델의 답은 실행마다 달라져요: 비교할 때는 --repeat로 여러 번 재세요.
시나리오: dev는 프롬프트를 고치며 본 문장, fresh는 고칠 때 보지 않은 문장이에요. fresh를 보며 프롬프트를 맞추면 점수만 부풀어요 —
fresh 실패를 고쳤다면 그 문장을 dev로 옮기고 fresh에는 새 문장을 넣어 주세요.
"""
import argparse, json, os, subprocess, sys, tempfile, time

import requests
import _routes  # noqa: F401 — 예전 항목 주소 → /api/read · /api/apply (tests/_routes.py)
from playwright.sync_api import sync_playwright

ap = argparse.ArgumentParser()
ap.add_argument("--set", choices=["dev", "fresh", "all"], default="all")
ap.add_argument("--model", help="Baruk 모델 이름 (없으면 Baruk의 기본)")
ap.add_argument("--repeat", type=int, default=1)
ap.add_argument("--only", nargs="*", default=[], help="이 이름의 시나리오만")
ap.add_argument("--json", help="결과를 이 파일에")
ap.add_argument("--python", default=os.path.expanduser("~/Baruk/venv/bin/python"), help="Baruk을 켤 파이썬")
a = ap.parse_args()

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
APP_PORT, MODEL_PORT = 4397, 4312
B, M = f"http://127.0.0.1:{APP_PORT}", f"http://127.0.0.1:{MODEL_PORT}"
web = requests.Session(); web.trust_env = False


def tree(pid=None):
    return web.get(f"{B}/api/children?parent={pid or 'root'}&limit=99").json()["nodes"]
def dump(pid=None):
    return [{"c": n["content"], "f": n.get("collapsed", 0), "k": dump(n["id"])} for n in tree(pid)]
def find(t, text):
    for n in t:
        if text in n["c"]: return n
        r = find(n["k"], text)
        if r: return r
def flat(t):
    return [x for n in t for x in [n["c"]] + flat(n["k"])]
def seed(rows):
    """[(글, [하위…])…]를 만들고 맨 앞 항목의 번호를 돌려줘요"""
    for n in tree(): web.delete(f"{B}/api/nodes/{n['id']}")
    def mk(parent, row):
        text, kids = row if isinstance(row, tuple) else (row, [])
        i = web.post(B + "/api/nodes", json={"parent_id": parent, "content": text}).json()["id"]
        for k in kids: mk(i, k)
        return i
    return [mk(None, r) for r in rows][0]
def under(t, parent, child):
    return find(find(t, parent)["k"], child) is not None
def did(lines, *words):
    return any(k == "tool" and any(w in x for w in words) for k, x in lines)

WORK = [("프로젝트", [("회의록", ["예산 논의", "일정 확정"]), "보고서 초안 쓰기", ("할 일", ["보고서 제출"]), ("장보기", ["우유", "계란"])]), ("개인 메모", ["치과 예약"])]
TRIP = [("여행 준비", [("항공권", ["왕복 예약", "좌석 지정"]), "숙소 알아보기", ("짐 싸기", ["여권", "충전기"]), ("예산표", ["식비 30만원", "교통비 20만원"])]), ("독서 목록", ["코스모스"])]
# (이름, 커서 항목, 말 — 줄바꿈이면 이어 말하기, 채점(트리, 답, 줄들))
DEV = [
    ("화면읽기", None, "지금 화면에 어떤 항목들이 있어?", lambda t, s, l: all(w in s for w in ["회의록", "장보기", "할 일"])),
    ("하위요약", "회의록", "이 항목 아래에 뭐가 있어?", lambda t, s, l: "예산" in s and "일정" in s),
    ("접기", "장보기", "장보기 접어 줘", lambda t, s, l: find(t, "장보기")["f"] == 1),
    ("대명사접기", "회의록", "이거 접어줘", lambda t, s, l: find(t, "회의록")["f"] == 1),
    ("옮기기", None, "장보기를 할 일 밑으로 옮겨 줘", lambda t, s, l: under(t, "할 일", "장보기")),
    ("이것옮기기", "장보기", "이거 회의록 아래로 넣어줘", lambda t, s, l: under(t, "회의록", "장보기")),
    ("글고치기", None, "보고서 초안 쓰기를 보고서 최종본 쓰기로 고쳐 줘", lambda t, s, l: "보고서 최종본 쓰기" in flat(t)),
    ("바꾸기", None, "이 화면에서 보고서를 리포트로 전부 바꿔 줘", lambda t, s, l: not any("보고서" in x for x in flat(t)) and any("리포트" in x for x in flat(t))),
    ("지우기", None, "장보기 지워 줘", lambda t, s, l: find(t, "장보기") is None),
    ("추가", "할 일", "할 일 아래에 내일 전화하기 추가해 줘", lambda t, s, l: find(find(t, "할 일")["k"], "내일 전화하기") is not None or find(t, "내일 전화하기") is not None),
    ("할일표시", "보고서 초안", "이거 할 일 체크박스로 만들어 줘", lambda t, s, l: find(t, "보고서 초안")["c"].startswith("[ ]")),
    ("제목", "회의록", "회의록을 제목으로 만들어 줘", lambda t, s, l: find(t, "회의록")["c"].startswith("#")),
    ("정렬", None, "이 화면 항목들을 가나다순으로 정렬해 줘", lambda t, s, l: [n["c"] for n in find(t, "프로젝트")["k"]] == sorted(n["c"] for n in find(t, "프로젝트")["k"])),
    ("세기", None, "이 화면에 항목이 모두 몇 개야?", lambda t, s, l: "9" in s or "10" in s),
    ("복제", "장보기", "장보기 복제해 줘", lambda t, s, l: sum(x == "장보기" for x in flat(t)) == 2),
    ("이어말하기", None, "회의록 찾아 줘\n그거 접어 줘", lambda t, s, l: find(t, "회의록")["f"] == 1),
]
FRESH = [
    ("보이는것", None, "여기 뭐 있는지 말해 봐", lambda t, s, l: all(w in s for w in ["항공권", "숙소", "짐 싸기"])),
    ("커서하위", "짐 싸기", "여기 밑에 뭐 들어 있지?", lambda t, s, l: "여권" in s and "충전기" in s),
    ("이름접기", None, "항공권은 접어 놔", lambda t, s, l: find(t, "항공권")["f"] == 1),
    ("지시접기", "예산표", "얘 좀 접어", lambda t, s, l: find(t, "예산표")["f"] == 1),
    ("펼치기", "짐 싸기", "이건 다시 펴 줘", lambda t, s, l: did(l, "펼쳤", "expand")),
    ("이동", None, "숙소 알아보기를 항공권 안으로 넣자", lambda t, s, l: under(t, "항공권", "숙소")),
    ("이동이것", "숙소 알아보기", "얘를 짐 싸기 아래로 보내 줘", lambda t, s, l: under(t, "짐 싸기", "숙소")),
    ("이름변경", None, "짐 싸기 이름을 준비물로 바꿔 줘", lambda t, s, l: find(t, "준비물") is not None and find(t, "짐 싸기") is None),
    ("일괄치환", None, "만원을 전부 원으로 바꿔 줘", lambda t, s, l: not any("만원" in x for x in flat(t))),
    ("삭제", None, "예산표는 필요 없어 삭제해", lambda t, s, l: find(t, "예산표") is None),
    ("추가2", "짐 싸기", "여기에 선글라스도 추가해", lambda t, s, l: find(t, "선글라스") is not None),
    ("체크", "숙소 알아보기", "이거 할 일로 바꿔", lambda t, s, l: find(t, "숙소")["c"].startswith("[ ]")),
    ("소제목", "항공권", "이걸 소제목으로 해 줘", lambda t, s, l: find(t, "항공권")["c"].startswith("#")),
    ("역순", None, "순서를 거꾸로 뒤집어 줘", lambda t, s, l: [n["c"] for n in find(t, "여행 준비")["k"]][0].startswith("예산표")),
    ("복제2", "충전기", "이거 하나 더 복사해 줘", lambda t, s, l: sum(x == "충전기" for x in flat(t)) == 2),
    ("내용질문", None, "예산이 총 얼마야?", lambda t, s, l: "50" in s),
    ("이어서", None, "여권 어디 있어?\n거기 접어 줘", lambda t, s, l: find(t, "짐 싸기")["f"] == 1),
    ("화면밖찾기", None, "코스모스 찾아 줘", lambda t, s, l: "독서" in s),
]
SETS = {"dev": [(WORK, DEV)], "fresh": [(TRIP, FRESH)], "all": [(WORK, DEV), (TRIP, FRESH)]}[a.set]


def run_case(pg, rows, case):
    name, cursor, said, score = case
    root = seed(rows)
    pg.goto(f"{B}/#{root}"); pg.reload(); pg.wait_for_selector("#tree .text"); pg.wait_for_timeout(400)
    if cursor:
        pg.locator("#tree .text", has_text=cursor).first.click(); pg.keyboard.press("End")
    pg.keyboard.press("Control+/"); pg.wait_for_selector(".cmdl-find"); pg.keyboard.type("ai"); pg.wait_for_timeout(200); pg.keyboard.press("Enter")
    field = pg.locator("[data-f=input] textarea, textarea[data-f=input]").first
    field.wait_for()
    if pg.locator("[data-f=log]").count() == 0: pg.click("[data-f=history]")
    t0, opened, plans = time.time(), False, []
    for part in said.split("\n"):
        field = pg.locator("[data-f=input] textarea, textarea[data-f=input]").first
        field.fill(part); field.press("Enter"); pg.wait_for_selector("[data-f=stop]", timeout=5000)
        end = time.time() + 280
        while time.time() < end:
            if pg.locator(".dlg-ov:not(.out)").count():
                opened = True; pg.keyboard.press("Escape"); pg.wait_for_timeout(300); continue
            if pg.locator("[data-f=allow]").count():
                plans.append(pg.inner_text("[data-f=plan]")[:80]); pg.click("[data-f=allow]"); pg.wait_for_timeout(200); continue
            if pg.locator("[data-f=send]").count(): break
            pg.wait_for_timeout(200)
    pg.wait_for_timeout(500)
    lines = pg.eval_on_selector_all("[data-line]", "e => e.map((x) => [x.dataset.line, x.textContent])")
    answer = " ".join(t for k, t in lines if k == "answer")
    try: ok = bool(score(dump(), answer, lines))
    except Exception: ok = False
    pg.evaluate("localStorage.clear()")
    return {"name": name, "ok": ok, "window": opened, "sec": round(time.time() - t0), "plans": plans, "lines": [x for x in lines if x[0] != "user"][:12]}


d = tempfile.mkdtemp()
app = subprocess.Popen([sys.executable, os.path.join(ROOT, "src/server.py")], env=dict(os.environ, OUTLINER_DB=d + "/a.db", OUTLINER_PORT=str(APP_PORT), OUTLINER_NO_BROWSER="1"), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
model = subprocess.Popen([a.python, "-m", "baruk", "--port", str(MODEL_PORT), *(["--model", a.model] if a.model else [])], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
rounds = []
try:
    for url in (B + "/api/ping", M + "/"):
        for _ in range(240):
            try: web.get(url, timeout=1); break
            except requests.RequestException: time.sleep(.5)
        else: sys.exit(f"{url}이 켜지지 않아요")
    web.put(B + "/api/plugin-data/ai/connections", json={"value": [{"id": "baruk", "name": "Baruk", "kind": "baruk", "url": M, "model": "", "max_tokens": None}]})
    with sync_playwright() as p:
        br = p.chromium.launch(); pg = br.new_page(viewport={"width": 1200, "height": 800})
        pg.on("pageerror", lambda e: print("페이지 오류:", e, flush=True))
        for n in range(a.repeat):
            print(f"=== {a.model or '기본 모델'} · {n + 1}회", flush=True)
            res = []
            for rows, cases in SETS:
                for case in cases:
                    if a.only and case[0] not in a.only: continue
                    r = run_case(pg, rows, case); res.append(r)
                    print(("OK  " if r["ok"] else "NO  ") + r["name"], f'{r["sec"]}s', "(창 뜸)" if r["window"] else "", "|", " / ".join(x[1][:44] for x in r["lines"])[:200], flush=True)
            print(f'{sum(r["ok"] for r in res)} / {len(res)}', flush=True)
            rounds.append(res)
        br.close()
finally:
    if a.json: json.dump({"model": a.model, "rounds": rounds}, open(a.json, "w"), ensure_ascii=False, indent=1)
    app.terminate(); model.terminate()
if rounds:
    miss = {}
    for res in rounds:
        for r in res:
            if not r["ok"]: miss[r["name"]] = miss.get(r["name"], 0) + 1
    print("점수:", " · ".join(f'{sum(r["ok"] for r in res)}/{len(res)}' for res in rounds), "| 틀린 것:", " · ".join(f"{k} {v}번" for k, v in miss.items()) or "없음")
