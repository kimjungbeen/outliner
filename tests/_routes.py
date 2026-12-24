"""테스트 준비 코드가 쓰는 예전 항목 주소를 새 두 주소(/api/read · /api/apply)로 옮겨 보내요 — 테스트에서만.

앱 · 서버는 항목을 읽기(/api/read)와 바꾸기(/api/apply) 둘로만 다뤄요. 그 전에 쓴 테스트들은 준비 코드에서
POST /api/nodes · GET /api/children 같은 예전 주소를 그대로 써서, 여기서 requests를 감싸 같은 뜻의 새 요청으로 바꿔요.
(새로 쓰는 테스트는 /api/read · /api/apply를 바로 쓰세요.) 사용: 테스트 맨 위에서 import _routes
"""
import json
import re
from urllib.parse import parse_qsl, urlsplit

import requests

_orig = requests.sessions.Session.request
READS = {"view": "view", "children": "children", "subtree": "subtree", "count": "count", "tags": "tags",
         "sibling_index": "index", "sibling": "sibling", "search": "search", "query": "query", "pick": "pick"}


def _int(v):
    try:
        return int(v)
    except (TypeError, ValueError):
        return v


def _translate(method, url, body):
    """→ (method, url, body, 결과 고치기 | None) · 예전 주소가 아니면 None"""
    u = urlsplit(url)
    base, path, qs = f"{u.scheme}://{u.netloc}", u.path, dict(parse_qsl(u.query))
    m = re.fullmatch(r"/api/(\w+)(?:/(\d+))?", path)
    if not m:
        return None
    name, nid = m.group(1), m.group(2)
    apply = base + "/api/apply"
    if name in READS and method in ("GET", "POST") and not (name == "subtree" and method == "POST"):
        return "POST", base + "/api/read", {"what": READS[name], **{k: _int(v) for k, v in qs.items()}, **(body or {})}, None
    if name == "nodes" and nid is None and method == "POST":
        b = body or {}
        pos = b.get("position")
        op = {"create": {"id": b.get("id"), "parent_id": b.get("parent_id"), "position": None if pos in (None, 9999) else pos, "content": b.get("content", "")}}
        return "POST", apply, {"ops": [op], "record": False}, lambda r: {"id": r["made"][0]} if r.get("made") else r
    if name == "nodes" and nid and method == "DELETE":
        return "POST", apply, {"ops": [{"id": int(nid), "delete": True}], "record": False}, None
    if name == "nodes" and nid and method == "PATCH":
        b = dict(body or {})
        ops = []
        if "parent_id" in b:
            ops.append({"ids": [int(nid)], "move": {"parent_id": b.pop("parent_id")}})
            b.pop("position", None)
        if b:
            ops.insert(0, {"id": int(nid), **b})
        return "POST", apply, {"ops": ops, "record": False}, None
    if name in ("move", "moves") and method == "POST":
        b = body or {}
        moves = b.get("moves") or [b]
        ops = [{"ids": d.get("ids") or [d["id"]], "move": {k: d.get(k) for k in ("parent_id", "before_id", "after_id")}} for d in moves]
        return "POST", apply, {"ops": ops, "record": False}, None
    if name == "bulk" and method == "POST":
        return "POST", apply, {"ops": (body or {}).get("ops", []), "record": False}, None
    if name == "reserve" and method == "POST":
        return "POST", apply, {"ops": [{"reserve": (body or {}).get("n", 50)}], "record": False}, lambda r: r["made"][0]
    if name == "import" and method == "POST":
        return "POST", apply, {"ops": [{"import": body or {}}], "record": False}, lambda r: r["made"][0] if r.get("made") else r
    if name == "duplicate" and method == "POST":
        return "POST", apply, {"ops": [{"duplicate": (body or {})["id"]}], "record": False}, lambda r: {"id": r["made"][0]} if r.get("made") else r
    return None


def _request(self, method, url, *a, **k):
    if k.get("params"):
        url = requests.Request("GET", url, params=k["params"]).prepare().url
    t = _translate(method.upper(), url, k.get("json"))
    if t is None:
        return _orig(self, method, url, *a, **k)
    m, u, body, fix = t
    k = {**k, "json": body}
    k.pop("params", None)
    resp = _orig(self, m, u, *a, **k)
    if fix and resp.ok:
        resp._content = json.dumps(fix(resp.json())).encode()
    return resp


requests.sessions.Session.request = _request


# urllib로 부르는 테스트도 같은 길로
import urllib.request as _ur

_orig_open = _ur.urlopen


def _urlopen(req, *a, **k):
    if isinstance(req, str):
        req = _ur.Request(req)
    body = json.loads(req.data) if req.data else None
    t = _translate(req.get_method(), req.full_url, body)
    if t is None:
        return _orig_open(req, *a, **k)
    m, u, body, fix = t
    new = _ur.Request(u, method=m, data=json.dumps(body).encode(), headers={**dict(req.header_items()), "Content-Type": "application/json"})
    resp = _orig_open(new, *a, **k)
    if not fix:
        return resp
    import io
    out = io.BytesIO(json.dumps(fix(json.load(resp))).encode())
    out.status = resp.status
    return out


_ur.urlopen = _urlopen
