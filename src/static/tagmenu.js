// # · @ 태그 목록 — 붙는 작은 칸(popover.js)에 view.js로 그려요. 키는 글 칸이 그대로 받고(커서를 옮기지 않아요), 여기서 가로채요
import { read } from './data.js';
import { caretOffset, textPoint } from './caret.js';
import { popover } from './popover.js';
import { Element, Text } from './view/view.js';

// ---- 태그 목록: 항목에서 #·@를 치면 DB에 있는 태그를 보여줘요 (↑↓ 고르기 · Enter/Tab 넣기 · Esc 닫기) ----
const tagAc = { pop: null, el: null, start: 0, items: [], active: 0, all: null, at: 0, loading: null };
const TAG_TYPING = /(?<![\p{L}\p{N}_])[#@][\p{L}\p{N}_:-]*$/u;
// 태그 목록은 DB 전체를 훑어요 (항목이 많으면 몇 초). 그래서 한 번에 하나만 받고, 받는 동안 친 글자는 그 결과를 같이 기다려요.
// 받아 둔 목록이 있으면 바로 쓰고, 30초가 지났으면 뒤에서 새로 받아요 — 글자마다 다시 훑으면 서버가 밀려 새 항목 저장까지 늦어져요
function fetchTags() {
  tagAc.loading ||= read('tags').then((r) => { tagAc.all = r.tags; }, () => { tagAc.all ||= []; })
    .finally(() => { tagAc.at = Date.now(); tagAc.loading = null; });
  return tagAc.loading;
}
async function tagList() {
  if (!tagAc.all) await fetchTags();
  else if (Date.now() - tagAc.at > 30000) fetchTags();
  return tagAc.all;
}
function tagAcClose() { const p = tagAc.pop; tagAc.pop = tagAc.el = null; p?.close(); }
async function tagAcUpdate(el) {
  const s = getSelection();
  if (!s.isCollapsed) return tagAcClose();
  const caret = caretOffset(el), m = el.textContent.slice(0, caret).match(TAG_TYPING);
  if (!m) return tagAcClose();
  const all = await tagList();
  if (document.activeElement !== el || caretOffset(el) !== caret) return; // 받는 사이에 계속 타이핑했어요
  const typed = m[0].toLowerCase();
  const items = all.filter(([t]) => t[0] === m[0][0] && t.toLowerCase().startsWith(typed) && t.toLowerCase() !== typed).slice(0, 8);
  if (!items.length) return tagAcClose();
  Object.assign(tagAc, { el, start: caret - m[0].length, items, active: 0 });
  const r = document.createRange(); const [node, off] = textPoint(el, caret);
  r.setStart(node, off); r.collapse(true);
  const rect = r.getClientRects()[0] || el.getBoundingClientRect();
  if (tagAc.pop && !tagAc.pop.closed) return tagAc.pop.update({ items, active: 0 }, rect);
  tagAc.pop = popover({
    rect, cls: 'tag-ac', role: 'listbox', dx: -8, state: { items, active: 0 },
    onClose: () => { tagAc.pop = null; tagAc.el = null; },
    body: (s) => s.items.map(([t, c], i) => Element('div', Text(t).cls('tag-ac-name'), Text(String(c)).cls('tag-ac-num'))
      .cls(i === s.active ? 'tag-ac-item active' : 'tag-ac-item').attr('role', 'option')
      .event('mousedown', (e) => { e.preventDefault(); tagAc.active = i; tagAcPick(); })),
  });
}
function tagAcPick() {
  const { el, start, items, active } = tagAc;
  const tag = items[active]?.[0];
  tagAcClose();
  if (!tag || !el) return;
  const s = getSelection(), r = document.createRange();
  const end = caretOffset(el), after = el.textContent[end];
  r.setStart(...textPoint(el, start)); r.setEnd(...textPoint(el, end));
  s.removeAllRanges(); s.addRange(r);
  document.execCommand('insertText', false, after === ' ' ? tag : `${tag} `); // input 이벤트 → 저장 · 되돌리기도 그대로
}
addEventListener('keydown', (e) => {
  if (!tagAc.pop || e.isComposing || e.keyCode === 229) return;
  if (e.target !== tagAc.el) return tagAcClose();
  const k = e.key, n = tagAc.items.length;
  if (k === 'ArrowDown' || k === 'ArrowUp') tagAc.active = (tagAc.active + (k === 'ArrowDown' ? 1 : n - 1)) % n;
  else if ((k === 'Enter' || k === 'Tab') && !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey) { e.preventDefault(); e.stopImmediatePropagation(); return tagAcPick(); }
  else if (k === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); return tagAcClose(); }
  else return;
  e.preventDefault(); e.stopImmediatePropagation();
  tagAc.pop.update({ active: tagAc.active });
}, true);
document.addEventListener('focusout', () => setTimeout(() => { if (tagAc.el && document.activeElement !== tagAc.el) tagAcClose(); }));
document.addEventListener('selectionchange', () => { // 커서가 태그 밖으로 나가면 닫아요
  if (tagAc.pop && !(getSelection().isCollapsed && TAG_TYPING.test(tagAc.el.textContent.slice(0, caretOffset(tagAc.el))))) tagAcClose();
});

export { tagAcUpdate };
