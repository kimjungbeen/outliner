// 되돌리기 · 다시 실행
import { $, emit, http, state, timers, toast } from './base.js';
import { setCaret } from './caret.js';
import { chRemove, flushAll, hasKids, logErr, patch, purge, read, refresh, undo, write } from './data.js';
import { undoApply } from './history.js';
import { redrawParent, setZoom } from './render.js';
import { txt } from './text.js';

/** 위 항목(prevId)으로 합치기: 글은 위 항목 끝에 붙이고, 하위 항목은 위 항목 아래로 옮기고, 이 항목은 지워요. 커서는 붙인 자리.
 *  서버에 한 번에 보내서(write) ⌘Z 한 번에 되돌려요 */
async function mergeIntoPrev(n, text, prevId) {
  const p = state.nodes.get(prevId);
  if (!p || p.id === n.id) return;
  n.content = text.textContent;
  clearTimeout(timers.get(n.id)); timers.delete(n.id);
  await flushAll();
  const tail = n.content, at = p.content.length, ops = [];
  if (hasKids(n)) { // 하위 항목 → 위 항목 아래 (위 항목이 부모면 이 항목 자리, 아니면 맨 끝)
    const kids = (await read('children', { parent: n.id, limit: 5000 })).nodes.map((x) => x.id);
    if (kids.length) {
      if (p.collapsed) ops.push({ id: p.id, collapsed: 0 });
      ops.push({ ids: kids, move: { parent_id: p.id, ...(n.parent_id === p.id ? { after_id: n.id } : {}) } });
    }
  }
  if (tail) ops.push({ id: p.id, content: p.content + tail });
  ops.push({ id: n.id, delete: true });
  const w = await write(ops);
  if (w.error) { toast(w.error); return refresh(); }
  undoApply(w);
  if (tail) { p.content += tail; emit('node:update', p); }
  const pid = n.parent_id;
  chRemove(pid, n.id);
  purge(n.id);
  emit('node:delete', n);
  if (p.id === state.zoom) { // 제목으로 합쳤어요 → 제목 글을 고치고 커서를 제목의 붙인 자리에
    await refresh();
    const t = $('#title'); t.textContent = p.content; setCaret(t, at);
  } else {
    state.focusId = p.id; state.focusPos = at;
    await refresh();
  }
}
function dropLocal(ids) { // 화면 쪽 상태에서 지우고 해당 부모만 다시 그려요
  const parents = new Set();
  for (const id of ids) {
    const n = state.nodes.get(id);
    if (!n) continue;
    parents.add(n.parent_id);
    chRemove(n.parent_id, id);
    purge(id);
  }
  return parents;
}
function inZoom(pid) {
  for (let p = pid, g = 0; g < 500; g++) {
    if (p === state.zoom) return true;
    if (p === null || p === undefined) return state.zoom === null;
    const n = state.nodes.get(p);
    if (!n) return true;
    p = n.parent_id;
  }
  return true;
}
async function setTextTo(id, value) {
  const n = state.nodes.get(id);
  if (!n) return;
  clearTimeout(timers.get(id)); timers.delete(id);
  await patch(id, { content: value });
  if (n) {
    n.content = value;
    emit('node:update', n);
    state.focusId = id; state.focusPos = 'end';
    if (document.querySelector(`#tree .text[data-id="${id}"]`)) redrawParent(n.parent_id);
    else if (inZoom(n.parent_id)) { state.ensure = id; await refresh(); } else setZoom(n.parent_id, id);
  }
}
async function applyUndo(e, redo) {
  if (e.group) { for (const x of redo ? e.group : [...e.group].reverse()) await applyUndo(x, redo); return; }
  if (e.k === 'text') return setTextTo(e.id, redo ? e.to : e.from);
  if (e.k === 'apply') { // 서버가 적어 둔 전 · 뒤 모습으로 (만들기 · 옮기기 · 지우기 · 붙여넣기 · 복제 · 플러그인 바꾸기 모두)
    if (!e.token) return; // 서버에 저장하지 못한 것
    const r = await http('/api/apply/undo', 'POST', { token: e.token, redo });
    if (r?.error) throw new Error(r.error);
    return refresh();
  }
}
async function runUndo(redo) {
  if (undo.busy) return;
  const from = redo ? undo.redo : undo.stack, to = redo ? undo.stack : undo.redo;
  const e = from.pop();
  if (!e) return toast(redo ? txt('app.undo.nothing_to_redo') : txt('app.undo.nothing_to_undo'), 1200);
  undo.busy = true;
  try { await flushAll(); await applyUndo(e, redo); to.push(e); }
  catch (err) { logErr(err); toast(txt('app.undo.undo_failed', { v1: err?.message ? ` — ${err.message}` : '' }), 4000); }
  finally { undo.busy = false; }
}
const undoKey = (e) => { // Ctrl/⌘+Z = 되돌리기 · Ctrl/⌘+Shift+Z, Ctrl+Y = 다시 실행. 처리했으면 true
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return false;
  const k = e.key.toLowerCase();
  if (k === 'z') { e.preventDefault(); e.stopPropagation(); runUndo(e.shiftKey); return true; }
  if (k === 'y' && e.ctrlKey && !e.shiftKey) { e.preventDefault(); e.stopPropagation(); runUndo(true); return true; }
  return false;
};

export { dropLocal, mergeIntoPrev, undoKey };
