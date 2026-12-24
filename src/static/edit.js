// 글 저장 · 항목 옮기기 · 접기 · 붙여넣기
import { addFiles, scheduleAttach } from './attach.js';
import { $, state, timers, toast } from './base.js';
import { captureFocus, caretOffset } from './caret.js';
import { chInsert, chRemove, ck, flushAll, hasKids, ingest, later, PAGE, patch, read, refresh, saveNow, write } from './data.js';
import { linkifyPaste, movesIntoSelf, parseHtml, parsePaste } from './lib.js';
import { undoApply, undoText } from './history.js';
import { hashTarget } from './backscroll.js';
import { scheduleMarks, scheduleMdPaint } from './paint.js';
import { tagAcUpdate } from './tagmenu.js';
import { loadZoom, redraw, redrawMany } from './render.js';
import { txt } from './text.js';

// ---- 저장 ----
function onInput(n, text) {
  const before = n.content;
  n.content = text.textContent;
  undoText(n, before);
  scheduleAttach(n);
  scheduleMdPaint(text, () => n.content);
  scheduleMarks(150, text); // 타이핑 중에는 잠깐 미뤄서 입력이 버벅이지 않게
  tagAcUpdate(text);
  clearTimeout(timers.get(n.id));
  timers.set(n.id, setTimeout(() => saveNow(n.id), 400));
}

// ---- 구조 변경 ----
/** ids를 parent 아래로 옮겨요. pos: {before: id} | {after: id} | {}(맨 끝). 서버가 확인하면 화면의 바뀐 부분만 고쳐요. */
async function moveNodes(ids, parent, pos, focus) { return moveMany([{ ids, parent, pos }], focus); }
/** 옮기기 여러 번을 서버에 한 번 · 다시 그리기도 한 번 (⌘Z 한 번에 모두): list [{ ids, parent, pos }] → 옮겼나 */
async function moveMany(list, focus) {
  await flushAll();
  list = list.filter((m) => m.ids.length && !movesIntoSelf(state.nodes, m.ids, m.parent));
  if (!list.length) return false;
  const r = await write(list.map((m) => ({ ids: m.ids, move: { parent_id: m.parent, before_id: m.pos.before ?? null, after_id: m.pos.after ?? null } }))); // 서버가 전 모습을 남겨요 → ⌘Z 한 번에
  if (r.error) { toast(r.error); if (list.length > 1) await refresh(); return false; }
  const touched = new Set();
  for (const { ids, parent, pos } of list) {
    for (const id of ids) {
      const n = state.nodes.get(id);
      touched.add(n.parent_id);
      chRemove(n.parent_id, id);
      n.parent_id = parent;
    }
    const pn = parent == null ? null : state.nodes.get(parent);
    if (pn && !pn.hk && !state.ch.has(parent)) state.ch.set(parent, { ids: [], total: 0, show: PAGE }); // 하위가 없던 항목 → 빈 목록으로 알고 있으니 다시 받아 올 필요 없어요
    const dest = state.ch.get(parent);
    ids.forEach((id, k) => {
      let idx = null; // 맨 끝
      if (dest && pos.before != null) { const i = dest.ids.indexOf(pos.before); idx = i < 0 ? Infinity : i; }
      else if (dest && pos.after != null) { const i = dest.ids.indexOf(pos.after); idx = i < 0 ? Infinity : i + 1 + k; }
      chInsert(parent, id, idx);
    });
    touched.add(parent);
  }
  undoApply(r);
  if (focus) { // 서버를 기다리는 동안 더 입력했을 수 있으니 지금 커서 위치를 써요
    const a = document.activeElement;
    state.focusId = focus.id;
    state.focusPos = a?.dataset?.id === String(focus.id) ? caretOffset(a) : focus.pos;
  }
  const fr = focus && document.querySelector(`#tree .row[data-id="${focus.id}"]`), top0 = fr ? fr.getBoundingClientRect().top : null;
  redrawMany([...touched]);
  if (top0 != null) holdRow(focus.id, top0); // 들여쓰기 · 옮기기 뒤에도 커서 줄은 화면의 같은 높이에
  return true;
}
/** id 줄을 화면 높이 top 에 붙잡아 둬요: 지금 · 다음 그리기 · 잠깐 뒤(키보드가 다시 올라오는 등)에도. 사용자가 직접 스크롤하면 멈춰요. */
let holdToken = 0;
function holdRow(id, top) {
  const my = ++holdToken;
  let userMoved = false;
  const stop = () => { userMoved = true; };
  addEventListener('wheel', stop, { passive: true, once: true }); addEventListener('touchmove', stop, { passive: true, once: true });
  const fix = () => {
    if (userMoved || my !== holdToken) return;
    const r = document.querySelector(`#tree .row[data-id="${id}"]`);
    if (!r) return;
    const d = r.getBoundingClientRect().top - top;
    if (Math.abs(d) >= 1) scrollBy(0, d);
  };
  fix();
  requestAnimationFrame(() => { fix(); requestAnimationFrame(fix); });
  for (const ms of [120, 350, 700]) setTimeout(fix, ms);
  setTimeout(() => { removeEventListener('wheel', stop); removeEventListener('touchmove', stop); }, 800);
}

