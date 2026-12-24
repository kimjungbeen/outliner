// Word 문서(.docx) 보기 · 편집 — 첨부 카드: 이름 · 편집 · 내려받기 · 화면 가득 · 접기, 아래에 쪽 모양 그대로 (docx-preview가 HTML로 그려요)
// 그리는 도구(vendor/docx — jszip · docx-preview)는 처음 문서 카드가 화면에 보일 때 한 번 불러요. 카드도 보일 때 그려요 (문서가 많아도 가볍게)
// 쪽 너비는 칸 너비에 맞춰 줄여요(더 키우지는 않아요). 접은 상태는 PDF 카드와 같이 기억해요. 예전 .doc(바이너리)은 열 수 없어요 — .docx로 저장해서 넣어 주세요
//
// 편집: 보이는 문서 위에서 글자를 바로 고쳐요 (문단 · 표 칸). 저장하면 원래 파일(word/document.xml)의 서식은 그대로 두고 바뀐 글자만 바꿔 넣어요
//   - 화면의 문단(p)과 파일의 문단(w:p)을 표시로 짝지어요: 그리기 전에 파일 문단마다 보이지 않는 책갈피(w:bookmarkStart olp-번호)를 넣어 그리면
//     docx-preview가 <span id=olp-번호>로 그려요 → 그 span이 든 p가 그 문단 (저장은 표시를 넣지 않은 원래 파일로). 짝이 없는 문단은 고치지 않아요
//   - 화면 글자와 파일 글자(w:t)가 똑같은 문단만 고칠 수 있어요 (탭 · 필드가 섞인 문단은 잠가요)
//   - 고친 곳: 앞뒤로 같은 글자를 빼고 바뀐 부분만 — 그 자리 글자 조각(w:r)의 서식을 이어 써요
//   - Enter = 문단 나누기(뒤 글은 새 문단으로, 같은 문단 모양) · 새로 만든 빈 문단은 맨 앞 Backspace로 지워요 · 원래 문단끼리 합치기는 안 돼요
//   - 서식 바꾸기 · 표 · 그림 넣기는 Word에서. 저장하면 고친 파일을 새 첨부로 올리고 항목의 링크를 바꿔요 (원래 파일은 첨부 관리에서 지울 수 있어요)
//
// 마크업(펜 · 형광펜 · 지우개): 쪽 위에 그어요. 그은 것은 파일이 아니라 앱(DB plugin_data 'core' doc_ink: 파일 주소 → [{ id, page, pts, color, alpha, width }])에 바로바로 남아요
//   좌표는 그 쪽의 너비를 1로 (x · y 모두 너비로 나눠요) — 칸 너비 · 화면 가득으로 크기가 바뀌어도 그 자리. 글자를 고쳐 줄이 밀리면 자국은 그대로 있어요
// 북마크: 쪽 위에 영역을 끌어 그려요 → 링크 (…/?doc=파일&p=쪽&r=영역&n=항목) — PDF 북마크와 같은 목록 · 찾기(bookmarks)
// 글자를 고쳐 저장하면 북마크 · 마크업도 고친 파일로 옮겨요
// 찾기: PDF 찾기와 같은 칸(정규식 · n / 전체 · 이전 · 다음, 화면 가득일 때 ⌘F) — 문단마다 글을 이어 찾고(글자 조각이 나뉘어도), 화면은 건드리지 않고 CSS Highlight로 칠해요
//   (칠하는 이름이 하나라 한 번에 한 문서만 — 다른 문서에서 찾으면 앞 문서의 칠은 지워져요)

import { cardOnScreen, fitWidth, opened, saveButtons, viewCard } from './viewcard.js';
import { fetchFile, nodeOfCard, swapFile, uploadFile, withExt } from './attachfile.js';
import { mk, state, toast } from './base.js';
import { coreMap } from './coremap.js';
import { askChoice } from './dialog.js';
import { flushAll } from './data.js';
import { fileText } from './filetext.js';
import { findHits } from './findbar.js';
import { jszip } from './jszip.js';
import { lazy } from './kit/async.js';
import { loadScript, revealRect, whenNear } from './kit/dom.js';
import { dragBox, dragPointer } from './kit/drag.js';
import { nearPolyline, simplifyPts, svgPathD } from './kit/geom.js';
import { markHref, markList, newMark } from './marks.js';
import { zoomView, MARKS, copyMarks, editableMark, markSide, penOptions, placePct, updateMark, penStyle, rgbCss } from './markup.js';
import { txt } from './text.js';
import { ICONS, iconBtn, setIcon } from './icons.js';

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const DOCX_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

