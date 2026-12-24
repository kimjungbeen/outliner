// 보기 창 (viewframe) — 모든 파일 보기(PDF · 문서 · 표 · 영상 · 오디오 · 이미지)가 '어디에 보이는지'를 한 곳에서 맡아요.
//   자리는 네 가지뿐: inline(임베드 — 항목 안) · pop(떠 있는 작은 창) · split(화면 분할 칸) · full(화면 가득). 접기는 없어요 — 안 보이게 하려면 하위 항목으로 넣고 그 항목을 접어요
//   보기는 내용(그리기 · 조작)만 맡고, 이 파일은 자리 · 단추 · 옮기기만 알아요 — 보기 이름도, 보기 안쪽 구조도 몰라요.
//   · 항목 밖(pop · split)으로 가면 카드를 body로 옮기고 항목 자리에는 안내를 남겨요 (다시 그려도 card.elsewhere()가 안내를 줘요 — media.js reuseMedia)
//   · 팝업은 위쪽 손잡이로 끌어 옮기고 모서리로 너비를 바꿔요. 놓으면 화면 가운데 · 모서리 8군데(네 귀퉁이 · 네 변의 가운데) 가까이면 자석처럼 붙어요
//     자리 · 너비는 보기 종류(kind)마다 기억해요. 붙은 자리는 창 크기가 바뀌어도 그 자리예요
//   · 분할 칸은 split.js가 한 번에 하나만 — 뺏기면 항목으로 돌아가요 (inline이 없는 보기는 숨었다가 돌려받으면 다시 보여요)
//   · 화면 가득은 Esc로 그 전 자리로 돌아와요
import { state, toast } from './base.js';
import { modalOpen } from './dialog.js';
import { dragPointer } from './kit/drag.js';
import { readJson, writeJson } from './kit/local.js';
import { claimSplit, releaseSplit } from './split.js';
import { floatWindow } from './front.js';
import { txt } from './text.js';
import { iconBtn } from './icons.js';

const html = document.documentElement;
const TITLE = {
  inline: [txt('app.viewframe.embed'), txt('app.viewframe.embedded')],
  pop: [txt('app.viewframe.popup'), txt('app.viewframe.popup_off')],
  split: [txt('app.viewframe.split'), txt('app.viewframe.split_off')],
  full: [txt('app.viewframe.full'), txt('app.viewframe.restore')],
};
const NOTICE = { pop: txt('app.viewframe.popup_back'), split: txt('app.viewframe.split_back') };

// ---- 화면 가득: 뒤 화면은 감추고 스크롤 막기 (화면 가득인 보기가 하나라도 있으면) ----
const syncBackdrop = () => html.classList.toggle('pdf-full', !!document.querySelector('.vf-full:not([hidden])'));

// ---- 팝업 자리: 9군데 자석 ----
const POS = 'outliner.pop.pos'; // + '.' + kind → { a: 붙은 자리 | null, x, y, w }
const GAP = 16, SNAP = 96; // 가장자리와의 틈 · 가로 · 세로로 각각 이만큼 가까우면 붙어요
const loadPos = (k) => readJson(`${POS}.${k}`);
const savePos = (k, p) => writeJson(`${POS}.${k}`, p);
/** 붙는 줄: 가로 l · c · r, 세로 t · c · b → 창의 왼쪽 · 위 좌표 */
function lines(w, h) {
  const bottom = parseFloat(getComputedStyle(html).getPropertyValue('--mbar-h')) || 0; // 아래 메뉴 막대 위로
  return { xs: { l: GAP, c: (innerWidth - w) / 2, r: innerWidth - w - GAP }, ys: { t: GAP, c: (innerHeight - bottom - h) / 2, b: innerHeight - bottom - h - GAP } };
}
/** 붙는 자리 9군데 이름 — 'tl' · 't' · 'tr' · 'l' · 'c' · 'r' · 'bl' · 'b' · 'br' */
const anchorName = (ky, kx) => (ky === 'c' && kx === 'c' ? 'c' : ky === 'c' ? kx : kx === 'c' ? ky : ky + kx);
function anchorXY(a, w, h) {
  const { xs, ys } = lines(w, h), ky = a.length === 2 ? a[0] : 'tb'.includes(a) ? a : 'c', kx = a.length === 2 ? a[1] : 'lr'.includes(a) ? a : 'c';
  return [xs[kx], ys[ky]];
}
const nearest = (v, opts) => { let k = null, d = SNAP; for (const [key, x] of Object.entries(opts)) if (Math.abs(x - v) < d) { d = Math.abs(x - v); k = key; } return k; };
const clampXY = (x, y, w, h) => [Math.min(Math.max(0, x), Math.max(0, innerWidth - w)), Math.min(Math.max(0, y), Math.max(0, innerHeight - h))];
const popped = new Set(); // 붙은 자리를 창 크기에 맞춰 다시 놓으려고
addEventListener('resize', () => { for (const f of popped) f(); });

