// 항목 고르기 · 선택 막대 · 메뉴바
import { $, isMac, mk, state } from './base.js';
import { fmtCombo, inSelBar, keyOfCommand, menuBarCommands, paletteCommands, runCommandNow } from './commands.js';
import { hooks } from './data.js';
import { readLocal, writeLocal } from './kit/local.js';
import { txt } from './text.js';
import { ICONS } from './icons.js';

// ---- 다중 선택 ----
// Ctrl/⌘+클릭: 하나씩 추가/해제 · Shift+클릭: 범위 · Shift+↑/↓: 키보드로 확장 · 마우스로 여러 노드에 걸쳐 끌기 · Ctrl/⌘+A: 전체
// 선택 후 Ctrl/⌘+C 복사 · Ctrl/⌘+X 잘라내기 · Backspace/Delete 삭제
const visibleIds = () => [...document.querySelectorAll('#tree .text')].map((el) => +el.dataset.id);
const leaveText = () => { document.activeElement?.blur?.(); getSelection().removeAllRanges(); };

function topSelected() { // 부모가 이미 선택돼 있으면 제외하고, 화면 순서로 정렬
  if (state.zoom !== null && state.sel.has(state.zoom)) return [state.zoom]; // 제목(들어와 있는 항목)을 골랐으면 그 하나가 전부를 품어요
  const under = (id) => {
    for (let p = state.nodes.get(id)?.parent_id; p != null; p = state.nodes.get(p)?.parent_id) if (state.sel.has(p)) return true;
    return false;
  };
  return visibleIds().filter((id) => state.sel.has(id) && !under(id));
}

function paintSel() {
  const has = state.sel.size > 0;
  document.body.classList.toggle('has-sel', has); // 선택 중에는 화면 밖 행 건너뛰기를 꺼서, 하이라이트가 잘리지 않고 이어져요
  const rows = [...document.querySelectorAll('#tree .row')];
  let prevSel = false;
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i], on = state.sel.has(+r.dataset.id);
    const next = i + 1 < rows.length && state.sel.has(+rows[i + 1].dataset.id);
    r.classList.toggle('selected', on);
    r.classList.toggle('sel-first', on && !prevSel);
    r.classList.toggle('sel-last', on && !next);
    if (on) { // 들여쓴 행도 왼쪽 끝까지 이어 칠하도록 깊이를 알려줘요
      let d = 0;
      for (let p = r.parentElement; p && p.id !== 'tree'; p = p.parentElement) if (p.classList.contains('children')) d++;
      r.style.setProperty('--d', d);
    }
    prevSel = on;
  }
  $('#title').classList.toggle('selected', state.zoom !== null && state.sel.has(state.zoom)); // 제목도 항목처럼 선택 표시
  const top = has ? topSelected() : [];
  $('#selbar').hidden = !has;
  $('#selcount').textContent = txt('app.select.selected_n', { n: top.length });
  paintSelCmds(top.length);
}
/** 선택 막대의 명령 단추: 명령이 { selection: '단추 글', selectionMin: 몇 개부터 } 로 스스로 올려요 (예: join → '합치기', 둘 이상일 때).
 *  앱은 어떤 명령이 있는지 몰라요 — 그 플러그인 파일을 지우면 단추도 사라져요 */
