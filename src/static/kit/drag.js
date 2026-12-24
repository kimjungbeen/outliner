// 끌기 — 누른 뒤(pointerdown 안에서) 불러요. 앱의 화면 구조는 몰라요
//   dragPointer 바탕 · dragBox 사각형 그리기 · dragStroke 펜으로 긋기 · dragCorner 떠 있는 상자를 옮겨 화면 모서리에 붙이기
import { clamp } from './geom.js';

const far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** 끄는 동안 move(e) · 놓거나 끊기면 up(e) 한 번 → stop(): 도중에 그만두기 (up은 안 불러요). on: 포인터를 듣는 곳 */
export function dragPointer({ move, up = () => {}, on = window }) {
  const stop = () => { on.removeEventListener('pointermove', move); on.removeEventListener('pointerup', end); on.removeEventListener('pointercancel', end); };
  const end = (e) => { stop(); up(e); };
  on.addEventListener('pointermove', move); on.addEventListener('pointerup', end); on.addEventListener('pointercancel', end);
  return stop;
}

/** 사각형 그리기 → Promise<[x, y, w, h] | null(화면에서 min 픽셀보다 작아요)> — 모두 영역에 대한 비율(0 ~ 1, 소수 넷째 자리까지)
 *  area(): 그릴 수 있는 영역의 화면 자리 { left, top, width, height } (끄는 동안 바뀌어도 돼요) · place([x, y, w, h]): 끄는 동안 상자를 그 자리로 */
export function dragBox(e, { area, place, min = 8 }) {
  const at = (ev) => { const r = area(); return [clamp((ev.clientX - r.left) / r.width, 0, 1), clamp((ev.clientY - r.top) / r.height, 0, 1)]; };
  const a = at(e);
  let b = a;
  const rect = () => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])];
  const move = (ev) => { b = at(ev); place(rect()); };
  place(rect());
  return new Promise((ok) => dragPointer({ move, up: (ev) => {
    if (ev.type === 'pointerup') move(ev);
    const r = rect(), box = area();
    ok(r[2] * box.width < min || r[3] * box.height < min ? null : r.map((v) => Math.round(v * 10000) / 10000));
  } }));
}

/** 펜으로 긋기: Shift를 누르고 긋거나, 긋다가 잠깐(hold ms) 멈추면 처음 점에서 지금 점까지 곧은 선으로 (그 뒤로는 끝점만 따라와요)
 *  at(e) → 점 [x, y] · unit: 그 좌표에서 화면 1픽셀의 크기 · paint(점들): 긋는 동안 · done(점들): 놓으면 (한 번 콕 누르면 아주 짧은 선) · track(e): 움직일 때마다
 *  → stop(): 긋던 것을 버려요 (done을 안 불러요) */
export function dragStroke(e, { at, unit = 1, hold = 550, paint, done, track = () => {} }) {
  const first = at(e), pts = [first];
  let straight = false, end = first, rest = first, timer = 0;
  const line = () => (straight ? [first, end] : pts);
  const arm = () => { clearTimeout(timer); timer = setTimeout(() => { if (!straight && pts.length > 3 && far(end, first) > 24 * unit) { straight = true; paint(line()); } }, hold); };
  const move = (ev) => {
    const list = ev.getCoalescedEvents?.();
    for (const x of list?.length ? list : [ev]) { // 촘촘한 중간 점까지 (없으면 이 점만)
      end = at(x);
      if (!straight && far(end, pts.at(-1)) >= 1.5 * unit) pts.push(end); // 너무 촘촘한 점은 건너뛰어요
    }
    if (ev.shiftKey) straight = true;
    if (far(end, rest) > 4 * unit) { rest = end; arm(); } // 움직이는 동안은 멈춤 시계를 다시
    paint(line());
  };
  paint(line()); arm();
  const stop = dragPointer({
    move: (ev) => { track(ev); move(ev); },
    up: (ev) => {
      if (ev.type === 'pointerup') move(ev); // 끊긴 것(pointercancel)은 자리가 없어요
      clearTimeout(timer);
      const l = line();
      done(l.length < 2 || (l.length === 2 && far(l[0], l[1]) < 0.5 * unit) ? [l[0], [l[0][0] + 0.5 * unit, l[0][1]]] : l);
    },
  });
  return () => { stop(); clearTimeout(timer); };
}

/** 떠 있는 상자(고정 자리)를 끌어 옮기고, 놓으면 가까운 화면 모서리로 미끄러져 붙어요. 5픽셀도 안 움직였으면 그냥 누르기
 *  snap('tl' · 'tr' · 'bl' · 'br'): 그 모서리 모양으로 바꾸기 (자리는 부르는 쪽의 CSS가 정해요) · 끄는 동안 상자에 dragging 클래스 */
export function dragCorner(e, box, snap) {
  const r = box.getBoundingClientRect(), from = [e.clientX, e.clientY];
  let moved = false;
  const move = (ev) => {
    const to = [ev.clientX, ev.clientY];
    if (!moved && far(to, from) < 5) return;
    moved = true;
    box.classList.add('dragging');
    Object.assign(box.style, { left: `${clamp(r.left + to[0] - from[0], 0, innerWidth - r.width)}px`, top: `${clamp(r.top + to[1] - from[1], 0, innerHeight - r.height)}px`, right: 'auto', bottom: 'auto' });
  };
  const up = (ev) => {
    if (ev.type === 'pointerup') move(ev); // 놓은 자리까지 (마지막 움직임이 덜 왔을 수도)
    if (!moved) return;
    const a = box.getBoundingClientRect();
    box.classList.remove('dragging');
    box.style.left = box.style.top = box.style.right = box.style.bottom = '';
    snap((a.top + a.height / 2 < innerHeight / 2 ? 't' : 'b') + (a.left + a.width / 2 < innerWidth / 2 ? 'l' : 'r'));
    const b = box.getBoundingClientRect(); // 놓은 자리에서 모서리까지 튕기듯 미끄러지게
    box.animate([{ transform: `translate(${a.left - b.left}px, ${a.top - b.top}px)` }, { transform: 'none' }], { duration: 340, easing: 'cubic-bezier(.3,1.32,.5,1)' });
  };
  dragPointer({ move, up });
}