/** 팝업 창 다루기: host를 손잡이로 옮기고, 놓으면 붙이고, 자리를 기억해요 → { grip, place(), stop() } */
function popMover(host, kind) {
  const grip = document.createElement('div');
  grip.className = 'vf-grip'; grip.title = txt('app.viewframe.drag_move');
  let pos = loadPos(kind) || { a: 'br' };
  const at = (x, y) => Object.assign(host.style, { left: `${x}px`, top: `${y}px`, right: 'auto', bottom: 'auto' });
  /** 기억한 자리로 (붙은 자리면 지금 창 크기로 다시 셈) */
  const place = () => {
    const r = host.getBoundingClientRect();
    if (pos.a) at(...clampXY(...anchorXY(pos.a, r.width, r.height), r.width, r.height));
    else at(...clampXY(pos.x ?? 0, pos.y ?? 0, r.width, r.height));
  };
  if (pos.w) host.style.width = `${pos.w}px`;
  const unfloat = floatWindow(host); // 누르면 맨 위로 (다른 팝업 · 떠 있는 패널보다)
  grip.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    e.preventDefault();
    grip.setPointerCapture(e.pointerId);
    const r = host.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top;
    host.classList.add('vf-moving');
    const move = (ev) => at(ev.clientX - dx, ev.clientY - dy);
    const up = () => {
      host.classList.remove('vf-moving');
      const b = host.getBoundingClientRect(), [bx, by] = clampXY(b.left, b.top, b.width, b.height); // 화면 밖으로 끌었으면 안으로 들인 자리로 재요
      const { xs, ys } = lines(b.width, b.height), kx = nearest(bx, xs), ky = nearest(by, ys); // 가로 · 세로 따로 붙어요
      pos = kx && ky ? { a: anchorName(ky, kx), w: b.width } : { a: null, x: kx ? xs[kx] : bx, y: ky ? ys[ky] : by, w: b.width }; // 둘 다면 그 자리에, 하나면 그 줄에만
      savePos(kind, pos);
      place();
    };
    dragPointer({ move, up, on: grip });
  });
  let seen = 0;
  const ro = new ResizeObserver(() => { // 모서리로 너비를 바꾸면 기억해요 (처음 한 번은 붙일 때라 넘어가요)
    const w = Math.round(host.getBoundingClientRect().width);
    if (seen++ && w && w !== Math.round(pos.w || 0)) { pos = { ...pos, w }; savePos(kind, pos); }
  });
  ro.observe(host);
  popped.add(place);
  return { grip, place, stop: () => { unfloat(); ro.disconnect(); popped.delete(place); grip.remove(); for (const k of ['left', 'top', 'right', 'bottom', 'width']) host.style[k] = ''; } };
}

/** 보기 카드 하나의 자리를 맡아요.
 *  kind: 팝업 자리를 기억할 이름 ('pdf' · 'vid' …) · inline: 항목 안 자리가 있는지 (이미지 보기는 false — 처음부터 화면 가득)
 *  modes: 쓸 자리 단추들 (기본 inline · pop · split · full) · viewOf(): 스크롤되는 칸 (옮겨도 그 위치로)
 *  close(): 항목 자리가 없는 보기(이미지 보기)에서 임베드를 누르면 — 닫고 항목 안의 그림으로
 *  show(): 항목 밖으로 가기 전에 (접혀 있으면 펼치기) · refit(): 크기가 바뀐 뒤 · escOk(e): 화면 가득에서 Esc로 돌아와도 되는지 · onChange(mode, prev)
 *  → { buttons: { inline, pop, split, full }, mode(), set(mode) → 바꿨는지, exitFull(), popOut(), hide(), reveal() } */
