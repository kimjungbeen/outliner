"""화면 코드의 분업: JS 모듈이 서로 돌아서 가져오지 않아요 · app.js는 맨 위층만 가져와요 (서버 없이). 사용: python3 tests/frontend_test.py"""
import os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ST = os.path.join(ROOT, "src", "static")
fails = []
def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else f"  {info}"))
    if not ok: fails.append(name)

IMPORT = re.compile(r"""^import\s+(?:[^'"\n]*\sfrom\s+)?['"]\./([\w-]+)\.js['"]""", re.M)
mods = {}
for f in os.listdir(ST):
    if f.endswith(".js"):
        mods[f[:-3]] = set(IMPORT.findall(open(os.path.join(ST, f), encoding="utf-8").read()))

def reach(start):
    seen, todo = set(), [start]
    while todo:
        for m in mods.get(todo.pop(), ()):
            if m not in seen:
                seen.add(m); todo.append(m)
    return seen

cycles = sorted(m for m in mods if m in reach(m))
check("순환 의존이 없어요", not cycles, cycles)
check("app.js는 맨 위층(main · api)만 가져와요", {m for m, d in mods.items() if "app" in d} <= {"main", "api"}, {m for m, d in mods.items() if "app" in d})
check("main.js는 아무도 가져오지 않아요", not [m for m, d in mods.items() if "main" in d])
for low in ("base", "lib", "data", "caret"):
    check(f"{low}.js는 위층을 몰라요", not (reach(low) & {"app", "api", "main", "commands", "attach"}), reach(low))
lines = lambda m: open(os.path.join(ST, m + ".js"), encoding="utf-8").read().count("\n")
check("app.js는 조립만 해요 (일은 각 모듈에)", lines("app") < 100, lines("app"))
for m in ("history", "select", "paint", "tagmenu", "render", "edit", "undo", "rangedrag", "keyboard", "drag", "sync", "transfer"):
    check(f"{m}.js는 한 가지 일 ({lines(m)}줄 · 400줄 아래)", lines(m) < 400, lines(m))
    check(f"{m}.js는 app.js를 가져오지 않아요", "app" not in mods[m], mods[m])
html = open(os.path.join(ST, "index.html"), encoding="utf-8").read()
check("시작 파일은 main.js", 'src="/main.js"' in html)
print("\n" + ("모두 통과" if not fails else f"실패 {len(fails)}개: {fails}"))
sys.exit(1 if fails else 0)
