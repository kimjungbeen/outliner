// 그리기: 항목 줄 · 첫 화면 받기 · 다시 그려도 자리 유지 · 화면 옮기기 · 앱 링크 열기 (입력 처리는 hooks로 불러요)
import { parseHash, switchView, sameView } from './backscroll.js';
import { attachEl, attachSig, holdImgs } from './attach.js';
import { patchInPlace } from './livepatch.js';
import { moreRow } from './automore.js';
import { restoreAnchor, scrollAnchor } from './anchor.js';
import { drawnCount, markDrawn, syncList, syncRow } from './rowsync.js';
import { $, drag, emit, http, listeners, mk, state, toast } from './base.js';
import { captureFocus, keepScroll, setCaret } from './caret.js';
import { paletteOpen, updateHlBar } from './commands.js';
import { ck, flushAll, hasKids, hooks, ingest, PAGE, read, toggle, upsert } from './data.js';
import { modalOpen } from './dialog.js';
import { imgViewer } from './imgview.js';
import { openMediaAt } from './media.js';
import { clearSel, paintSel, rangeDrag, selectRange, toggleSel } from './select.js';
import { flushMarks, paintText, scheduleMarks, textElOf, updateAdd } from './paint.js';
import { txt } from './text.js';
import { CARET } from './icons.js';

 // 아이콘 · 단추에 마우스를 올리면 하는 일을 보여줘요

let loadToken = 0;
async function loadZoom({ skipSame = false } = {}) {
  const token = ++loadToken;
  const cur = state.ch.get(state.zoom);
  const page = Math.min(5000, Math.max(PAGE, cur?.ids.length ?? 0));
  const v = await read('view', { parent: ck(state.zoom), page, ensure: state.ensure });
  if (token !== loadToken) return; // 그 사이 다른 화면으로 이동했어요
  state.ensure = null;
  if (v.error) { state.zoom = null; history.replaceState(null, '', location.pathname); return loadZoom(); }
  const sig = `${state.zoom}|${JSON.stringify(v)}`;
  if (skipSame && sig === state.viewSig && !state.focusFirst) return false; // 다른 창이 고친 게 이 화면과 상관없으면 다시 그리지 않아요 (깜빡임 없음)
  state.viewSig = sig;
  if (skipSame && patchInPlace(v, renderHeader)) return false; // (false = 화면 전체는 그대로) 다른 창에서 글만 고쳤으면 그 줄들만 — 화면 전체를 다시 그리지 않아요 (깜빡임 · 임베드 다시 받기 없음)
  state.ch.clear();
  ingest(v);
  state.path = v.path;
  if (v.node) upsert(v.node);
  if (state.focusFirst) { // Alt+↓ 로 들어왔으면 첫 자식에 커서 (키보드만으로 계속 들어갈 수 있게)
    state.focusFirst = false;
    const k = state.ch.get(state.zoom)?.ids?.[0];
    if (k != null) { state.focusId = k; state.focusPos = 'end'; }
    else state.focusTitle = true; // 하위가 없는 항목이면 제목에 커서 → Enter로 첫 하위 항목을 만들어요
  }
  render();
  if (state.focusTitle) { state.focusTitle = false; const t = $('#title'); if (!t.hidden) setCaret(t, 'end'); }
  settleFlash();
}
function settleFlash() {
  const id = state.flash;
  if (id === null) return;
  state.flash = null;
  const el = document.querySelector(`#tree .text[data-id="${id}"]`);
  if (el) {
    const row = el.closest('.row');
    row.scrollIntoView({ block: 'center' });
    row.classList.add('flash');
    setTimeout(() => row.classList.remove('flash'), 1600);
  } else if (state.nodes.has(id) && state.zoom !== id) setZoom(id); // 너무 뒤쪽 항목이면 그 항목 안으로 들어가요
}

// ---- 렌더링: 바뀐 부분만 다시 그려요 ----
const toLoad = new Set();
const loading = new Set();