function paintSelCmds(n) {
  const box = $('#sel-cmds');
  const want = n ? [...paletteCommands.values()].filter((c) => inSelBar(c) && n >= (c.selectionMin ?? 1)) : []; // 띄울지는 keys 창에서 바꿀 수 있어요
  const sig = want.map((c) => c.name).join();
  if (box.dataset.sig === sig) return; // 고를 때마다 다시 만들지 않게
  box.dataset.sig = sig;
  box.replaceChildren(...want.map((c) => {
    const b = mk('button'); b.type = 'button'; b.textContent = c.selection || c.title || c.name; b.title = c.label ? `${c.label} (${c.name})` : c.name;
    b.onclick = () => runCommandNow(c);
    return b;
  }));
}
/** 화면 위 메뉴바: 맨 앞은 늘 명령 목록(⌘/) 단추(앱 것 — 뺄 수 없어요), 그 뒤에 ⌘/ 명령 목록에서 '메뉴'를 켠 명령(또는 { menu: '단추 글' }로 스스로 올린 명령)
 *  넘치면 옆으로 스크롤해요(휠도 옆으로). 오른쪽 끝 단추 하나로 숨기기 ︿ · 보이기 ﹀ — 단추는 늘 같은 자리(화면에 고정)라 눌러 끄고 다시 켜기 쉬워요 (이 브라우저에 기억해요)
 *  단추를 눌러도 쓰던 자리(커서 · 고른 글자)는 그대로라, 명령이 그 자리에서 실행돼요 */