/** docx-preview (전역 docx) — jszip(전역 JSZip)을 먼저 */
const docxLib = lazy(async () => {
  try { await jszip(); await loadScript('/vendor/docx/docx-preview.min.js'); } catch (e) { throw new Error(txt('app.doc.load_failed', { src: e.message })); }
  return window.docx;
});

const fit = (view) => { if (view.querySelector('.docx-wrapper section')) fitWidth(view, view.querySelector('.docx-wrapper')); };

// ---- 파일 쪽: word/document.xml의 본문 문단 ----
const norm = (s) => s.replace(/ /g, ' ');
/** 본문 문단들 (글상자 안 문단은 화면에 따로 그려지지 않아서 빼요) */
const xmlParas = (xml) => [...xml.getElementsByTagNameNS(W, 'body')[0].getElementsByTagNameNS(W, 'p')].filter((p) => !hasAncestor(p, 'txbxContent'));
function hasAncestor(el, local) { for (let e = el.parentNode; e; e = e.parentNode) if (e.localName === local && e.namespaceURI === W) return true; return false; }
/** 그 문단의 글자 조각들 (w:t — 지운 글(w:del)은 빼요) */
const segsOf = (p) => [...p.getElementsByTagNameNS(W, 't')].filter((t) => !hasAncestor(t, 'del') && nearestPara(t) === p);
function nearestPara(el) { for (let e = el.parentNode; e; e = e.parentNode) if (e.localName === 'p' && e.namespaceURI === W) return e; return null; }
const textOf = (segs) => segs.map((t) => t.textContent).join('');

/** 문단의 글을 old → now로: 앞뒤 같은 글자는 그대로, 바뀐 부분만 그 자리 조각에 (그 조각의 서식으로) */
function applyText(xml, p, now) {
  const segs = segsOf(p), old = textOf(segs);
  if (old === now) return;
  if (!segs.length) { // 빈 문단에 글을 넣어요 — 문단 모양의 글자 서식(pPr/rPr)을 따라요
    const r = xml.createElementNS(W, 'w:r'), t = xml.createElementNS(W, 'w:t');
    const prr = [...p.childNodes].find((x) => x.localName === 'pPr')?.getElementsByTagNameNS(W, 'rPr')[0];
    if (prr) r.append(prr.cloneNode(true));
    t.setAttribute('xml:space', 'preserve'); t.textContent = now; r.append(t); p.append(r);
    return;
  }
  let a = 0;
  while (a < old.length && a < now.length && old[a] === now[a]) a++;
  let b = 0;
  while (b < old.length - a && b < now.length - a && old[old.length - 1 - b] === now[now.length - 1 - b]) b++;
  const delStart = a, delEnd = old.length - b, ins = now.slice(a, now.length - b);
  let pos = 0, target = null;
  for (const t of segs) { const en = pos + t.textContent.length; if (target === null && delStart <= en) target = t; t._st = pos; pos = en; }
  target ??= segs[segs.length - 1];
  for (const t of segs) {
    const s = t.textContent, st = t._st, len = s.length;
    const cutA = Math.max(0, Math.min(len, delStart - st)), cutB = Math.max(0, Math.min(len, delEnd - st));
    const next = t === target ? s.slice(0, cutA) + ins + s.slice(cutB) : s.slice(0, cutA) + s.slice(cutB);
    if (next !== s) { t.textContent = next; t.setAttribute('xml:space', 'preserve'); }
    delete t._st;
  }
}
/** 나눈 문단: 원래 문단 모양 그대로, 글은 첫 글자 조각의 서식으로 */
function newParaAfter(xml, after, origin, text) {
  const p = origin.cloneNode(true);
  for (const c of [...p.childNodes]) if (c.localName !== 'pPr') c.remove();
  const r = xml.createElementNS(W, 'w:r');
  const rpr = origin.getElementsByTagNameNS(W, 'r')[0]?.getElementsByTagNameNS(W, 'rPr')[0];
  if (rpr) r.append(rpr.cloneNode(true));
  const t = xml.createElementNS(W, 'w:t'); t.setAttribute('xml:space', 'preserve'); t.textContent = text;
  r.append(t); p.append(r);
  after.after(p);
  return p;
}

// ---- 마크업 저장소: 파일 주소 → 그은 것들 ----
const SVG = 'http://www.w3.org/2000/svg';
const { map: docInk, save: saveInk, ready: inkReady } = coreMap('doc_ink', { event: 'docink', delay: 400, failed: (message) => txt('app.doc.markup_save_failed', { message }) }); // 그을 때마다 — 잠깐 모아서 한 번에
const PAGE_PT = 595; // 펜 굵기(pt)를 쪽 너비 비율로: A4 너비 ≈ 595pt
const pages = (view) => [...view.querySelectorAll('section.docx')];
/** 쪽 위의 점 → [x, y] (쪽 너비를 1로) */
const pagePt = (sec, e) => { const r = sec.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.width]; };