/** 그 부모 아래에 지금 보일 항목들 ('더 보기' 앞까지). from: 그 번째부터만 */
function shownKids(pid, from = 0) {
  const c = state.ch.get(pid);
  return c ? c.ids.slice(from, c.show).map((id) => state.nodes.get(id)).filter(Boolean) : [];
}
/** 목록 맨 끝의 '더 보기' 줄 (다 보이면 null). 스크롤하면 저절로 불러와요 (automore.js) */
function moreOf(pid) {
  const c = state.ch.get(pid), left = c ? c.total - Math.min(c.show, c.ids.length) : 0;
  return left > 0 ? moreRow(mk, txt('app.render.more', { v1: left }), () => showMore(pid)) : null;
}
function childRows(pid, from = 0) { // from: 그 번째부터만 (이미 그린 줄 뒤에 붙일 때)
  const more = moreOf(pid);
  return [...shownKids(pid, from).map(rowFor), ...(more ? [more] : [])];
}
/** 펼쳤지만 하위를 아직 안 받았어요 → 받는 동안 보일 줄 (받으면 kickLoads · drawLoaded가 그려요) */
function waitRow(n) {
  const wait = mk('div', 'more');
  wait.textContent = txt('app.render.loading');
  toLoad.add(n.id);
  return wait;
}
const draw = { row: rowFor, shown: shownKids, tail: moreOf, wait: waitRow }; // 이미 그린 줄을 되쓰며 다시 그리기 (rowsync.js)

async function showMore(pid) {
  const c = state.ch.get(pid);
  if (!c) return;
  const want = c.show + PAGE;
  if (c.ids.length < Math.min(want, c.total)) {
    const r = await read('children', { parent: ck(pid), offset: c.ids.length, limit: want - c.ids.length });
    r.nodes.forEach(upsert);
    c.ids.push(...r.nodes.map((n) => n.id));
    c.total = r.total;
  }
  if (state.ch.get(pid) !== c) return; // 받는 사이에 화면을 새로 받았어요
  // 이미 그린 줄은 두고 새 줄만 '더 보기' 자리에 붙여요 — 모두 다시 만들면 목록이 길수록 점점 느려져요
  const box = pid === state.zoom ? $('#tree') : document.querySelector(`#tree .node[data-nid="${pid}"] > .children`);
  const more = box?.lastElementChild, drawn = (box?.children.length ?? 0) - 1;
  const fits = more?.classList.contains('more') && +box.children[drawn - 1]?.dataset.nid === c.ids[drawn - 1]; // 화면과 목록이 어긋나 있으면 전처럼 모두
  c.show = want;
  if (!fits) return redrawParent(pid);
  more.replaceWith(...childRows(pid, drawn));
  afterDraw();
}
function afterDraw() {
  updateAdd();
  scheduleMarks();
  if (state.hl.size) updateHlBar();
  if (state.focusId !== null && !paletteOpen() && !modalOpen()) { // 통합 창 · 명령 목록 · 플러그인 창이 열려 있으면 커서를 뺏어 오지 않아요 (창을 닫을 때 돌려줘요) — 그 사이 다른 창에서 고친 걸 받아 다시 그려도
    const el = textElOf(state.focusId);
    if (el) {
      const restoring = state.focusRestore === state.focusId;
      // 다른 창을 보고 있는데(여러 창 · 다른 창에서 고친 걸 받아 다시 그릴 때) 커서를 놓으면 focus()가 이 창을 앞으로 끌어와요 → 이 창으로 돌아올 때 놓아요
      if (!document.hasFocus()) caretLater = { id: state.focusId, pos: state.focusPos ?? 'end' };
      else setCaret(el, state.focusPos ?? 'end', restoring);
      state.focusId = state.focusPos = null; state.focusRestore = null;
    }
    else if (!toLoad.size && !loading.size) state.focusId = state.focusPos = null; // 더 기다릴 게 없으면 포기
  }
  paintSel();
  emit('render');
  kickLoads();
}

let caretLater = null; // 뒤에 있는 창이 다시 그리며 미뤄 둔 커서 { id, pos }
addEventListener('focus', () => { // 이 창으로 돌아오면: 다른 칸을 이미 누르지 않았으면 그 커서를 되돌려요
  const c = caretLater; caretLater = null;
  if (!c) return;
  const a = document.activeElement;
  if (a && a !== document.body && a.isConnected) return;
  const el = textElOf(c.id);
  if (el) setCaret(el, c.pos, true);
});