const keepCaret = (b) => { b.onmousedown = (e) => e.preventDefault(); return b; }; // 커서 · 고른 글자를 뺏지 않게
function setMenuBarShown(on, remember = true) {
  document.body.classList.toggle('menubar-off', !on);
  const t = $('#mb-toggle');
  if (t) { t.innerHTML = ICONS[on ? 'chevUp' : 'chevDown']; t.title = on ? txt('app.select.hide_menubar') : txt('app.select.show_menubar'); t.setAttribute('aria-label', t.title); t.setAttribute('aria-expanded', String(on)); }
  if (remember) writeLocal('outliner.menubar', on ? 'on' : 'off');
}
function paintMenuBar() {
  const bar = $('#menubar'), want = menuBarCommands();
  if (!bar.querySelector('.mb-scroll')) { // 처음 한 번: 스크롤 칸 · 숨기기/보이기 단추 하나
    const scroll = mk('div', 'mb-scroll');
    scroll.addEventListener('wheel', (e) => { // 세로 휠도 옆으로 (넘칠 때만)
      if (scroll.scrollWidth <= scroll.clientWidth || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      e.preventDefault(); scroll.scrollLeft += e.deltaY;
    }, { passive: false });
    const toggle = keepCaret(mk('button', '')); toggle.id = 'mb-toggle'; toggle.type = 'button';
    toggle.onclick = () => setMenuBarShown(document.body.classList.contains('menubar-off'));
    bar.append(scroll); bar.after(toggle);
    setMenuBarShown(readLocal('outliner.menubar') !== 'off', false);
    addEventListener('storage', (e) => { if (e.key === 'outliner.menubar') setMenuBarShown(e.newValue !== 'off', false); }); // 같은 브라우저의 다른 창에서 숨기거나 보이면 여기도 바로
  }
  const scroll = bar.querySelector('.mb-scroll'), sig = want.map((c) => c.name).join();
  if (scroll.dataset.sig === sig) return;
  scroll.dataset.sig = sig;
  const btn = (text, title, run, cls = '') => {
    const b = keepCaret(mk('button', cls)); b.type = 'button'; b.textContent = text; b.title = title;
    b.onclick = run;
    return b;
  };
  scroll.replaceChildren(btn(isMac ? '⌘/' : 'Ctrl+/', txt('app.select.commands'), () => hooks.openCmds(), 'mb-cmds'), ...want.map((c) => {
    const k = keyOfCommand(c.name);
    return btn(typeof c.menu === 'string' ? c.menu : c.title || c.name, `${c.label || c.name}${c.label ? ` (${c.name})` : ''}${k ? ` · ${fmtCombo(k)}` : ''}`, () => runCommandNow(c));
  }));
}
/** 화면 순서 ids에서 i~j 범위를 고르되, 부모와 그 자식 중 하나라도 범위에 들면 그 부모의 (화면에 보이는) 하위 항목을 전부 포함해요. */
function rangeSel(ids, i, j) {
  const set = new Set(ids.slice(Math.min(i, j), Math.max(i, j) + 1));
  const marked = new Set();
  for (const id of set) { const p = state.nodes.get(id)?.parent_id; if (p != null && set.has(p)) marked.add(p); }
  if (marked.size) {
    for (const id of ids) {
      if (set.has(id)) continue;
      for (let p = state.nodes.get(id)?.parent_id; p != null; p = state.nodes.get(p)?.parent_id) if (marked.has(p)) { set.add(id); break; }
    }
  }
  return set;
}
function selectRange(a, b) {
  const ids = visibleIds(), i = ids.indexOf(a), j = ids.indexOf(b);
  if (i < 0 || j < 0) return;
  state.sel = rangeSel(ids, i, j);
  state.head = b;
  leaveText();
  paintSel();
}
function toggleSel(id) {
  const s = new Set(state.sel);
  if (s.has(id)) s.delete(id); else s.add(id);
  state.sel = s;
  state.anchor = state.head = id;
  leaveText();
  paintSel();
}
function clearSel() {
  state.sel = new Set();
  state.anchor = state.head = null;
  paintSel();
}
function extendSel(id, dir) {
  if (!state.sel.size) { state.anchor = state.head = id; selectRange(id, id); return; } // 첫 입력은 현재 항목만
  const ids = visibleIds(), ai = ids.indexOf(state.anchor);
  let j = Math.max(0, Math.min(ids.length - 1, ids.indexOf(state.head) + dir));
  // 부모→자식으로 이어져 하위가 통째로 선택된 구간에서는 눌러도 달라지지 않는 자리를 건너뛰어요
  const same = (x, y) => x.size === y.size && [...x].every((v) => y.has(v));
  for (let k = 0; k < 500 && j > 0 && j < ids.length - 1 && same(rangeSel(ids, ai, j), state.sel); k++) j += dir;
  selectRange(state.anchor, ids[j]);
}

// ---- 전체 선택 (Ctrl+A / ⌘A) ----
// 1번째: 그 항목의 글자만 → 2번째: 항목 선택 → 3번째: 현재 화면(현재 항목) 안의 모든 항목.  이미 여러 개를 골랐거나 커서가 없으면 바로 전부.
function selectAllStep() {
  const a = document.activeElement;
  const onTitle = a?.id === 'title' && state.zoom !== null; // 제목도 항목과 똑같이: 글자 → 이 항목 → 화면 전부
  const fromId = a?.classList?.contains('text') && a.dataset.id ? +a.dataset.id : onTitle ? state.zoom : null;
  const all = visibleIds();
  if (!all.length && !onTitle) return;
  if (state.sel.size === 0 && fromId !== null) {
    const s = getSelection(), len = a.textContent.length;
    const full = len === 0 || (s.rangeCount && a.contains(s.anchorNode) && a.contains(s.focusNode) && s.toString().replace(/\n/g, '').length >= len);
    if (!full) { const r = document.createRange(); r.selectNodeContents(a); s.removeAllRanges(); s.addRange(r); return; } // 1번째: 글자만 전체 선택
    state.sel = new Set([fromId]);
    state.anchor = state.head = fromId;
    leaveText();
    paintSel();
  } else {
    if (!all.length) return; // 하위가 없는 항목의 제목: 항목 선택까지만
    state.sel = new Set(all);
    state.anchor = all[0];
    state.head = all.at(-1);
    leaveText();
    paintSel();
  }
}

// ---- 마우스로 끌어서 여러 노드에 걸치면 그 노드들 전체를 선택 ----
// 한 노드 안에서는 평소처럼 글자가 하이라이트되고, 다른 노드로 넘어가는 순간 노드 단위 선택으로 바뀌어요.
const rangeDrag = { anchor: null, active: false, y: 0, x: 0, timer: 0 };

export { clearSel, extendSel, leaveText, paintMenuBar, paintSel, rangeDrag, selectAllStep, selectRange, toggleSel, topSelected, visibleIds };
