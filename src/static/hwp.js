// 한글 문서(.hwp · .hwpx) 보기 · 글자 고치기 — 첨부 카드: 이름 · 확대 · 찾기 · 편집 · 내려받기 · 자리(항목 안 · 팝업 · 분할 · 화면 가득), 아래에 쪽 모양 그대로
// 읽고 쪽을 나누고 그리는 일은 rhwp(vendor/rhwp — Rust + WebAssembly)가 해요: 파일 → 쪽마다 SVG
//   그리는 도구(12MB)는 처음 한글 카드가 화면에 보일 때 한 번 불러요. 쪽도 화면 가까이 올 때 그려요 (쪽이 많아도 가볍게)
//   쪽 SVG는 <img>로 보여요 — 파일 안의 글이 화면의 코드가 되지 않게 · 쪽마다 같은 id(clipPath 등)가 겹치지 않게
//   글꼴은 이 컴퓨터에 있는 것으로 (함초롬바탕 · 한컴돋움 같은 한컴 글꼴이 없으면 rhwp가 정한 비슷한 글꼴로 — 줄바꿈이 원본과 조금 다를 수 있어요)
//   배포용 · 암호가 걸린 문서는 열지 못해요
// 글자 고치기(T 단추): 쪽 위를 누르면 커서 — 글자 넣기 · 지우기(Backspace · Delete) · Enter 문단 나누기 · 맨 앞 Backspace 문단 합치기 · 화살표 · 붙여넣기(글자만)
//   본문과 표 칸 모두. 고치는 일은 rhwp가 문서 안에서 하고(서식 · 표 · 그림은 그대로), 고친 문단이 있는 쪽만 다시 그려요
//   한글 입력: 커서 자리에 보이지 않는 글 칸(textarea)을 두고 조합이 끝난 글자만 문서에 넣어요 (조합 중인 글자는 그 칸에 보여요)
//   저장하면 같은 형식(.hwp → .hwp · .hwpx → .hwpx)으로 내보내 새 첨부로 올리고 항목의 링크를 바꿔요 (원래 파일은 첨부 관리에서 지울 수 있어요)
//   취소하면 고친 것을 버리고 원래 파일로. 서식 바꾸기 · 표 · 그림 넣기는 한글에서
// 찾기: 쪽마다 글자 자리(getPageTextLayout)를 받아 찾은 글자 위에 칠한 칸을 얹어요 (PDF · 문서 찾기와 같은 칸 · 정규식 · n / 전체 · 이전 · 다음, 화면 가득일 때 ⌘F)

import { fitWidth, opened, saveButtons, viewCard } from './viewcard.js';
import { fetchFile, nodeOfCard, swapFile, uploadFile, withExt } from './attachfile.js';
import { mk, toast } from './base.js';
import { askChoice } from './dialog.js';
import { flushAll } from './data.js';
import { fileText, isBlob } from './filetext.js';
import { findHits } from './findbar.js';
import { cached, lazy } from './kit/async.js';
import { revealRect, whenNear } from './kit/dom.js';
import { zoomView } from './markup.js';
import { txt } from './text.js';
import { iconBtn } from './icons.js';

const LIB = '/vendor/rhwp/';
/** rhwp — 글자 너비 재는 함수(measureTextWidth)를 먼저 달아 두어야 쪽을 나눌 수 있어요 */
const hwpLib = lazy(async () => {
  if (!globalThis.measureTextWidth) {
    let ctx = null, last = '';
    globalThis.measureTextWidth = (font, text) => {
      ctx ??= document.createElement('canvas').getContext('2d');
      if (font !== last) { ctx.font = font; last = font; }
      return ctx.measureText(text).width;
    };
  }
  try {
    const m = await import(`${LIB}rhwp.js`);
    await m.default({ module_or_path: `${LIB}rhwp_bg.wasm` });
    return m;
  } catch (e) { throw new Error(txt('app.hwp.load_failed', { v1: e.message || e })); }
});

