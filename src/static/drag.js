// 항목 끌어 옮기기
import { drag, mk, state } from './base.js';
import { isOpen, later, patch } from './data.js';
import { dropTarget, dropZone, movesIntoSelf } from './lib.js';
import { leaveText, topSelected } from './select.js';
import { moveNodes } from './edit.js';
import { txt } from './text.js';

// ---- 드래그 앤 드롭 ----
// 점(●)을 끌어서 옮겨요. 행의 위쪽 = 그 항목 앞 · 아래쪽 = 그 항목 뒤 · 가운데 = 그 항목의 하위로.
// 선택된 항목의 점을 끌면 선택한 항목 전부가 함께 옮겨져요. 화면 위/아래 끝으로 가면 자동 스크롤, Esc로 취소.

function onBulletDown(e, n) {
  if (e.button !== 0) return;
  const sx = e.clientX, sy = e.clientY;
  let started = false;
  const move = (ev) => {
    if (!started) {
      if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 6) return; // 6px 미만은 클릭으로 봐요
      started = true;
      beginDrag(n, ev);
    }
    drag.lastEvt = ev;
    updateDrag(ev);
  };
  const finish = async (ev, cancel) => {
    document.removeEventListener('pointermove', move);
    document.removeEventListener('pointerup', up);
    document.removeEventListener('pointercancel', cancelH);
    document.removeEventListener('keydown', esc, true);
    if (started) await endDrag(cancel);
  };
  const up = (ev) => finish(ev, false);
  const cancelH = (ev) => finish(ev, true);
  const esc = (ev) => { if (ev.key === 'Escape') { ev.stopPropagation(); finish(ev, true); } };
  document.addEventListener('pointermove', move);
  document.addEventListener('pointerup', up);
  document.addEventListener('pointercancel', cancelH);
  document.addEventListener('keydown', esc, true);
}

function beginDrag(n, ev) {
  drag.on = true;
  drag.ids = state.sel.has(n.id) ? topSelected() : [n.id];
  drag.drop = null;
  leaveText();
  const g = mk('div', 'dragghost');
  const first = state.nodes.get(drag.ids[0])?.content || txt('common.empty_item');
  g.textContent = drag.ids.length > 1 ? txt('app.drag.more', { slice: first.slice(0, 30), v2: drag.ids.length - 1 }) : first.slice(0, 40);
  document.body.append(g);
  drag.ghost = g;
  drag.line = mk('div', 'dropline');
  drag.line.hidden = true;
  document.body.append(drag.line);
  document.body.classList.add('dragging');
  for (const id of drag.ids) document.querySelector(`#tree .node[data-nid="${id}"]`)?.classList.add('dragsrc');
  drag.raf = requestAnimationFrame(autoScroll);
  updateDrag(ev);
}

function updateDrag(ev) {
  drag.ghost.style.transform = `translate(${ev.clientX + 12}px, ${ev.clientY + 8}px)`;
  drag.targetRow?.classList.remove('drop-child');
  drag.targetRow = null;
  drag.drop = null;
  drag.line.hidden = true;
  const el = document.elementFromPoint(ev.clientX, ev.clientY);
  const rowEl = el?.closest?.('#tree .row');
  if (!rowEl || rowEl.closest('.dragsrc')) return;
  const tn = state.nodes.get(+rowEl.dataset.id);
  if (!tn) return;
  const rect = rowEl.getBoundingClientRect();
  const zone = dropZone(ev.clientY, rect.top, rect.height);
  const c = state.ch.get(tn.id);
  const t = dropTarget(zone, { id: tn.id, parent_id: tn.parent_id, open: isOpen(tn), firstChild: c?.ids[0] ?? null });
  if (movesIntoSelf(state.nodes, drag.ids, t.parent)) return;
  if ((t.pos.before != null && drag.ids.includes(t.pos.before)) || (t.pos.after != null && drag.ids.includes(t.pos.after))) return;
  drag.drop = { ...t, zone, targetId: tn.id };
  const left = rowEl.querySelector('.text').getBoundingClientRect().left;
  if (zone === 'child' && !(isOpen(tn) && c?.ids.length)) {
    rowEl.classList.add('drop-child');
    drag.targetRow = rowEl;
  } else {
    const indent = zone === 'after' && isOpen(tn) && c?.ids.length ? 24 : 0; // 펼쳐진 항목의 첫 자식 자리
    drag.line.style.left = `${left + indent}px`;
    drag.line.style.width = `${Math.max(40, rect.right - left - indent)}px`;
    drag.line.style.top = `${(zone === 'before' ? rect.top : rect.bottom) - 1}px`;
    drag.line.hidden = false;
  }
}

function autoScroll() {
  if (!drag.on) return;
  const y = drag.lastEvt?.clientY;
  if (y !== undefined) {
    const edge = 80, h = innerHeight;
    const v = y < edge ? -(edge - y) / 4 : y > h - edge ? (y - (h - edge)) / 4 : 0;
    if (v) { scrollBy(0, v); updateDrag(drag.lastEvt); }
  }
  drag.raf = requestAnimationFrame(autoScroll);
}

async function endDrag(cancel) {
  const { drop, ids } = drag;
  drag.on = false;
  cancelAnimationFrame(drag.raf);
  drag.ghost?.remove();
  drag.line?.remove();
  drag.targetRow?.classList.remove('drop-child');
  document.body.classList.remove('dragging');
  document.querySelectorAll('.dragsrc').forEach((x) => x.classList.remove('dragsrc'));
  drag.justEnded = true; // 이어서 오는 click(점 클릭 = 이동)은 무시해요
  setTimeout(() => { drag.justEnded = false; }, 0);
  if (cancel || !drop) return;
  const dn = state.nodes.get(drop.parent);
  // 다른 항목 '안'에 넣을 때는 그 항목을 펼치지 않아요: 접혀 있으면 그대로, 하위가 없던 항목이면 접힌 채로 시작
  if (dn && drop.parent === drop.targetId && !isOpen(dn) && !dn.collapsed) { dn.collapsed = 1; later(() => patch(dn.id, { collapsed: 1 })); }
  await moveNodes(ids, drop.parent, drop.pos, null);
}

export { onBulletDown };
