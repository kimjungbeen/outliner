// 글 쓰기 (type) — 커서 자리에 글을 넣어요, 사람이 친 것처럼 (⌘Z 돼요). 매크로에서 키(key) · 명령 사이에 글을 넣을 때 써요
import { command } from './_kit.js';

export default (api) => command(api, {
  name: 'type', category: '도구',
  label: '글 쓰기',
  params: { text: { type: 'text', required: true, desc: '커서 자리에 넣을 글' } },
  examples: [{ say: '여기에 할 일이라고 적어', args: { text: '할 일' } }],
  preload: false,
  perform: (a, u, t, v) => write(a, v.text),
  make: (a, ui) => ({
    async type() {
      const v = await ui.form({ title: '글 쓰기', submit: '넣기', focus: 'text', values: { text: '' }, fields: [{ key: 'text', type: 'text', label: '넣을 글' }] });
      if (!v?.text) return;
      const r = write(a, v.text);
      if (r.ok === false) ui.toast(r.message, 3, true);
    },
  }),
});

function write(api, text) {
  let at = api.text.caret();
  if (!at) { api.view.restoreFocus(); if (api.view.cursorId() != null) api.view.focus(api.view.cursorId()); at = api.text.caret(); }
  if (!at) return { ok: false, message: '글을 넣을 항목에 커서를 먼저 두세요' };
  at.insert(text, { space: false });
  return '글을 넣었어요';
}
