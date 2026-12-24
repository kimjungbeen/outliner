// PDF: PDF.js로 보기 · 화면 가득 · 확대 · 북마크 · 편집(펜 · 형광펜 · 글자 · 메모 · 쪽 정리) · 노트 PDF

import { cardOnScreen, saveButtons, viewCard } from './viewcard.js';
import { fetchFile, nodeOfCard, swapFile, uploadFile, withExt } from './attachfile.js';
import { mk, state, toast } from './base.js';
import { progress } from './progress.js';
import { flushAll } from './data.js';
import { askChoice, askText, confirmDelete } from './dialog.js';
import { findBar } from './findbar.js';
import { sleep, until } from './kit/async.js';
import { whenNear } from './kit/dom.js';
import { dragBox, dragPointer, dragStroke } from './kit/drag.js';
import { clamp, nearPolyline, simplifyPts, svgPathD } from './kit/geom.js';
import { copyMarks, editableMark, markSide, placePct, updateMark, nextZoom, pdfLib, pdfMarks, PEN, penOptions, penPick, penStyle, rgbCss } from './markup.js';
import { mediaPos, mediaPosReady, saveMediaPos } from './media.js';
import { markHref, markList, newMark } from './marks.js';
import { addAnnot, addInk, drawNotePage, findAnnot, joinText, loadPdf, pdfjs, pdfOpts, removeAnnot } from './pdfdoc.js';
import { txt } from './text.js';
import { ICONS, iconBtn } from './icons.js';