function kickLoads() { // 펼쳐져 있지만 아직 안 불러온 항목들을 불러와요
  const ids = [...toLoad].filter((id) => !loading.has(id));
  toLoad.clear();
  for (const id of ids) {
    loading.add(id);
    read('view', { parent: id }).then((v) => {
      if (v.error) return;
      ingest(v);
      loading.delete(id);
      loaded.add(id);
      if (!loadedRaf) loadedRaf = requestAnimationFrame(drawLoaded);
    }).catch((e) => { console.error(e); loading.delete(id); });
  }
}
// 받아 온 하위들은 한 프레임에 모아 한 번에 그려요 — 하나씩 그리면 그때마다 화면 재기(레이아웃) · 선택 칠하기를 해서 수천 개를 펼치면 몇 초씩 걸려요
const loaded = new Set();
let loadedRaf = 0;
function drawLoaded() {
  loadedRaf = 0;
  const ids = [...loaded];
  loaded.clear(); captureFocus();
  const a = scrollAnchor();
  for (const id of ids) { const old = document.querySelector(`#tree .node[data-nid="${id}"]`), n = state.nodes.get(id); if (old && n) syncRow(old, n, draw); }
  restoreAnchor(a);
  afterDraw();
  if (keepScroll) restoreAnchor(keepScroll);
}

// ---- 화면을 다시 그려도 보던 자리가 움직이지 않게 ----
// 다시 그리기 전에 맨 위에 보이던 행과 위치를 재 두었다가, 그린 직후(커서를 놓기 전에) 같은 자리로 맞춰요.
// 커서를 놓으면서 생기는 스크롤은 '새 자리로 옮길' 때만 허용해요 (afterDraw · setCaret 참고).
let renderedZoom;
const MANY = 100;
function stableRebuild(fn) {
  const same = renderedZoom === state.zoom;
  const back = same ? sameView() : switchView(renderedZoom, state.zoom, scrollAnchor); // 뒤로 · 앞으로면 그 화면에서 보던 자리 (backscroll.js)
  renderedZoom = state.zoom;
  if (!same) { fn(); if (back) restoreAnchor(back); else scrollTo(0, 0); return; } // 다른 항목으로 들어가거나 나오면 맨 위부터
  document.documentElement.style.overflowAnchor = 'none';
  const a = scrollAnchor(), before = drawnCount();
  fn();
  if (drawnCount() - before > MANY) document.body.classList.add('syncing'); // 새로 만든 줄이 많으면 화면 밖 줄도 실제 높이로 재서 맞춰요 (그대로 둔 줄은 브라우저가 높이를 기억해요)
  restoreAnchor(a);
  requestAnimationFrame(() => requestAnimationFrame(() => {
    document.body.classList.remove('syncing');
    document.documentElement.style.overflowAnchor = '';
  }));
}
function rebuildTree() {
  holdImgs(() => { syncList($('#tree'), state.zoom, draw); renderHeader(); });
  if (globalThis.CSS?.highlights) flushMarks(); // 태그 · 링크 색도 같은 프레임에 (늦게 칠하면 색이 빠졌다 돌아와 깜빡여요)
}
function render() {
  captureFocus();
  stableRebuild(rebuildTree);
  afterDraw();
}

