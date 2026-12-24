"""앱의 글자는 src/static/texts/ko.json 한 파일에서만 와요 — 코드에 박힌 한글이 없는지, 코드가 부르는 키가 파일에 있는지 글로 훑어요 (서버 없이).
사용: python3 tests/text_test.py            검사
      python3 tests/text_test.py --list     아직 글자가 남은 파일마다 남은 글자 보기
코드 설명 줄(주석)과 서버 함수 설명(docstring)은 개발자용이라 한글이어도 괜찮아요."""
import io, json, os, re, sys, tokenize

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "src")
TEXTS = os.path.join(SRC, "static", "texts", "ko.json")
HANGUL = re.compile(r"[가-힣ㄱ-ㆎ]")

# 아직 글자 파일로 옮기지 않은 파일들 — 옮기면 여기서 빼요. 여기 없는 파일에 한글 글자가 새로 들어오면 실패해요
TODO = set("""

""".split())

# 글자 파일에 기대지 않는 곳 — 이유와 함께
ALLOW = {
    "static/text.js": "글자 파일을 읽는 곳 (파일을 못 읽었을 때의 알림)",
    "plugins/": "플러그인은 자기 글자를 자기 파일에 둬요 (글자 파일로 옮기지 않아요)",
    "static/kit/": "도구 상자는 앱의 글자 파일을 몰라요 (요일 이름처럼 스스로 쓰는 말만)",
    "static/view/view.js": "view/는 어느 프로젝트에서나 쓰는 따로 선 UI 라이브러리예요",
    "static/view/demo.html": "view/ 라이브러리의 보기 페이지",
}

fails = []
def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else f"  {info}"))
    if not ok: fails.append(name)


def js_strings(src):
    """JS 글 → [(줄, 글자 덩어리)] — 주석 · 정규식은 빼고 '…' "…" `…`(${} 안의 코드는 다시 훑어요)의 글자 부분만"""
    out, i, n, line = [], 0, len(src), 1
    stack = []  # 템플릿 ${ … } 안에 들어갈 때마다 중괄호 깊이
    prev = ""   # 앞의 의미 있는 글자 (/가 나누기인지 정규식인지 가르려고)
    def tmpl(i):  # ` 다음부터 — 글자 덩어리를 모으다 ${ 를 만나면 코드로
        nonlocal line
        buf, start = [], line
        while i < n:
            c = src[i]
            if c == "\\": buf.append(src[i:i + 2]); i += 2; continue
            if c == "`": out.append((start, "".join(buf))); return i + 1, False
            if c == "$" and src[i + 1:i + 2] == "{": out.append((start, "".join(buf))); return i + 2, True
            if c == "\n": line += 1
            buf.append(c); i += 1
        return i, False
    while i < n:
        c = src[i]
        if c == "\n": line += 1; i += 1; continue
        if c in " \t\r": i += 1; continue
        if src.startswith("//", i):
            j = src.find("\n", i); i = n if j < 0 else j; continue
        if src.startswith("/*", i):
            j = src.find("*/", i + 2); j = n if j < 0 else j + 2; line += src.count("\n", i, j); i = j; continue
        if c in "'\"":
            j, buf = i + 1, []
            while j < n and src[j] != c and src[j] != "\n":
                if src[j] == "\\": buf.append(src[j:j + 2]); j += 2; continue
                buf.append(src[j]); j += 1
            out.append((line, "".join(buf))); i = j + 1; prev = "a"; continue
        if c == "`":
            i, code = tmpl(i + 1)
            if code: stack.append(0)
            prev = "a"; continue
        if c == "/" and (prev == "" or prev in "(,=:[!&|?{};+-*%<>~^" or re.search(r"\b(return|typeof|case|in|of|void|delete|throw|new|else|do)$", src[max(0, i - 8):i].rstrip())):
            j, cls = i + 1, False  # 정규식 — 건너뛰어요
            while j < n and src[j] != "\n":
                if src[j] == "\\": j += 2; continue
                if src[j] == "[": cls = True
                elif src[j] == "]": cls = False
                elif src[j] == "/" and not cls: break
                j += 1
            i = j + 1
            while i < n and src[i].isalpha(): i += 1
            prev = "a"; continue
        if stack:
            if c == "{": stack[-1] += 1
            elif c == "}":
                if stack[-1] == 0:
                    stack.pop(); i, code = tmpl(i + 1)
                    if code: stack.append(0)
                    prev = "a"; continue
                stack[-1] -= 1
        prev = c if not (c.isalnum() or c in "_$") else "a"
        if c.isalpha() or c in "_$":  # 낱말은 통째로 (return 같은 낱말 뒤의 / 를 알아보려고)
            j = i
            while j < n and (src[j].isalnum() or src[j] in "_$"): j += 1
            word = src[i:j]; i = j
            prev = word if word in ("return", "typeof", "case", "in", "of", "void", "delete", "throw", "new", "else", "do") else "a"
            if prev != "a": prev = "("
            continue
        i += 1
    return out


