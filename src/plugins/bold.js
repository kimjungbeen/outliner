// 굵게 (bold) — 고른 글자를 ** 로 감싸요 · 이미 감싸져 있으면 풀어요 · 안 고르면 기호 한 쌍 사이에 커서. 글자 메뉴에도 떠요
import { command } from './_kit.js';
import { toggleMark } from './_tools.js';

export default (api) => command(api, {
  name: 'bold', category: '서식', keys: 'Ctrl+B', examples: [{ say: '이거 굵게 해 줘', args: { ids: ['이거'] } }], params: { part: { type: 'text', desc: '항목 글의 이 부분만 (없으면 글 전체)' } }, perform: (a, u, t, { part }) => t.editTargets((s) => toggleMark(s, '**', part)),
  label: '굵게', preload: false,
  text: { label: 'B', title: '굵게', group: 'md', order: 10, style: '', active: (ctx) => ctx.wrapped('**') },
  make: (api) => ({ bold: () => api.text.wrap('**') || api.ui.toast('글자를 고르거나 커서를 두세요') }),
});
