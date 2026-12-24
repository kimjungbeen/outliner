// 항목 만들기 · 나누기 · 지우기 · 복제 — 키보드(keyboard.js)와 + 단추가 불러요. 어떤 키로 부르는지는 모르고, 할 일만 해요
import { $, emit, state, timers, toast } from './base.js';
import { captureFocus } from './caret.js';
import { chInsert, chRemove, flushAll, isOpen, later, newId, newIdNow, purge, refresh, saveNew, write } from './data.js';
import { undoApply, undoPush } from './history.js';
import { paintText } from './paint.js';
import { afterDraw, redrawParent, render, rowFor } from './render.js';

/** 맨 앞에서 Enter: 바로 위에 빈 항목을 만들고 커서를 그리로 (지금 항목은 글 · 하위 그대로 아래로 내려가요) */
async function insertAbove(n, text, i) {
  n.content = text.textContent;
  const parent = n.parent_id, id = newIdNow() ?? await newId();
  const entry = { k: 'apply', token: null }; // 저장이 끝나면 표가 채워져요
  undoPush(entry);
  const node = { id, parent_id: parent, content: '', collapsed: 0, hk: 0 };
  state.nodes.set(id, node);
  chInsert(parent, id, i);
  saveNew(node, parent, i, { undo: entry });
  state.focusId = id;
  state.focusPos = 0;
  const row = document.querySelector(`#tree .node[data-nid="${n.id}"]`);
  if (row) { captureFocus(); row.before(rowFor(node)); state.focusId = id; state.focusPos = 0; afterDraw(); } else redrawParent(parent);
  emit('node:create', node);
}

/** Enter: 커서 자리에서 글을 둘로 — 뒷부분은 새 항목으로 (펼쳐진 하위가 있으면 첫 자식으로) */
async function splitAt(n, text, caret, i) {
  const full = text.textContent;
  const head = full.slice(0, caret), rest = full.slice(caret);
  const open = isOpen(n); // 펼쳐진 하위 항목이 있으면 첫 번째 자식으로
  const parent = open ? n.id : n.parent_id, idx = open ? 0 : i < 0 ? null : i + 1;
  const id = newIdNow() ?? await newId();
  const wasText = n.content;
  n.content = head;
  const entry = { k: 'apply', token: null }; // 앞 글 고치기와 새 항목을 ⌘Z 한 번에 (서버가 기록)
  undoPush(entry);
  clearTimeout(timers.get(n.id));
  timers.delete(n.id);
  if (wasText !== head) emit('node:update', n);
  const node = { id, parent_id: parent, content: rest, collapsed: 0, hk: 0 };
  state.nodes.set(id, node);
  const inside = chInsert(parent, id, idx);
  const c = state.ch.get(parent);
  state.focusId = id;
  state.focusPos = 0;
  saveNew(node, parent, idx, { before: [{ id: n.id, content: head }], undo: entry });
  const box = parent === state.zoom ? $('#tree') : document.querySelector(`#tree .node[data-nid="${parent}"] > .children`);
  const at = idx ?? (c ? c.ids.length - 1 : 0);
  if (inside && box && at < c.show) {
    // 빠른 길: 새 행 하나만 끼워 넣어요 (형제가 수백 개여도 비용이 같아요)
    captureFocus();
    const els = [...box.children].filter((x) => x.classList.contains('node'));
    box.insertBefore(rowFor(node), els[at] ?? box.querySelector(':scope > .more'));
    redrawRowOf(n); // 방금 잘라낸 앞부분 내용 반영
    afterDraw();
  } else redrawParent(parent);
  emit('node:create', node);
}

/** 빈 항목에서 Backspace: 그 항목을 지우고 커서는 위 항목 끝으로. visible: 화면에 보이는 글 칸들 */
function removeEmpty(n, text, visible) {
  clearTimeout(timers.get(n.id));
  timers.delete(n.id);
  const prev = visible[visible.indexOf(text) - 1];
  const delId = n.id, pid = n.parent_id;
  const entry = { k: 'apply', token: null }; // 서버가 전 모습을 남겨요 → ⌘Z로 되살려요 (표는 저장이 끝나면)
  undoPush(entry);
  later(async () => { entry.token = (await write([{ id: delId, delete: true }])).undo ?? null; });
  chRemove(pid, delId);
  const wrap = document.querySelector(`#tree .node[data-nid="${delId}"]`);
  purge(delId);
  if (prev) { state.focusId = +prev.dataset.id; state.focusPos = 'end'; }
  if (wrap && state.ch.get(pid)?.total > 0) { wrap.remove(); afterDraw(); } // 빠른 길: 그 행만 지워요
  else redrawParent(pid);
  emit('node:delete', n);
}

function redrawRowOf(n) { // 행 하나의 글자만 다시 맞춰요 (하위 행은 건드리지 않아요)
  const el = document.querySelector(`#tree .text[data-id="${n.id}"]`);
  if (el) paintText(el, n.content);
}

/** 항목 복제 (하위 포함) — 바로 아래에, 커서는 복제본 끝으로 */
async function duplicateNode(id) {
  const n = state.nodes.get(id);
  if (!n) return;
  await flushAll();
  const w = await write([{ duplicate: id }]);
  if (w.error) return toast(w.error);
  undoApply(w);
  const r = { id: w.made[0] };
  state.focusId = r.id; state.focusPos = 'end';
  state.ensure = n.parent_id === state.zoom ? r.id : null;
  await refresh();
}

/** 지금 화면 맨 아래에 새 항목 (+ 단추 · 하위가 없는 항목에서 Enter) */
async function addLast() {
  const id = newIdNow() ?? await newId();
  const node = { id, parent_id: state.zoom, content: '', collapsed: 0, hk: 0 };
  state.nodes.set(id, node);
  chInsert(state.zoom, id, null);
  const entry = { k: 'apply', token: null };
  undoPush(entry);
  saveNew(node, state.zoom, null, { undo: entry });
  state.focusId = id;
  state.focusPos = 'end';
  const c = state.ch.get(state.zoom);
  if (c && c.ids.includes(id)) render();
  else { state.ensure = null; await refresh(); }
}

export { addLast, duplicateNode, insertAbove, removeEmpty, splitAt };