def py_strings(src):
    """파이썬 글 → [(줄, 글자)] — 주석과 docstring(문장 첫머리의 글 하나)은 빼요"""
    out, toks = [], list(tokenize.generate_tokens(io.StringIO(src).readline))
    for k, tok in enumerate(toks):
        if tok.type != tokenize.STRING and not (hasattr(tokenize, "FSTRING_MIDDLE") and tok.type == tokenize.FSTRING_MIDDLE): continue
        before = next((t for t in reversed(toks[:k]) if t.type not in (tokenize.NL, tokenize.COMMENT)), None)
        after = next((t for t in toks[k + 1:] if t.type not in (tokenize.NL, tokenize.COMMENT)), None)
        if tok.type == tokenize.STRING and (before is None or before.type in (tokenize.INDENT, tokenize.DEDENT, tokenize.NEWLINE)) and after and after.type == tokenize.NEWLINE:
            continue  # docstring
        out.append((tok.start[0], re.sub(r"(?m)--.*$", "", tok.string) if re.match(r'^[rbuRBU]*"""\s*\n\s*(CREATE|SELECT|INSERT|UPDATE|DELETE|WITH|PRAGMA)\b', tok.string) else tok.string))  # SQL 글 속 -- 설명은 주석
    return out


def html_strings(src):
    """HTML 글 → [(줄, 글자)] — 주석은 빼고, <script> · <style> 밖의 글자와 속성 값"""
    src = re.sub(r"<!--.*?-->", lambda m: "\n" * m.group(0).count("\n"), src, flags=re.S)
    out = []
    def code(m):  # <script> 안은 JS로 훑어요 · <style>은 빼요
        if m.group(1).lower() == "script":
            at = src.count("\n", 0, m.start(2))
            out.extend((ln + at, x) for ln, x in js_strings(m.group(2)))
        return m.group(0)[:m.start(2) - m.start()] + "\n" * m.group(2).count("\n") + "</" + m.group(1) + ">"
    src = re.sub(r"<(script|style)\b[^>]*>(.*?)</\1>", code, src, flags=re.S | re.I)
    for m in re.finditer(r">([^<]+)<|=\s*\"([^\"]*)\"|=\s*'([^']*)'", src):
        out.append((src.count("\n", 0, m.start()) + 1, next(g for g in m.groups() if g is not None)))
    return out


def strings_of(path):
    src = open(path, encoding="utf-8").read()
    if path.endswith(".py"): return py_strings(src)
    if path.endswith(".html"): return html_strings(src)
    return js_strings(src)


def files():
    for d, dirs, names in os.walk(SRC):
        dirs[:] = [x for x in dirs if x not in ("vendor", "__pycache__", "texts")]
        for f in sorted(names):
            if re.search(r"\.(js|mjs|py|html)$", f): yield os.path.relpath(os.path.join(d, f), SRC).replace(os.sep, "/")


def hangul_in(rel):
    return [(ln, s) for ln, s in strings_of(os.path.join(SRC, rel)) if HANGUL.search(s.replace("가-힣", ""))]  # 정규식의 [가-힣]은 글자가 아니에요


def leaves(obj, pre=""):
    for k, v in obj.items():
        key = f"{pre}{k}"
        if isinstance(v, dict): yield from leaves(v, key + ".")
        else: yield key, v


if __name__ == "__main__":
    if "--list" in sys.argv:
        for rel in files():
            left = hangul_in(rel)
            if left:
                print(f"\n== {rel} ({len(left)})")
                for ln, s in left: print(f"  {ln}: {s[:100]}")
        sys.exit(0)

    texts = json.load(open(TEXTS, encoding="utf-8"))
    keys = dict(leaves(texts))
    check("글자 파일: 값은 모두 글자", all(isinstance(v, str) for v in keys.values()))

    all_files = list(files())
    for rel in all_files:
        left = hangul_in(rel)
        if rel in TODO or rel in ALLOW or any(rel.startswith(a) for a in ALLOW if a.endswith("/")): continue
        check(f"{rel}: 코드에 박힌 글자 없음 (글자는 texts/ko.json에)", not left, "; ".join(f"{ln}: {s[:40]}" for ln, s in left[:3]))
    for rel in sorted(TODO):
        if rel in all_files and not hangul_in(rel): print(f"NOTE {rel}: 글자를 다 옮겼어요 — TODO에서 빼 주세요")

    # 코드가 부르는 키는 모두 파일에 — t('키') · api.t('키') · data-t="키"
    used = {}
    for rel in all_files:
        if rel in ("static/text.js", "backend/text.py") or rel.startswith("plugins/"): continue  # 설명 속 보기 키 · 플러그인
        src = open(os.path.join(SRC, rel), encoding="utf-8").read()
        for m in re.finditer(r"""(?<![\w$])(?:t|txt|\.t)\(\s*['"]([a-z0-9_.]+)['"]|data-t(?:-[a-z-]+)?="([a-z0-9_.:;\- ]+)\"""", src):
            if m.group(1): used.setdefault(m.group(1), rel)
            else:
                for part in m.group(2).split(";"):
                    k = part.split(":")[-1].strip()
                    if k: used.setdefault(k, rel)
    missing = sorted(k for k in used if k not in keys)
    check("코드가 부르는 키가 모두 글자 파일에 있음", not missing, ", ".join(f"{k} ({used[k]})" for k in missing[:10]))
    unused = sorted(k for k in keys if k not in used and not re.match(r"^category\.", k))
    if unused: print(f"NOTE 글자 파일에만 있는 키 {len(unused)}개 (코드가 키를 만들어 부르면 괜찮아요): {', '.join(unused[:10])}")

    print("\n" + ("모두 통과" if not fails else f"실패 {len(fails)}개"))
    sys.exit(1 if fails else 0)
