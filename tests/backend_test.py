"""서버 모듈의 분업: 위 모듈은 아래 모듈만 가져오고, 거꾸로 · 돌아서 가져오지 않아요 (서버 없이). 사용: python3 tests/backend_test.py"""
import ast, os, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PKG = os.path.join(ROOT, "src", "backend")
fails = []
def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else f"  {info}"))
    if not ok: fails.append(name)

# 층: 아래 → 위. 같은 층끼리도 가져오지 않아요 (필요하면 그 일을 아래 층으로)
LAYERS = [["text"], ["config"], ["web", "welcome"], ["store", "changelog"], ["live"], ["journal"], ["search", "nodes", "files", "linkinfo", "sync_merge", "pick", "page"], ["apply", "read", "transfer"], ["remote", "plugins", "vault"]]
level = {m: i for i, ms in enumerate(LAYERS) for m in ms}
mods = sorted(f[:-3] for f in os.listdir(PKG) if f.endswith(".py") and f != "__init__.py")
check("모든 모듈의 층이 정해져 있어요", set(mods) == set(level), set(mods) ^ set(level))
for m in mods:
    tree = ast.parse(open(os.path.join(PKG, m + ".py"), encoding="utf-8").read())
    deps = set()
    for n in ast.walk(tree):
        if isinstance(n, ast.ImportFrom) and n.level == 1:
            deps |= {n.module} if n.module else {a.name for a in n.names}
    check(f"{m}: 아래 층만 가져와요", all(level.get(d, 99) < level[m] for d in deps), sorted(deps))
    check(f"{m}: 앱은 web에서만 만들어요", m == "web" or not any(isinstance(n, ast.Call) and getattr(n.func, "id", "") == "Flask" for n in ast.walk(tree)))
server = open(os.path.join(ROOT, "src", "server.py"), encoding="utf-8").read()
check("server.py는 켜기만 해요", server.count("\n") < 30 and "@app." not in server and "execute(" not in server)
print("\n" + ("모두 통과" if not fails else f"실패 {len(fails)}개: {fails}"))
sys.exit(1 if fails else 0)
