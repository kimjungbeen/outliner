// 취소선 (strike) — 고른 글자를 ~~ 로 감싸요 · 이미 감싸져 있으면 풀어요 · 안 고르면 기호 한 쌍 사이에 커서. 글자 메뉴에도 떠요
import { command } from './_kit.js';
import { toggleMark } from './_tools.js';

export default (api) => command(api, {
  name: 'strike', category: '서식', params: { part: { type: 'text', desc: '항목 글의 이 부분만 (없으면 글 전체)' } }, perform: (a, u, t, { part }) => t.editTargets((s) => toggleMark(s, '~~', part)),
  label: '취소선', keys: 'Alt+Z', preload: false,
  text: { label: 'S', title: '취소선', group: 'md', order: 12, style: 'text-decoration:line-through', active: (ctx) => ctx.wrapped('~~') },
  make: (api) => ({ strike: () => api.text.wrap('~~') || api.ui.toast('글자를 고르거나 커서를 두세요') }),
});
