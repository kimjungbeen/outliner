"""읽기 하나로 — 앱 · 플러그인이 항목을 읽는 길은 모두 여기(/api/read)로 와요. 바꾸기는 /api/apply 하나로.

{ what, …값 } (주소 뒤 ?what=view&parent=3 이나 JSON 어느 쪽이든)
  view      화면 하나: { parent, page?, ensure? } → { node, path, nodes, lists }
  children  자식 조금씩: { parent, offset?, limit? } → { nodes, total }
  subtree   하위 전부: { root, limit? } → { nodes, truncated }
  count     하위까지 센 수: { ids: '1,2' } → { count }
  tags      모든 태그 → { tags: [[태그, 수]] }
  index     형제 중 몇 번째: { id } → { parent_id, index }
  sibling   이전 · 다음 형제: { id, dir: -1 | 1 } → { id }
  query     문서 차례로 조금씩 (고르기도): { root, by?, value?, after?, limit? } → { total, picked, nodes, next }
  pick      서버에서 고르기: { root, by, value, act?, preview?, ids? } → { total, picked, count?, rows, ids? }
  search    검색: { q, scope?, limit?, regex?, after? } → { results, more }
"""

from __future__ import annotations

from typing import Any, Callable

from flask import jsonify, request
from flask.typing import ResponseReturnValue

from . import nodes, pick, search
from .store import Args
from .text import txt
from .web import app

READ: dict[str, Callable[[Args], Any]] = {
    "view": nodes.view,
    "children": nodes.children,
    "subtree": nodes.subtree,
    "count": nodes.count_subtree,
    "tags": nodes.all_tags,
    "index": nodes.sibling_index,
    "sibling": nodes.sibling,
    "query": pick.query_nodes,
    "pick": pick.pick_nodes,
    "search": search.search,
}


@app.route("/api/read", methods=["GET", "POST"])
def read() -> ResponseReturnValue:
    a = Args(request.args.to_dict(), request.get_json(silent=True) if request.method == "POST" else None)
    fn = READ.get(str(a.get("what") or ""))
    if fn is None:
        return jsonify(error=txt("server.read.bad_what", v1=' · '.join(READ))), 400
    return fn(a)