function redraw(id, quiet = false) {
  if (id === state.zoom) { captureFocus(); stableRebuild(rebuildTree); if (!quiet) afterDraw(); return; }
  const old = document.querySelector(`#tree .node[data-nid="${id}"]`);
  const n = state.nodes.get(id);
  if (!old || !n) { if (!quiet) afterDraw(); return; }
  captureFocus();
  const a = scrollAnchor();
  const inside = a.id != null && +a.id !== id && old.querySelector(`.row[data-id="${a.id}"]`); // 보던 줄이 접히며 사라지는 경우는 그대로 둬요
  syncRow(old, n, draw);
  if (!inside || a.focus) restoreAnchor(a); // 위쪽 항목을 접고 펼쳐도 보던 줄(커서 줄)은 제자리
  if (!quiet) afterDraw();
}
const redrawParent = (pid) => redraw(pid);
/** 여러 부모를 한꺼번에 다시 그려요 (다른 부모의 안쪽에 있는 것은 바깥 것이 그리므로 건너뜀). 커서 복원은 마지막에 한 번만 */
/** ids가 '더 보기' 뒤에 숨어 있으면 그 자리까지 펼쳐 그려요 (불러온 항목만) → 다시 그렸나 */
function showUpTo(ids) {
  const need = new Map(), at = new Map(), seen = new Set(); // 부모 → 보여야 할 개수 · 부모 → (id → 자리, 부모마다 한 번만)
  for (const first of ids) for (let id = first; id != null && id !== state.zoom && !seen.has(id); id = state.nodes.get(id)?.parent_id) { // 조상도 (조상이 숨어 있으면 그 아래도 안 보여요)
    seen.add(id);
    const pid = state.nodes.get(id)?.parent_id ?? null, c = state.ch.get(pid);
    if (!c || c.show >= c.ids.length) continue;
    if (!at.has(pid)) at.set(pid, new Map(c.ids.map((x, i) => [x, i])));
    const i = at.get(pid).get(id);
    if (i != null && i >= c.show) need.set(pid, Math.max(need.get(pid) ?? 0, i + 1));
  }
  for (const [pid, n] of need) state.ch.get(pid).show = n;
  if (need.size) redrawMany([...need.keys()]);
  return need.size > 0;
}
function redrawMany(pids) {
  const set = new Set(pids);
  for (const p of set) {
    const anc = [];
    for (let a = state.nodes.get(p)?.parent_id; a != null; a = state.nodes.get(a)?.parent_id) anc.push(a);
    if (anc.some((a) => set.has(a)) || (p !== state.zoom && set.has(state.zoom))) continue; // 현재 화면 전체를 다시 그리면 그 안은 함께 그려져요
    redraw(p, true);
  }
  afterDraw();
}

function rowFor(n) {
  const kids = hasKids(n), open = kids && !n.collapsed;
  const wrap = mk('div', 'node'), row = mk('div', 'row');
  wrap.dataset.nid = n.id;
  if (state.hl.has(n.id)) row.classList.add('found');

  const chev = mk('button', 'chev');
  chev.type = 'button';
  chev.tabIndex = -1;
  chev.innerHTML = CARET;
  if (kids) {
    chev.setAttribute('aria-expanded', String(!n.collapsed));
    chev.setAttribute('aria-label', n.collapsed ? txt('app.render.expand') : txt('app.render.collapse'));
    chev.onclick = () => toggle(n);
  } else chev.disabled = true;

  const bullet = mk('button', 'bullet');
  bullet.type = 'button';
  bullet.tabIndex = -1;
  bullet.setAttribute('aria-label', txt('app.render.bullet_title'));
  if (n.collapsed && kids) bullet.classList.add('folded');
  bullet.onclick = () => { if (!drag.justEnded) zoomTo(n.id); };
  bullet.addEventListener('pointerdown', (e) => hooks.onBulletDown(e, n));

  const text = mk('div', 'text');
  text.contentEditable = 'true';
  text.spellcheck = false;
  text.dataset.id = n.id;
  paintText(text, n.content);
  text.addEventListener('input', () => hooks.onInput(n, text));
  text.addEventListener('focus', () => { if (!state.sel.size) state.anchor = state.head = n.id; }); // 키보드로 옮긴 커서도 시작점
  text.addEventListener('keydown', (e) => hooks.onKey(e, n, text));
  text.addEventListener('paste', (e) => hooks.onPaste(e, n, text));

  row.dataset.id = n.id;
  row.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    if (e.shiftKey && state.anchor !== null && state.anchor !== n.id) { e.preventDefault(); selectRange(state.anchor, n.id); } // 다른 항목을 Shift+클릭 = 항목 선택
    else if (e.shiftKey) { if (state.sel.size) clearSel(); } // 같은 항목 안에서는 평범한 글자 선택
    else if (e.ctrlKey || e.metaKey) { e.preventDefault(); toggleSel(n.id); }
    else if (state.sel.size && !(e.target.closest('.bullet') && state.sel.has(n.id))) clearSel(); // 선택된 항목의 점을 잡는 건 '함께 끌기'
    if (!e.shiftKey && !e.ctrlKey && !e.metaKey) state.anchor = state.head = n.id; // 커서를 둔 곳이 Shift+클릭 범위의 시작점
    if (!e.shiftKey && !e.ctrlKey && !e.metaKey && !e.target.closest('.bullet, .chev, input')) rangeDrag.anchor = n.id; // 글자 위에서 시작한 마우스 끌기
  });

  row.append(chev, bullet, text);
  wrap.append(row);
  const att = attachEl(n.content, { nid: n.id });
  if (att) wrap.append(att);
  if (open) {
    const box = mk('div', 'children');
    if (state.ch.has(n.id)) box.append(...childRows(n.id));
    else box.append(waitRow(n));
    wrap.append(box);
  }
  markDrawn(wrap, n);
  return wrap;
}

