// 키보드: 항목 칸의 키 · 전역 단축키 · 모바일 시작 — 키를 일에 잇기만 하고, 일은 rowedit · edit · undo · rangedrag 쪽에 있어요
import './titlebox.js';
import { $, state, timers, toast, http } from './base.js';
import { caretOffset, setCaret } from './caret.js';
import { openCommandList } from './cmdlist.js';
import { paletteOpen } from './commands.js';
import { flushAll, hasKids, patch, read } from './data.js';
import { blockBrowserFmt, fmtBar } from './format.js';
import { initMobile } from './mobile.js';
import { clearSel, extendSel, paintMenuBar, paintSel, visibleIds } from './select.js';
import { edgeAfterDefault } from './paint.js';
import { setZoom, zoomTo } from './render.js';
import { foldStep, moveAcross, moveNodes } from './edit.js';
import { mergeIntoPrev, undoKey } from './undo.js';
import { deleteSelected, indentSelected } from './rangedrag.js';
import { addLast, duplicateNode, insertAbove, removeEmpty, splitAt } from './rowedit.js';
import { txt } from './text.js';
import { setIcon } from './icons.js';

setIcon($('#add'), 'plus'); // 설명(툴팁)은 index.html data-t-attr
$('#add').onclick = addLast;

// ---- 키보드 ----
async function onKey(e, n, text) {
  if (e.isComposing || e.keyCode === 229) return; // 한글 조합 중에는 무시
  if (undoKey(e)) return;
  if (blockBrowserFmt(e)) return; // ⌘B 굵게 등은 플러그인 명령(bold …)이 먼저 받아요
  const caret = caretOffset(text);
  const mod = e.ctrlKey || e.metaKey;

  if (e.shiftKey && !e.altKey && !mod && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
    e.preventDefault(); // 항목 단위 선택 시작/확장
    extendSel(n.id, e.key === 'ArrowUp' ? -1 : 1);
    return;
  }

  if (mod && e.shiftKey && !e.altKey && (e.key === 'Backspace' || e.key === 'Delete')) { // Ctrl/⌘+Shift+Backspace: 커서 항목 지우기(하위 포함) — 한 번 더 물어요
    e.preventDefault();
    if (!state.sel.size) {
      const ids = visibleIds(), k = ids.indexOf(n.id);
      const prev = k > 0 ? ids[k - 1] : null;
      clearTimeout(timers.get(n.id)); timers.delete(n.id);
      state.sel = new Set([n.id]);
      if (prev !== null) { state.focusId = prev; state.focusPos = 'end'; }
      if ((await deleteSelected()) === false) { clearSel(); setCaret(text, caret); } // 취소하면 고른 것도 풀고 커서는 그 자리로
      return;
    }
    await deleteSelected();
    return;
  }

  const list = state.ch.get(n.parent_id);
  const sibs = list?.ids ?? [];
  const i = sibs.indexOf(n.id);
  const visible = [...document.querySelectorAll('#tree .text')];
  const caretRef = { id: n.id, pos: caret };

  // --- 노드 사이 이동 단축키 ---
  if (mod && !e.altKey && !e.shiftKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { // ⌘↓ 한 단계씩 더 펼치기 · ⌘↑ 하위 접기 → 자신 접기
    e.preventDefault(); n.content = text.textContent; foldStep(n.id, e.key === 'ArrowDown' ? 'down' : 'up'); return;
  }
  const up = mod && e.shiftKey && !e.altKey && e.key === 'ArrowUp';     // 항목 위로 옮기기
  const down = mod && e.shiftKey && !e.altKey && e.key === 'ArrowDown';

  if (e.key === 'Enter' && !e.shiftKey && !mod && !e.altKey && caret === 0 && text.textContent !== '' && i >= 0) {
    e.preventDefault();
    await insertAbove(n, text, i);
  } else if (e.key === 'Enter' && !e.shiftKey && !mod && !e.altKey) {
    e.preventDefault();
    await splitAt(n, text, caret, i);
  } else if (e.key === 'Tab' && !mod && !e.altKey) {
    e.preventDefault();
    if (state.sel.size) { await indentSelected(e.shiftKey); return; } // 여러 항목 선택 중이면 전부 함께
    if (e.shiftKey) {
      if (n.parent_id === state.zoom) return; // 현재 화면의 최상위 단계
      const p = state.nodes.get(n.parent_id);
      if (p) await moveNodes([n.id], p.parent_id, { after: p.id }, caretRef);
    } else if (i > 0) {
      const p = state.nodes.get(sibs[i - 1]);
      await flushAll();
      if (p.collapsed) { p.collapsed = 0; await patch(p.id, { collapsed: 0 }); }
      await moveNodes([n.id], p.id, {}, caretRef);
    }
  } else if (up) {
    e.preventDefault();
    if (i > 0) await moveNodes([n.id], n.parent_id, { before: sibs[i - 1] }, caretRef);
    else if (i === 0) await moveAcross(n, -1, caretRef); // 맨 위에서 더 위로 → 부모의 이전 형제 안 맨 아래로
  } else if (down) {
    e.preventDefault();
    if (i >= 0 && i < sibs.length - 1) await moveNodes([n.id], n.parent_id, { after: sibs[i + 1] }, caretRef);
    else if (i === sibs.length - 1 && (list?.total ?? 0) <= sibs.length) await moveAcross(n, 1, caretRef); // 맨 아래에서 더 아래로 → 부모의 다음 형제 안 맨 위로
  } else if (e.key === 'Backspace' && text.textContent === '' && !hasKids(n)) {
    e.preventDefault();
    removeEmpty(n, text, visible);
  } else if (e.key === 'Backspace' && !mod && !e.altKey && !e.shiftKey && caret === 0 && getSelection().isCollapsed
             && (visible.indexOf(text) > 0 || (state.zoom !== null && n.parent_id === state.zoom && !$('#title').hidden))) {
    // 맨 앞에서 Backspace(맥의 delete): 바로 위 항목 끝에 이 항목 글을 붙이고, 하위 항목도 그 항목으로 옮겨요. 맨 위 항목이면 제목(지금 들어와 있는 항목)으로.
    e.preventDefault();
    const k = visible.indexOf(text);
    await mergeIntoPrev(n, text, k > 0 ? +visible[k - 1].dataset.id : state.zoom);
  } else if ((e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !e.altKey && !mod && !e.shiftKey) {
    // 화살표: 글 안에서는 먼저 끝(↓·→)이나 처음(↑·←)까지 가고, 거기서 한 번 더 누르면 이웃 항목으로 넘어가요.
    // ↑·↓로 넘어가면 그 항목의 맨 앞에, ←로 넘어가면 맨 끝에, →로 넘어가면 맨 앞에 커서를 둬요.
    if (!getSelection().isCollapsed) return;
    const back = e.key === 'ArrowUp' || e.key === 'ArrowLeft';
    const vertical = e.key === 'ArrowUp' || e.key === 'ArrowDown';
    const edge = back ? caret === 0 : caret >= text.textContent.length;
    if (edge) {
      const next = visible[visible.indexOf(text) + (back ? -1 : 1)];
      if (next) { e.preventDefault(); setCaret(next, e.key === 'ArrowLeft' ? 'end' : 0); }
      else if (back && !$('#title').hidden) { e.preventDefault(); setCaret($('#title'), e.key === 'ArrowLeft' ? 'end' : 0); } // 맨 위 → 제목
      else e.preventDefault();
    } else if (vertical) edgeAfterDefault(text, caret, back);
  }
}

/** Alt+↑: 한 단계 밖으로. 지금 화면의 항목 밖으로 나가고, 있던 자리에 커서를 둬요 */
async function goUp() {
  if (state.zoom === null) return;
  const zn = state.nodes.get(state.zoom);
  await flushAll();
  state.focusId = state.zoom;
  state.focusPos = 'end';
  setZoom(zn?.parent_id ?? null, state.zoom);
}

// ---- 전역 단축키 (Workflowy 배열: ⌘. 줌인 · ⌘, 줌아웃 · ⌃T 오늘 · ⌘Enter 완료 · ⇧⌘D 복제 · ⇧⌘E 내보내기 · ⌘O 완료 숨기기 · ⇧⌘8 즐겨찾기 · ⌘' 홈 · ⌘K 점프 · ⇧⌘9/0 형제로) ----
const currentNodeId = () => {
  const a = document.activeElement;
  if (a?.classList?.contains('text') && a.dataset.id) return +a.dataset.id;
  if (a?.id === 'title' && state.zoom !== null) return state.zoom; // 제목 = 들어와 있는 항목
  return state.sel.size === 1 ? [...state.sel][0] : null;
};
const currentIds = () => { // 커서가 있는 항목, 없으면 선택한 항목들(화면 순서)
  const id = currentNodeId();
  return id !== null ? [id] : visibleIds().filter((x) => state.sel.has(x));
};
async function jumpSibling(dir) { // 지금 들어와 있는 항목의 이전/다음 형제 항목 안으로
  if (state.zoom === null) return toast(txt('app.keyboard.enter_first'));
  await flushAll();
  const r = await read('sibling', { id: state.zoom, dir });
  if (r.id == null) toast(dir < 0 ? txt('app.keyboard.no_prev_sibling') : txt('app.keyboard.no_next_sibling'));
  else zoomTo(r.id);
}
document.addEventListener('keydown', (e) => {
  if (e.defaultPrevented || e.isComposing || e.keyCode === 229 || paletteOpen()) return;
  if (e.target.closest?.('input, textarea, select, [data-plugin-ui]')) return;
  const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
  const run = (fn) => { e.preventDefault(); e.stopPropagation(); fn(); };
  if (undoKey(e)) return;
  if (e.key === 'Enter' && !mod && !e.altKey && !e.shiftKey && !state.sel.size && !e.target.closest?.('#tree, #title, button, a')
      && state.ch.get(state.zoom)?.total === 0) return run(() => $('#add').click()); // 하위가 없는 항목 안에서 (커서 없이) Enter → 첫 항목
  if (!mod || e.altKey) return;
  const dot = e.code === 'Period' || e.key === '.' || e.key === '>', comma = e.code === 'Comma' || e.key === ',' || e.key === '<';
  if (dot && !e.shiftKey) { const id = currentNodeId(); if (id !== null && id !== state.zoom) run(() => { state.focusFirst = true; zoomTo(id); }); } // ⌘. 줌인
  else if (comma && !e.shiftKey) run(goUp);                                          // ⌘, 줌아웃
  else if (dot && e.shiftKey) run(() => jumpSibling(1));                             // ⌘⇧. 다음 형제 항목 안으로
  else if (comma && e.shiftKey) run(() => jumpSibling(-1));                          // ⌘⇧, 이전 형제 항목 안으로
  else if (e.code === 'Slash' && !e.shiftKey) run(openCmds);                       // ⌘/ 명령 목록 (앱이 주는 단 하나의 명령 창)
});
initMobile();


// ---- 이 앱의 편집 · 이동 단축키 (명령이 아닌 것) — keys 플러그인(⌘/)이 보여줘요. 손에 익은 일반 키(복사 · 붙여넣기 · 되돌리기 · 전체 선택)는 빼요 ----
// [하는 일, Windows · Linux, Mac] — 키를 바꾸면 여기도 같이 고쳐요 (명령 단축키는 각 플러그인 파일의 keys가 정해요)
/** ⌘/ 명령 목록 — 막대 · 글자 설정을 바꾸면 선택 막대 · 글자 메뉴를 다시 그려요 */
const openCmds = () => openCommandList({ after: () => { paintSel(); fmtBar.update(); paintMenuBar(); } });

export { duplicateNode, onKey, openCmds };
