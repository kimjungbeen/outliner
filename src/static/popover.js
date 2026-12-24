// 붙는 작은 칸 (그릇) — 글자 · 단추 옆에 뜨는 것들이 같은 자리 잡기를 써요: 태그 목록(# · @) · 태그 메뉴 · 글자 메뉴 · 툴팁
//   anchor(칸, 기준 사각형, { side, align, gap, margin, dx }) — 자리만 잡아요 (자리가 없으면 반대쪽으로, 화면 밖으로 안 나가게)
//   popover({ rect, cls, role, label, state, body: (상태, set, close) => 뷰, … }) → { box, update(바뀐 값, 새 사각형), close } — view.js로 그린 칸
//     바깥을 누르거나 Esc · 스크롤하면 닫혀요. 커서는 가져가지 않아요 (글을 쓰던 칸이 그대로 키를 받아요)
import { mount } from './view/view.js';

/** 칸을 rect 옆에 놓기 → 놓은 쪽 'below' | 'above'. side: 먼저 볼 쪽 · align: 'center'(가운데 맞춤) | 'start'(왼쪽 맞춤) · dx: 옆으로 더 */
export function anchor(box, rect, { side = 'below', align = 'center', gap = 6, margin = 8, dx = 0 } = {}) {
  box.style.left = '0px'; // 지난 자리에서 재면 오른쪽 끝에 걸려 줄이 바뀌어요 — 왼쪽 끝에서 재요
  const w = box.offsetWidth, h = box.offsetHeight;
  const fitsBelow = rect.bottom + gap + h <= innerHeight - margin, fitsAbove = rect.top - gap - h >= margin;
  const below = side === 'below' ? fitsBelow || !fitsAbove : !fitsAbove && fitsBelow;
  const x = (align === 'center' ? rect.left + rect.width / 2 - w / 2 : rect.left) + dx;
  box.style.left = `${Math.max(margin, Math.min(x, innerWidth - w - margin))}px`;
  box.style.top = `${below ? rect.bottom + gap : rect.top - gap - h}px`;
  return below ? 'below' : 'above';
}

/** 붙는 칸 하나: rect 옆에 body로 그린 칸 → { box, update(patch, rect?), close } */
export function popover({ rect, cls = '', role = 'menu', label = '', state = {}, body, side = 'below', align = 'start', gap = 6, dx = 0, onClose = null } = {}) {
  const box = document.createElement('div');
  box.className = `v-pop ${cls}`.trim();
  if (role) box.setAttribute('role', role);
  if (label) box.setAttribute('aria-label', label);
  document.body.append(box);
  let now = rect, closed = false;
  const place = () => anchor(box, now, { side, align, gap, dx });
  const outside = (e) => { if (!box.contains(e.target)) close(); };
  const key = (e) => { if (e.key === 'Escape') { e.preventDefault(); close(); } };
  addEventListener('mousedown', outside, true);
  addEventListener('keydown', key, true);
  addEventListener('scroll', close, { passive: true, capture: true });
  function close() {
    if (closed) return;
    closed = true;
    removeEventListener('mousedown', outside, true);
    removeEventListener('keydown', key, true);
    removeEventListener('scroll', close, { capture: true });
    m.unmount(); box.remove();
    onClose?.();
  }
  const m = mount(box, state, (s, set) => body(s, set, close));
  box.addEventListener('mousedown', (e) => { if (!(e.target instanceof HTMLInputElement)) e.preventDefault(); }); // 눌러도 글 칸의 커서 · 고른 글자가 그대로
  place();
  return {
    box, close, get closed() { return closed; },
    /** 바뀐 값으로 바로 다시 그리고 (rect를 주면 그 자리로) 다시 놓아요 */
    update(patch = {}, r = null) { if (closed) return; Object.assign(m.state, patch); m.render(); if (r) now = r; place(); },
  };
}