function pdfCard(f) {
  // 자리(항목 안 · 팝업 · 분할 · 화면 가득)는 viewframe.js가 맡아요 — 이 보기는 크기가 바뀌면 보던 페이지로 다시 맞추기만
  const { card, head, name, downB, frame, fill } = viewCard(f, { cls: 'att-pdf', title: `PDF · ${f.name}`, download: txt('app.pdf.download'), kind: 'pdf', viewOf: () => view, refit: () => { refit(true); scrollTo(cur); setPage(cur, false); } });
  const pg = mk('span', 'att-pdfpage');
  // 페이지 번호 칸: 숫자를 넣고 Enter → 그 페이지로 (Esc · 밖을 누르면 원래 번호로)
  const num = mk('input', 'att-pdfnum'); num.type = 'text'; num.inputMode = 'numeric'; num.title = txt('app.pdf.page_input_hint'); num.setAttribute('aria-label', txt('app.pdf.page_number'));
  const tot = mk('span', 'att-pdftot');
  const prev = iconBtn('prev', txt('app.pdf.prev_page'));
  const next = iconBtn('next', txt('app.pdf.next_page'));
  // 맞춤: 가로 = 칸 너비에 맞춰요 · 세로 = 한 페이지가 칸 높이에 다 들어오게 (PDF마다 기억해요)
  // 맞춤은 단추 하나로 가로 ↔ 세로를 바꿔요 (아이콘 = 지금 맞춤). 확대(두 손가락 · ⌘/Ctrl+휠)하면 배율 단추가 나와요 — 누르면 맞춤으로
  const fitB = iconBtn('fitW', '');
  const zoomB = mk('button', 'att-btn att-pdfzoom'); zoomB.type = 'button'; zoomB.title = txt('app.pdf.actual_size');
  const zoutB = iconBtn('zout', txt('app.pdf.zoom_out')), zinB = iconBtn('zin', txt('app.pdf.zoom_in'));
  const editB = iconBtn('edit', txt('app.pdf.edit')); editB.classList.add('att-fit');
  const markB = iconBtn('mark', txt('app.pdf.bookmark')); markB.classList.add('att-fit');
  const findB = iconBtn('find', txt('app.pdf.find_title'));
  const sep = mk('span', 'att-sep');
  fill(pg, prev, next, sep, fitB, zoutB, zoomB, zinB, findB, markB, editB);
  for (const b of [name, markB, downB, zoutB, zinB]) b.classList.add('edit-hide'); // 좁은 화면 편집 중에는 숨겨 페이지 칸을 넓게
  // 북마크 칸: '영역 지정' + 목록 (누르면 그 영역으로 · 링크 복사 · 지우기)
  const markPanel = mk('div', 'att-pdfmarks'); markPanel.hidden = true;
  // 편집 막대: 도구(형광펜 · 메모) · 지금 페이지(회전 · 앞으로 · 뒤로 · 삭제) · PDF 합치기 · 되돌리기 · 취소 · 저장
  const bar = mk('div', 'att-pdfbar'); bar.hidden = true;
  // 도구: 펜 · 형광펜(손으로 그어요) · 글자(누른 자리에 글 넣기) · 메모(아이콘 + 내용)
  const TOOLS = [['pen', 'pen', txt('app.pdf.pen')], ['hl', 'hl', txt('app.pdf.marker')], ['erase', 'erase', txt('app.pdf.eraser')], ['text', 'text', txt('app.pdf.text_tool')], ['note', 'note', txt('app.pdf.note_tool')]]
    .map(([v, icon, label]) => { const b = iconBtn(icon, label); b.classList.add('att-fit'); b.dataset.tool = v; return b; });
  const bRot = iconBtn('rotate', txt('app.pdf.rotate'));
  const bUp = iconBtn('up', txt('app.pdf.page_forward'));
  const bDown = iconBtn('down', txt('app.pdf.page_back'));
  const bDel = iconBtn('del', txt('app.pdf.page_delete'));
  const bMerge = iconBtn('merge', txt('app.pdf.append_pdf'));
  const bAddPage = iconBtn('pageAdd', txt('app.pdf.add_blank'));
  const bUndo = iconBtn('undo', txt('app.pdf.undo'));
  const { info: editInfo, cancelB, saveB, saving } = saveButtons();
  const penOpts = mk('span', 'att-pdfopts'); penOpts.hidden = true; // 펜 · 형광펜을 고르면: 색 · 굵기
  const acts = mk('span', 'att-pdfacts'); acts.append(bUndo, editInfo, cancelB, saveB); // 좁은 화면에서는 막대가 옆으로 밀려도 오른쪽에 붙어 있어요
  bar.append(...TOOLS, penOpts, mk('span', 'att-sep'), bRot, bUp, bDown, bDel, bAddPage, bMerge, acts);
  const finder = findBar(card, {
    button: findB, label: txt('app.pdf.find'), run: () => runFind(), step: (d) => goHit(hitAt + d),
    enter: (back) => (hits.length ? goHit(hitAt + (back ? -1 : 1)) : runFind()),
    opened: () => { if (finder.query() && !hits.length) runFind(); },
    closed: () => { findTok++; hits = []; hitAt = -1; findDone = false; repaintHits(); view.focus({ preventScroll: true }); },
  });
  const view = mk('div', 'att-pdfview');
  view.tabIndex = -1;
  card.append(head, finder.bar, bar, markSide(markPanel, view));
  // 다른 창에서 고쳐 화면을 다시 그리면 이 카드가 떼었다 붙여지면서 스크롤이 맨 위(1쪽)로 가요 → 보던 자리로 되돌려요
  let lastTop = 0;
  view.addEventListener('scroll', () => { if (view.isConnected) lastTop = view.scrollTop; }, { passive: true });
  card.onReattach = () => { if (view.isConnected && !view.hidden && Math.abs(view.scrollTop - lastTop) > 1) view.scrollTop = lastTop; };
  let pages = [], cur = 1, started = false, restoring = true;
  const setPage = (k, save = true) => {
    cur = k;
    if (pages.length) {
      if (num.parentNode !== pg) pg.replaceChildren(num, tot);
      if (document.activeElement !== num) num.value = k;
      num.style.width = `${String(pages.length).length + 1.2}ch`;
      tot.textContent = ` / ${pages.length}`;
    } else pg.textContent = '';
    if (save && !restoring && !edit) saveMediaPos(f.url, { page: k });
  };
  // 옮긴 쪽 (쪽 번호 · 찾기 · 북마크): 끝쪽이라 그 쪽이 맨 위까지 못 올라와도 그 번호를 지켜요 — 스크롤이 그대로인 동안만
  let pinned = null;
  const pinPage = (k) => { pinned = { k, top: view.scrollTop }; };
  const scrollTo = (k) => { const el = pages[k - 1]; if (el) { view.scrollTop = el.offsetTop; setPage(k); pinPage(k); } };
  const jump = () => {
    const k = parseInt(num.value.replace(/[^\d]/g, ''), 10);
    if (Number.isFinite(k) && pages.length) { const t = clamp(k, 1, pages.length); scrollTo(t); setPage(t); }
    num.value = cur; num.blur();
  };
  num.addEventListener('keydown', (e) => {
    e.stopPropagation(); // 앱 단축키로 새지 않게
    if (e.isComposing) return;
    if (e.key === 'Enter') { e.preventDefault(); jump(); }
    else if (e.key === 'Escape') { e.preventDefault(); num.value = cur; num.blur(); }
  });
  num.addEventListener('focus', () => num.select());
  num.addEventListener('blur', () => { num.value = cur; });
  // ‹ ›: 한 줄(두 쪽 보기면 두 쪽)씩
  prev.onclick = () => { const top = pages[cur - 1]?.offsetTop ?? 0, row = pages.filter((b) => b.offsetTop < top - 1).at(-1); if (row) scrollTo(rowStart(row)); };
  next.onclick = () => { const top = pages[cur - 1]?.offsetTop ?? 0, b = pages.find((x) => x.offsetTop > top + 1); if (b) scrollTo(+b.dataset.page); };
  const rowStart = (b) => +pages.find((x) => Math.abs(x.offsetTop - b.offsetTop) < 2).dataset.page; // 그 줄의 첫 쪽

  const setFull = (on) => (on ? frame.set('full') : frame.exitFull()); // 화면 가득 (편집 · 링크로 열기) — Esc · 단추로 그 전 자리로

  // ---- 보기: model(보이는 페이지 목록)을 페이지 상자들로 그려요 ----
  // 편집은 PDF를 바로 고치지 않고 '고친 것 목록(ops)'에 쌓아 화면에만 반영해요 → 빨라요. 저장할 때 한 번에 pdf-lib으로 PDF에 써요.
  // model 한 칸: { d: PDF.js 문서, i: 그 문서의 페이지 번호(0부터), merged: 합친 파일의 페이지인지, rot: 더 돌린 각도, add: 새 형광펜 · 메모, del: 지울 기존 주석 id, notes: 고친 기존 메모 글 }
  let doc = null, model = [], base = null, avail = { w: 0, h: 0 }, gen = 0, io = null, fit = 'width', zoom = 1;
  const drawn = new Set();
  const baseModel = (d) => Array.from({ length: d.numPages }, (_, i) => ({ d, i, merged: false, rot: 0, add: [], del: new Set(), notes: new Map(), moves: new Map() }));
  const showFit = () => {
    fitB.innerHTML = ICONS[fit === 'page' ? 'fitH' : 'fitW'];
    fitB.title = fit === 'page' ? txt('app.pdf.fit_height') : txt('app.pdf.fit_width');
    fitB.setAttribute('aria-label', fitB.title);
    zoomB.hidden = view.hidden; zoomB.textContent = `${Math.round(zoom * 100)}%`;
  };
  const measure = () => ({ w: Math.max(200, view.clientWidth - 16), h: Math.max(120, view.clientHeight - 16) }); // 칸 안쪽 여백(8px씩)을 뺀 크기
  let twoUp = false; // 세로 맞춤인데 너비가 두 쪽을 담을 만큼 넉넉하면 두 쪽씩 나란히
  const layout = () => {
    twoUp = fit === 'page' && zoom === 1 && !!base && avail.w >= 2 * base.width * (avail.h / base.height) + 8;
    view.classList.toggle('two', twoUp);
  };
  const scaleFor = (vp1) => zoom * (fit === 'page' ? Math.min((twoUp ? (avail.w - 8) / 2 : avail.w) / vp1.width, avail.h / vp1.height) : avail.w / vp1.width);
  const setFit = (m) => { if (m === fit && zoom === 1) return; fit = m; zoom = 1; showFit(); saveMediaPos(f.url, { fit: m }, true); refit(true); };
  fitB.onclick = () => setFit(fit === 'page' ? 'width' : 'page');
  zoomB.onclick = () => setFit(fit);
  showFit();
  const placeholder = (box) => { // 그리기 전 자리: 첫 페이지 비율로
    const s = scaleFor(base);
    box.style.width = `${Math.round(base.width * s)}px`; box.style.height = `${Math.round(base.height * s)}px`;
  };
  const draw = async (box, again = false) => {
    const k = +box.dataset.page;
    if (drawn.has(k) && !again) return;
    drawn.add(k);
    const g = gen, en = model[k - 1];
    if (!en) return;
    const page = await en.d.getPage(en.i + 1);
    if (g !== gen) return;
    const rotation = (page.rotate + en.rot) % 360;
    const vp = page.getViewport({ scale: scaleFor(page.getViewport({ scale: 1, rotation })), rotation });
    const annots = await page.getAnnotations({ intent: 'display' }).catch(() => []);
    for (const an of annots) { // 지울 기존 주석은 그리지 않아요 (PDF.js 주석 저장소의 noView)
      const hide = en.del.has(an.id) || an.subtype === 'FreeText'; // 글자 주석은 겹으로 그려요 (한글도 그대로 · 고치기 쉽게)
      if (hide || en.d.annotationStorage.has(an.id)) en.d.annotationStorage.setValue(an.id, { noView: hide });
    }
    const dpr = Math.min(2, devicePixelRatio || 1, Math.sqrt(16e6 / (vp.width * vp.height))); // 크게 확대해도 캔버스가 브라우저 한도(약 1600만 화소)를 넘지 않게
    const c = mk('canvas'); c.width = Math.floor(vp.width * dpr); c.height = Math.floor(vp.height * dpr);
    c.style.width = `${Math.floor(vp.width)}px`; c.style.height = `${Math.floor(vp.height)}px`;
    const { AnnotationMode } = await pdfjs();
    await page.render({ canvasContext: c.getContext('2d'), viewport: vp, annotationMode: AnnotationMode.ENABLE_STORAGE, transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : null }).promise;
    if (g !== gen) return;
    box.style.width = `${Math.floor(vp.width)}px`; box.style.height = `${Math.floor(vp.height)}px`;
    box.replaceChildren(c);
    box._vp = vp; box._annots = annots;
    addOverlays(box);
  };
  // PDF 안의 링크: 웹 주소는 새 탭으로, 문서 안 링크(목차 · 각주 등)는 그 페이지로 이동
  const pageOfDest = async (dest) => {
    const d = typeof dest === 'string' ? await doc.getDestination(dest) : dest;
    if (!Array.isArray(d) || !d.length) return null;
    return typeof d[0] === 'number' ? d[0] + 1 : (await doc.getPageIndex(d[0])) + 1;
  };
  const placeAt = (el, vp, rect) => {
    const [x1, y1, x2, y2] = vp.convertToViewportRectangle(rect);
    Object.assign(el.style, { left: `${Math.min(x1, x2)}px`, top: `${Math.min(y1, y2)}px`, width: `${Math.abs(x2 - x1)}px`, height: `${Math.abs(y2 - y1)}px` });
  };
  // 편집 중 끌어서 옮기기 (도구가 없거나 글자 · 메모 도구일 때): 다 끌면 onMove(PDF 좌표로 움직인 만큼). 살짝 흔들린 건 클릭
  const draggable = (el, vp, onMove) => {
    const st = { moved: false };
    el.addEventListener('pointerdown', (e) => {
      if (!edit || !onMove || e.button !== 0 || (tool && tool !== 'text' && tool !== 'note')) return;
      e.preventDefault(); e.stopPropagation();
      const sx = e.clientX, sy = e.clientY;
      st.moved = false;
      try { el.setPointerCapture(e.pointerId); } catch { /* 이미 끝난 터치 */ }
      const mv = (ev) => {
        const dx = ev.clientX - sx, dy = ev.clientY - sy;
        if (!st.moved && Math.hypot(dx, dy) < 3) return;
        st.moved = true; el.classList.add('dragging');
        el.style.translate = `${dx}px ${dy}px`;
      };
      const up = (ev) => {
        el.classList.remove('dragging');
        if (!st.moved) return;
        const [ax, ay] = vp.convertToPdfPoint(0, 0), [bx, by] = vp.convertToPdfPoint(ev.clientX - sx, ev.clientY - sy);
        onMove(bx - ax, by - ay);
      };
      dragPointer({ move: mv, up, on: el });
    });
    return st;
  };
  const memoEl = (vp, rect, text, onEdit, color = null, onMove = null) => {
    const m = mk('button', 'att-pdfmemo'); m.type = 'button'; m.innerHTML = ICONS.note; m.title = text || txt('app.pdf.empty_note');
    const [x, y] = vp.convertToViewportPoint(rect[0], rect[3]);
    Object.assign(m.style, { left: `${x}px`, top: `${y}px` });
    if (color) { // 아이콘 색 (밝기에 따라 글씨는 진하게 · 밝게)
      m.style.background = rgbCss(color);
      m.style.color = 0.299 * color[0] + 0.587 * color[1] + 0.114 * color[2] > 0.6 ? 'rgba(0,0,0,.65)' : '#fff';
    }
    const drag = draggable(m, vp, onMove);
    m.onclick = async (e) => {
      e.stopPropagation();
      if (drag.moved) return;
      if (!edit) { toast(text || txt('app.pdf.empty_note'), Math.min(12000, 2500 + text.length * 80)); return; }
      const r = await askText(txt('app.pdf.note'), text, [{ label: txt('app.pdf.delete'), value: 'del', danger: true }, { label: txt('common.cancel'), value: null }, { label: txt('app.pdf.edit_label'), value: 'save', primary: true }]);
      if (r) onEdit(r);
    };
    return m;
  };
  /** 펜 자국(PDF 좌표의 점들) → 화면의 SVG 선 */
  const inkPath = (vp, pts, st) => {
    const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    p.setAttribute('d', svgPathD(pts.map(([x, y]) => vp.convertToViewportPoint(x, y))));
    p.setAttribute('stroke', `rgb(${st.color.map((c) => Math.round(c * 255)).join(',')})`);
    p.setAttribute('stroke-opacity', st.alpha); p.setAttribute('stroke-width', st.width * vp.scale);
    if (st.alpha < 1) p.setAttribute('class', 'hl');
    return p;
  };
  /** 글자 주석 → 겹 (글자 크기는 PDF 12pt를 화면 배율대로) */
  // 편집 중: 끌면 옮기고(onMove: PDF 좌표로 얼마나 움직였는지), 그냥 누르면 고치기 · 지우기
  const textEl = (vp, rect, text, onEdit, readOnly = false, onMove = null) => {
    const el = mk('div', 'att-pdftext'); el.textContent = text;
    const [x, y] = vp.convertToViewportPoint(rect[0], rect[3]);
    Object.assign(el.style, { left: `${x}px`, top: `${y}px`, fontSize: `${TEXT_PT * vp.scale}px` });
    const drag = draggable(el, vp, readOnly ? null : onMove);
    el.onclick = async (e) => {
      if (!edit || readOnly || drag.moved || (tool && tool !== 'text' && tool !== 'note')) return;
      e.stopPropagation();
      const r = await askText(txt('app.pdf.text'), text, [{ label: txt('app.pdf.delete'), value: 'del', danger: true }, { label: txt('common.cancel'), value: null }, { label: txt('app.pdf.edit_label'), value: 'save', primary: true }]);
      if (r && (r.action === 'del' || r.text)) onEdit(r);
    };
    return el;
  };
  const shift = (rect, d) => (d ? [rect[0] + d[0], rect[1] + d[1], rect[2] + d[0], rect[3] + d[1]] : rect);
  const askDelHl = async () => !tool && (await confirmDelete(txt('app.pdf.stroke'), txt('app.pdf.undo_hint')));
  /** 페이지 위의 겹: 링크 · 메모 · (편집 중) 형광펜 지우기 · 새로 칠한 형광펜 · 새 메모 */
  function addOverlays(box) {
    for (const el of [...box.children]) if (el.tagName !== 'CANVAS') el.remove();
    const k = +box.dataset.page, en = model[k - 1], vp = box._vp;
    for (const an of box._annots || []) {
      if (!an.rect || en.del.has(an.id)) continue;
      if (an.subtype === 'Link') {
        if (edit || en.merged || model !== viewModel) continue; // 편집 중에는 링크 대신 칠하고 메모해요
        const url = an.url || an.unsafeUrl;
        if (!url && an.dest == null) continue;
        const l = mk('a', 'att-pdflink'); placeAt(l, vp, an.rect);
        if (url) { l.href = url; l.target = '_blank'; l.rel = 'noopener noreferrer'; l.title = url; }
        else {
          l.href = '#'; l.title = txt('app.pdf.inner_link');
          l.onclick = async (e) => {
            e.preventDefault();
            const t = await pageOfDest(an.dest).catch(() => null);
            if (t) { await draw(pages[t - 1]); scrollTo(t); setPage(t); }
          };
        }
        box.append(l);
      } else if (an.subtype === 'Text') { // 메모: 누르면 내용 (편집 중에는 고치기 · 지우기)
        const text = en.notes.get(an.id) ?? an.contentsObj?.str ?? an.contents ?? '';
        const color = an.color?.length === 3 ? Array.from(an.color, (v) => v / 255) : null;
        box.append(memoEl(vp, shift(an.rect, en.moves.get(an.id)), text, (r) => record(r.action === 'del' ? { t: 'rm', k, id: an.id } : { t: 'txt', k, id: an.id, text: r.text }), color, en.merged ? null : (dx, dy) => record({ t: 'mv', k, id: an.id, dx, dy })));
      } else if (an.subtype === 'FreeText') { // 글자: 겹으로 (편집 중에는 눌러서 고치기 · 지우기)
        const text = en.notes.get(an.id) ?? an.contentsObj?.str ?? an.contents ?? '';
        box.append(textEl(vp, shift(an.rect, en.moves.get(an.id)), text, (r) => record(r.action === 'del' ? { t: 'rm', k, id: an.id } : { t: 'txt', k, id: an.id, text: r.text }), en.merged, (dx, dy) => record({ t: 'mv', k, id: an.id, dx, dy })));
      } else if (edit && !en.merged && (an.subtype === 'Highlight' || an.subtype === 'Ink')) { // 편집 중: 기존 형광펜 · 펜 자국을 누르면 지우기
        const h = mk('button', 'att-pdfhl'); h.type = 'button'; h.title = txt('app.pdf.clear_marker'); placeAt(h, vp, an.rect);
        h.onclick = async (e) => { e.stopPropagation(); if (await askDelHl()) record({ t: 'rm', k, id: an.id }); };
        box.append(h);
      }
    }
    let svg = null;
    for (const a of en.add) { // 아직 저장 안 한 펜 · 형광펜 · 글자 · 메모
      const onEdit = (r) => record(r.action === 'del' ? { t: 'rm', k, id: a.uid } : { t: 'txt', k, id: a.uid, text: r.text });
      if (a.type === 'ink') {
        if (!svg) { svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('class', 'att-pdfink'); svg.setAttribute('width', vp.width); svg.setAttribute('height', vp.height); box.append(svg); }
        const p = inkPath(vp, a.pts, a.st ?? INK[a.kind]);
        p.onclick = async (e) => { e.stopPropagation(); if (await askDelHl()) record({ t: 'rm', k, id: a.uid }); };
        svg.append(p);
      } else if (a.type === 'text') box.append(textEl(vp, a.rect, a.text, onEdit, false, (dx, dy) => record({ t: 'mv', k, id: a.uid, dx, dy })));
      else box.append(memoEl(vp, a.rect, a.text, onEdit, a.color, (dx, dy) => record({ t: 'mv', k, id: a.uid, dx, dy })));
    }
    paintMarkBoxes(box);
    paintHits(box);
  }
  // 북마크 영역 (북마크 칸을 열었을 때 · 링크로 왔을 때 잠깐 보여요)
  function paintMarkBoxes(box) {
    for (const el of box.querySelectorAll(':scope > .att-pdfmark')) el.remove();
    if (edit || model !== viewModel) return; // 편집 중에는 쪽이 바뀔 수 있어서 안 보여요
    const k = +box.dataset.page;
    for (const m of pdfMarks.get(f.url) || []) {
      if (m.page !== k) continue;
      const el = mk('div', 'att-pdfmark'); el.dataset.id = m.id;
      placePct(el, m.r);
      const tag = mk('span', 'att-pdfmarktag'); tag.textContent = m.name; el.append(tag);
      box.append(editableMark(el, m, { // 북마크 칸을 열면 끌어 옮기기 · 크기 바꾸기
        size: () => { const b = box.getBoundingClientRect(); return [b.width, b.height]; }, place: (r) => placePct(el, r),
        active: () => !marking && !markPanel.hidden && !edit, save: (r) => updateMark('pdf', f.url, m.id, { r }),
      }));
    }
  }
  // 창 · 칸 크기가 바뀌면 그 크기에 맞춰 다시 그려요 (보던 페이지의 보던 위치는 그대로)
  function refit(force = false) {
    if (!doc || view.hidden || !view.isConnected) return;
    const a = measure();
    if (!force && Math.abs(a.w - avail.w) < 4 && (fit !== 'page' || Math.abs(a.h - avail.h) < 4)) return;
    const at = pages[cur - 1], frac = at ? (view.scrollTop - at.offsetTop) / Math.max(1, at.offsetHeight) : 0;
    avail = a; layout(); gen++;
    drawn.clear();
    for (const b of pages) { b.replaceChildren(); placeholder(b); }
    if (at) { view.scrollTop = force || twoUp ? at.offsetTop : at.offsetTop + frac * at.offsetHeight; lastTop = view.scrollTop; } // 맞춤을 바꾸면 보던 페이지의 맨 위로
    for (const b of pages) { io.unobserve(b); io.observe(b); } // 지금 보이는 페이지부터 다시 그려요
  }
  // ---- 찾기: 쪽마다 PDF.js 글자(getTextContent)를 한 줄로 이어 찾고, 찾은 자리를 쪽 위에 칠해요 ----
  const texts = new WeakMap(); // model 한 칸 → { s: 소문자로 이은 글, parts: [{ a, b, it }] } (같은 쪽은 한 번만 읽어요)
  let hits = [], hitAt = -1, findTok = 0, findDone = false;
  async function pageText(en) {
    if (!texts.has(en)) texts.set(en, en.d.getPage(en.i + 1).then((p) => p.getTextContent()).then((tc) => {
      const { s, parts } = joinText(tc);
      return { s: s.toLowerCase(), parts };
    }).catch(() => ({ s: '', parts: [] })));
    return texts.get(en);
  }
  /** 찾은 것 하나 → 그 쪽 화면 좌표의 사각형들 (글자 조각마다 · 가로 글 기준. 조각 안의 위치는 글자 너비를 재서 나눠요 — 띄어쓰기는 좁으니까) */
  function hitRects(h, vp) {
    const out = [];
    for (const { a, b, it, font } of h.parts) {
      const s = Math.max(h.a, a) - a, e = Math.min(h.b, b) - a, t = it.transform;
      const hgt = it.height || Math.hypot(t[2], t[3]) || 10, x = t[4] + it.width * textFrac(it.str, s, font), x2 = t[4] + it.width * textFrac(it.str, e, font);
      const [x1, y1, x3, y3] = vp.convertToViewportRectangle([x, t[5] - hgt * 0.22, x2, t[5] + hgt * 0.92]);
      out.push([Math.min(x1, x3), Math.min(y1, y3), Math.abs(x3 - x1), Math.abs(y3 - y1)]);
    }
    return out;
  }
  let measureCtx = null;
  const textFrac = (str, i, font) => { // str 앞 i글자가 전체 너비에서 차지하는 비율
    if (i <= 0) return 0;
    if (i >= str.length) return 1;
    measureCtx ??= document.createElement('canvas').getContext('2d');
    measureCtx.font = `100px ${font}`;
    const all = measureCtx.measureText(str).width;
    return all > 0 ? measureCtx.measureText(str.slice(0, i)).width / all : i / str.length;
  };
  function paintHits(box) {
    for (const el of box.querySelectorAll(':scope > .att-pdffound')) el.remove();
    if (!finder.isOpen() || !box._vp) return;
    const k = +box.dataset.page;
    hits.forEach((h, i) => {
      if (h.k !== k) return;
      for (const [x, y, w, hh] of hitRects(h, box._vp)) {
        const el = mk('div', i === hitAt ? 'att-pdffound cur' : 'att-pdffound');
        Object.assign(el.style, { left: `${x - 1}px`, top: `${y}px`, width: `${w + 2}px`, height: `${hh}px` });
        box.append(el);
      }
    });
  }
  const repaintHits = () => { for (const b of pages) if (b._vp) paintHits(b); };
  const showCount = () => finder.say(!finder.query() ? '' : hits.length ? `${hitAt + 1} / ${hits.length}${findDone ? '' : '…'}` : findDone ? txt('common.none') : txt('app.pdf.searching'));
  async function runFind() {
    const q = finder.query().toLowerCase().replace(/\s+/g, ' '), tok = ++findTok, m = model;
    hits = []; hitAt = -1; findDone = false; repaintHits(); showCount();
    if (!q || !m.length) return;
    let re = null;
    if (finder.regex()) try { re = new RegExp(finder.query(), 'gi'); } catch { finder.say(txt('app.findbar.regex_error')); return; }
    let first = true;
    for (let k = 1; k <= m.length; k++) {
      const { s, parts } = await pageText(m[k - 1]);
      if (tok !== findTok || m !== model) return;
      const add = (i, e) => hits.push({ k, a: i, b: e, parts: parts.filter((x) => x.b > i && x.a < e) });
      if (re) { for (const x of s.matchAll(re)) if (x[0]) add(x.index, x.index + x[0].length); } // 빈 일치(^ · a* …)는 건너뛰어요
      else for (let i = s.indexOf(q); i >= 0; i = s.indexOf(q, i + q.length)) add(i, i + q.length);
      if (first && hits.length && hits.at(-1).k >= cur) { first = false; goHit(hits.findIndex((h) => h.k >= cur)); } // 보던 쪽부터 — 다 찾기 전에 먼저 보여줘요
      if (k % 20 === 0) { showCount(); await sleep(); } // 쪽이 많아도 화면이 멈추지 않게
    }
    findDone = true;
    if (first && hits.length) goHit(0); // 보던 쪽 뒤에 없으면 처음부터
    showCount(); repaintHits();
  }
  async function goHit(i) {
    if (!hits.length) return;
    hitAt = (i + hits.length) % hits.length;
    const h = hits[hitAt], box = pages[h.k - 1];
    showCount();
    if (!box) return;
    await draw(box);
    repaintHits();
    const r = box._vp ? hitRects(h, box._vp)[0] : null;
    const y = box.offsetTop + (r ? r[1] : 0), x = box.offsetLeft + (r ? r[0] : 0);
    if (!r || y < view.scrollTop + 8 || y + r[3] > view.scrollTop + view.clientHeight - 8) view.scrollTop = Math.max(0, y - view.clientHeight / 3);
    if (r && (x < view.scrollLeft || x + r[2] > view.scrollLeft + view.clientWidth)) view.scrollLeft = Math.max(0, x - view.clientWidth / 3); // 확대해서 옆으로 넘친 쪽
    setPage(h.k); pinPage(h.k);
  }

  let viewModel = null;
  /** model을 그려요 (want 페이지부터) */
  async function show(m, want) {
    model = m; gen++; drawn.clear();
    io?.disconnect();
    base = (await m[0].d.getPage(m[0].i + 1)).getViewport({ scale: 1 });
    avail = measure(); layout();
    pages = m.map((_, k) => { const box = mk('div', 'att-pdfpg'); box.dataset.page = k + 1; placeholder(box); return box; });
    view.replaceChildren(...pages);
    io = new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting) draw(e.target); }, { root: view, rootMargin: '600px 0px' });
    for (const b of pages) io.observe(b);
    want = clamp(want, 1, m.length);
    setPage(want, false);
    await draw(pages[want - 1]); scrollTo(want);
    if (finder.isOpen() && finder.query()) runFind(); // 쪽이 바뀌었으면(편집 · 저장) 다시 찾아요
  }
  let rsz = 0;
  new ResizeObserver(() => { clearTimeout(rsz); rsz = setTimeout(refit, 150); }).observe(view);
  // ---- 확대: 두 손가락 벌리기(터치) · ⌘/Ctrl+휠(트랙패드 오므리기). 하는 동안은 페이지를 CSS로 늘려 보여주고, 손을 떼면 그 배율로 다시 그려요 ----
  const ZMIN = 0.5, ZMAX = 6;
  let live = null; // { r: 지금까지 늘린 비율, ax, ay: 시작할 때 손가락 가운데의 내용 좌표 }
  const beginZoom = (cx, cy) => { live = { r: 1, ax: view.scrollLeft + cx, ay: view.scrollTop + cy }; };
  const liveZoom = (r, cx, cy) => {
    r = clamp(r, ZMIN / zoom, ZMAX / zoom);
    live.r = r;
    for (const b of pages) b.style.zoom = r;
    view.scrollLeft = live.ax * r - cx; view.scrollTop = live.ay * r - cy;
  };
  const endZoom = () => {
    if (!live) return;
    const r = live.r; live = null;
    if (Math.abs(r - 1) < 0.01) { for (const b of pages) b.style.zoom = ''; return; }
    const sl = view.scrollLeft, st = view.scrollTop;
    zoom = clamp(zoom * r, ZMIN, ZMAX);
    if (Math.abs(zoom - 1) < 0.04) zoom = 1;
    layout(); gen++; drawn.clear();
    for (const b of pages) {
      b.style.zoom = '';
      for (const el of [...b.children]) if (el.tagName !== 'CANVAS') el.remove(); // 겹(링크 · 메모 …)은 다시 그릴 때 새로
      const c = b.querySelector('canvas'); if (c) { c.style.width = '100%'; c.style.height = '100%'; } // 다시 그릴 때까지 옛 그림을 늘려 보여줘요
      placeholder(b);
    }
    view.scrollLeft = sl; view.scrollTop = st; lastTop = st;
    for (const b of pages) { io.unobserve(b); io.observe(b); }
    showFit();
  };
  const stepZoom = (dir) => {
    if (!pages.length) return;
    const cx = view.clientWidth / 2, cy = view.clientHeight / 2;
    beginZoom(cx, cy); liveZoom(nextZoom(zoom, dir) / zoom, cx, cy); endZoom();
  };
  zoutB.onclick = () => stepZoom(-1); zinB.onclick = () => stepZoom(1);
  let pinch = null;
  const tdist = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  const tmid = (t) => { const r = view.getBoundingClientRect(); return [(t[0].clientX + t[1].clientX) / 2 - r.left, (t[0].clientY + t[1].clientY) / 2 - r.top]; };
  view.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 2 || !pages.length) return;
    abortStroke?.(); // 긋던 선은 버려요
    const [cx, cy] = tmid(e.touches);
    pinch = { d: tdist(e.touches) || 1 }; beginZoom(cx, cy);
  }, { passive: true });
  view.addEventListener('touchmove', (e) => {
    if (!pinch || e.touches.length < 2) return;
    e.preventDefault();
    const [cx, cy] = tmid(e.touches);
    liveZoom(tdist(e.touches) / pinch.d, cx, cy);
  }, { passive: false });
  const tend = (e) => { if (pinch && e.touches.length < 2) { pinch = null; endZoom(); } };
  view.addEventListener('touchend', tend); view.addEventListener('touchcancel', tend);
  let wheelT = 0;
  view.addEventListener('wheel', (e) => {
    if (!(e.ctrlKey || e.metaKey) || !pages.length) return;
    e.preventDefault();
    const r = view.getBoundingClientRect(), cx = e.clientX - r.left, cy = e.clientY - r.top;
    if (!live) beginZoom(cx, cy);
    liveZoom(live.r * Math.exp(-e.deltaY * 0.01), cx, cy);
    clearTimeout(wheelT); wheelT = setTimeout(endZoom, 250);
  }, { passive: false });
  let tick = 0;
  view.addEventListener('scroll', () => {
    cancelAnimationFrame(tick);
    tick = requestAnimationFrame(() => { // 창 가운데 위쪽에 걸친 페이지 = 지금 페이지
      if (pinned && Math.abs(view.scrollTop - pinned.top) < 2) return; // 방금 옮긴 쪽 그대로
      pinned = null;
      const mid = view.scrollTop + view.clientHeight * 0.35;
      let k = 1;
      for (const b of pages) { if (b.offsetTop > mid) break; if (b.offsetTop > (pages[k - 1]?.offsetTop ?? -1) + 1) k = +b.dataset.page; } // 두 쪽 보기면 그 줄의 왼쪽 쪽
      if (pages.length && view.scrollTop > 0 && view.scrollTop + view.clientHeight >= view.scrollHeight - 2) k = rowStart(pages.at(-1)); // 끝까지 내리면 마지막 쪽 (짧아서 맨 위까지 못 올라와도)
      if (k !== cur) setPage(k);
    });
  }, { passive: true });
  let startP = null;
  /** 불러오기 — 이미 불러오는 중이면 그 끝을 기다려요 (불러오는 동안 북마크 · 찾기 결과로 와도 그 쪽으로 가게) */
  function start() {
    if (started) return startP ?? Promise.resolve();
    if (view.hidden || !card.isConnected) return Promise.resolve();
    return (startP = load());
  }
  async function load() {
    started = true;
    pg.textContent = txt('app.pdf.loading');
    const job = progress(); // 받는 동안 맨 위 막대 · 쪽 번호 자리에 몇 %
    try { doc = await loadPdf(f.url, (got, all) => { if (all > 0) { job.set(got / all); pg.textContent = txt('app.pdf.loading_pct', { min: Math.min(99, Math.round((got / all) * 100)) }); } }); } catch { job.done(); pg.textContent = txt('app.pdf.open_failed'); view.hidden = true; prev.hidden = next.hidden = sep.hidden = fitB.hidden = editB.hidden = true; return; } // 손상됐거나 PDF가 아닌 파일
    job.done();
    await mediaPosReady;
    if (mediaPos.get(f.url)?.fit === 'page') { fit = 'page'; showFit(); }
    viewModel = baseModel(doc);
    await show(viewModel, mediaPos.get(f.url)?.page || 1);
    requestAnimationFrame(() => { restoring = false; });
  }

  // ---- 편집: 고친 것을 ops에 쌓고 화면만 바꿔요 (되돌리기 = 마지막 것 빼고 다시 계산). 저장할 때 원본에 차례로 적용해 새 파일로 올려요 ----
  let edit = false, ops = [], tool = null, busy = false, uid = 0, editFull = false, abortStroke = null;
  const ADD_OPS = new Set(['ink', 'text', 'note']); // 페이지에 더하는 것 (그 페이지만 다시 그려요)
  const INK = { pen: { color: [0.86, 0.15, 0.15], width: 1.6, alpha: 1 }, hl: { color: [1, 0.85, 0.1], width: 12, alpha: 0.4 } }; // 펜 = 빨강 · 형광펜 = 노랑 (굵기는 PDF 단위 pt)
  const TEXT_PT = 12;
  const showEdit = () => {
    editB.setAttribute('aria-pressed', edit); bar.hidden = !edit || view.hidden; card.classList.toggle('editing', edit);
    for (const b of TOOLS) b.setAttribute('aria-pressed', tool === b.dataset.tool);
    view.dataset.tool = tool || '';
    penOptions(penOpts, tool === 'pen' || tool === 'hl' || tool === 'note' ? tool : null, showEdit); // 펜 · 형광펜 · 메모의 색 · 굵기
    bUndo.disabled = !ops.length; saveB.disabled = !ops.length;
    editInfo.textContent = ops.length ? txt('app.pdf.changed', { n: ops.length }) : '';
  };
  /** ops를 차례로 적용한 페이지 목록 (PDF는 건드리지 않아요) */
  function replay() {
    const m = baseModel(doc);
    for (const op of ops) {
      if (op.t === 'rot') m[op.k - 1].rot = (m[op.k - 1].rot + 90) % 360;
      else if (op.t === 'move') { const [p] = m.splice(op.k - 1, 1); m.splice(op.to - 1, 0, p); }
      else if (op.t === 'del') m.splice(op.k - 1, 1);
      else if (op.t === 'merge') for (const x of op.files) for (let i = 0; i < x.d.numPages; i++) m.push({ d: x.d, i, merged: true, rot: 0, add: [], del: new Set(), notes: new Map(), moves: new Map() });
      else if (ADD_OPS.has(op.t)) m[op.k - 1].add.push({ ...op, type: op.t, text: op.text ?? '' });
      else if (op.t === 'rm' || op.t === 'txt') {
        const en = m[op.k - 1], a = en.add.find((x) => x.uid === op.id);
        if (op.t === 'rm') { if (a) en.add.splice(en.add.indexOf(a), 1); else en.del.add(op.id); }
        else if (a) a.text = op.text; else en.notes.set(op.id, op.text);
      } else if (op.t === 'mv') { // 글자 옮기기: 새 글자는 자리를, 기존 글자는 움직인 만큼을 기억해요
        const en = m[op.k - 1], a = en.add.find((x) => x.uid === op.id);
        if (a) a.rect = shift(a.rect, [op.dx, op.dy]);
        else { const d = en.moves.get(op.id) ?? [0, 0]; en.moves.set(op.id, [d[0] + op.dx, d[1] + op.dy]); }
      }
    }
    return m;
  }
  /** 고친 것 하나를 쌓고 화면에 반영: 주석은 그 페이지만, 페이지 정리는 목록 전체를 다시 (보이는 페이지만 그려요) */
  async function record(op, want) {
    if (ADD_OPS.has(op.t)) op.uid = `n${++uid}`;
    ops.push(op);
    await refresh(op, want);
  }
  async function refresh(op, want = cur) {
    const m = replay();
    showEdit();
    if (op && (ADD_OPS.has(op.t) || op.t === 'rm' || op.t === 'txt' || op.t === 'mv') && m.length === model.length) { // 주석만 바뀌었으면 그 페이지만
      model = m;
      const box = pages[op.k - 1];
      if (op.t === 'rm' && !String(op.id).startsWith('n')) await draw(box, true); else if (box?._vp) addOverlays(box);
      return;
    }
    await show(m, want);
  }
  async function build() {
    const L = await pdfLib();
    const pd = await L.PDFDocument.load(new Uint8Array(await (await fetchFile(f.url)).arrayBuffer()), { updateMetadata: false });
    const gone = new Set(ops.filter((o) => o.t === 'rm').map((o) => o.id)); // 새로 칠했다가 지운 것은 처음부터 안 넣어요
    const text = new Map(ops.filter((o) => o.t === 'txt').map((o) => [o.id, o.text]));
    const moveOf = new Map(); // 새 글자를 옮긴 만큼 (처음부터 그 자리에 넣어요)
    for (const o of ops) if (o.t === 'mv' && String(o.id).startsWith('n')) { const d = moveOf.get(o.id) ?? [0, 0]; moveOf.set(o.id, [d[0] + o.dx, d[1] + o.dy]); }
    for (const op of ops) {
      if (op.t === 'rot') { const p = pd.getPage(op.k - 1); p.setRotation(L.degrees((p.getRotation().angle + 90) % 360)); }
      else if (op.t === 'move') { const p = pd.getPage(op.k - 1); pd.removePage(op.k - 1); pd.insertPage(op.to - 1, p); }
      else if (op.t === 'del') pd.removePage(op.k - 1);
      else if (op.t === 'merge') for (const x of op.files) { const other = await L.PDFDocument.load(x.bytes); for (const p of await pd.copyPages(other, other.getPageIndices())) pd.addPage(p); }
      else if (op.t === 'ink' && !gone.has(op.uid)) addInk(pd, L, op.k - 1, op.pts, op.st ?? INK[op.kind]);
      else if (op.t === 'text' && !gone.has(op.uid)) addAnnot(pd, L, op.k - 1, { Subtype: 'FreeText', Rect: shift(op.rect, moveOf.get(op.uid)), Contents: L.PDFHexString.fromText(text.get(op.uid) ?? op.text), DA: L.PDFString.of(`/Helv ${TEXT_PT} Tf 0 0 0 rg`), Q: 0, BS: { W: 0 } });
      else if (op.t === 'note' && !gone.has(op.uid)) addAnnot(pd, L, op.k - 1, { Subtype: 'Text', Name: 'Comment', Rect: shift(op.rect, moveOf.get(op.uid)), C: op.color ?? [1, 0.8, 0.1], Contents: L.PDFHexString.fromText(text.get(op.uid) ?? op.text) });
      else if (op.t === 'rm' && !String(op.id).startsWith('n')) removeAnnot(pd, op.k - 1, op.id);
      else if (op.t === 'mv' && !String(op.id).startsWith('n')) { // 기존 글자 옮기기: 자리(Rect)를 움직여요 (모양(AP)도 Rect를 따라가요)
        const o = findAnnot(pd, op.k - 1, op.id), r = o?.lookup(L.PDFName.of('Rect'));
        if (r) o.set(L.PDFName.of('Rect'), pd.context.obj(shift(r.asArray().map((x) => x.asNumber()), [op.dx, op.dy])));
      } else if (op.t === 'txt' && !String(op.id).startsWith('n')) findAnnot(pd, op.k - 1, op.id)?.set(L.PDFName.of('Contents'), L.PDFHexString.fromText(op.text));
    }
    return pd.save();
  }
  editB.onclick = async () => {
    if (!doc || busy) return;
    if (edit) return leaveEdit();
    busy = true;
    try {
      const L = await pdfLib();
      await L.PDFDocument.load(new Uint8Array(await (await fetchFile(f.url)).arrayBuffer()), { updateMetadata: false }); // 암호가 걸린 PDF면 여기서 걸러요
      ops = []; edit = true; tool = null;
      editFull = !card.classList.contains('full'); if (editFull) setFull(true); // 편집은 화면 가득으로 (끝나면 원래대로)
      markPanel.hidden = true; card.classList.remove('marks'); setMarking(false); markB.setAttribute('aria-pressed', false);
      await show(replay(), cur); // 편집용 겹(형광펜 · 메모)을 다시 그려요
    } catch (e) {
      toast(/encrypt/i.test(e.message) ? txt('app.pdf.encrypted') : txt('app.pdf.not_editable', { message: e.message }), 4000);
    } finally { busy = false; showEdit(); }
  };
  async function leaveEdit(force = false) {
    if (!force && ops.length && !(await askChoice(txt('app.pdf.stop_editing'), txt('app.pdf.discard_confirm'), [{ label: txt('app.pdf.keep_editing'), value: null }, { label: txt('app.pdf.discard'), value: true, primary: true }]))) return;
    edit = false; tool = null; ops = [];
    if (editFull && card.classList.contains('full')) setFull(false);
    editFull = false;
    showEdit();
    viewModel = baseModel(doc);
    await show(viewModel, Math.min(cur, viewModel.length));
  }
  cancelB.onclick = () => leaveEdit();
  for (const b of TOOLS) b.onclick = () => { tool = tool === b.dataset.tool ? null : b.dataset.tool; showEdit(); };
  bUndo.onclick = () => { const op = ops.pop(); if (!op) return; const k = cur; refresh(ADD_OPS.has(op.t) || op.t === 'txt' || op.t === 'mv' || (op.t === 'rm' && String(op.id).startsWith('n')) ? op : null, Math.min(k, replay().length)); };
  bRot.onclick = () => record({ t: 'rot', k: cur }, cur);
  const movePage = (dir) => { const to = cur + dir; if (to >= 1 && to <= model.length) record({ t: 'move', k: cur, to }, to); };
  bUp.onclick = () => movePage(-1);
  bDown.onclick = () => movePage(1);
  bDel.onclick = async () => {
    if (model.length <= 1) return toast(txt('app.pdf.last_page'));
    const k = cur;
    if (await confirmDelete(txt('app.pdf.page_k', { k }), txt('app.pdf.undo_hint'))) record({ t: 'del', k }, Math.min(k, model.length - 1));
  };
  const mergeInput = mk('input'); mergeInput.type = 'file'; mergeInput.accept = 'application/pdf,.pdf'; mergeInput.multiple = true; mergeInput.hidden = true;
  card.append(mergeInput);
  bMerge.onclick = () => mergeInput.click();
  // 빈 쪽 추가: 지금 쪽과 같은 크기 · 노트 PDF면 같은 종이(줄 · 모눈 · 점)로 — 한 쪽짜리 PDF를 합치는 것과 같아요
  bAddPage.onclick = async () => {
    try {
      const L = await pdfLib();
      const src = await L.PDFDocument.load(new Uint8Array(await (await fetchFile(f.url)).arrayBuffer()), { updateMetadata: false });
      const paper = /outliner-note:(\w+)/.exec(src.getKeywords() || '')?.[1] || 'blank';
      const m = model[cur - 1], pv = (await m.d.getPage(m.i + 1)).getViewport({ scale: 1, rotation: 0 });
      const pd = await L.PDFDocument.create();
      drawNotePage(L, pd, paper, pv.width, pv.height);
      const bytes = await pd.save();
      const d = await (await pdfjs()).getDocument({ data: bytes.slice(), ...pdfOpts }).promise;
      record({ t: 'merge', files: [{ bytes, d }] }, model.length + 1);
    } catch (e) { toast(txt('app.pdf.add_page_failed', { message: e.message }), 4000); }
  };
  mergeInput.onchange = async () => {
    const list = [...mergeInput.files]; mergeInput.value = '';
    if (!list.length) return;
    try {
      const m = await pdfjs(), files = [];
      for (const file of list) { const bytes = new Uint8Array(await file.arrayBuffer()); files.push({ bytes, d: await m.getDocument({ data: bytes.slice(), ...pdfOpts }).promise }); }
      record({ t: 'merge', files }, model.length + 1); // 합친 첫 페이지로
    } catch (e) { toast(txt('app.pdf.merge_failed', { message: e.message }), 4000); }
  };
  // 펜 · 형광펜: 끌어서 그려요 · 글자 · 메모: 누른 자리에
  view.addEventListener('pointerdown', (e) => {
    const box = e.target.closest?.('.att-pdfpg');
    if (marking && box?._vp && e.button === 0) return drawMark(e, box);
    if (e.pointerType === 'touch' && abortStroke) { abortStroke(); return; } // 두 번째 손가락: 그리기 대신 확대
    if (!edit || !tool || !box?._vp || e.button !== 0) return;
    e.preventDefault();
    const k = +box.dataset.page, vp = box._vp, r0 = box.getBoundingClientRect();
    const x0 = e.clientX - r0.left, y0 = e.clientY - r0.top;
    if (tool === 'erase') { // 지우개: 지나간 자리에 걸친 펜 · 형광펜 자국을 하나씩 지워요 (되돌리기로 하나씩 살려요)
      const hit = new Set();
      const rub = (ev) => {
        const x = ev.clientX - r0.left, y = ev.clientY - r0.top, en = model[k - 1];
        for (const a of en.add) {
          if (a.type !== 'ink' || hit.has(a.uid)) continue;
          const st = a.st ?? INK[a.kind];
          if (nearPolyline(a.pts.map(([px, py]) => vp.convertToViewportPoint(px, py)), x, y, (st.width * vp.scale) / 2 + 6)) { hit.add(a.uid); record({ t: 'rm', k, id: a.uid }); }
        }
        for (const an of box._annots || []) {
          if (!(an.subtype === 'Ink' || an.subtype === 'Highlight') || !an.rect || en.del.has(an.id) || hit.has(an.id) || en.merged) continue;
          const [x1, y1, x2, y2] = vp.convertToViewportRectangle(an.rect);
          if (x < Math.min(x1, x2) - 4 || x > Math.max(x1, x2) + 4 || y < Math.min(y1, y2) - 4 || y > Math.max(y1, y2) + 4) continue;
          const lists = an.subtype === 'Ink' ? an.inkLists || [] : [];
          const ptsOf = (l) => { // pdf.js 판에 따라 [{x, y}, …] 또는 [x1, y1, x2, y2, …]
            const a = Array.from(l), out = [];
            if (typeof a[0] === 'number') for (let j = 0; j + 1 < a.length; j += 2) out.push(vp.convertToViewportPoint(a[j], a[j + 1]));
            else for (const pt of a) out.push(vp.convertToViewportPoint(pt.x ?? pt[0], pt.y ?? pt[1]));
            return out;
          };
          const near = !lists.length || lists.some((l) => nearPolyline(ptsOf(l), x, y, 10));
          if (near) { hit.add(an.id); record({ t: 'rm', k, id: an.id }); }
        }
      };
      const stop = dragPointer({ move: rub, up: () => { abortStroke = null; } });
      abortStroke = () => { stop(); abortStroke = null; };
      rub(e);
      return;
    }
    if (tool === 'note' || tool === 'text') { // 손을 뗄 때 (두 손가락 확대였으면 넣지 않아요)
      const isText = tool === 'text';
      const stop = dragPointer({ move() {}, up: (ev) => { abortStroke = null; if (ev.type === 'pointerup' && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 12) ask(); } });
      abortStroke = () => { stop(); abortStroke = null; };
      const ask = () => askText(isText ? txt('app.pdf.add_text') : txt('app.pdf.add_note'), '', [{ label: txt('common.cancel'), value: null }, { label: isText ? txt('app.pdf.add') : txt('app.pdf.attach_note'), value: 'save', primary: true }]).then((r) => {
        if (!r?.text) return;
        const [px, py] = vp.convertToPdfPoint(x0, y0);
        if (!isText) return record({ t: 'note', k, rect: [px, py - 20, px + 20, py], text: r.text, color: PEN.note.colors[penPick.note.c] ?? PEN.note.colors[0] });
        const lines = r.text.split('\n'), w = Math.max(...lines.map((l) => [...l].reduce((s, ch) => s + (ch.charCodeAt(0) > 0x2e80 ? 1 : 0.55), 0))) * TEXT_PT + 4; // 대략의 글자 폭 (한글은 1em)
        record({ t: 'text', k, rect: [px, py - lines.length * TEXT_PT * 1.25 - 2, px + w, py], text: r.text });
      });
      return;
    }
    const kind = tool, st = penStyle(kind);
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('class', 'att-pdfink live'); svg.setAttribute('width', r0.width); svg.setAttribute('height', r0.height);
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('stroke', rgbCss(st.color)); path.setAttribute('stroke-opacity', st.alpha); path.setAttribute('stroke-width', st.width * vp.scale);
    if (st.alpha < 1) path.setAttribute('class', 'hl');
    svg.append(path); box.append(svg);
    const stop = dragStroke(e, {
      at: (ev) => [clamp(ev.clientX - r0.left, 0, r0.width), clamp(ev.clientY - r0.top, 0, r0.height)],
      paint: (pts) => path.setAttribute('d', svgPathD(pts)),
      done: (pts) => { abortStroke = null; svg.remove(); record({ t: 'ink', k, kind, st, pts: simplifyPts(pts.map(([x, y]) => vp.convertToPdfPoint(x, y)), 0.25) }); },
    });
    abortStroke = () => { stop(); svg.remove(); abortStroke = null; };
  });
  // ---- 북마크: '영역 지정'을 켜고 페이지 위에서 끌어 사각형을 그리면 이름을 받아 저장하고 링크를 복사해요 ----
  let marking = false;
  const nodeIdOf = () => +(card.closest('.node')?.dataset.nid ?? state.zoom);
  const markAddB = mk('button', 'att-btn att-markadd'); markAddB.type = 'button';
  const marksUi = markList({
    kind: 'pdf', url: () => f.url, tag: (m) => txt('app.pdf.page_n', { page: m.page }), sort: (a, b) => a.page - b.page || a.r[1] - b.r[1],
    go: (m) => goMark(m), link: (m) => markHref('pdf', f.url, m, { n: nodeIdOf() }),
  });
  markPanel.append(markAddB, marksUi.find, marksUi.list);
  const setMarking = (on) => {
    marking = on; view.classList.toggle('marking', on);
    markAddB.innerHTML = ICONS.markAdd; markAddB.append(on ? txt('app.pdf.area_hint') : txt('app.pdf.area_title'));
    markAddB.setAttribute('aria-pressed', on);
  };
  function paintMarks() {
    markB.setAttribute('aria-pressed', !markPanel.hidden);
    marksUi.paint();
    for (const b of pages) if (b._vp) paintMarkBoxes(b);
  }
  document.addEventListener('pdfmarks', () => { if (card.isConnected || markPanel.isConnected) paintMarks(); });
  markB.onclick = () => {
    if (edit) return toast(txt('app.pdf.busy_editing'));
    markPanel.hidden = !markPanel.hidden;
    card.classList.toggle('marks', !markPanel.hidden);
    if (markPanel.hidden) setMarking(false);
    paintMarks();
  };
  markAddB.onclick = () => setMarking(!marking);
  setMarking(false);
  addEventListener('keydown', (e) => { if (marking && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setMarking(false); } }, true);
  async function drawMark(e, box) {
    e.preventDefault();
    const k = +box.dataset.page, el = mk('div', 'att-pdfmark drawing'); box.append(el);
    const r = await dragBox(e, { area: () => box.getBoundingClientRect(), place: (x) => placePct(el, x) });
    el.remove();
    if (!r) return toast(txt('app.markup.area_too_small'));
    if (await newMark('pdf', f.url, { page: k, r }, txt('app.pdf.page_k', { k }), { n: nodeIdOf() })) setMarking(false);
  }
  // 북마크(또는 링크)로: 펼치고 · 불러오고 · 그 페이지의 그 영역이 보이게 스크롤해 잠깐 강조
  async function goMark(m) {
    if (edit) await leaveEdit();
    await start();
    await until(() => pages.length, { tries: 100 });
    const box = pages[clamp(m.page, 1, pages.length) - 1];
    if (!box) return toast(txt('app.pdf.page_missing'));
    await draw(box);
    const top = box.offsetTop + (m.r?.[1] ?? 0) * box.offsetHeight;
    view.scrollTop = Math.max(0, top - Math.max(24, (view.clientHeight - (m.r?.[3] ?? 0) * box.offsetHeight) / 3));
    setPage(+box.dataset.page); pinPage(+box.dataset.page);
    if (!card.classList.contains('full')) card.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    if (m.r) {
      paintMarkBoxes(box);
      let el = m.id ? box.querySelector(`.att-pdfmark[data-id="${m.id}"]`) : null;
      if (!el) { el = mk('div', 'att-pdfmark'); placePct(el, m.r); box.append(el); }
      el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash');
      setTimeout(() => el.classList.remove('flash'), 2600);
    }
  }
  // 그 쪽으로 가서 이 PDF 안에서 찾기 (여러 PDF 찾기에서 결과를 골랐을 때) — 그 쪽 · 뒤의 첫 결과를 칠해요
  card._goFind = async (q, p = 1, regex = false, nth = 0) => { // nth: 그 쪽에서 몇 번째 결과로 (0부터)
    if (edit) await leaveEdit();
    await start();
    await until(() => pages.length, { tries: 100 });
    if (!pages.length) return;
    const t = clamp(p, 1, pages.length);
    await draw(pages[t - 1]); scrollTo(t); setPage(t);
    if (!card.classList.contains('full')) card.scrollIntoView({ block: 'nearest' });
    if (!q) return;
    finder.fill(q, regex); finder.show(true);
    await runFind();
    const i = hits.findIndex((h) => h.k === t) + nth;
    if (nth > 0 && hits[i]?.k === t) goHit(i);
  };
  card._openFull = async () => { setFull(true); await start(); };
  // 화면 가득 + 편집으로 바로 (note 플러그인이 새 노트를 열 때)
  card._openEdit = async () => {
    await start();
    await until(() => doc, { tries: 100 });
    setFull(true);
    if (!edit) await editB.onclick();
    if (edit && !tool) { tool = 'pen'; showEdit(); }
  };
  card._goMark = (p, r) => {
    const m = (pdfMarks.get(f.url) || []).find((x) => x.page === p && r && x.r.every((v, i) => Math.abs(v - r[i]) < 0.0002));
    return goMark(m || { page: p, r });
  };
  saveB.onclick = () => {
    if (!ops.length || busy) return null;
    const n = nodeOfCard(card);
    if (!n) return toast(txt('app.pdf.no_item'), 4000);
    busy = true;
    return saving(async () => {
      const r = await uploadFile(new Blob([await build()], { type: 'application/pdf' }), withExt(f.name, 'pdf'));
      saveMediaPos(r.url, { page: cur, fit }, true); // 고친 파일도 보던 페이지 · 맞춤 그대로
      // 북마크도 고친 파일로 (페이지를 지우 · 옮기 · 돌리지 않았을 때만 — 그러면 쪽 · 영역이 그대로예요)
      if (!ops.some((o) => o.t === 'del' || o.t === 'move' || o.t === 'rot')) copyMarks('pdf', f.url, r.url);
      await flushAll();
      const wasFull = card.classList.contains('full') && !editFull; // 편집하려고 화면 가득으로 갔던 거면 저장 뒤엔 원래대로
      if (card.classList.contains('full')) setFull(false); // 이 카드는 고친 파일의 새 카드로 바뀌어요
      frame.set('inline'); // 팝업 · 분할에 남지 않게 → 화면 가득은 새 카드에서 이어서
      await swapFile(n, f.url, r.url); // 이 항목의 첨부를 고친 파일로
      if (wasFull) requestAnimationFrame(async () => (await cardOnScreen('att-pdf', r.url))?._openFull?.());
      edit = false; ops = []; editFull = false;
      toast(txt('app.pdf.saved'));
    }, { busy: txt('app.pdf.saving'), failed: (e) => toast(txt('app.pdf.save_failed', { message: e.message }), 4000), done: () => { busy = false; showEdit(); } });
  };
  showEdit();
  // 화면에 가까워지면 그때 불러와요 (항목이 많아도 가볍게)
  whenNear(card, start);
  return card;
}

export { pdfCard };
