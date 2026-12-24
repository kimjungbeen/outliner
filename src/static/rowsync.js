// 이미 그린 줄 되쓰기: 목록을 다시 그릴 때 그대로인 줄은 두고, 바뀐 줄만 만들고 · 옮기고 · 빼요 (render.js가 써요)
//   모두 새로 만들면 화면 밖 줄의 높이까지 다시 재야 보던 자리를 지킬 수 있어서, 줄이 수천 개면 한 번 고칠 때마다 멈춰요.
//   그대로 둔 줄은 브라우저가 높이를 기억하고 있고, 커서 · 임베드 · 재생 중인 영상도 그대로예요.
//   draw(render.js가 넘겨요): { row(n): 줄 만들기, shown(pid): 보일 하위 항목들, tail(pid): 맨 끝 '더 보기' 줄 또는 null, wait(n): 하위를 받는 동안 보일 줄 }
import { state } from './base.js';
import { syncAttach } from './attach.js';
import { hasKids, isOpen } from './data.js';
import { paintText } from './paint.js';

const drawn = new WeakMap(); // .node → { n: 그 줄을 만든 항목, look: 그때의 모양 }
let count = 0;
/** 펼침 단추와 점의 모양을 정하는 것 — 이게 바뀌면 그 줄은 새로 만들어요 */
const look = (n) => (!hasKids(n) ? 'leaf' : n.collapsed ? 'folded' : 'open');

/** 줄을 새로 만들었어요 (rowFor가 불러요) */
export function markDrawn(el, n) { count++; drawn.set(el, { n, look: look(n) }); }
/** 지금까지 새로 만든 줄 수 — 앞뒤로 재서 얼마나 새로 그렸는지 봐요 */
export const drawnCount = () => count;

/** 그 줄을 그대로 쓸 수 있나: 같은 항목 객체여야 해요 (줄의 단추 · 글 칸이 그 객체를 고쳐요) */
function reusable(el, n) {
  const d = drawn.get(el);
  return !!d && d.n === n && d.look === look(n);
}

/** 그대로 쓰는 줄의 속을 지금 항목에 맞춰요: 글 · 찾은 표시 · 첨부 · 하위 */
function patchRow(el, n, draw) {
  const row = el.querySelector(':scope > .row');
  paintText(row.querySelector(':scope > .text'), n.content, { check: true });
  row.classList.toggle('found', state.hl.has(n.id));
  syncAttach(el, n);
  if (!isOpen(n)) return;
  const box = el.querySelector(':scope > .children');
  if (state.ch.has(n.id)) syncList(box, n.id, draw); else box.replaceChildren(draw.wait(n));
}

/** 줄 하나(와 그 하위)를 지금 항목에 맞춰요 */
export function syncRow(el, n, draw) {
  if (reusable(el, n)) patchRow(el, n, draw); else el.replaceWith(draw.row(n));
}

/** 한 부모의 하위 목록(box)을 지금 차례에 맞춰요 */
export function syncList(box, pid, draw) {
  const want = draw.shown(pid), wanted = new Set(want), keep = new Map(); // 항목 → 그대로 쓸 줄
  for (const el of [...box.children]) {
    const n = state.nodes.get(+el.dataset.nid);
    if (wanted.has(n) && !keep.has(n) && reusable(el, n)) keep.set(n, el); else el.remove();
  }
  // 그대로 쓰는 줄 먼저: 그 안에서 빠진 줄의 이미지를 새로 만드는 줄이 옮겨 쓸 수 있게 (attach.js holdImgs)
  for (const [n, el] of keep) patchRow(el, n, draw);
  let at = box.firstChild; // 다음 줄이 놓일 자리
  for (const n of want) {
    const el = keep.get(n) ?? draw.row(n);
    if (at && at !== el && at.nextSibling === el) at.remove(); // 한 줄이 뒤로 옮겨졌어요 → 뒤의 줄들을 모두 당기지 않고 그 줄만 빼요 (제 차례에 다시 들어가요)
    else if (at !== el) { box.insertBefore(el, at); continue; }
    at = el.nextSibling;
  }
  const tail = draw.tail(pid);
  if (tail) box.append(tail);
}
