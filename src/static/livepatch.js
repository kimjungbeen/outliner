// 다른 창의 변경을 '그 줄만' 반영해요 — 글만 바뀌었으면 화면 전체를 다시 그리지 않아요 (sync.js → render.js loadZoom).
//   같은 브라우저 창끼리 치는 글자 나누기(sync.js)도 여기 patchNode로 칠해요.
//   전체를 다시 그리면 줄이 모두 새로 만들어져 깜빡이고, 화면 안 임베드(항목 화면 iframe)도 다시 받아요. 항목 · 차례 · 접힘이 바뀌면 목록을 다시 맞춰요 (rowsync.js)
import { emit, state } from './base.js';
import { caretOffset, setCaret } from './caret.js';
import { upsert } from './data.js';
import { scheduleAttach } from './attach.js';
import { paintText, scheduleMarks } from './paint.js';

/** 한 항목의 글을 그 자리에서 고쳐 칠해요 (화면에 없으면 기억만): 서버에서 받은 것 · 다른 창이 치는 중인 것 둘 다 */
export function patchNode(n) {
  upsert(n);
  const o = state.nodes.get(n.id);
  emit('node:update', o);
  const el = document.querySelector(`#tree .text[data-id="${n.id}"]`);
  if (el && el.textContent !== n.content) {
    const at = document.activeElement === el ? caretOffset(el) : null; // 내가 고치던 줄을 다른 창이 고쳤으면 커서 자리는 그대로
    paintText(el, n.content);
    if (at !== null) setCaret(el, Math.min(at, n.content.length));
  }
  if (el) scheduleAttach(o); // 첨부(이미지 · 임베드)는 바뀐 것만 (attach.js)
}

/** 다른 창의 변경이 '글만 바뀜'이면(항목 · 차례 · 접힘이 그대로) 바뀐 줄의 글만 고쳐 칠해요 → 했는지. 구조가 바뀌었으면 false (전체 다시 그리기) */
export function patchInPlace(v, renderHeader) {
  const lists = Object.entries(v.lists);
  if (lists.length !== state.ch.size) return false;
  for (const [k, l] of lists) {
    const c = state.ch.get(k === 'root' ? null : +k);
    if (!c || c.total !== l.total || c.ids.length !== l.ids.length || c.ids.some((id, i) => id !== l.ids[i])) return false;
  }
  const changed = [];
  for (const n of [...v.nodes, ...(v.node ? [v.node] : [])]) {
    const o = state.nodes.get(n.id);
    if (!o || !!o.collapsed !== !!n.collapsed || !!o.hk !== !!n.hk || (o.parent_id ?? null) !== (n.parent_id ?? null)) return false;
    if (o.content !== n.content) changed.push(n);
  }
  for (const n of changed) patchNode(n);
  state.path = v.path;
  renderHeader(); // 위쪽 경로 · 제목 (render.js)
  scheduleMarks();
  return true;
}
