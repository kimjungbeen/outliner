"""한두 글자 낱말 찾기: 색인으로 좁혀도 하나씩 훑은 것과 결과가 같고, 드문 낱말에 모두 훑지 않아요 (search.py short_term). 사용: python3 tests/shortsearch_test.py <앱 포트>"""
import random
import sys
import time
import requests

B = f"http://127.0.0.1:{sys.argv[1]}"
fails = []
rnd = random.Random(3)


def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else f"  {info}"))
    if not ok: fails.append(name)


def apply(*ops): return requests.post(B + "/api/apply", json={"ops": list(ops), "record": False}).json()["made"]


def find(q, **k):
    """찾은 항목 id 모두 (한 쪽씩 이어 받아서)"""
    got, after = [], None
    while True:
        r = requests.post(B + "/api/read", json={"what": "search", "q": q, "limit": 500, "after": after, **k}).json()
        got += [x["id"] for x in r["results"]]
        if not r["more"]: return got
        after = got[-1]


def fold(s): return "".join(c.lower() if c.isascii() else c for c in s)  # LIKE의 규칙: 영문만 대소문자를 안 가려요


root = apply({"create": {"parent_id": None, "content": "찾기 시험"}})[0]
LETTERS = "가기록ㄱaAbÉé #_%'\"\\.😀한\n"
texts = ["기", "기록", "록", "회의 기록", "기록 회의", "a", "aB", "%", "_", "É", "é"] + ["".join(rnd.choices(LETTERS, k=rnd.randint(1, 9))) for _ in range(1500)]
apply(*[{"create": {"parent_id": root, "content": t}} for t in texts])
kids = requests.post(B + "/api/read", json={"what": "children", "parent": root, "offset": 0, "limit": 5000}).json()["nodes"]
items = {n["id"]: n["content"] for n in kids}
check("시험 글이 모두 들어갔어요", len(items) == len(texts), len(items))


def same(name):
    bad = []
    words = ["기", "록", "ㄱ", "a", "A", "%", "_", "\\", "'", "É", "é", "😀", "힣", "기록", "록기", "aB", "Ab", "a%", "É기", "가#", "한😀", "없다"]
    for w in words:
        if find(w, scope=root) != [i for i, t in sorted(items.items()) if fold(w) in fold(t)]: bad.append(w)
    for x, y in (("기", "록"), ("기록", "a"), ("가기록", "ab")):  # 둘 다 · 하나 빼기 · 세 글자와 섞기
        if find(f"{x} {y}", scope=root) != [i for i, t in sorted(items.items()) if fold(x) in fold(t) and fold(y) in fold(t)]: bad.append((x, y))
        if find(f"{x} -{y}", scope=root) != [i for i, t in sorted(items.items()) if fold(x) in fold(t) and fold(y) not in fold(t)]: bad.append((x, "-", y))
    if find('"aB"', scope=root) != [i for i, t in sorted(items.items()) if "aB" in t]: bad.append('"aB"')
    check(name, not bad, bad)


same("하나씩 훑은 것과 결과가 같아요")
ids = list(items)
for i in ids[:200]: items[i] = "".join(rnd.choices(LETTERS, k=rnd.randint(0, 6)))
apply(*[{"id": i, "content": items[i]} for i in ids[:200]])
apply(*[{"id": i, "delete": True} for i in ids[200:400]])
for i in ids[200:400]: del items[i]
same("고치고 지운 뒤에도 같아요")

# 흔한 낱말(훑기)과 드문 낱말(색인)이 섞인 큰 목록
big = apply({"create": {"parent_id": None, "content": "큰 목록"}})[0]
apply({"import": {"parent_id": big, "items": [{"depth": 0, "text": f"흔한 말 {i}" + (" 드묾" if i % 5000 == 0 else "")} for i in range(30000)]}})
check("흔한 낱말도 모두 찾아요", len(find("흔한")) == 30000)
check("드문 낱말 (글 끝)", len(find("드묾")) == 6)
check("흔한 낱말과 드문 낱말을 함께", len(find("흔한 드묾")) == 6)


def quick(q): return min(_time(q) for _ in range(5))
def _time(q):
    t = time.time(); find(q); return time.time() - t


slow = min(_time("흔한 말 -흔한") for _ in range(3))  # 결과가 없어서 끝까지 훑는 것
check("드문 낱말은 모두 훑지 않아요", quick("없다") < max(slow / 2, 0.01), (quick("없다"), slow))
print("\n" + ("모두 통과" if not fails else f"실패 {len(fails)}개: {fails}"))
sys.exit(1 if fails else 0)
