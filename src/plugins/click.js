// 항목 누르기 (click) — 항목을 마우스로 누른 것처럼: 커서 두기 · ⇧클릭(여기까지 고르기) · ⌘클릭(더 고르기). 매크로의 보여주기가 써요
//   보통은 지금 자리에서 몇 줄 아래(by)인지로 — 어디서 돌려도 같은 자리만큼 옮겨 가요. same이면 늘 그 항목(item)으로, 화면에 없으면 그 항목이 있는 화면으로 가요
import { command } from './_kit.js';

const AT = /^(start|end|all|\d+(-\d+)?)$/;
const PICK = ['range', 'add'];

/** 하는 일을 쉬운 말로 */
function say(api, { by = 0, item, same, title, pick, at = 'end' }) {
  const text = same && item != null ? api.nodes.get(item)?.content?.trim() : '';
  const where = title ? '화면 제목' : same ? (text ? `‘${text.slice(0, 20)}’` : '정한 항목') : by ? `${Math.abs(by)}줄 ${by > 0 ? '아래' : '위'} 항목` : '지금 항목';
  if (pick === 'range') return `${where}까지 고르기`;
  if (pick === 'add') return `${where} 더 고르기`;
  return `${where} 누르기${{ end: '', start: ' (맨 앞)', all: ' (글 모두 고르기)' }[at] ?? (String(at).includes('-') ? ' (글자 고르기)' : ` (${at}번째 글자 뒤)`)}`;
}

async function click(api, { by = 0, item, same = false, title = false, pick = '', at = 'end' }) {
  const what = { by, title, at, id: same ? item : null, pick };
  if (api.actions.click(what)) return { ok: true, message: '눌렀어요', shown: true };
  if (title) return { ok: false, message: '이 화면에는 제목이 없어요' };
  if (!same) return { ok: false, message: `${Math.abs(by)}줄 ${by < 0 ? '위' : '아래'}에 항목이 없어요` };
  const n = await api.doc.get(item);
  if (!n) return { ok: false, message: '그 항목이 이제 없어요' };
  await api.view.goTo({ id: n.id, parent_id: n.parentId });
  await api.view.idle(2000);
  return api.actions.click(what) ? { ok: true, message: '눌렀어요', shown: true } : { ok: false, message: '그 항목을 화면에서 찾지 못했어요' };
}

export default (api) => command(api, {
  name: 'click', category: '도구', label: '항목 누르기', risk: 'read', preload: false,
  params: {
    by: { type: 'number', desc: '몇 줄 아래로 (음수면 위로)', check: (v) => (Number.isInteger(+v) ? null : '몇 줄인지는 정수로 적어 주세요') },
    pick: { one: PICK, desc: '누르는 법 (없으면 커서 두기): range(여기까지 고르기) · add(더 고르기)' },
    at: { type: 'text', when: { pick: [''] }, desc: '커서 자리: start · end · all(글 모두) · 5(다섯째 글자 뒤) · 3-7(그 글자들 고르기)', check: (v) => (AT.test(v) ? null : `커서 자리를 읽지 못했어요: ${v}`) },
    same: { type: 'boolean', desc: '늘 이 항목이면 true' },
    item: { type: 'number', hidden: true, desc: '항목 번호 (same일 때)' },
    title: { type: 'boolean', hidden: true, desc: '화면 제목이면 true' },
  },
  need: (v) => (v.same && v.item == null ? '늘 누를 항목은 보여주기로 눌러 정해 주세요' : null),
  examples: [{ say: '두 줄 아래 항목에 커서를 둬', args: { by: 2 } }],
  say: (v) => say(api, v),
  perform: (a, u, t, v) => click(a, v),
  make: (a, ui) => ({
    async click() {
      const v = await ui.form({ title: '항목 누르기', submit: '누르기', values: { by: 1 }, fields: [{ key: 'by', type: 'number', label: '몇 줄 아래로 (음수면 위로)' }] });
      if (!v) return;
      const r = await click(a, { by: Math.trunc(+v.by || 0) });
      if (!r.ok) ui.toast(r.message, 3, true);
    },
  }),
});
