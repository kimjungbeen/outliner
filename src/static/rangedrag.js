// 전체 선택 키 · 마우스로 여러 항목 고르기 · 고른 항목 다루기
import { $, drag, isMac, state, toast } from './base.js';
import { caretOffset, setCaret } from './caret.js';
import { copyText } from './clip.js';
import { paletteOpen } from './commands.js';
import { flushAll, hasKids, logErr, read, refresh, write } from './data.js';
import { confirmDelete } from './dialog.js';
import { undoApply } from './history.js';
import { clearSel, extendSel, paintSel, rangeDrag, selectAllStep, selectRange, topSelected, visibleIds } from './select.js';
import { afterDraw, redrawMany, setZoom } from './render.js';
import { moveAcrossIds, moveMany, moveNodes } from './edit.js';
import { dropLocal } from './undo.js';
import { txt } from './text.js';
import { setIcon } from './icons.js';

document.addEventListener('keydown', (e) => {
  if (e.isComposing || e.keyCode === 229 || e.altKey || e.shiftKey || e.key.toLowerCase() !== 'a') return;
  if (!(isMac ? e.metaKey : e.ctrlKey)) return;
  if (e.target.closest?.('input, textarea, select, [data-plugin-ui]')) return; // 입력칸에서는 원래대로 글자 전체 선택
  if (paletteOpen()) return;
  e.preventDefault();
  selectAllStep();
});
function rowUnder(x, y) {
  const r = document.elementFromPoint(x, y)?.closest?.('#tree .row');
  return r ? +r.dataset.id : null;
}
function rangeDragUpdate() {
  const id = rowUnder(rangeDrag.x, rangeDrag.y);
  if (id === null) return;
  if (!rangeDrag.active && id === rangeDrag.anchor) return;
  rangeDrag.active = true;
  selectRange(rangeDrag.anchor, id);
}
document.addEventListener('mousemove', (e) => {
  if (rangeDrag.anchor === null || !(e.buttons & 1) || drag.on) return;
  rangeDrag.x = e.clientX;
  rangeDrag.y = e.clientY;
  rangeDragUpdate();
  if (rangeDrag.active && !rangeDrag.timer) { // 화면 위/아래 끝에서는 자동 스크롤
    rangeDrag.timer = setInterval(() => {
      const edge = 60;
      const v = rangeDrag.y < edge ? -14 : rangeDrag.y > innerHeight - edge ? 14 : 0;
      if (v) { scrollBy(0, v); rangeDragUpdate(); }
    }, 30);
  }
});
document.addEventListener('mouseup', () => {
  clearInterval(rangeDrag.timer);
  rangeDrag.timer = 0;
  rangeDrag.anchor = null;
  rangeDrag.active = false;
});
document.addEventListener('mousedown', (e) => { // 빈 곳을 누르면 선택 해제
  if (!state.sel.size || e.button !== 0) return;
  if (e.target.closest?.('.row, #selbar, [data-plugin-ui], .pal-overlay, .more, summary, button, a, input, details')) return;
  clearSel();
});
document.addEventListener('selectstart', (e) => { if (rangeDrag.active) e.preventDefault(); }); // 노드 선택 중엔 글자 하이라이트가 따로 생기지 않게

async function copySelected() {
  await flushAll();
  const r = await fetch(`/api/export?format=md&ids=${topSelected().join(',')}`);
  await copyText((await r.text()).replace(/\n$/, ''));
  toast(txt('app.rangedrag.copied'));
}
async function deleteSelected(ask = true) {
  const ids = topSelected();
  if (!ids.length) return;
  if (ask) {
    const { count } = await read('count', { ids: ids.join(',') });
    const one = ids.length === 1 ? state.nodes.get(ids[0])?.content?.slice(0, 40) || txt('common.empty_item') : null;
    if (!(await confirmDelete(one ?? txt('app.rangedrag.selected_n', { n: ids.length }), count > ids.length ? txt('app.rangedrag.delete_count', { count }) : txt('app.rangedrag.undo_hint')))) return false;
  }
  await flushAll();
  const r = await write(ids.map((id) => ({ id, delete: true }))); // 서버가 하위까지 전 모습을 남겨요 → ⌘Z로 원래 id 그대로
  if (r.error) return toast(r.error, 3000, true);
  undoApply(r);
  if (ids.includes(state.zoom)) { // 들어와 있는 항목(제목)을 지웠으면 한 단계 밖으로
    const up = state.nodes.get(state.zoom)?.parent_id ?? null;
    clearSel();
    setZoom(up);
    return;
  }
  const parents = dropLocal(ids);
  clearSel();
  redrawMany([...parents]);
}