/** 파일 주소 → { doc, pages, bytes, lib } (첨부 파일은 내용이 바뀌지 않아요 — 카드 · 글 꺼내기가 같이 써요) */
const docs = cached(async (url) => {
  const [lib, bytes] = await Promise.all([hwpLib(), fetchFile(url).then(async (r) => new Uint8Array(await r.arrayBuffer()))]);
  let doc;
  try { doc = new lib.HwpDocument(bytes); } catch (e) { throw new Error(String(e?.message || e)); }
  return { doc, pages: doc.pageCount(), bytes, lib };
});

/** 한글 문서의 쪽마다 글 → ['1쪽 글', …] — 화면의 찾기와 같은 글 (표 칸의 글까지) */
const hwpText = fileText(async (url) => {
  const { doc, pages } = await docs.get(url), out = [];
  for (let i = 0; i < pages; i++) out.push(pageLayout(doc, i).text);
  if (isBlob(url)) { docs.delete(url); try { doc.free(); } catch { /* 이미 놓았어요 */ } } // 압축 안의 문서: 한 번 읽고 놓아요
  return out;
});

/** 쪽 하나의 글자 자리 → { text, at: [[x, y, w, h] | null …] } — 한 문단(표 칸 안의 문단도)의 조각은 줄이 바뀌어도 이어 붙이고, 문단이 바뀌면 \n */
function pageLayout(doc, i) {
  let runs = [];
  try { runs = JSON.parse(doc.getPageTextLayout(i)).runs || []; } catch { /* 글자 자리가 없는 쪽 */ }
  let text = '', prev = null;
  const at = [];
  for (const r of runs) {
    const s = [...String(r.text ?? '')];
    if (!s.length) continue;
    const key = `${r.secIdx}/${r.parentParaIdx ?? ''}/${JSON.stringify(r.cellPath ?? '')}/${r.paraIdx}`;
    if (prev !== null && key !== prev) { text += '\n'; at.push(null); }
    prev = key;
    const cx = Array.isArray(r.charX) && r.charX.length > s.length ? r.charX : null;
    s.forEach((ch, k) => { text += ch; at.push(cx ? [r.x + cx[k], r.y, cx[k + 1] - cx[k], r.h] : [r.x + (r.w * k) / s.length, r.y, r.w / s.length, r.h]); });
  }
  return { text, at };
}

