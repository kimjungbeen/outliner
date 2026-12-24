// 찾은 항목들을 한꺼번에 화면에 (find가 써요): 보이는 모습(접힘)만 바꿔요 — 찾는 법은 몰라요, 맞는 항목 번호만 받아요
//   show: 맞는 항목까지 가는 길을 펼치고 강조 · only: 그 길만 펼치고 나머지는 접기 · fold · unfold: 맞는 항목 자체를 접기 · 펼치기
export const ACTS = [['show', '모두 펼쳐 보기'], ['only', '맞는 것만 보이게'], ['fold', '맞는 항목 접기'], ['unfold', '맞는 항목 펼치기']];

/** 화면(root) 아래에서 ids를 act대로 → 결과 글 */
export async function reveal(api, ids, act = 'show', { highlight = true } = {}) { // highlight: false면 강조 없이 (pick은 고르기로 보여줘요)
  const root = api.view.zoomId();
  await api.nodes.loadSubtree(root);
  const hits = ids.filter((id) => api.nodes.get(id));
  if (!hits.length) return '맞는 항목이 없어요';
  const has = (id) => (api.nodes.children(id) || []).length > 0;
  const want = new Map(); // id → 접을지
  if (act === 'fold' || act === 'unfold') for (const id of hits) { if (has(id)) want.set(id, act === 'fold'); }
  else {
    const path = new Set(); // 맞는 항목까지 가는 길 (조상)
    for (const id of hits) for (let p = api.nodes.get(id)?.parent_id; p != null && p !== root; p = api.nodes.get(p)?.parent_id) path.add(p);
    if (act === 'show') for (const id of path) want.set(id, false);
    else { // only: 길은 펼치고, 길이 아닌 하위 있는 항목은 모두 접어요
      const stack = [root];
      while (stack.length) for (const c of api.nodes.children(stack.pop()) || []) { if (!has(c.id)) continue; want.set(c.id, !path.has(c.id)); stack.push(c.id); }
    }
  }
  const plan = [...want].filter(([id, f]) => !!api.nodes.get(id)?.collapsed !== f);
  if (plan.length) await api.nodes.apply(plan.map(([id, f]) => ({ id, collapsed: f ? 1 : 0 })), { refresh: false });
  await api.view.refresh();
  if (highlight && (act === 'show' || act === 'only')) api.view.highlight(hits);
  return `${hits.length}개 항목이 맞아요${plan.length ? ` · ${plan.length}개 접기를 바꿨어요` : ''}`;
}