// ---- 화면 쪽: docx-preview가 그린 본문 문단 ----
/** Word 문서의 문단마다 글 → ['문단', …] (빈 문단은 빼요). 화면에 그리지 않고 파일에서 바로 */
const docText = fileText(async (url) => {
  const Z = await jszip(), zip = await Z.loadAsync(await (await fetchFile(url)).blob(), { createFolders: false }), part = zip.file('word/document.xml');
  const xml = part && new DOMParser().parseFromString(await part.async('string'), 'application/xml');
  return xml ? xmlParas(xml).map((p) => [...p.getElementsByTagNameNS(W, 't')].map((t) => t.textContent).join('')).filter(Boolean) : [];
});
const shownParas = (view) => [...view.querySelectorAll('section.docx > article p')];

/** 그릴 사본: 파일 문단마다 보이지 않는 책갈피 표시 (화면 문단 ↔ 파일 문단 짝짓기용 — 원래 파일은 그대로) */
async function tagged(data) {
  try {
    const zip = await window.JSZip.loadAsync(data, { createFolders: false }), part = zip.file('word/document.xml');
    if (!part) return data;
    const xml = new DOMParser().parseFromString(await part.async('string'), 'application/xml');
    xmlParas(xml).forEach((p, i) => {
      const b = xml.createElementNS(W, 'w:bookmarkStart');
      b.setAttributeNS(W, 'w:id', String(900000000 + i)); b.setAttributeNS(W, 'w:name', `olp-${i}`);
      const pPr = [...p.childNodes].find((c) => c.localName === 'pPr');
      if (pPr) pPr.after(b); else p.prepend(b);
    });
    zip.file('word/document.xml', new XMLSerializer().serializeToString(xml), { createFolders: false });
    return await zip.generateAsync({ type: 'blob' });
  } catch { return data; } // 표시를 못 넣으면 그대로 그려요 (편집만 못 해요)
}

async function render(view, f, blob) {
  view.textContent = txt('app.doc.loading'); view.classList.remove('err');
  try {
    const [docx, data] = await Promise.all([docxLib(), blob || fetchFile(f.url).then((r) => r.blob())]);
    const body = mk('div', 'att-docbody'), style = mk('div');
    await docx.renderAsync(await tagged(data), body, style, { className: 'docx', inWrapper: true, breakPages: true, ignoreLastRenderedPageBreak: false, useBase64URL: true, renderComments: false });
    view.replaceChildren(style, body);
    fit(view);
    return data;
  } catch (e) {
    view.textContent = txt('app.doc.open_failed', { v1: e.message || e });
    view.classList.add('err');
    return null;
  }
}

