// 할 일 (todo) — 커서 항목 맨 앞에 [ ] 넣기 → 한 번 더 누르면 [x] → 한 번 더 누르면 떼기
// 여러 항목을 고르면 모두 함께: 첫 항목의 다음 단계로 맞춰요 (섞여 있어도 한 모양으로)
import { command } from './_kit.js';

const BOX = /^(\s*)\[( |x|X)\](?=\s|$)/;

/** 글의 다음 단계: [ ] 없음 → todo → done → none */
const stepOf = (s) => { const m = BOX.exec(s); return !m ? 'todo' : m[2] === ' ' ? 'done' : 'none'; };

/** 글 → 다음 모양: state(todo · done · none)를 주면 그 모양으로, 없으면 [ ] → [x] → 떼기 */
function nextOf(s, state) {
  const m = BOX.exec(s), indent = m?.[1] ?? '', bare = m ? s.slice(m[0].length).replace(/^\s/, '') : s;
  const want = state ?? stepOf(s);
  return want === 'none' ? bare : `${indent}[${want === 'done' ? 'x' : ' '}] ${bare}`;
}

export default (api) => command(api, {
  name: 'todo', category: '서식', keys: 'Ctrl+Enter', params: { state: { one: ['todo', 'done', 'none'], desc: 'todo(할 일) · done(끝남) · none(떼기) — 없으면 다음 단계로' } }, perform: (a, u, t, { state }) => { const first = t.targets()[0], want = state ?? (first ? stepOf(first.content) : undefined); return t.editTargets((s) => nextOf(s, want)); }, // 여러 항목이면 첫 항목의 다음 단계로 모두
  examples: [{ say: '이거 할 일로 만들어 줘', args: { ids: ['이거'] } }], label: '할 일 체크박스', selection: '할 일', preload: false,
  make: (api, ui, t) => ({
    async todo() {
      const sel = api.view.selection();
      if (sel.length > 1) { // 여러 항목: 첫 항목의 다음 단계로 모두 맞춰요 — 고른 상태는 그대로
        const want = stepOf(api.nodes.get(sel[0]).content); // 바꾸기 전에 정해요 (첫 항목부터 바뀌어요)
        const r = await t.editTargets((s) => nextOf(s, want));
        if (!r.ok) api.ui.toast(r.message);
        return;
      }
      const id = sel[0] ?? api.view.cursorId(), n = id != null && api.nodes.get(id);
      if (!n) return api.ui.toast('할 일로 만들 항목에 커서를 두거나 항목을 고르세요');
      await api.view.flush();
      const next = nextOf(n.content);
      await api.nodes.update(id, { content: next });
      api.view.focus(id, 'end');
    },
  }),
});
