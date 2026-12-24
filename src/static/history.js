// 되돌리기 기록 쌓기 (되돌리는 일은 undo.js)
import { undo } from './data.js';

// ---- 되돌리기 / 다시 실행 (Ctrl/⌘+Z · Ctrl/⌘+Shift+Z · Ctrl+Y) ----
// 이 화면에서 한 일(글 고치기 · 만들기 · 지우기 · 옮기기 · 붙여넣기 · 복제 · 완료)을 차례로 기록해요.
// 지운 항목은 하위까지 원래 id 그대로 되살려요(/api/restore). 글자 입력은 1.5초 안에 이어진 건 한 번으로 묶어요.
function undoPush(e) {
  if (undo.busy) return;
  undo.stack.push(e);
  undo.redo.length = 0;
  if (undo.stack.length > undo.max) undo.stack.shift();
}
function undoGroupSince(mark) { // mark 뒤에 쌓인 되돌리기들을 하나로 (⌘Z 한 번에 모두)
  const items = undo.stack.splice(mark);
  if (items.length > 1) undo.stack.push({ group: items }); else if (items.length) undo.stack.push(items[0]);
}
/** 서버가 기록한 바꾸기(write의 결과 r.undo)를 되돌리기에 쌓아요 → 쌓았나 */
function undoApply(r) {
  if (!r?.undo) return false;
  undoPush({ k: 'apply', token: r.undo });
  return true;
}
function undoClear() { undo.stack.length = 0; undo.redo.length = 0; }
function undoText(n, from) {
  if (undo.busy || from === n.content) return;
  const now = Date.now(), top = undo.stack[undo.stack.length - 1];
  if (top && top.k === 'text' && top.id === n.id && now - top.t < 1500) { top.to = n.content; top.t = now; undo.redo.length = 0; return; }
  undoPush({ k: 'text', id: n.id, from, to: n.content, t: now });
}

export { undoApply, undoClear, undoGroupSince, undoPush, undoText };