export function viewFrame(card, { kind, inline = true, modes = ['inline', 'pop', 'split', 'full'], viewOf = () => card, close = null, show = () => {}, refit = () => {}, escOk = () => true, onChange = () => {} }) {
  let mode = inline ? 'inline' : 'full', before = inline ? 'inline' : 'full'; // before: 화면 가득 전 자리
  let host = inline ? null : card, here = null, mover = null;
  const buttons = {};
  for (const m of modes) {
    const b = iconBtn(m, TITLE[m][0]);
    b.setAttribute('aria-pressed', 'false');
    b.onclick = () => {
      if (m === 'inline' && !inline) return close?.(); // 항목 자리가 없는 보기: 닫으면 항목 안의 그림이 임베드예요
      set(mode === m ? (m === 'full' ? before : m) : m); // 켜진 단추를 다시 누르면 화면 가득만 그 전 자리로
    };
    buttons[m] = b;
  }
  const paint = () => {
    for (const [m, b] of Object.entries(buttons)) {
      const on = mode === m;
      b.setAttribute('aria-pressed', String(on));
      b.title = TITLE[m][on ? 1 : 0]; b.setAttribute('aria-label', b.title);
      if (m === 'full') b.innerHTML = iconBtn(on ? 'unfull' : 'full', '').innerHTML;
    }
  };
  /** 항목 자리의 안내: 항목을 다시 그릴 때마다 새로 만들어요 */
  const notice = () => {
    here = document.createElement('button');
    here.type = 'button'; here.className = 'att-split-here'; here.textContent = NOTICE[mode] || NOTICE.pop;
    here.onclick = () => set('inline');
    return here;
  };
  const toBody = () => {
    if (host) return;
    const nid = card.closest('.node')?.dataset.nid ?? state.zoom;
    host = document.createElement('div'); // 보기는 자기 항목을 .node에서 찾아요 (북마크 · 마크업을 그 항목에 달아요)
    host.className = 'node split-host';
    if (nid != null) host.dataset.nid = String(nid);
    card.replaceWith(notice());
    card.elsewhere = notice;
    host.append(card);
    document.body.append(host);
  };
  const toNode = () => {
    if (!inline || !host) return;
    card.elsewhere = null;
    if (here?.isConnected) here.replaceWith(card); else card.remove(); // 지금 화면에 없는 항목이면 그 항목을 그릴 때 다시 붙어요
    here?.remove(); host.remove();
    here = host = null;
  };
  const onEsc = (e) => {
    if (e.key !== 'Escape' || e.isComposing || modalOpen() || !escOk(e)) return; // 대화창이 떠 있으면 그 창부터 닫혀요
    e.preventDefault(); e.stopPropagation(); set(before);
  };
  // 분할 칸을 다른 쪽이 가져가면: 항목으로 (항목이 없는 보기는 숨었다가 돌려받으면 다시)
  const SLOT = {
    leave: () => { if (inline) { mode = 'inline'; arrange('split'); } else card.hidden = true; },
    resume: () => { if (inline) set('split'); else { card.hidden = false; requestAnimationFrame(refit); } },
  };

  /** 자리에 맞게 옮기고 모양을 바꿔요 */
  function arrange(prev) {
    const view = viewOf(), top = view.scrollTop;
    if (mode === 'inline') toNode(); else if (mode !== 'full' || prev !== 'inline') toBody(); // 화면 가득은 지금 자리에서 늘려요
    if (here) here.textContent = NOTICE[mode] || here.textContent;
    const pop = mode === 'pop', full = mode === 'full';
    card.classList.toggle('pop', pop);
    card.classList.toggle('full', full); card.classList.toggle('vf-full', full);
    host?.classList.toggle('pop-host', pop);
    mover?.stop(); mover = null;
    if (pop) { mover = popMover(host, kind); card.prepend(mover.grip); requestAnimationFrame(() => mover?.place()); }
    if (full && inline) addEventListener('keydown', onEsc, true); else removeEventListener('keydown', onEsc, true); // 항목이 없는 보기는 Esc가 닫기예요 (그 보기가 맡아요)
    syncBackdrop();
    if (mode !== 'inline') show();
    paint();
    view.scrollTop = top;
    requestAnimationFrame(() => { refit(); view.scrollTop = top; });
    onChange(mode, prev);
  }
  /** 그 자리로 → 바꿨는지 */
  function set(next) {
    if (!inline && next === 'inline') next = 'full';
    if (next === mode) return true;
    if (next === 'split' && !claimSplit(card, SLOT)) { toast(txt('app.viewframe.split_busy')); return false; }
    const prev = mode;
    if (prev === 'split') releaseSplit(card); // 칸은 내놓아요 (기다리던 쪽이 돌아와요)
    if (next === 'full' && prev) before = prev;
    mode = next;
    arrange(prev);
    return true;
  }
  paint();
  return {
    buttons,
    mode: () => mode,
    set,
    /** 화면 가득이면 그 전 자리로 */
    exitFull: () => mode === 'full' && set(before),
    /** 밖에서 팝업으로 (재생 중인 항목을 접었을 때 — 플레이어 하나로 이어서) */
    popOut: () => mode === 'inline' && set('pop'),
    /** 항목이 없는 보기(이미지 보기)를 닫을 때 · 열 때 */
    hide() {
      card.hidden = true;
      if (mode === 'split') { releaseSplit(card); mode = 'full'; } // 분할로 닫았으면 다음에는 화면 가득으로 열려요 (팝업은 팝업으로)
      mover?.stop(); mover = null;
      syncBackdrop();
    },
    reveal() { card.hidden = false; const m = mode; mode = null; set(m); },
  };
}