function renderHeader() {
  const crumbs = $('#crumbs'), title = $('#title');
  crumbs.replaceChildren();
  const zn = state.zoom !== null ? state.nodes.get(state.zoom) : null;
  crumbs.hidden = title.hidden = !zn;
  if (!zn) { syncTitleAttach(null); return; }
  const link = (label, id) => {
    const a = mk('a');
    a.textContent = label || txt('common.empty_item');
    a.href = id === null ? '#' : `#${id}`;
    return a;
  };
  crumbs.append(link(txt('common.home'), null));
  for (const p of state.path) crumbs.append('›', link(p.content, p.id));
  title.dataset.id = zn.id;
  if (document.activeElement !== title || title.textContent !== zn.content) paintText(title, zn.content, { block: false }); // 고치는 중이면 커서를 건드리지 않아요
  syncTitleAttach(zn.content);
}
function syncTitleAttach(content) { // 줌인한 항목 자신의 첨부(이미지 · 영상 · PDF) 미리보기를 제목 아래에
  const box = $('#titleatt');
  const sig = content ? attachSig(content) : '';
  if ((box.firstChild?.dataset.sig ?? '') === sig) return;
  box.replaceChildren();
  const el = content ? attachEl(content, { nid: state.zoom }) : null;
  if (el) box.append(el);
}
/** 그 화면으로 가서(이미 그 화면이면 바로) fn */
function afterZoom(zoom, fn) {
  if (String(zoom ?? '') === String(state.zoom ?? '')) return fn();
  const once = () => { listeners.render.splice(listeners.render.indexOf(once), 1); setTimeout(fn, 80); };
  (listeners.render ||= []).push(once);
  setZoom(zoom);
}
/** 이 앱의 보기 링크면 이 화면에서 열고 true:
 *  이미지 보기 …/?img=주소&v=영역#항목 · PDF 북마크 …/?pdf=주소&p=쪽&r=영역&n=PDF가 든 항목#항목 */
