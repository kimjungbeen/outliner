"""앱과 플러그인은 api로만 만나요 — plugins/*.js가 앱 안쪽을 직접 건드리지 않는지 글로 훑어요 (서버 없이). 사용: python3 tests/boundary_test.py"""
import os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PL = os.path.join(ROOT, "src", "plugins")
fails = []
def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else f"  {info}"))
    if not ok: fails.append(name)

RULES = [  # (이름, 정규식) — 플러그인 글에 있으면 안 되는 것
    ("앱 파일 가져오기 (import … from '/…') — 앱을 모르는 도구 상자 /kit/만 빼고", r"""from\s+['"]/(?!kit/)"""),
    ("앱 파일 불러오기 (import('/…'))", r"""import\(\s*['"`]/"""),
    ("서버 주소 직접 (/api/…)", r"""['"`]/api/"""),
    ("앱 서버를 직접 (fetch('/…') · XMLHttpRequest) — 바깥 서비스(https://…)만 직접 불러도 돼요", r"""\bfetch\s*\(\s*['"`]/|XMLHttpRequest"""),
    ("바깥 주소는 https만", r"""['"`]http://"""),
    ("앱 화면 구조 직접 (#tree · #title · .dlg-ov · .fmt-bar · .row)", r"""['"`][^'"`]*(#tree|#title|#hlbar|\.dlg-ov|\.fmt-bar|\.row\b)"""),
    ("앱 속 값 (window.__outliner)", r"__outliner"),
]
files = sorted(f for f in os.listdir(PL) if f.endswith(".js"))
for f in files:
    src = open(os.path.join(PL, f), encoding="utf-8").read()
    code = re.sub(r"^\s*//.*$", "", src, flags=re.M)  # 설명 줄은 빼고
    bad = [name for name, rx in RULES if re.search(rx, code)]
    check(f"{f}: api로만", not bad, ", ".join(bad))
    imports = re.findall(r"""from\s+['"]([^'"]+)['"]""", code)
    check(f"{f}: 가져오는 건 plugins/의 _ 도구 · 도구 상자(/kit/)뿐", all(re.fullmatch(r"\./_[a-z]+\.js|/kit/[a-z]+\.js", m) for m in imports), str(imports))

# 명령 파일 = 명령 하나 (이름이 같아요) — _로 시작하는 건 도구
for f in files:
    if f.startswith("_"): continue
    src = open(os.path.join(PL, f), encoding="utf-8").read()
    name = f[:-3]
    check(f"{f}: 명령 이름 = 파일 이름", re.search(rf"name:\s*'{re.escape(name)}'", src) is not None)

# 도구 상자(static/kit/)는 앱을 몰라요 — 그래서 플러그인도, 다른 프로젝트도 그대로 가져다 써요
KIT = os.path.join(ROOT, "src", "static", "kit")
KIT_RULES = [("서버 주소", r"""['"`]/api/"""), ("앱의 글자 파일", r"\btxt\("), ("앱 화면 구조", r"""['"`](#|\.att-|\.node|\.row)"""), ("앱 속 값", r"__outliner")]
for f in sorted(f for f in os.listdir(KIT) if f.endswith(".js")):
    code = re.sub(r"^\s*//.*$", "", open(os.path.join(KIT, f), encoding="utf-8").read(), flags=re.M)
    bad = [name for name, rx in KIT_RULES if re.search(rx, code)]
    check(f"kit/{f}: 앱을 몰라요", not bad, ", ".join(bad))
    imports = re.findall(r"""from\s+['"]([^'"]+)['"]|import\(['"]([^'"]+)""", code)
    check(f"kit/{f}: 가져오는 건 kit/ 안에서만", all(re.fullmatch(r"\./[a-z]+\.js", a or b) for a, b in imports), str(imports))

# 앱 쪽: 플러그인에게 주는 건 api.js 하나 (예전 통로가 없어요)
app = open(os.path.join(ROOT, "src", "static", "app.js"), encoding="utf-8").read()
api = open(os.path.join(ROOT, "src", "static", "api.js"), encoding="utf-8").read()
check("app.js에 예전 API 객체(baseApi) 없음", "baseApi" not in app)
check("플러그인은 사용자가 부를 때만 — 끼어드는 길(addRenderer · decorate · on · addCommand) 없음", not re.search(r"\b(addRenderer|decorate|addCommand)\s*[:(]|\bon\s*\(evt", api))
check("'core' 저장 칸은 플러그인이 못 써요", "ns === 'core') throw" in api)
print("\n" + ("모두 통과" if not fails else f"실패 {len(fails)}개: {fails}"))
sys.exit(1 if fails else 0)
