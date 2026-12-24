// 화면 분할 칸 — 오른쪽(세로로 긴 화면은 아래) 한 칸의 주인을 정해요. 이 파일은 칸만 알아요: 패널은 ui.js, 파일 보기(카드 · 이미지)는 viewframe.js가 맡아요.
// 한 번에 하나만: 나중에 연 쪽이 차지하고, 그쪽이 칸을 내놓으면 먼저 있던 쪽이 돌아와요 (keep이 참이면 뺏기지 않아요).
// 앱은 남은 왼쪽 자리를 써요 (style.css의 html.ui-split). 경계를 끌어 너비를 바꾸고 기억해요. 화면이 좁으면 분할은 화면 가득이에요 (html.split-narrow).
// 화면이 세로로 길면(높이 ≥ 너비) 칸은 아래에 놓여요 (html.split-down) — 회전 · 창 크기가 바뀌면 따라 바뀌고, 높이는 너비와 따로 기억해요.
import { dragPointer } from './kit/drag.js';
import { clamp } from './kit/geom.js';
import { readLocal, writeLocal } from './kit/local.js';
import { txt } from './text.js';
const html = document.documentElement;
let owner = null, grip = null;
const waiting = []; // 칸을 뺏겨 기다리는 쪽들 (마지막이 다음 차례)

// 모든 창이 같은 규칙: 띄운 창(주소 win=1 — nodeview.js)도 맨 바깥 창과 똑같이 나뉘어요 (다중 분할 — 몇 겹이든 같은 구조의 반복)
// 방향(아래로 · 옆으로)은 나뉘는 그 창의 모양으로 (세로로 길면 아래 — 사용자 결정 2026-12-12), '좁으면 화면 가득'은 맨 바깥 창 크기로 (폰)
const VIEW = (() => { try { return top !== window && top.location.origin === location.origin ? top : window; } catch { return window; } })(); // 맨 바깥 창 (띄운 창 · 임베드 안이어도)
// 방향별: 기억 키 · CSS 변수 · 화면 단위 · 창 크기 · 끄는 자리. 크기는 늘 창의 비율로 기억해요 (어느 겹의 창이든 같은 값이 맞아요)
const DIRS = {
  side: { key: 'outliner.split.width', css: '--split-user', unit: 'vw', total: () => innerWidth, at: (e) => innerWidth - e.clientX },
  down: { key: 'outliner.split.height', css: '--split-user-h', unit: 'vh', total: () => innerHeight, at: (e) => innerHeight - e.clientY },
};
const MIN = 0.15; // 칸 · 본 화면 모두 창의 15%보다 작게는 안 돼요
const DOWN = matchMedia('(orientation: portrait)'); // 이 창이 세로로 길면
const NARROW = VIEW.matchMedia('(max-width: 760px)'); // 폰처럼 좁으면 분할은 화면 가득 (style.css html.split-narrow)
const down = () => DOWN.matches && !NARROW.matches;
const dir = () => DIRS[down() ? 'down' : 'side'];

// 크기: 끌다 놓을 때 화면의 1/2 · 1/3 · 1/4 · 2/3 · 3/4 가까이면 그 비율에 붙어요 (비율로 기억 — 창 크기가 바뀌어도 그 비율)
const SNAPS = [[1 / 2, '1/2'], [1 / 3, '1/3'], [1 / 4, '1/4'], [2 / 3, '2/3'], [3 / 4, '3/4']], SNAP_PX = 24;
/** 저장 값 '300'(px) · 'f0.5'(화면 비율) → CSS 크기 */
const sizeCss = (v, unit) => (String(v).startsWith('f') ? `calc(100${unit} * ${+String(v).slice(1)})` : `${+v}px`);
for (const d of Object.values(DIRS)) {
  const v = readLocal(d.key); // 없으면 기본 크기로
  if (v && +v.replace(/^f/, '')) html.style.setProperty(d.css, sizeCss(v, d.unit));
}
const setDir = () => { html.classList.toggle('split-down', down()); html.classList.toggle('split-narrow', NARROW.matches); };
setDir();
for (const q of [DOWN, NARROW]) q.addEventListener('change', () => { setDir(); if (owner) refit(); });

const refit = () => dispatchEvent(new Event('resize'));

function makeGrip() {
  const g = document.createElement('div');
  g.className = 'split-grip'; g.title = txt('app.split.resize');
  g.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    e.preventDefault();
    g.setPointerCapture(e.pointerId);
    html.classList.add('split-dragging');
    const d = dir();
    let w = 0, snap = null;
    const badge = document.createElement('div'); badge.className = 'split-snap'; badge.hidden = true; g.append(badge); // 붙는 비율 표시 (1/2 …)
    const move = (ev) => {
      const all = d.total(), lo = all * MIN, hi = all * (1 - MIN);
      w = Math.round(clamp(d.at(ev), lo, hi));
      snap = SNAPS.find(([f]) => { const px = all * f; return px >= lo && px <= hi && Math.abs(px - w) <= SNAP_PX; }) || null;
      if (snap) w = Math.round(all * snap[0]);
      badge.hidden = !snap; if (snap) badge.textContent = snap[1];
      html.style.setProperty(d.css, `${w}px`);
    };
    const up = () => {
      html.classList.remove('split-dragging');
      badge.remove();
      if (w) {
        const v = `f${+(snap ? snap[0] : w / d.total()).toFixed(4)}`; // 비율로 — 다른 크기의 창에서도 같은 모양
        html.style.setProperty(d.css, sizeCss(v, d.unit));
        writeLocal(d.key, v);
      }
      refit();
    };
    dragPointer({ move, up, on: g });
  });
  return g;
}

const forget = (el) => { const i = waiting.findIndex((x) => x.el === el); if (i >= 0) waiting.splice(i, 1); };

function take(entry) {
  owner = entry;
  entry.el.classList.add('split');
  html.classList.add('ui-split');
  if (!grip) document.body.append(grip = makeGrip());
}

/** el이 칸을 차지해요 → 차지했는지 (지금 주인의 keep()이 참이면 못 해요)
 *  leave(): 다른 쪽이 칸을 가져갈 때 · resume(): 그쪽이 내놓아 돌아올 때 · keep(): 참이면 뺏기지 않아요 */
export function claimSplit(el, { leave, resume, keep } = {}) {
  if (owner?.el === el) return true;
  if (owner?.keep?.()) return false;
  forget(el);
  const old = owner;
  take({ el, leave, resume, keep });
  if (old) {
    old.el.classList.remove('split');
    old.leave?.();
    if (old.resume) waiting.push(old);
  }
  refit();
  return true;
}

/** el이 칸을 내놓아요. 기다리던 쪽이 있으면 돌아와요 (el이 기다리는 중이었으면 줄에서만 빠져요) */
export function releaseSplit(el) {
  forget(el);
  if (owner?.el !== el) return;
  el.classList.remove('split');
  owner = null;
  const next = waiting.pop();
  if (next) { take(next); next.resume(); } else {
    html.classList.remove('ui-split');
    grip?.remove(); grip = null;
  }
  refit();
}