/** 선택한 항목들을 한꺼번에 들여쓰기/내어쓰기. 같은 부모의 연속된 항목은 순서를 유지한 채 함께 움직여요. */
/** 여러 항목을 고른 채 ⌘⇧↑↓: 한 칸씩 함께 옮겨요. 형제 끝에 닿으면 한 항목일 때처럼 부모의 이전 · 다음 형제 안으로 넘어가요. */
let moveChain = Promise.resolve(); // 빠르게 여러 번 눌러도 한 번씩 차례로 (앞의 이동이 끝난 자리에서 다음 이동)
function moveSelected(dir) { moveChain = moveChain.then(() => moveSelectedNow(dir)).catch(logErr); return moveChain; }
/** 제목(들어와 있는 항목)을 고른 채로는 들여쓰기 · 옮기기를 하지 않아요 — 지금 보는 화면 자체가 다른 곳으로 가 버려요 */
const titleSelected = () => state.zoom !== null && state.sel.has(state.zoom);
async function moveSelectedNow(dir) {
  if (titleSelected()) return toast(txt('app.rangedrag.title_no_move'), 2600);
  const top = topSelected();
  if (!top.length) return;
  const pid = state.nodes.get(top[0])?.parent_id;
  const sibs = state.ch.get(pid)?.ids ?? [];
  const idx = top.map((id) => sibs.indexOf(id));
  if (top.some((id) => state.nodes.get(id)?.parent_id !== pid) || idx.some((k, j) => k < 0 || (j && k !== idx[j - 1] + 1)))
    return toast(txt('app.rangedrag.contiguous_only'), 2200);
  const first = idx[0], last = idx[idx.length - 1], total = state.ch.get(pid)?.total ?? 0;
  if (dir < 0 && first > 0) await moveNodes(top, pid, { before: sibs[first - 1] });
  else if (dir > 0 && last < sibs.length - 1) await moveNodes(top, pid, { after: sibs[last + 1] });
  else if (dir < 0 || total <= sibs.length) await moveAcrossIds(top, pid, dir);
  paintSel();
}
/** 고른 항목 중 하위가 있는 것을 모두 접기(collapse) · 펼치기 — 선택은 그대로 (접힌 항목 안의 고른 항목은 보이지 않게 돼요) */
async function foldSelected(collapse) {
  const ids = [...state.sel].filter((id) => { const n = state.nodes.get(id); return n && hasKids(n) && !!n.collapsed !== collapse; });
  if (!ids.length) return;
  await flushAll();
  const r = await write(ids.map((id) => ({ id, collapsed: collapse ? 1 : 0 })), { record: false });
  if (r?.error) return toast(r.error, 3000, true);
  await refresh();
  paintSel();
}
async function indentSelected(out) {
  if (titleSelected()) return toast(txt('app.rangedrag.title_no_indent'), 2600);
  const a0 = document.activeElement;
  const fid = a0?.dataset?.id && state.sel.has(+a0.dataset.id) ? +a0.dataset.id : null, fpos = fid ? caretOffset(a0) : 0;
  await flushAll();
  const top = topSelected(), byParent = new Map();
  for (const id of top) { const pid = state.nodes.get(id).parent_id; (byParent.get(pid) ?? byParent.set(pid, []).get(pid)).push(id); }
  const opened = []; // 접혀 있던 앞 형제 — 안으로 들어가니 펼쳐요
  const moves = []; // 묶음마다 옮길 자리 — 서버에 한 번에 보내요 (수천 개를 골라도 한 번)
  for (const [pid, ids] of byParent) {
    if (out) {
      if (pid === state.zoom) continue; // 현재 화면의 최상위 단계
      const p = state.nodes.get(pid);
      if (p) moves.push({ ids, parent: p.parent_id, pos: { after: p.id } });
    } else {
      const sibs = state.ch.get(pid)?.ids ?? [], idx = new Map(sibs.map((x, i) => [x, i]));
      const set = new Set(ids);
      for (let k = 0; k < ids.length;) { // 연속된 묶음마다: 묶음 바로 앞 형제 밑으로
        const at = idx.get(ids[k]) ?? -1;
        let run = [ids[k]];
        while (k + run.length < ids.length && sibs[at + run.length] === ids[k + run.length]) run.push(ids[k + run.length]);
        k += run.length;
        const prev = at > 0 ? state.nodes.get(sibs[at - 1]) : null;
        if (!prev || set.has(prev.id)) continue;
        if (prev.collapsed) { prev.collapsed = 0; opened.push(prev.id); }
        moves.push({ ids: run, parent: prev.id, pos: {} });
      }
    }
  }
  if (opened.length) await write(opened.map((id) => ({ id, collapsed: 0 })), { record: false });
  const moved = moves.length && await moveMany(moves) ? moves.reduce((m, x) => m + x.ids.length, 0) : 0;
  paintSel();
  if (fid !== null && state.nodes.has(fid)) { state.focusId = fid; state.focusPos = fpos; afterDraw(); }
  return moved;
}