function docCard(f) {
  // Esc는 편집 중이 아닐 때만 화면 가득에서 돌아와요
  const { card, head, name, frame, fill } = viewCard(f, { cls: 'att-doc', title: txt('app.doc.title', { name: f.name }), download: txt('app.doc.download'), kind: 'doc', viewOf: () => view, refit: () => fit(view), escOk: () => !edit });
  const editB = iconBtn('text', txt('app.doc.edit_text'));
  const findB = iconBtn('find', txt('app.doc.find_title'));
  const penB = iconBtn('edit', txt('app.doc.markup'));
  const markB = iconBtn('mark', txt('app.doc.bookmark'));
  penB.setAttribute('aria-pressed', 'false'); markB.setAttribute('aria-pressed', 'false');
  fill(findB, markB, penB, editB);
  // 편집 막대: 안내 · 취소 · 저장
  const bar = mk('div', 'att-docbar'); bar.hidden = true;
  const { info, cancelB, saveB, saving } = saveButtons();
  bar.append(info, cancelB, saveB);
  const view = mk('div', 'att-docview');
  const zoomUi = zoomView(view, {
    get: () => +view.dataset.zoom || 1,
    set: (z) => { view.dataset.zoom = z; fit(view); zoomUi.show(z); },
    skip: () => !!view.dataset.tool || view.classList.contains('marking'), // 펜 · 영역 지정 중에는 손가락이 긋는 데 쓰여요 (단추는 돼요)
  });
  name.after(zoomUi.out, zoomUi.txt, zoomUi.inn);
  const finder = findHits(card, { button: findB, label: txt('app.doc.find'), ready: () => draw(), search: (re) => searchDoc(re), paint: (hits, at) => paintHits(hits, at), show: (r) => revealRect(view, r.getBoundingClientRect()) });
  // 마크업 막대: 도구 · 색 · 굵기 · 되돌리기 · 끝내기 (그은 것은 바로 저장돼요)
  const inkBar = mk('div', 'att-pdfbar'); inkBar.hidden = true;
  const tools = [['pen', txt('app.doc.pen')], ['hl', txt('app.doc.marker')], ['erase', txt('app.doc.eraser')]]
    .map(([v, label]) => { const b = iconBtn(v, label); b.dataset.tool = v; return b; });
  const penOpts = mk('span', 'att-pdfopts');
  const bUndo = iconBtn('undo', txt('app.doc.undo'));
  const inkInfo = mk('span', 'att-pdfinfo');
  const bDone = mk('button', 'att-btn primary'); bDone.type = 'button'; setIcon(bDone, 'check', txt('app.doc.finish'));
  const acts = mk('span', 'att-pdfacts'); acts.append(bUndo, inkInfo, bDone);
  inkBar.append(...tools, penOpts, acts);
  // 북마크 칸: '영역 지정' + 목록
  const markPanel = mk('div', 'att-pdfmarks'); markPanel.hidden = true;
  const markAddB = mk('button', 'att-btn att-markadd'); markAddB.type = 'button';
  card.append(head, finder.bar, bar, inkBar, markSide(markPanel, view));

  let blob = null, drawn = false, edit = null; // edit: { xml(문서 XML), map: [{ el(화면 문단), x(파일 문단) }], added: [{ el, origin }], dirty }
  const draw = async () => { if (drawn || view.hidden) return; drawn = true; blob = await render(view, f); await inkReady(); decorate(); finder.refresh(); };
  whenNear(card, draw);
  new ResizeObserver(() => fit(view)).observe(view);



  // ---- 편집 ----
  const showInfo = () => {
    const locked = edit?.locked ?? 0;
    info.textContent = edit?.dirty ? txt('app.doc.changed') : txt('app.doc.edit_hint', { v1: locked ? txt('app.doc.locked_note', { locked }) : '' });
    saveB.disabled = !edit?.dirty;
  };
  const stopEdit = () => {
    edit = null; card.classList.remove('editing'); bar.hidden = true; editB.setAttribute('aria-pressed', 'false');
    for (const p of view.querySelectorAll('[contenteditable]')) p.removeAttribute('contenteditable');
    for (const p of view.querySelectorAll('.doc-locked')) p.classList.remove('doc-locked');
  };
  const startEdit = async () => {
    setInk(false); setMarking(false);
    if (!blob) { await draw(); await opened(view, () => blob); }
    if (!blob) return toast(txt('app.doc.open_first'), 3000);
    const zip = await window.JSZip.loadAsync(blob, { createFolders: false }); // 원래 파일에 없던 폴더 항목을 만들지 않게
    const xml = new DOMParser().parseFromString(await zip.file('word/document.xml').async('string'), 'application/xml');
    const xs = xmlParas(xml), mine = new Set(shownParas(view));
    const map = xs.map((x, i) => ({ el: view.querySelector(`[id="olp-${i}"]`)?.closest('p'), x })).filter((m) => m.el && mine.has(m.el));
    if (!map.length) return toast(txt('app.doc.cannot_pair'), 6000);
    for (const m of map) m.ok = norm(m.el.textContent) === norm(textOf(segsOf(m.x)));
    for (const el of mine) if (!map.some((m) => m.el === el)) el.classList.add('doc-locked'); // 짝이 없는 화면 문단 (그리기가 덧붙인 것 등)
    edit = { zip, xml, map, added: [], dirty: false };
    for (const m of map) { if (m.ok) m.el.contentEditable = 'true'; else m.el.classList.add('doc-locked'); m.el._doc = m; }
    edit.locked = view.querySelectorAll('.doc-locked').length;
    card.classList.add('editing'); bar.hidden = false; editB.setAttribute('aria-pressed', 'true');
    showInfo();
    map.find((m) => m.ok)?.el.focus();
  };
  card._startEdit = async () => { card.scrollIntoView({ block: 'nearest' }); if (!edit) await startEdit(); }; // 새로 만든 문서: 바로 글 고치기
  editB.setAttribute('aria-pressed', 'false');
  editB.onclick = () => (edit ? cancelB.onclick() : startEdit()); // 켜져 있을 때 누르면 그만두기 (고친 게 있으면 물어봐요)
  cancelB.onclick = async () => {
    if (edit?.dirty && !(await askChoice(txt('app.doc.cancel_edit'), txt('app.doc.discard_confirm'), [{ label: txt('app.doc.keep_editing'), value: false }, { label: txt('app.doc.discard'), value: true, primary: true, danger: true }]))) return;
    stopEdit(); drawn = false; blob = await render(view, f, blob); drawn = true; decorate(); finder.refresh();
  };

  const caretIn = (p) => { const s = getSelection(); return s.rangeCount && p.contains(s.anchorNode) ? s.getRangeAt(0) : null; };
  const atStart = (p, r) => { const pre = document.createRange(); pre.selectNodeContents(p); pre.setEnd(r.startContainer, r.startOffset); return pre.toString().length === 0 && r.collapsed; };
  view.addEventListener('input', () => { if (edit && !edit.dirty) { edit.dirty = true; showInfo(); } });
  view.addEventListener('keydown', (e) => {
    if (!edit || e.isComposing) return;
    const p = e.target.closest?.('[contenteditable="true"]');
    if (!p) return;
    if (e.key === 'Enter') { // 문단 나누기: 커서 뒤 글은 새 문단으로 (같은 모양)
      e.preventDefault();
      const r = caretIn(p); if (!r) return;
      r.deleteContents();
      const tail = document.createRange(); tail.setStart(r.startContainer, r.startOffset); tail.setEnd(p, p.childNodes.length);
      const np = p.cloneNode(false); np.append(tail.extractContents()); np.contentEditable = 'true'; np.classList.remove('doc-locked');
      if (!np.textContent) np.append(document.createElement('br'));
      p.after(np);
      const origin = p._doc?.origin ?? p._doc;
      np._doc = { origin, added: true };
      edit.added.push({ el: np, origin });
      const c = document.createRange(); c.setStart(np, 0); c.collapse(true); getSelection().removeAllRanges(); getSelection().addRange(c);
      edit.dirty = true; showInfo();
    } else if (e.key === 'Backspace') { // 맨 앞에서: 새로 만든 문단이면 앞 문단에 붙이고, 원래 문단이면 그대로 (합치기는 Word에서)
      const r = caretIn(p); if (!r || !atStart(p, r)) return;
      e.preventDefault();
      if (!p._doc?.added) return toast(txt('app.doc.merge_in_word'), 2500);
      const prev = p.previousElementSibling;
      const keep = prev?.isContentEditable ? prev : null;
      const at = keep ? keep.textContent.length : 0;
      if (keep) for (const n of [...p.childNodes]) if (n.nodeName !== 'BR') keep.append(n);
      edit.added = edit.added.filter((x) => x.el !== p); p.remove();
      if (keep) { const c = document.createRange(); let left = at, node = null; const w = document.createTreeWalker(keep, NodeFilter.SHOW_TEXT);
        while ((node = w.nextNode())) { if (left <= node.length) { c.setStart(node, left); break; } left -= node.length; }
        if (!node) c.selectNodeContents(keep), c.collapse(false); else c.collapse(true);
        getSelection().removeAllRanges(); getSelection().addRange(c); }
      edit.dirty = true; showInfo();
    }
  });
  view.addEventListener('paste', (e) => { // 글자만 (줄바꿈은 띄어쓰기로 — 문단은 Enter로)
    if (!edit || !e.target.closest?.('[contenteditable="true"]')) return;
    e.preventDefault();
    document.execCommand('insertText', false, (e.clipboardData?.getData('text/plain') || '').replace(/\r?\n+/g, ' '));
  });
  view.addEventListener('drop', (e) => { if (edit) e.preventDefault(); }); // 끌어 놓기로 다른 것이 들어오지 않게

  saveB.onclick = () => {
    if (!edit?.dirty) return;
    const n = nodeOfCard(card);
    if (!n) return toast(txt('app.doc.no_item'), 4000);
    return saving(async () => {
      const { xml, zip, map } = edit;
      for (const m of map) if (m.ok) applyText(xml, m.x, norm(m.el.textContent));
      // 새 문단: 화면 차례대로 그 원래 문단 뒤에 (같은 원래 문단에서 나온 것끼리는 차례 그대로)
      const lastOf = new Map();
      for (const el of shownParas(view)) {
        const d = el._doc;
        if (!d?.added) continue;
        const origin = d.origin;
        const after = lastOf.get(origin) || origin.x;
        lastOf.set(origin, newParaAfter(xml, after, origin.x, norm(el.textContent)));
      }
      let out = new XMLSerializer().serializeToString(xml);
      if (!out.startsWith('<?xml')) out = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n${out}`;
      zip.file('word/document.xml', out, { createFolders: false });
      const file = await zip.generateAsync({ type: 'blob', mimeType: DOCX_TYPE, compression: 'DEFLATE' });
      const r = await uploadFile(file, withExt(f.name, 'docx'));
      await flushAll();
      frame.set('inline'); // 이 카드는 고친 파일의 새 카드로 바뀌어요 — 화면 가득 · 팝업 · 분할에 남지 않게
      stopEdit();
      copyMarks('doc', f.url, r.url); // 북마크 · 마크업도 고친 파일로 (글 줄이 밀리면 자리가 조금 어긋날 수 있어요)
      if (docInk.get(f.url)?.length && !docInk.has(r.url)) { docInk.set(r.url, docInk.get(f.url).map((x) => ({ ...x }))); saveInk(); }
      await swapFile(n, f.url, r.url);
      toast(txt('app.doc.saved'));
    }, { busy: txt('app.doc.saving'), failed: (e) => toast(txt('app.doc.save_failed', { message: e.message }), 4000), done: showInfo });
  };

  // ---- 쪽마다 덧그림 칸: 마크업(svg) · 북마크 영역 상자 ----
  const layerOf = (sec) => sec.querySelector(':scope > .doc-layer') || (() => {
    const l = mk('div', 'doc-layer');
    const svg = document.createElementNS(SVG, 'svg'); svg.classList.add('doc-ink'); svg.setAttribute('preserveAspectRatio', 'none');
    l.append(svg); sec.append(l); return l;
  })();
  const inkPath = (m) => {
    const p = document.createElementNS(SVG, 'path');
    p.setAttribute('d', svgPathD(m.pts, 5)); p.setAttribute('stroke', rgbCss(m.color)); p.setAttribute('stroke-opacity', m.alpha); p.setAttribute('stroke-width', m.width);
    if (m.alpha < 1) p.classList.add('hl');
    return p;
  };
  function paintInk() {
    const list = docInk.get(f.url) || [];
    pages(view).forEach((sec, i) => {
      const svg = layerOf(sec).querySelector('svg'), r = sec.getBoundingClientRect();
      svg.setAttribute('viewBox', `0 0 1 ${(r.height / (r.width || 1)).toFixed(5)}`);
      svg.replaceChildren(...list.filter((m) => m.page === i + 1).map(inkPath));
    });
    inkInfo.textContent = list.length ? txt('app.doc.strokes', { n: list.length }) : '';
  }
  function paintMarks() {
    const list = MARKS.doc.map.get(f.url) || [];
    pages(view).forEach((sec, i) => {
      const l = layerOf(sec);
      for (const b of l.querySelectorAll('.att-pdfmark:not(.drawing)')) b.remove();
      for (const m of list.filter((x) => x.page === i + 1)) {
        const el = mk('div', 'att-pdfmark'); el.dataset.id = m.id; el._r = m.r;
        placePct(el, m.r);
        const tag = mk('span', 'att-pdfmarktag'); tag.textContent = m.name; el.append(tag);
        l.append(editableMark(el, m, { // 북마크 칸을 열면 끌어 옮기기 · 크기 바꾸기
          size: () => { const b = sec.getBoundingClientRect(); return [b.width, b.height]; }, place: (r) => { el._r = r; placePct(el, r); },
          active: () => !marking && !markPanel.hidden && !edit, save: (r) => updateMark('doc', f.url, m.id, { r }),
        }));
      }
    });
    marksUi.paint();
  }
  function decorate() { if (!pages(view).length) return; paintInk(); paintMarks(); }
  document.addEventListener('docink', () => { if (drawn) paintInk(); });
  document.addEventListener('docmarks', () => { if (drawn) paintMarks(); });

  // ---- 마크업 ----
  let tool = null, inkOn = false;
  const undo = [];
  const curInk = () => docInk.get(f.url) || [];
  const setCur = (l) => { if (l.length) docInk.set(f.url, l); else docInk.delete(f.url); saveInk(); };
  const snap = () => { undo.push(JSON.stringify(curInk())); if (undo.length > 200) undo.shift(); };
  const showInk = () => {
    inkBar.hidden = !inkOn; card.classList.toggle('inking', inkOn); penB.setAttribute('aria-pressed', inkOn);
    view.dataset.tool = inkOn && tool ? tool : '';
    for (const b of tools) b.setAttribute('aria-pressed', tool === b.dataset.tool);
    bUndo.disabled = !undo.length;
    penOptions(penOpts, tool === 'hl' || tool === 'pen' ? tool : null, showInk);
  };
  async function setInk(on) {
    if (on && edit) return toast(txt('app.doc.busy_editing'));
    if (on) { setMarking(false); if (!blob) { await draw(); } }
    inkOn = on; if (on && !tool) tool = 'pen';
    showInk();
  }
  penB.onclick = () => setInk(!inkOn);
  for (const b of tools) b.onclick = () => { tool = tool === b.dataset.tool ? null : b.dataset.tool; showInk(); };
  bUndo.onclick = () => { if (!undo.length) return; setCur(JSON.parse(undo.pop())); paintInk(); showInk(); };
  bDone.onclick = () => setInk(false);
  card.addEventListener('keydown', (e) => { if (inkOn && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) { e.preventDefault(); bUndo.onclick(); } });
  const newId = () => `k${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
  function drawDrag(e, sec, page) {
    const st = penStyle(tool), p0 = pagePt(sec, e), pts = [p0];
    const m = { id: newId(), page, pts, color: st.color, alpha: st.alpha, width: st.width / PAGE_PT };
    const svg = layerOf(sec).querySelector('svg'), path = inkPath(m); svg.append(path);
    let straight = e.shiftKey, end = p0;
    const shown = () => (straight ? [pts[0], end] : pts);
    const move = (ev) => {
      for (const ce of ev.getCoalescedEvents?.()?.length ? ev.getCoalescedEvents() : [ev]) { const p = pagePt(sec, ce), q = pts.at(-1); end = p; if (!straight && Math.hypot(p[0] - q[0], p[1] - q[1]) > 0.0015) pts.push(p); }
      if (ev.shiftKey) straight = true;
      path.setAttribute('d', svgPathD(shown(), 5));
    };
    const up = (ev) => {
      if (ev.type === 'pointerup') move(ev);
      const line = shown();
      if (line.length < 2) line.push([line[0][0] + 0.0008, line[0][1]]); // 한 번 콕 = 점
      snap(); setCur([...curInk(), { ...m, pts: simplifyPts(line, 0.0006).map(([x, y]) => [Math.round(x * 1e5) / 1e5, Math.round(y * 1e5) / 1e5]) }]);
      paintInk(); showInk();
    };
    dragPointer({ move, up });
  }
  function eraseDrag(e) {
    let snapped = false;
    const rub = (ev) => {
      const sec = document.elementFromPoint(ev.clientX, ev.clientY)?.closest?.('section.docx');
      if (!sec || !view.contains(sec)) return;
      const page = pages(view).indexOf(sec) + 1, [x, y] = pagePt(sec, ev), d = 8 / sec.getBoundingClientRect().width;
      const keep = curInk().filter((m) => m.page !== page || !nearPolyline(m.pts, x, y, d + m.width / 2));
      if (keep.length === curInk().length) return;
      if (!snapped) { snap(); snapped = true; }
      setCur(keep); paintInk(); showInk();
    };
    rub(e);
    dragPointer({ move: rub });
  }

  // ---- 북마크 ----
  let marking = false;
  const marksUi = markList({
    kind: 'doc', url: () => f.url, tag: (m) => txt('app.doc.page_n', { page: m.page }), sort: (a, b) => a.page - b.page || a.r[1] - b.r[1],
    go: (m) => goMark(m), link: (m) => markHref('doc', f.url, m, { n: nodeIdOf() }),
  });
  markPanel.append(markAddB, marksUi.find, marksUi.list);
  function setMarking(on) {
    marking = on; view.classList.toggle('marking', on);
    markAddB.innerHTML = ICONS.markAdd; markAddB.append(on ? txt('app.doc.area_hint') : txt('app.doc.area_title'));
    markAddB.setAttribute('aria-pressed', on);
  }
  setMarking(false);
  markAddB.onclick = async () => { if (!marking && !blob) { await draw(); } if (!marking) setInk(false); setMarking(!marking); };
  markB.onclick = () => {
    markPanel.hidden = !markPanel.hidden; card.classList.toggle('marks', !markPanel.hidden); markB.setAttribute('aria-pressed', !markPanel.hidden);
    if (markPanel.hidden) setMarking(false); else { draw(); marksUi.paint(); }
  };
  const nodeIdOf = () => { const nid = card.closest('.node')?.dataset.nid; return nid != null ? +nid : state.zoom; };
  function goMark(m) {
    const sec = pages(view)[m.page - 1];
    if (!sec) return toast(txt('app.doc.page_missing', { page: m.page }), 3000);
    let el = [...sec.querySelectorAll('.att-pdfmark')].find((x) => x._r && x._r.every((v, i) => Math.abs(v - m.r[i]) < 0.0002));
    if (!el) { el = mk('div', 'att-pdfmark'); el._r = m.r; Object.assign(el.style, { left: `${m.r[0] * 100}%`, top: `${m.r[1] * 100}%`, width: `${m.r[2] * 100}%`, height: `${m.r[3] * 100}%` }); layerOf(sec).append(el); }
    el.scrollIntoView({ block: 'center', inline: 'nearest' });
    el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash');
    setTimeout(() => el.classList.remove('flash'), 2600);
  }
  /** 링크로: 펼쳐서 그리고 그 쪽 · 영역으로 */
  card._goMark = async (page, r) => {
    await draw();
    await opened(view, () => pages(view).length);
    card.scrollIntoView({ block: 'nearest' });
    goMark({ page, r: r || [0, 0, 1, 0.05] });
  };
  async function drawMark(e, sec, page) {
    e.preventDefault();
    const box = mk('div', 'att-pdfmark drawing'); layerOf(sec).append(box);
    const r = await dragBox(e, { area: () => sec.getBoundingClientRect(), place: (x) => placePct(box, x) });
    box.remove();
    if (!r) return toast(txt('app.markup.area_too_small'));
    const m = await newMark('doc', f.url, { page, r }, txt('app.doc.area_name', { page, v2: (MARKS.doc.map.get(f.url)?.length || 0) + 1 }), { n: nodeIdOf() });
    if (m) setMarking(false);
  }
  view.addEventListener('pointerdown', (e) => {
    if (e.button || edit) return;
    const sec = e.target.closest?.('section.docx');
    if (!sec || !view.contains(sec)) return;
    const page = pages(view).indexOf(sec) + 1;
    if (marking) return drawMark(e, sec, page);
    if (!inkOn || !tool) return;
    e.preventDefault();
    if (tool === 'erase') eraseDrag(e); else drawDrag(e, sec, page);
  });
  card.addEventListener('keydown', (e) => { if (marking && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setMarking(false); } }, true);
  new ResizeObserver(() => { if (drawn) paintInk(); }).observe(view);

  // ---- 찾기 ----
  const HL = globalThis.CSS?.highlights && globalThis.Highlight;
  const paintHits = (hits, at) => {
    if (!HL) return;
    if (!hits.length) { if (CSS.highlights.get('docfind')?._owner === card) { CSS.highlights.delete('docfind'); CSS.highlights.delete('docfind-cur'); } return; }
    const all = new Highlight(...hits); all._owner = card;
    CSS.highlights.set('docfind', all);
    if (hits[at]) CSS.highlights.set('docfind-cur', new Highlight(hits[at])); else CSS.highlights.delete('docfind-cur');
  };
  /** 문단(p)마다 글을 이어서 찾아요 — 찾은 자리 → Range (글자 조각 사이에 걸쳐도) */
  function searchDoc(re) {
    const hits = [];
    for (const p of view.querySelectorAll('section.docx > article p')) {
      const nodes = [], w = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
      let t = '', n;
      while ((n = w.nextNode())) { nodes.push([n, t.length]); t += n.data; }
      if (!t) continue;
      const at = (i) => { let k = nodes.length - 1; while (k > 0 && nodes[k][1] > i) k--; return [nodes[k][0], i - nodes[k][1]]; };
      for (const m of t.matchAll(re)) {
        if (!m[0].length) continue;
        const r = document.createRange(), [a, ao] = at(m.index), [b, bo] = at(m.index + m[0].length - 1);
        r.setStart(a, ao); r.setEnd(b, bo + 1); hits.push(r);
      }
    }
    return hits;
  }
  /** 찾기 칸에 글자를 넣고 nth번째 결과로 (jump의 '파일 내용'에서 고를 때) */
  card._goFind = async (q, regex = false, nth = 0) => {
    finder.fill(q, regex);
    await finder.set(true);
    await opened(view, () => pages(view).length); // 아직 그리는 중이면 기다려요
    card.scrollIntoView({ block: 'nearest' });
    if (!finder.hits().length) finder.run();
    if (nth) finder.go(Math.min(nth, finder.hits().length - 1));
  };
  return card;
}

/** 빈 Word 문서(.docx, A4 · 빈 문단 하나) → Blob — Word · Pages · 구글 문서에서 그대로 열려요 */
async function blankDoc() {
  const zip = new (await jszip())(), o = { createFolders: false }, x = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  zip.file('[Content_Types].xml', `${x}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>`, o);
  zip.file('_rels/.rels', `${x}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`, o);
  zip.file('word/_rels/document.xml.rels', `${x}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`, o);
  zip.file('word/styles.xml', `${x}<w:styles xmlns:w="${W}"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Malgun Gothic" w:cs="Calibri"/><w:sz w:val="22"/><w:szCs w:val="22"/><w:lang w:val="en-US" w:eastAsia="ko-KR"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="160" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style></w:styles>`, o);
  zip.file('word/document.xml', `${x}<w:document xmlns:w="${W}"><w:body><w:p/><w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>`, o);
  return zip.generateAsync({ type: 'blob', mimeType: DOCX_TYPE });
}
/** 화면에 있는 그 문서로 ({ edit: true }면 바로 글 고치기) */
async function openDoc(url, { edit = false } = {}) {
  const card = await cardOnScreen('att-doc', url);
  if (!card) return toast(txt('app.doc.not_on_screen'));
  if (edit) await card._startEdit?.(); else card.scrollIntoView({ block: 'nearest' });
}

export { docCard, docText, blankDoc, openDoc };
