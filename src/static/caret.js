// 커서: 글자 칸 안의 자리 · 커서 놓기 · 다시 그릴 때 기억하기 · 한글 조합 중인지. 화면을 그리지 않아요
import { state } from './base.js';

let composing = false;
addEventListener('compositionstart', () => { composing = true; }, true);
addEventListener('compositionend', () => { composing = false; }, true);

// 다른 창의 변경을 받아 다시 그리는 동안 보던 자리 (있으면 커서를 놓아도 화면을 움직이지 않아요)
let keepScroll = null;
const setKeepScroll = (a) => { keepScroll = a; };
function stopKeepScroll() { setKeepScroll(null); }
for (const ev of ['wheel', 'touchmove', 'keydown', 'mousedown']) addEventListener(ev, stopKeepScroll, { passive: true, capture: true });

function caretOffset(el) {
  const s = getSelection();
  if (!s.rangeCount) return 0;
  const cur = s.getRangeAt(0);
  const r = cur.cloneRange();
  r.selectNodeContents(el);
  r.setEnd(cur.endContainer, cur.endOffset);
  return r.toString().length;
}
/** 글자 칸 안의 p번째 글자 자리 → [텍스트 노드, 그 안의 위치] (마크다운 서식 때문에 칸 안에 조각이 여럿일 수 있어요) */
function textPoint(el, p) {
  const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let last = null;
  for (let t = w.nextNode(); t; t = w.nextNode()) {
    if (p <= t.length) return [t, p];
    p -= t.length; last = t;
  }
  return last ? [last, last.length] : [el, 0];
}
function setCaret(el, pos, restoring = false) {
  const y0 = scrollY, still = !!keepScroll || restoring; // 커서를 '되돌릴' 때는 화면을 움직이지 않아요 (새 자리로 옮길 때만 따라가요)
  if (document.hasFocus() || document.activeElement !== el) el.focus({ preventScroll: still }); // 뒤에 있는 창이 이미 이 칸이면 안 불러요 — focus()가 그 창을 앞으로 끌어와요
  const len = el.textContent.length;
  const p = pos === 'end' || pos > len ? len : pos;
  const r = document.createRange();
  const [node, off] = textPoint(el, p);
  r.setStart(node, off);
  r.collapse(true);
  const s = getSelection();
  s.removeAllRanges();
  s.addRange(r);
  if (still && scrollY !== y0) scrollTo(0, y0); // 커서를 놓으며 브라우저가 스크롤한 것도 되돌려요
}
/** 명령을 부를 때: 지금 커서가 있는 항목이 먼저예요 (앞 명령이 다시 그리지 않고 끝나면 그때 기억한 항목이 남아 있어요) */
function captureLiveFocus() {
  const a = document.activeElement;
  if ((a?.classList.contains('text') && a.dataset.id) || a?.id === 'title') state.focusId = null;
  captureFocus();
}
function captureFocus() {
  const a = document.activeElement;
  if (state.focusId !== null) return;
  if (a?.classList.contains('text') && a.dataset.id) {
    state.focusId = +a.dataset.id;
    state.focusRestore = state.focusId; // 다시 그리느라 잠깐 잃은 커서를 되돌리는 것 → 화면은 움직이지 않아요
    state.focusPos = caretOffset(a);
  } else if (a?.id === 'title' && state.zoom !== null) { // 제목 = 들어와 있는 항목: 다른 항목과 똑같이 '커서 항목'으로 (명령 · 플러그인이 이 항목을 써요)
    state.focusId = state.zoom;
    state.focusRestore = state.focusId;
    state.focusPos = caretOffset(a);
  }
}

export { caretOffset, textPoint, setCaret, captureFocus, captureLiveFocus, composing, keepScroll, setKeepScroll };
