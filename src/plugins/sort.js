// 순서 바꾸기 (ord) — 정렬(식으로 기준) · 뒤집기 · 섞기 · 엇갈리기 · 돌리기를 한 창에서 (예전 so · rn · il을 합쳤어요)
//   대상: 화면 바로 아래 · 고른 항목들(자기 자리끼리만) · 모든 단계(항목마다 그 하위끼리)
import { compile } from './_expr.js';
import { command } from './_kit.js';

const METHODS = [['sort', '정렬'], ['reverse', '뒤집기'], ['shuffle', '섞기'], ['interleave', '엇갈리기'], ['rotate', '돌리기']];
// 창의 고르기 하나 = [이름, 방법, 기준 식] — 자주 쓰는 다섯은 먼저, 나머지는 '더 보기'에
const HOWS = {
  text: ['글자', 'sort', 'text'], num: ['숫자', 'sort', 'num'], date: ['날짜', 'sort', 'm(/\\d{4}-\\d{2}-\\d{2}/)'],
  reverse: ['뒤집기', 'reverse'], shuffle: ['섞기', 'shuffle'],
  kids: ['하위 개수', 'sort', 'kids'], tag: ['태그', 'sort', 'tags[0]'], len: ['글 길이', 'sort', 'text.length'], done: ['끝낸 일은 뒤로', 'sort', '/^\\[x\\]/i.test(text)'],
  interleave: ['엇갈리기', 'interleave'], rotate: ['돌리기', 'rotate'], expr: ['식으로', 'sort'],
};
const MAIN = ['text', 'num', 'date', 'reverse', 'shuffle'];
const seg = (keys) => keys.map((k) => [k, HOWS[k][0]]);
const isSort = (v) => HOWS[v.how][1] === 'sort';
/** 창 값 → { method, expr } */
const planOf = (v) => ({ method: HOWS[v.how][1], expr: v.how === 'expr' ? v.expr || 'text' : HOWS[v.how][2] });
/** 기록(방법 · 식) → 창의 고르기 */
const howOf = ({ method, expr }) => (method !== 'sort' ? method : Object.keys(HOWS).find((k) => k !== 'expr' && HOWS[k][1] === 'sort' && HOWS[k][2] === (expr || 'text')) ?? 'expr');
const MAX = 5000;
const HELP = `**text** 글 · **idx** 지금 순서 · **kids** 하위 개수 · **tags** 태그 · **num** 첫 숫자 · **m(/정규식/)** 첫 괄호 · **has('글')** · 배열을 돌려주면 앞 값부터 차례로 비교해요 (예: **[tags[0], num]**)`;
const coll = new Intl.Collator('ko', { numeric: true, sensitivity: 'base' });

/** 정렬 비교: 빈 값은 맨 뒤 · 숫자끼리는 크기 · 글자는 자연 순서(2 < 10) · 배열은 앞부터 */
function cmp(a, b) {
  if (Array.isArray(a) || Array.isArray(b)) {
    const x = [].concat(a), y = [].concat(b);
    for (let k = 0; k < Math.max(x.length, y.length); k++) { const c = cmp(x[k], y[k]); if (c) return c; }
    return 0;
  }
  const na = a == null || a === '' || Number.isNaN(a), nb = b == null || b === '' || Number.isNaN(b);
  if (na || nb) return na === nb ? 0 : na ? 1 : -1;
  if (typeof a === 'boolean' || typeof b === 'boolean') return Number(a) - Number(b);
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return coll.compare(String(a), String(b));
}
function shuffle(list, rnd = Math.random) {
  const out = [...list];
  for (let k = out.length - 1; k > 0; k--) { const j = Math.floor(rnd() * (k + 1)); [out[k], out[j]] = [out[j], out[k]]; }
  return out;
}