/** ⌘⇧↑↓ 로 형제 끝에 닿았을 때 계층을 넘어 옮겨요 (같은 깊이 유지).
 *  위로: 부모의 이전 형제 안 맨 아래로 · 아래로: 부모의 다음 형제 안 맨 위로. 그 형제가 접혀 있으면 펼쳐서 옮긴 항목이 보이게 해요. */
async function moveAcross(n, dir, focus) { return moveAcrossIds([n.id], n.parent_id, dir, focus); }
async function moveAcrossIds(ids, pid, dir, focus = null) {
  if (pid === state.zoom || pid == null) return; // 지금 화면의 최상위 단계에서는 더 나갈 곳이 없어요
  const p = state.nodes.get(pid);
  if (!p) return;
  const aunts = state.ch.get(p.parent_id)?.ids ?? [];
  const target = aunts[aunts.indexOf(pid) + dir];
  if (target == null) return toast(dir < 0 ? txt('app.edit.no_prev_sibling') : txt('app.edit.no_next_sibling'), 1800);
  await flushAll();
  let pos = {}; // 위로: 맨 끝 (기본값)
  if (dir > 0) { // 아래로: 맨 앞 = 첫 자식 앞 (아직 안 불러왔으면 서버에 물어봐요)
    const first = state.ch.get(target)?.ids?.[0] ?? (await read('children', { parent: target, limit: 1 })).nodes?.[0]?.id;
    if (first != null) pos = { before: first };
  }
  const t = state.nodes.get(target);
  if (t?.collapsed) { t.collapsed = 0; later(() => patch(target, { collapsed: 0 })); }
  if (t && !state.ch.has(target) && !hasKids(t)) state.ch.set(target, { ids: [], total: 0, show: PAGE }); // 빈 항목 안으로
  if (t && !state.ch.has(target) && hasKids(t)) { // 접혀 있어서 자식을 아직 안 불러왔으면 먼저 받아 둬요 (옮긴 자리가 바로 보이게)
    const v = await read('view', { parent: target });
    if (!v.error) ingest(v);
  }
  await moveNodes(ids, target, pos, focus);
}

/** ⌘↓ / ⌘↑ : 서버가 어느 단계를 펼치고 접을지 정하고(아직 안 불러온 깊은 단계도 정확히), 화면은 그 부분만 다시 받아 그려요. */
async function foldStep(id, dir, root = false) {
  await flushAll();
  const w = await write([{ fold: { id, dir, root: root ? 1 : 0 } }], { record: false }), r = w.made?.[0]; // 접기 · 펼치기는 ⌘Z에 넣지 않아요 (예전처럼)
  if (w.error || !r || r.action === 'none') return;
  for (const x of r.ids) { const k = state.nodes.get(x); if (k) k.collapsed = r.collapsed; }
  if (r.action === 'expand') {
    const v = await read('view', { parent: ck(id) }); // 새로 보일 하위를 한 번에 받아요
    if (!v.error) ingest(v);
  }
  captureFocus();
  redraw(root ? state.zoom : id);
}
/** 화살표 더블클릭: n이 지금 접혀 있으면 하위 전부 접기, 펼쳐져 있으면 하위 전부 펼치기 */
async function toggleAll(n) {
  const collapse = !!n.collapsed;
  await flushAll();
  const w = await write([{ collapse: { id: n.id, collapsed: collapse ? 1 : 0, limit: 2000 } }], { record: false }), r = w.made?.[0] ?? {};
  const walk = (id) => { const c = state.ch.get(id); if (c) for (const cid of c.ids) { const k = state.nodes.get(cid); if (k) { if (hasKids(k)) k.collapsed = collapse ? 1 : 0; walk(cid); } } };
  n.collapsed = collapse ? 1 : 0;
  walk(n.id);
  if (r.truncated) { await refresh(); toast(txt('app.edit.partial_unfold', { count: r.count })); } else redraw(n.id);
}
// 화살표 더블클릭 → 하위 전체. 첫 클릭이 행을 다시 그려서 브라우저의 dblclick 이벤트가 안 올 수 있어요 → 클릭 두 번(0.35초 안, 같은 자리)을 직접 셈해요.
// 두 번째 클릭은 접기/펼치기를 되돌리지 않도록 화살표에 닿기 전에 가로채요.
let lastChev = null;
$('#tree').addEventListener('click', (e) => {
  const c = e.target.closest?.('.chev'), l = lastChev, now = performance.now();
  // 두 번째 클릭의 대상은 다시 그려진 행일 수도 있어서, 대상이 아니라 첫 클릭과의 시간 · 자리로 판단해요
  if (l && now - l.t < 350 && Math.abs(e.clientX - l.x) < 8 && Math.abs(e.clientY - l.y) < 8) {
    e.stopPropagation(); e.preventDefault();
    lastChev = null;
    const n = state.nodes.get(l.id);
    if (n) toggleAll(n); // 첫 클릭이 바꾼 방향 그대로 하위 전체에
  } else if (c && !c.disabled) lastChev = { id: +c.closest('.row').dataset.id, x: e.clientX, y: e.clientY, t: now };
  else lastChev = null;
}, true);
addEventListener('hashchange', () => {
  state.zoom = hashTarget(); // #항목/커서 항목 (backscroll.js)
  state.sel = new Set();
  state.anchor = state.head = null;
  loadZoom();
});