function hwpCard(f) {
  const view = mk('div', 'att-docview');
  const { card, head, name, frame, fill } = viewCard(f, { cls: 'att-doc att-hwp', title: txt('app.hwp.title', { name: f.name }), download: txt('app.hwp.download'), kind: 'hwp', viewOf: () => view, refit: () => fit(), escOk: () => !E });
  const findB = iconBtn('find', txt('app.hwp.find_title'));
  const editB = iconBtn('text', txt('app.hwp.edit_text'));
  editB.setAttribute('aria-pressed', 'false');
  fill(findB, editB);
  // 편집 막대: 안내 · 취소 · 저장
  const bar = mk('div', 'att-docbar'); bar.hidden = true;
  const { info, cancelB, saveB, saving } = saveButtons();
  bar.append(info, cancelB, saveB);
  const finder = findHits(card, { button: findB, label: txt('app.hwp.find'), ready: () => draw(), search: (re) => searchPages(re), paint: (hits, at) => paintHits(hits, at), show: (h) => showHit(h) });
  const zoomUi = zoomView(view, {
    get: () => +view.dataset.zoom || 1,
    set: (z) => { view.dataset.zoom = z; fit(); zoomUi.show(z); },
  });
  name.after(zoomUi.out, zoomUi.txt, zoomUi.inn);
  card.append(head, finder.bar, bar, view);

  let H = null, E = null, wrap = null, pageEls = [], drawn = false; // H: { doc, pages, bytes, lib } 원래 파일 · E: 고치는 중 { doc, fmt, dirty, at(커서) }
  const layouts = new Map(); // 쪽 번호 → pageLayout
  const cur = () => E?.doc ?? H.doc; // 지금 보이는 문서 (고치는 중이면 고치는 사본)

  const fit = () => fitWidth(view, wrap);
  /** 쪽 하나 그리기 (한 번만 — 다시 그리려면 drawn을 지우고). 앞 그림은 새 그림이 다 그려진 뒤에 바꿔요 (깜빡이지 않게) */
  function paint(i) {
    const el = pageEls[i];
    if (!el || el.dataset.drawn) return;
    el.dataset.drawn = '1';
    const old = el.querySelector(':scope > .hwp-img, :scope > .hwp-pageerr');
    try {
      const svg = cur().renderPageSvg(i);
      const img = mk('img', 'hwp-img'); img.alt = txt('app.doc.page_n', { page: i + 1 }); img.decoding = 'async'; img.draggable = false;
      img.src = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
      const done = () => { URL.revokeObjectURL(img.src); if (old?.isConnected) old.remove(); };
      img.onload = done; img.onerror = done;
      if (old) old.after(img); else el.prepend(img);
    } catch (e) {
      old?.remove();
      const err = mk('div', 'hwp-pageerr'); err.textContent = txt('app.hwp.page_failed', { page: i + 1, v1: e?.message || e }); el.prepend(err);
    }
  }
  const near = new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting) { near.unobserve(e.target); paint(+e.target.dataset.page); } }, { root: view, rootMargin: '800px 0px' });

  /** 쪽 칸들을 지금 문서의 쪽 수 · 크기대로 (그림은 화면 가까이 올 때) */
  function buildPages() {
    const st = view.scrollTop, sl = view.scrollLeft, doc = cur();
    near.disconnect();
    wrap = mk('div', 'hwp-pages');
    pageEls = [];
    for (let i = 0, n = doc.pageCount(); i < n; i++) {
      let pi = {};
      try { pi = JSON.parse(doc.getPageInfo(i)); } catch { /* A4로 */ }
      const el = mk('div', 'hwp-page'); el.dataset.page = i;
      el.style.width = `${pi.width || 793.7}px`; el.style.height = `${pi.height || 1122.5}px`;
      el.append(mk('div', 'hwp-hits'));
      pageEls.push(el); wrap.append(el);
    }
    view.replaceChildren(wrap);
    fit();
    view.scrollTop = st; view.scrollLeft = sl;
    for (const el of pageEls) near.observe(el);
  }
  /** 고친 뒤: 쪽 수가 바뀌었으면 쪽 칸을 다시, 아니면 그려 둔 쪽을 다시 그려요 (화면 가까운 쪽은 바로, 먼 쪽은 다시 가까이 올 때) */
  function refresh() {
    layouts.clear();
    if (cur().pageCount() !== pageEls.length) { buildPages(); return; }
    const v = view.getBoundingClientRect();
    for (const el of pageEls) {
      if (!el.dataset.drawn) continue;
      delete el.dataset.drawn;
      const r = el.getBoundingClientRect();
      if (r.bottom > v.top - 800 && r.top < v.bottom + 800) paint(+el.dataset.page); else near.observe(el);
    }
  }

  async function draw() {
    if (drawn || view.hidden) return;
    drawn = true;
    view.textContent = txt('app.hwp.loading'); view.classList.remove('err');
    try {
      H = await docs.get(f.url);
      buildPages();
      finder.refresh();
    } catch (e) {
      view.textContent = txt('app.hwp.open_failed', { v1: e.message || e });
      view.classList.add('err');
    }
  }
  whenNear(card, draw);
  new ResizeObserver(() => fit()).observe(view);

  // ---- 글자 고치기 ----
  // 커서 자리 at: { sec, para, off } — 표 칸 안이면 pp(표가 든 문단) · path(rhwp의 cellPath, 마지막 칸의 cellParaIndex가 칸 안 문단)도
  const inCell = (a) => !!a.path;
  const pj = (a) => JSON.stringify(a.path);
  const withPara = (a, para, off) => (inCell(a) ? { ...a, para, off, path: a.path.map((x, k) => (k === a.path.length - 1 ? { ...x, cellParaIndex: para } : x)) } : { ...a, para, off });
  const fromHit = (r) => {
    const a = { sec: r.sectionIndex, para: r.paragraphIndex, off: r.charOffset };
    if (r.parentParaIndex == null || r.parentParaIndex > 0xfffffff) return a;
    return { ...a, para: r.cellParaIndex ?? r.paragraphIndex, pp: r.parentParaIndex, path: r.cellPath?.length ? r.cellPath : [{ controlIndex: r.controlIndex, cellIndex: r.cellIndex, cellParaIndex: r.cellParaIndex ?? r.paragraphIndex }] };
  };
  /** rhwp 부르기 → 답(JSON). 못 하면 알림 후 null */
  const call = (fn) => {
    try { const r = JSON.parse(fn()); if (r && r.ok === false) throw new Error(r.error || r.message || 'rhwp'); return r; } catch (e) { toast(txt('app.hwp.edit_failed', { v1: e?.message || e }), 3000); return null; }
  };
  const D = () => E.doc;
  const lenOf = (a) => (inCell(a) ? D().getCellParagraphLengthByPath(a.sec, a.pp, pj(a)) : D().getParagraphLength(a.sec, a.para));
  const countOf = (a) => (inCell(a) ? D().getCellParagraphCountByPath(a.sec, a.pp, pj(a)) : D().getParagraphCount(a.sec));
  const caret = mk('div', 'hwp-caret'), input = mk('textarea', 'hwp-input');
  input.setAttribute('aria-label', txt('app.hwp.edit_text')); input.spellcheck = false; input.autocapitalize = 'off'; input.rows = 1;
  let composing = false, wantX = -1; // wantX: 위아래로 갈 때 지킬 가로 자리 (rhwp preferredX)
  /** 커서를 그 자리에 그리고 글 칸을 그 자리로 */
  function place(a, { scroll = true } = {}) {
    E.at = a;
    let r = null;
    try { r = JSON.parse(inCell(a) ? D().getCursorRectByPath(a.sec, a.pp, pj(a), a.off) : D().getCursorRect(a.sec, a.para, a.off)); } catch { /* 자리를 모르면 커서를 숨겨요 */ }
    const el = r && pageEls[r.pageIndex];
    if (!el) { caret.remove(); return; }
    paint(r.pageIndex);
    const h = Math.max(8, r.height || 14);
    Object.assign(caret.style, { left: `${r.x}px`, top: `${r.y}px`, height: `${h}px` });
    Object.assign(input.style, { left: `${r.x}px`, top: `${r.y}px`, height: `${h * 1.25}px`, fontSize: `${h}px` });
    if (caret.parentNode !== el) el.append(caret);
    if (input.parentNode !== el) { const had = document.activeElement === input || document.activeElement === document.body; el.append(input); if (had) input.focus({ preventScroll: true }); } // 쪽 칸을 다시 만들면 글 칸이 빠져 초점을 잃어요
    caret.classList.remove('blink'); void caret.offsetWidth; caret.classList.add('blink');
    if (!scroll) return;
    const cr = caret.getBoundingClientRect(), v = view.getBoundingClientRect();
    if (cr.top < v.top + 8 || cr.bottom > v.bottom - 8) view.scrollTop += cr.top - v.top - view.clientHeight / 3;
    if (cr.left < v.left + 8 || cr.right > v.right - 8) view.scrollLeft += cr.left - v.left - view.clientWidth / 2;
  }
  const changed = () => { if (!E.dirty) { E.dirty = true; showInfo(); } refresh(); };
  /** 글자 넣기 — 줄바꿈은 문단 나누기로 */
  function typeText(t) {
    if (!E?.at || !t) return;
    const lines = t.replace(/\r\n?/g, '\n').replace(/\t/g, ' ').split('\n');
    let a = E.at;
    lines.forEach((line, k) => {
      if (k) { const r = call(() => (inCell(a) ? D().splitParagraphInCellByPath(a.sec, a.pp, pj(a), a.off) : D().splitParagraph(a.sec, a.para, a.off))); if (!r) return; a = withPara(a, inCell(a) ? r.cellParaIndex : r.paraIdx, 0); }
      if (!line) return;
      const r = call(() => (inCell(a) ? D().insertTextInCellByPath(a.sec, a.pp, pj(a), a.off, line) : D().insertText(a.sec, a.para, a.off, line)));
      if (r) a = { ...a, off: r.charOffset ?? a.off + line.length };
    });
    wantX = -1; changed(); place(a);
  }
  function backspace() {
    const a = E.at;
    if (a.off > 0) { if (call(() => (inCell(a) ? D().deleteTextInCellByPath(a.sec, a.pp, pj(a), a.off - 1, 1) : D().deleteText(a.sec, a.para, a.off - 1, 1)))) { changed(); place({ ...a, off: a.off - 1 }); } return; }
    if (a.para === 0) return; // 맨 앞 문단(칸의 첫 문단)의 맨 앞
    const r = call(() => (inCell(a) ? D().mergeParagraphInCellByPath(a.sec, a.pp, pj(a)) : D().mergeParagraph(a.sec, a.para)));
    if (r) { changed(); place(withPara(a, inCell(a) ? r.cellParaIndex : r.paraIdx, r.charOffset)); }
  }
  function del() {
    const a = E.at;
    if (a.off < lenOf(a)) { if (call(() => (inCell(a) ? D().deleteTextInCellByPath(a.sec, a.pp, pj(a), a.off, 1) : D().deleteText(a.sec, a.para, a.off, 1)))) { changed(); place(a); } return; }
    if (a.para + 1 >= countOf(a)) return;
    const b = withPara(a, a.para + 1, 0);
    const r = call(() => (inCell(b) ? D().mergeParagraphInCellByPath(b.sec, b.pp, pj(b)) : D().mergeParagraph(b.sec, b.para)));
    if (r) { changed(); place(a); }
  }
  function enter() {
    const a = E.at;
    const r = call(() => (inCell(a) ? D().splitParagraphInCellByPath(a.sec, a.pp, pj(a), a.off) : D().splitParagraph(a.sec, a.para, a.off)));
    if (r) { wantX = -1; changed(); place(withPara(a, inCell(a) ? r.cellParaIndex : r.paraIdx, 0)); }
  }
  function sideways(d) {
    const a = E.at; wantX = -1;
    if (d < 0) { if (a.off > 0) place({ ...a, off: a.off - 1 }); else if (a.para > 0) { const b = withPara(a, a.para - 1, 0); place({ ...b, off: lenOf(b) }); } }
    else if (a.off < lenOf(a)) place({ ...a, off: a.off + 1 });
    else if (a.para + 1 < countOf(a)) place(withPara(a, a.para + 1, 0));
  }
  function vertical(d) {
    const a = E.at, NO = 0xffffffff, last = inCell(a) ? a.path[a.path.length - 1] : null;
    let r = null;
    try { r = JSON.parse(inCell(a) && a.path.length > 1 ? D().moveVerticalByPath(a.sec, a.pp, pj(a), a.off, d, wantX) : D().moveVertical(a.sec, a.para, a.off, d, wantX, last ? a.pp : NO, last ? last.controlIndex : NO, last ? last.cellIndex : NO, last ? a.para : NO)); } catch { return; }
    if (!r || r.sectionIndex == null) return;
    wantX = r.preferredX ?? -1;
    place(fromHit(r));
  }
  input.addEventListener('compositionstart', () => { composing = true; input.classList.add('composing'); });
  input.addEventListener('compositionend', () => { composing = false; input.classList.remove('composing'); const t = input.value; input.value = ''; typeText(t); });
  input.addEventListener('input', (e) => { if (composing || e.isComposing) return; const t = input.value; input.value = ''; typeText(t); });
  input.addEventListener('paste', (e) => { e.preventDefault(); typeText(e.clipboardData?.getData('text/plain') || ''); });
  input.addEventListener('keydown', (e) => {
    e.stopPropagation(); // 앱 단축키로 새지 않게
    if (!E?.at || composing || e.isComposing || e.keyCode === 229) return;
    const mod = e.metaKey || e.ctrlKey;
    if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 's') { e.preventDefault(); saveB.onclick(); return; }
    if (mod || e.altKey) return; // 복사 등은 그대로
    const k = { Enter: enter, Backspace: backspace, Delete: del, ArrowLeft: () => sideways(-1), ArrowRight: () => sideways(1), ArrowUp: () => vertical(-1), ArrowDown: () => vertical(1), Tab: () => {} }[e.key];
    if (k) { e.preventDefault(); k(); }
  });
  input.addEventListener('blur', () => caret.classList.add('off'));
  input.addEventListener('focus', () => caret.classList.remove('off'));
  // 쪽 위를 누르면 그 자리에 커서 (rhwp hitTest — 쪽 좌표로)
  view.addEventListener('mousedown', (e) => {
    if (!E || e.button) return;
    const el = e.target.closest?.('.hwp-page');
    if (!el || e.target === input) return;
    e.preventDefault();
    const r = el.getBoundingClientRect(), k = r.width / parseFloat(el.style.width);
    let hit = null;
    try { hit = JSON.parse(D().hitTest(+el.dataset.page, (e.clientX - r.left) / k, (e.clientY - r.top) / k)); } catch { /* 글이 없는 자리 */ }
    if (!hit || hit.sectionIndex == null) return;
    wantX = -1;
    place(fromHit(hit), { scroll: false });
    input.focus({ preventScroll: true });
  });

  const showInfo = () => { info.textContent = E?.dirty ? txt('app.hwp.changed') : txt('app.hwp.edit_hint'); saveB.disabled = !E?.dirty; };
  async function startEdit() {
    if (E) return;
    if (!H) { await draw(); await opened(view, () => H); }
    if (!H) return toast(txt('app.hwp.open_first'), 3000);
    let doc;
    try { doc = new H.lib.HwpDocument(H.bytes); } catch (e) { return toast(txt('app.hwp.edit_failed', { v1: e?.message || e }), 4000); } // 고치는 사본 (취소하면 버려요)
    let fmt = 'hwp';
    try { fmt = String(doc.getSourceFormat()).toLowerCase(); } catch { /* 이름으로 */ }
    if (fmt !== 'hwp' && fmt !== 'hwpx') fmt = /\.hwpx$/i.test(f.url) ? 'hwpx' : 'hwp';
    E = { doc, fmt, dirty: false, at: null };
    card.classList.add('editing'); bar.hidden = false; editB.setAttribute('aria-pressed', 'true');
    showInfo();
    refresh();
    // 첫 문단 맨 앞에 커서
    place({ sec: 0, para: 0, off: 0 }, { scroll: false });
    input.focus({ preventScroll: true });
  }
  function stopEdit() {
    const was = E;
    E = null; card.classList.remove('editing'); bar.hidden = true; editB.setAttribute('aria-pressed', 'false');
    caret.remove(); input.remove(); input.value = '';
    if (was) { try { was.doc.free(); } catch { /* 이미 놓았어요 */ } }
    if (H) { layouts.clear(); buildPages(); finder.refresh(); }
  }
  editB.onclick = () => (E ? cancelB.onclick() : startEdit());
  cancelB.onclick = async () => {
    if (E?.dirty && !(await askChoice(txt('app.doc.cancel_edit'), txt('app.doc.discard_confirm'), [{ label: txt('app.doc.keep_editing'), value: false }, { label: txt('app.doc.discard'), value: true, primary: true, danger: true }]))) return;
    stopEdit();
  };
  saveB.onclick = () => {
    if (!E?.dirty) return;
    const n = nodeOfCard(card);
    if (!n) return toast(txt('app.hwp.no_item'), 4000);
    return saving(async () => {
      const bytes = E.fmt === 'hwpx' ? E.doc.exportHwpx() : E.doc.exportHwp();
      const r = await uploadFile(new Blob([bytes], { type: 'application/octet-stream' }), withExt(f.name, E.fmt, /\.hwpx?$/i));
      await flushAll();
      frame.set('inline'); // 이 카드는 고친 파일의 새 카드로 바뀌어요 — 화면 가득 · 팝업 · 분할에 남지 않게
      stopEdit();
      await swapFile(n, f.url, r.url);
      toast(txt('app.hwp.saved'));
    }, { busy: txt('app.doc.saving'), failed: (e) => toast(txt('app.doc.save_failed', { message: e.message }), 4000), done: showInfo });
  };
  card._startEdit = async () => { card.scrollIntoView({ block: 'nearest' }); await startEdit(); };

  // ---- 찾기 ----
  function paintHits(hits, at) {
    for (const el of pageEls) el.querySelector('.hwp-hits').replaceChildren();
    hits.forEach((h, k) => {
      for (const [x, y, w, hh] of h.boxes) {
        const b = mk('div', k === at ? 'hwp-hit cur' : 'hwp-hit');
        Object.assign(b.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${hh}px` });
        pageEls[h.page].querySelector('.hwp-hits').append(b);
      }
    });
  }
  /** 쪽마다 찾기 → [{ page, boxes: [[x, y, w, h] …] }] */
  function searchPages(re) {
    if (!H) return null;
    const hits = [];
    for (let i = 0; i < pageEls.length; i++) {
      if (!layouts.has(i)) layouts.set(i, pageLayout(cur(), i));
      const { text, at } = layouts.get(i);
      const chars = [...text], idx = []; // 글자 차례 ↔ 글(UTF-16) 자리
      let u = 0;
      for (const ch of chars) { idx.push(u); u += ch.length; }
      const toChar = (pos) => { let lo = 0, hi = idx.length; while (lo < hi) { const mid = (lo + hi) >> 1; if (idx[mid] < pos) lo = mid + 1; else hi = mid; } return lo; };
      for (const m of text.matchAll(re)) {
        if (!m[0].length) continue;
        const a = toChar(m.index), b = toChar(m.index + m[0].length);
        const boxes = [];
        for (let k = a; k < b; k++) { // 한 줄의 글자들은 한 칸으로 이어요
          const r = at[k];
          if (!r) continue;
          const last = boxes.at(-1);
          if (last && Math.abs(last[1] - r[1]) < 1 && Math.abs(last[0] + last[2] - r[0]) < 2) last[2] = r[0] + r[2] - last[0];
          else boxes.push([...r]);
        }
        if (boxes.length) hits.push({ page: i, boxes });
      }
    }
    return hits;
  }
  function showHit(h) {
    paint(h.page);
    const b = pageEls[h.page].querySelector('.hwp-hit.cur');
    if (b) revealRect(view, b.getBoundingClientRect());
  }
  /** 찾기 칸에 글자를 넣고 nth번째 결과로 (jump의 '파일 내용'에서 고를 때) — page쪽부터 */
  card._goFind = async (q, regex = false, nth = 0, page = 1) => {
    finder.fill(q, regex);
    await finder.set(true);
    await opened(view, () => H); // 아직 여는 중이면 기다려요
    card.scrollIntoView({ block: 'nearest' });
    if (!H) return;
    finder.run();
    const first = finder.hits().findIndex((h) => h.page >= page - 1);
    if (first >= 0) finder.go(first + nth);
  };
  return card;
}

export { hwpCard, hwpText };