function openAppLink(href) {
  let u;
  try { u = new URL(href, location.href); } catch { return false; }
  const q = u.searchParams;
  if (u.origin !== location.origin || u.pathname !== '/' || !(q.get('img') || q.get('pdf') || q.get('doc') || q.get('sheet') || q.get('media'))) return false;
  const zoom = parseHash(u.hash).zoom;
  const nums = (k) => { const v = (q.get(k) || '').split(',').map(Number); return v.length === 4 && v.every(Number.isFinite) ? v : null; };
  if (q.get('img')) { afterZoom(zoom, () => imgViewer.openUrl(q.get('img'), nums('v'), nums('r'))); return true; }
  if (q.get('media')) { // 오디오 · 영상 북마크: 그 화면에서 그 시간부터 재생
    afterZoom(zoom, () => openMediaAt(q.get('media'), Math.max(0, parseFloat(q.get('t')) || 0)));
    if (location.search) history.replaceState(null, '', location.pathname + location.hash);
    return true;
  }
  if (q.get('sheet')) { // 엑셀: 그 시트의 그 범위로
    const file = q.get('sheet'), n = q.get('n') ? +q.get('n') : null, s = q.get('s') || '', c = q.get('c') || 'A1';
    const card = () => document.querySelector(`.att-sheet[data-url="${CSS.escape(file)}"]`);
    afterZoom(zoom, () => {
      if (card()?._goMark) return card()._goMark(s, c);
      if (n != null && String(n) !== String(state.zoom ?? '')) afterZoom(n, () => (card()?._goMark ? card()._goMark(s, c) : toast(txt('app.render.sheet_missing'), 4000)));
      else toast(txt('app.render.sheet_missing'), 4000);
    });
    if (location.search) history.replaceState(null, '', location.pathname + location.hash);
    return true;
  }
  // PDF · Word 문서: 쪽 · 영역 — 그 카드가 그 자리로
  const isDoc = !!q.get('doc'), file = q.get('doc') || q.get('pdf'), what = isDoc ? txt('common.kind_doc') : 'PDF';
  const page = Math.max(1, parseInt(q.get('p'), 10) || 1), r = nums('r'), n = q.get('n') ? +q.get('n') : null;
  const card = () => document.querySelector(`${isDoc ? '.att-doc' : '.att-pdf'}[data-url="${CSS.escape(file)}"]`);
  afterZoom(zoom, () => {
    if (card()?._goMark) return card()._goMark(page, r);
    if (n != null && String(n) !== String(state.zoom ?? '')) afterZoom(n, () => (card()?._goMark ? card()._goMark(page, r) : toast(txt('app.render.not_found', { what }), 4000))); // 접혀 있어 안 보이면 파일이 든 항목 안으로
    else toast(txt('app.render.not_found', { what }), 4000);
  });
  if (location.search) history.replaceState(null, '', location.pathname + location.hash);
  return true;
}

/** 그 파일 카드에서 할 일: 지금 화면에 있으면 바로, 아니면 파일이 든 항목 안으로 가서 (jump의 '파일 내용'에서 고를 때) */
function atCard(cls, what, url, node, fn) {
  const card = () => document.querySelector(`${cls}[data-url="${CSS.escape(url)}"]`);
  const go = () => (card() ? fn(card()) : toast(txt('app.render.not_on_screen', { what }), 4000));
  if (card()) return go();
  afterZoom(node, go);
}
const showPdf = (url, { node = null, page = 1, find = '', regex = false, nth = 0 } = {}) => atCard('.att-pdf', 'PDF', url, node, (c) => c._goFind(find, page, regex, nth)); // p쪽부터 find를 찾아 칠해요
const showDoc = (url, { node = null, find = '', regex = false, nth = 0 } = {}) => atCard('.att-doc', txt('common.kind_doc'), url, node, (c) => c._goFind(find, regex, nth)); // find를 찾아 칠하고 nth번째 결과로
const showPaged = (cls, what) => (url, { node = null, page = 1, find = '', regex = false, nth = 0 } = {}) => atCard(cls, txt(what), url, node, (c) => c._goFind(find, regex, nth, page)), showHwp = showPaged('.att-hwp', 'common.kind_hwp'), showPptx = showPaged('.att-pptx', 'common.kind_pptx'); // 한글 · 파워포인트: page쪽(번째 슬라이드)부터 find를 찾아 nth번째 결과로
const showSheet = (url, { node = null, s = '', c = 'A1' } = {}) => atCard('.att-sheet', txt('common.kind_sheet'), url, node, (card) => card._goMark(s, c)), showZip = (url, { node = null, path = '', find = '', regex = false } = {}) => atCard('.att-zip', txt('common.kind_zip'), url, node, (c) => c._goFind(path, find, regex)); // 표: 그 시트의 그 칸으로 · 압축: 안의 그 파일로 (글 파일이면 펼쳐 find를 칠해요)
async function zoomTo(id) {
  await flushAll();
  setZoom(id);
}
function setZoom(id, ensure = null) {
  state.ensure = ensure;
  if (String(state.zoom ?? '') === String(id ?? '')) { loadZoom(); return; }
  location.hash = id === null ? '' : String(id);
}

export { afterDraw, childRows, showUpTo, loadZoom, openAppLink, redraw, redrawMany, redrawParent, render, rowFor, settleFlash, setZoom, showDoc, showHwp, showPdf, showPptx, showSheet, showZip, syncTitleAttach, zoomTo };
