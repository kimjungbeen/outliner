// 항목 합치기 · 나누기 본체 (join.js · split.js가 같이 써요)

const JOINS = [['space', '띄어쓰기'], ['line', '줄바꿈'], ['blank', '빈 줄'], ['custom', '직접']];
// 나누기(split) 기준 — 직접은 정규식
const SPLITS = [['line', '줄', /\n+/], ['blank', '문단', /\n\s*\n/], ['sentence', '문장', /(?<=[.!?。？！])\s+/], ['custom', '직접', null]];

export default function make(api, ui, t) {
  const { kids } = t;

  const under = (id, out = []) => { for (const c of kids(id)) { out.push(c); under(c.id, out); } return out; };
  /** 고른 항목 중 맨 위 것들 (조상도 골랐으면 빼요) */
  function topsOf() {
    const sel = api.view.selection(), inSel = new Set(sel);
    return sel.filter((id) => { for (let p = api.nodes.get(id)?.parent_id; p != null; p = api.nodes.get(p)?.parent_id) if (inSel.has(p)) return false; return true; });
  }
  function joinPlan(tops, o) {
    const sep = o.how === 'space' ? ' ' : o.how === 'line' ? '\n' : o.how === 'blank' ? '\n\n' : o.custom.replace(/\\n/g, '\n');
    const parts = [], gone = [], moves = [];
    const target = tops[0];
    const take = (n) => parts.push(o.trim ? n.content.trim() : n.content);
    if (o.kids) for (const id of tops) { const n = api.nodes.get(id); take(n); for (const d of under(id)) take(d); if (id !== target) gone.push(id); }
    else {
      for (const id of tops) { take(api.nodes.get(id)); if (id !== target) gone.push(id); }
      // 없어지는 항목들의 하위는 합친 항목 맨 아래로 (순서 그대로)
      let k = kids(target).length;
      for (const id of tops) if (id !== target) for (const c of kids(id)) moves.push({ id: c.id, parent_id: target, position: k++ });
    }
    const text = parts.filter((x) => !o.trim || x !== '').join(sep);
    const dropKids = o.kids ? under(target).map((d) => d.id) : []; // 하위 글까지 합쳤으면 첫 항목의 하위도 글로 들어갔어요
    return { target, text, gone: [...gone, ...dropKids.filter((id) => !gone.includes(id))], moves };
  }
  /** → 오류 글 | null */
  async function applyJoin(plan) {
    await api.view.flush?.();
    // 하위를 먼저 옮기고 (지우면 하위도 함께 지워져서) — 한 번에 보내서 ⌘Z 한 번에 되돌려요
    const r = await api.nodes.apply([...plan.moves, { id: plan.target, content: plan.text }, ...plan.gone.map((id) => ({ id, delete: true }))]);
    if (r?.error) return r.error;
    api.view.select?.([]);
    api.view.focus?.(plan.target, 'end');
    return null;
  }
  const splitPlan = (nodes, re) => nodes.map((n) => ({ n, parts: n.content.split(re).map((x) => (x ?? '').trim()).filter(Boolean) })).filter((x) => x.parts.length > 1);
  /** → { made } | { error } */
  async function applySplit(plan, below) {
    await api.view.flush();
    let made = 0;
    for (const { n, parts } of [...plan].reverse()) { // 아래 항목부터: 위 항목의 자리 번호가 바뀌지 않게
      const rest = parts.slice(1);
      const at = below ? 0 : kids(n.parent_id ?? null).findIndex((c) => c.id === n.id) + 1;
      for (let k = 0; k < rest.length; k++) await api.nodes.create(below ? n.id : n.parent_id ?? null, at + k, rest[k]);
      made += rest.length;
    }
    const ops = plan.map(({ n, parts }) => ({ id: n.id, content: parts[0] }));
    if (below) for (const { n } of plan) ops.push({ id: n.id, collapsed: 0 });
    const r = await api.nodes.apply(ops);
    if (r?.error) return { error: r.error };
    api.view.select?.([]);
    return { made };
  }
  return {
    // 항목 합치기 (join): 선택한 항목들의 글을 첫 항목 하나에 이어 붙여 한 문단으로. 나머지 항목은 없어지고,
    // 그 항목들의 하위는 합친 항목 아래로 옮겨요 ('하위 글도 합치기'를 켜면 하위 글까지 이어 붙여요)
    async join() {
      const tops = topsOf();
      if (tops.length < 2) return ui.toast('합칠 항목을 둘 이상 고르세요 (Shift+↑/↓)', 3, true);
      let plan = null;
      const compute = (o) => joinPlan(tops, o);
      const f = await ui.form({
        title: `항목 합치기 · 고른 ${tops.length}개`, submit: '합치기', focus: 'submit', previewLabel: '합친 글',
        values: { how: 'space', custom: ', ', kids: false, trim: true },
        fields: [
          { key: 'how', label: '사이에', type: 'seg', options: JOINS },
          { key: 'custom', label: '사이에 넣을 글', type: 'text', mono: true, show: (v) => v.how === 'custom' },
          { key: 'kids', type: 'check', label: '하위 항목 글도 합치기' },
        ],
        preview: (v) => {
          plan = compute(v);
          return { text: plan.text.length > 4000 ? `${plan.text.slice(0, 4000)}…` : plan.text || '(빈 글)' };
        },
      });
      if (!f || !plan) return;
      const bad = await applyJoin(plan);
      if (bad) return ui.toast(bad, 4, true);
      ui.toast(`${tops.length}개 항목을 합쳤어요`, 2);
    },

    // 항목 나누기 (split, join의 반대): 고른 항목들(없으면 커서 항목)의 글을 줄 · 문단 · 문장 · 정규식으로 잘라 여러 항목으로.
    // 첫 조각은 그 항목에 남고, 나머지는 바로 아래 형제로 (또는 '하위로'를 켜면 그 항목의 하위 맨 위로)
    async split() {
      const sel = api.view.selection();
      const ids = sel.length ? sel : [api.view.cursorId()].filter((id) => id != null); // 제목(들어와 있는 항목)도 다른 항목과 같아요
      const nodes = ids.map((id) => api.nodes.get(id)).filter(Boolean);
      if (!nodes.length) return ui.toast('나눌 항목에 커서를 두거나 항목을 고르세요', 3, true);
      const last = (await api.storage.get('last').catch(() => null)) || {};
      const reOf = (v) => { const re = SPLITS.find(([x]) => x === v.by)[2]; if (re) return re; try { return v.custom ? new RegExp(v.custom, 'u') : null; } catch { return null; } };
      // 처음 기준: 지난번 것으로 나뉘면 그대로, 아니면 이 글이 실제로 나뉘는 첫 기준
      const cuts = (by) => { const re = reOf({ by, custom: last.custom }); return !!re && splitPlan(nodes, re).length > 0; };
      const by0 = [last.by, 'line', 'sentence'].find((x) => SPLITS.some(([v]) => v === x) && cuts(x)) ?? 'line';
      let plan = [];
      const o = await ui.form({
        title: nodes.length > 1 ? `항목 나누기 · 고른 ${nodes.length}개` : '항목 나누기', submit: '나누기', focus: 'submit', previewLabel: '나눈 조각',
        values: { by: by0, custom: last.custom ?? ',\\s*', kids: !!last.kids },
        fields: [
          { key: 'by', label: '무엇마다', type: 'seg', options: SPLITS.map(([v, l]) => [v, l]) },
          { key: 'custom', label: '자를 자리 (정규식)', type: 'text', mono: true, show: (v) => v.by === 'custom', bad: (v) => !reOf(v) },
          { key: 'kids', type: 'check', label: '나머지는 하위로' },
        ],
        preview: (v) => {
          const re = reOf(v);
          plan = re ? splitPlan(nodes, re) : [];
          if (!plan.length) return { rows: [{ muted: true, text: '나눌 자리가 없어요' }], ok: false };
          return {
            note: `${plan.length}개 항목 → ${plan.reduce((s, x) => s + x.parts.length, 0)}개`,
            rows: [...plan.slice(0, 20).flatMap(({ n, parts }) => [{ muted: true, text: n.content }, ...parts.map((x) => ({ after: true, text: `${v.kids ? '  └ ' : '• '}${x}` }))]),
              ...(plan.length > 20 ? [{ muted: true, text: `… 외 ${plan.length - 20}개 항목` }] : [])],
          };
        },
      });
      if (!o || !plan.length) return;
      api.storage.set('last', { by: o.by, custom: o.custom, kids: o.kids }).catch(() => {});
      const { made, error } = await applySplit(plan, o.kids);
      if (error) return ui.toast(error, 4, true);
      ui.toast(`${plan.length}개 항목을 나눠 ${made}개를 새로 만들었어요`, 2.5);
    },

    // ---- 창 없이 값으로 ----
    async joinWith({ how = 'space', custom = ', ', kids: withKids = false, trim = true } = {}) {
      const tops = topsOf();
      if (tops.length < 2) return { ok: false, message: '합칠 항목을 둘 이상 고르세요' };
      const bad = await applyJoin(joinPlan(tops, { how, custom, kids: withKids, trim }));
      return bad ? { ok: false, message: bad } : `${tops.length}개 항목을 한 문단으로 합쳤어요`;
    },
    async splitWith({ by = 'line', custom = '', kids: below = false } = {}) {
      const nodes = t.targets();
      if (!nodes.length) return t.NO_TARGET;
      const re = SPLITS.find(([x]) => x === by)?.[2] ?? (custom ? new RegExp(custom, 'u') : null);
      if (!re) return { ok: false, message: 'by가 custom이면 custom에 자를 자리(정규식)를 주세요' };
      const plan = splitPlan(nodes, re);
      if (!plan.length) return { ok: false, message: '나눌 자리가 없어요 (바뀐 것 없음)' };
      const { made, error } = await applySplit(plan, below);
      return error ? { ok: false, message: error } : `${plan.length}개 항목을 나눠 ${made}개를 새로 만들었어요`;
    },
  };
}