function make(api, ui, t) {
  const { kids, root, label, tagsOf } = t;

  /** 순서를 바꿀 묶음들: [{parent, slots: 바꿀 자리의 번호, items: 그 자리의 항목}] */
  function groups(target) {
    if (target === 'sel') {
      const sel = new Set(api.view.selection()), byP = new Map();
      for (const id of sel) {
        const n = api.nodes.get(id);
        if (!n || sel.has(n.parent_id)) continue; // 고른 항목의 하위는 부모와 함께 움직여요
        if (!byP.has(n.parent_id ?? null)) byP.set(n.parent_id ?? null, null);
      }
      return [...byP.keys()].map((p) => {
        const all = kids(p), slots = [];
        all.forEach((c, k) => { if (sel.has(c.id)) slots.push(k); });
        return { parent: p, all, slots, items: slots.map((k) => all[k]) };
      }).filter((g) => g.items.length > 1);
    }
    const out = [];
    const add = (p) => { const all = kids(p); if (all.length > 1) out.push({ parent: p, all, slots: all.map((_, k) => k), items: all }); };
    if (target === 'all') (function walk(p) { add(p); for (const c of kids(p)) walk(c.id); })(root());
    else add(root());
    return out;
  }
  const ctxOf = (n, k) => {
    const text = n.content;
    return {
      text, idx: k + 1, kids: kids(n.id).length, tags: tagsOf(text),
      num: (() => { const x = text.match(/-?\d+(?:\.\d+)?/); return x ? +x[0] : null; })(),
      m: (re) => { const x = text.match(re); return x ? (x[1] ?? x[0]) : null; },
      has: (s) => text.includes(s),
    };
  };
  /** 한 묶음의 새 순서 */
  function reorder(items, o) {
    if (o.method === 'reverse') return [...items].reverse();
    if (o.method === 'shuffle') return shuffle(items, o.rnd);
    if (o.method === 'rotate') { const k = ((Math.round(o.k) % items.length) + items.length) % items.length; return [...items.slice(-k || items.length), ...items.slice(0, -k || items.length)].slice(0, items.length); }
    if (o.method === 'interleave') { // k묶음으로 나눠 번갈아: 1a 1b 1c, 2a 2b … (k=2면 앞 절반 · 뒤 절반)
      const k = Math.max(2, Math.min(items.length, Math.round(o.k) || 2)), size = Math.ceil(items.length / k), parts = [], out = [];
      for (let p = 0; p < k; p++) parts.push(items.slice(p * size, (p + 1) * size));
      for (let i = 0; i < size; i++) for (const part of parts) if (i < part.length) out.push(part[i]);
      return out;
    }
    const keyed = items.map((n, k) => ({ n, key: o.fn(ctxOf(n, k)) }));
    keyed.sort((a, b) => cmp(a.key, b.key) * (o.desc ? -1 : 1)); // 같은 값이면 원래 순서 그대로 (안정 정렬)
    return keyed.map((x) => x.n);
  }

  async function apply(plan) { // 바꿀 자리에만 새 순서를 넣고, 나머지 형제는 그대로 — 모든 묶음을 한 번에 (⌘Z 한 번에)
    const ops = plan.flatMap((g) => {
      const ids = g.all.map((n) => n.id);
      g.slots.forEach((slot, i) => { ids[slot] = g.next[i].id; });
      return ids.map((id, position) => ({ id, parent_id: g.parent, position }));
    });
    await api.nodes.apply(ops);
  }

  return {
    async sort() { // 예전 ord
      const hasSel = api.view.selection().length > 1;
      let plan = [];
      const o = await ui.form({
        title: hasSel ? `정렬 · 고른 ${api.view.selection().length}개` : `정렬 · ${label()}`, submit: '바꾸기', focus: 'submit',
        values: { target: hasSel ? 'sel' : 'screen', how: 'text', expr: 'text', desc: false, k: null },
        moreOpen: (v) => !MAIN.includes(v.how),
        fields: [
          { key: 'how', type: 'seg', options: seg(MAIN) },
          { key: 'how', type: 'seg', options: seg(Object.keys(HOWS).filter((k) => !MAIN.includes(k))), more: true },
          { key: 'expr', label: '식', type: 'text', mono: true, show: (v) => v.how === 'expr' },
          { type: 'help', label: '식 쓰는 법', text: HELP, show: (v) => v.how === 'expr' },
          { key: 'k', type: 'number', step: 1, show: (v) => v.how === 'interleave' || v.how === 'rotate', placeholder: '자동',
            label: (v) => (v.how === 'rotate' ? '몇 칸 (−면 반대로)' : '몇 묶음') },
          { key: 'desc', type: 'check', label: '큰 것부터', show: isSort },
          { key: 'target', label: '어디를', type: 'seg', more: true, options: [...(hasSel ? [['sel', '고른 항목']] : []), ['screen', '이 화면 맨 위 단계'], ['all', '모든 단계']] },
        ],
        change: (key) => (key === 'how' ? { k: null } : null),
        buttons: [{ label: '다시 섞기', show: (v) => v.how === 'shuffle' }],
        history: {
          key: 'ord',
          show: (v) => `${howOf(v) === 'expr' ? v.expr : HOWS[howOf(v)]?.[0]}${v.method === 'sort' ? (v.desc ? ' ↓' : '') : v.k ? ` · ${v.k}` : ''}`,
          pick: (v) => ({ how: howOf(v), desc: !!v.desc, expr: v.expr || 'text', k: v.k || null }),
          save: (v) => ({ ...planOf(v), desc: isSort(v) && v.desc, k: v.k }),
        },
        preview: (v) => {
          plan = [];
          const { method, expr } = planOf(v), o = { method, desc: v.desc, k: v.k || (method === 'rotate' ? 1 : 2), fn: method === 'sort' ? compile(expr) : null, rnd: Math.random };
          const gs = groups(v.target);
          if (!gs.length) return { rows: [{ muted: true, text: '항목이 둘 이상 있어야 해요' }], ok: false };
          let moved = 0, total = 0;
          const next = gs.map((g) => {
            if (g.items.length > MAX) throw new Error(`한 부모 아래 ${MAX}개를 넘는 항목은 처리하지 않아요`);
            const n = reorder(g.items, o);
            total += n.length; moved += n.filter((x, k) => x !== g.items[k]).length;
            return { ...g, next: n };
          });
          plan = next;
          const g = plan[0];
          return {
            ok: moved > 0,
            note: moved ? `${total}개 중 ${moved}개가 움직여요` : '이미 이 순서예요',
            rows: [
              ...(plan.length > 1 ? [{ muted: true, text: `${g.parent === null ? '홈' : api.nodes.get(g.parent)?.content || '(빈 항목)'} 아래 (첫 묶음)` }] : []),
              ...g.next.slice(0, 40).map((n, k) => ({ num: k + 1, text: n.content, changed: n !== g.items[k] })),
              ...(g.next.length > 40 ? [{ muted: true, text: `… 외 ${g.next.length - 40}개` }] : []),
            ],
          };
        },
      });
      if (!o || !plan.length) return;
      await apply(plan);
      ui.toast('순서를 바꿨어요', 1.5);
    },
    /** 창 없이 바로: { method, by, desc, k } — 고른 항목이 둘 이상이면 그 항목들, 없으면 화면 바로 아래 */
    async perform({ method = 'sort', by = 'text', desc = false, k = null } = {}) {
      if (!METHODS.some(([m]) => m === method)) throw new Error(`method는 ${METHODS.map(([m]) => m).join(' · ')} 중 하나예요`);
      const o = { method, desc: !!desc, k: k || (method === 'rotate' ? 1 : 2), fn: method === 'sort' ? compile(String(by || 'text')) : null, rnd: Math.random };
      const gs = groups(api.view.selection().length > 1 ? 'sel' : 'screen');
      if (!gs.length) return '순서를 바꿀 항목이 둘 이상 없어요';
      const plan = gs.map((g) => ({ ...g, next: reorder(g.items, o) }));
      await apply(plan);
      return `${plan.reduce((n, g) => n + g.next.length, 0)}개 항목의 순서를 바꿨어요 (${method})`;
    },
  };
}

export default (api) => command(api, { name: 'sort', category: '구조', risk: 'destroy', params: { method: { one: ['sort', 'reverse', 'shuffle', 'rotate', 'interleave'], desc: 'sort(기본) · reverse · shuffle · rotate · interleave' }, by: { type: 'text', desc: '기준 식 — text(글, 기본) · num(첫 숫자) · kids(하위 개수)' }, desc: { type: 'boolean', desc: '내림차순이면 true' } }, examples: [{ say: '가나다순으로 정렬해 줘', args: { by: 'text' } }], perform: (a, u, t, v) => make(a, u, t).perform(v), label: '정렬 · 순서 바꾸기', selection: '정렬', selectionMin: 2, make }); // 둘 이상 고르면 선택 막대에 '정렬'
