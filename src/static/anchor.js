// 보던 자리: 맨 위에 보이는 줄과 그 높이를 기억했다가 그대로 맞춰요 (다시 그릴 때 render.js · 뒤로 가기 backscroll.js · 다른 창의 변경 sync.js)
import { $, state } from './base.js';

/** 맨 위에 보이는 줄 (없으면 null). 줄(.row)을 처음부터 하나씩 재면, 화면 밖이라 건너뛰던 줄(content-visibility)까지 브라우저가
 *  모두 배치해서 긴 목록에서 몇 초씩 멈춰요 → 바깥 상자(.node)만 반씩 나눠 재고, 찾은 상자 안에서만 줄을 봐요 */
function topRow() {
  let box = $('#tree'), row = null;
  while (box) {
    const ks = [...box.children].filter((x) => x.classList.contains('node'));
    let lo = 0, hi = ks.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (ks[m].getBoundingClientRect().bottom > 0) hi = m; else lo = m + 1; }
    if (!ks[lo]) break; // 하위가 모두 위로 지나갔어요 → 그 부모 줄
    row = ks[lo].querySelector(':scope > .row');
    if (row.getBoundingClientRect().bottom > 0) break;
    box = ks[lo].querySelector(':scope > .children');
  }
  return row;
}

// 다른 화면의 변경을 받아 다시 그릴 때 화면이 움직이지 않게: 지금 맨 위에 보이는 행과 그 위치를 기억했다가 그대로 맞춰요.
// (펼쳐진 하위를 나중에 받아 그릴 때도 잠깐 동안 같은 기준으로 다시 맞춰요)
function scrollAnchor() {
  // 커서가 있는 줄이 화면에 보이면 그 줄을 기준으로 (다시 그려도 커서 줄이 같은 높이에 있게)
  const a = document.activeElement;
  const fid = state.focusId ?? (a?.classList?.contains('text') && a.dataset.id ? +a.dataset.id : null);
  if (fid != null) {
    const r = document.querySelector(`#tree .row[data-id="${fid}"]`);
    if (r) { const b = r.getBoundingClientRect(); if (b.bottom > 0 && b.top < innerHeight) return { id: String(fid), top: b.top, y: scrollY, focus: true }; }
  }
  const r = topRow();
  if (r) return { id: r.dataset.id, top: r.getBoundingClientRect().top, y: scrollY };
  return { id: null, top: 0, y: scrollY };
}
function restoreAnchor(a) {
  if (!a) return;
  const r = a.id != null && document.querySelector(`#tree .row[data-id="${a.id}"]`);
  if (r) { const d = r.getBoundingClientRect().top - a.top; if (Math.abs(d) >= 1) scrollBy(0, d); } else if (Math.abs(scrollY - a.y) >= 1) scrollTo(0, a.y);
}

export { restoreAnchor, scrollAnchor };