// ---- 붙여넣기 ----
/** 붙여넣을 글 → 항목들. 글의 들여쓰기로 계층을 읽고, 글에는 들여쓰기가 없지만 복사한 곳(구글 문서 · 워드 · 노션 · 웹)의
 *  서식에 목록 단계가 있으면 그쪽을 써요. 링크는 [글자](주소)로 남겨요. */
function pasteItems(raw, html) {
  const plain = parsePaste(raw, { keepNumbers: true });
  if (!html || !/<(li|h[1-6])\b|mso-list|aria-level/i.test(html)) return plain;
  let fromHtml;
  try {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    for (const a of doc.querySelectorAll('a[href]')) {
      const href = (a.getAttribute('href') || '').trim(), label = (a.textContent || '').replace(/\s+/g, ' ').trim();
      if (/^(https?:\/\/|mailto:)/i.test(href) && label && label !== href && !/[\]\n]/.test(label) && !/[)\s]/.test(href)) a.textContent = `[${label}](${href})`;
    }
    fromHtml = parseHtml(doc.body);
  } catch { return plain; }
  const deepest = (xs) => xs.reduce((m, x) => Math.max(m, x.depth), 0);
  return fromHtml.length > 1 && deepest(fromHtml) > deepest(plain) ? fromHtml : plain; // 계층을 더 많이 살린 쪽
}

async function onPaste(e, n, text) {
  e.preventDefault();
  if (e.clipboardData.files?.length) { // 캡처 · 복사한 이미지 · 파일 붙여넣기 → 파일 넣기와 같게 (첨부 · 가져오기)
    addFiles(e.clipboardData.files, n.id);
    return;
  }
  const html = e.clipboardData.getData('text/html');
  const raw = linkifyPaste(e.clipboardData.getData('text/plain'), html); // 웹에서 복사한 링크는 [글자](주소)로
  const items = pasteItems(raw, html);
  if (items.length <= 1) { // 한 줄이면 커서 위치에 그대로 삽입
    document.execCommand('insertText', false, raw.replace(/\s*\n\s*/g, ' ').trim());
    return;
  }
  await flushAll();
  const replace = text.textContent === '' && !hasKids(n); // 빈 항목이면 그 자리를 대체
  const idx = state.ch.get(n.parent_id)?.ids.indexOf(n.id) ?? -1;
  const w = await write([{ import: { parent_id: n.parent_id, position: idx < 0 ? null : replace ? idx : idx + 1, items } }, ...(replace ? [{ id: n.id, delete: true }] : [])]);
  if (w.error) return toast(w.error);
  undoApply(w); // 넣기와 (빈 항목) 지우기를 ⌘Z 한 번에
  const r = w.made[0];
  state.focusId = r.last;
  state.focusPos = 'end';
  state.ensure = n.parent_id === state.zoom ? n.id : null;
  await refresh();
}

export { foldStep, moveAcross, moveAcrossIds, moveMany, moveNodes, onInput, onPaste };