document.addEventListener('keydown', async (e) => {
  if (!state.sel.size || e.isComposing || e.target.closest?.('.text, input, textarea, select, [data-plugin-ui]')) return;
  const mod = e.ctrlKey || e.metaKey, key = e.key.toLowerCase();
  if (e.shiftKey && !mod && (key === 'arrowup' || key === 'arrowdown')) { e.preventDefault(); extendSel(state.head, key === 'arrowup' ? -1 : 1); }
  else if (!e.shiftKey && !mod && !e.altKey && (key === 'arrowup' || key === 'arrowdown')) { // ↑·↓: 선택을 풀고, 선택 범위 바로 위 · 아래 항목의 맨 앞으로 커서
    e.preventDefault();
    const ids = visibleIds(), at = ids.map((id, i) => (state.sel.has(id) ? i : -1)).filter((i) => i >= 0);
    if (!at.length) { clearSel(); return; }
    const up = key === 'arrowup', i = up ? at[0] - 1 : at.at(-1) + 1;
    const target = ids[i] ?? ids[up ? at[0] : at.at(-1)]; // 맨 위 · 맨 아래면 선택 끝 항목 자신
    clearSel();
    if (up && i < 0 && !$('#title').hidden) { setCaret($('#title'), 0); return; } // 맨 위 항목 위 → 제목
    const el = document.querySelector(`#tree .text[data-id="${target}"]`);
    if (el) setCaret(el, 0);
  }
  else if (key === 'tab' && !mod && !e.altKey) { e.preventDefault(); indentSelected(e.shiftKey); }
  else if (mod && !e.shiftKey && !e.altKey && (key === 'arrowup' || key === 'arrowdown')) { e.preventDefault(); foldSelected(key === 'arrowup'); } // ⌘↑ 고른 항목 접기 · ⌘↓ 펼치기
  else if (mod && e.shiftKey && !e.altKey && (key === 'arrowup' || key === 'arrowdown')) { e.preventDefault(); moveSelected(key === 'arrowup' ? -1 : 1); }
  else if (key === 'backspace' || key === 'delete') { e.preventDefault(); deleteSelected(); } // 늘 한 번 더 물어요
  else if (mod && (key === 'c' || key === 'x')) {
    e.preventDefault();
    await copySelected();
    if (key === 'x') await deleteSelected(false);
  }
});
for (const [id, name] of [['#sel-copy', 'copy'], ['#sel-del', 'del'], ['#sel-clear', 'close']]) setIcon($(id), name); // 설명(툴팁)은 index.html data-t-attr
$('#sel-copy').onclick = copySelected;
$('#sel-del').onclick = () => deleteSelected();
$('#sel-clear').onclick = clearSel;

export { copySelected, deleteSelected, indentSelected };
