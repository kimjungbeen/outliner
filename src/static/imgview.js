// 이미지 보기: 크게 보기 · 확대 · 북마크 · 마크업(다시 고치기)

import { swapFile, uploadFile } from './attachfile.js';
import { mk, state, toast } from './base.js';
import { busy as loadingBar } from './progress.js';
import { flushAll } from './data.js';
import { askText } from './dialog.js';
import { saveFile } from './kit/dom.js';
import { dragBox, dragPointer, dragStroke } from './kit/drag.js';
import { clamp, nearPolyline, simplifyPts, svgPathD } from './kit/geom.js';
import { downloadAttachment, markHref, markList, newMark } from './marks.js';
import { saveButtons } from './viewcard.js';
import { viewFrame } from './viewframe.js';
import { makeMeasure } from './imgmeasure.js';
import { askLayers, hasItems, layerPanel, newLayer, readLayers } from './imglayers.js';
import { copyMarks, editableMark, markSide, imgInk, updateMark, imgMarks, PEN, penOptions, penPick, penStyle, rgbCss, saveImgInk } from './markup.js';
import { txt } from './text.js';
import { isRaw, refreshRaw, viewable } from './heic.js';
import { ICONS, iconBtn } from './icons.js';

// ---- 이미지 보기: 새 탭 대신 이 화면 안에서 크게 (PDF 화면 가득과 같은 모양) ----
// 앞뒤 이미지(화면에 있는 이미지들 순서대로) · 휠 · 두 손가락 · 더블클릭으로 확대 · 끌어서 이동,
// '링크 복사'는 지금 보고 있는 영역까지 담아요 → 그 링크를 열면 같은 이미지 · 같은 영역으로 열려요.
// 북마크: 이미지의 사각형 영역 → 링크 (…/?img=파일&r=영역#보던 화면). DB(plugin_data 'core' img_marks)에 이미지마다 — PDF 북마크와 같아요.
// 마크업(연필): 펜 · 형광펜 · 지우개 · 글자 · 기준선 · 재기 — 그린 것은 레이어(imglayers.js)마다. 저장하면 보이는 레이어를 입힌 새 이미지로 이 항목의 첨부를 바꾸고,
//   원본 + 레이어 전부는 img_ink에 기억해요 (다시 고치기). 내보내기는 고른 레이어만 입힌 그림을 내려받아요. 기준선 · 재기는 imgmeasure.js가 맡아요.
const imgViewer = (() => {
  let ov = null, stage = null, img = null, name = null, count = null, zoomTxt = null, prevB = null, nextB = null;
  let list = [], at = 0, s = 1, tx = 0, ty = 0, fitS = 1, pending = null, lastW = 0, lastH = 0;
  let ink = null, bar = null, editB = null, penOpts = null, bUndo = null, ends = null, bExport = null, tools = [], layerUi = null, layB = null;
  let edit = false, tool = null, layers = [], cur = 0, undo = [], busy = false, abortDraw = null;
  const L = () => layers[cur] || null; // 지금 레이어 (새로 그리는 것이 들어가요)
  let editBase = null, loaded = '[]'; // 다시 고치는 중이면 원본 주소 · 처음 불러온 레이어 (바뀌었는지 보려고)
  const changed = () => JSON.stringify(layers) !== loaded;
  let markB = null, markPanel = null, markAddB = null, marksUi = null, boxes = null, marking = false, flashR = null;
  const SVG = 'http://www.w3.org/2000/svg';
  // ---- 자리(팝업 · 분할 · 화면 가득)는 viewframe.js가 맡아요 — 항목 안 자리는 없어요 (처음엔 화면 가득, 닫으면 숨고 다음에 그 자리로) ----
  let frame = null;
  let meas = null; // 기준선 · 재기 도구 (imgmeasure.js)
  let rawB = null; // 카메라 RAW 사진이면 보정 화면 (raw.js)
  const refitSoon = () => requestAnimationFrame(() => { if (!ov.hidden && img.complete) place(view(lastW, lastH)); });
  const W = () => stage.clientWidth, H = () => stage.clientHeight;
  const nat = () => [img.naturalWidth || 1, img.naturalHeight || 1];
  function build() {
    ov = mk('div', 'att-pdf full imgview'); ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-label', txt('app.imgview.title')); ov.tabIndex = -1;
    const head = mk('div', 'att-pdfhead');
    name = mk('span', 'att-name');
    count = mk('span', 'att-pdfpage');
    zoomTxt = mk('button', 'att-btn imgview-zoom'); zoomTxt.type = 'button'; zoomTxt.title = txt('app.imgview.fit'); zoomTxt.onclick = () => { fit(); apply(); };
    const btn = (icon, label, fn) => { const b = iconBtn(icon, label); b.onclick = fn; return b; };
    prevB = btn('prev', txt('app.imgview.prev'), () => go(at - 1));
    nextB = btn('next', txt('app.imgview.next'), () => go(at + 1));
    const zout = btn('zout', txt('app.imgview.zoom_out'), () => zoomBy(1 / 1.4)), zin = btn('zin', txt('app.imgview.zoom_in'), () => zoomBy(1.4));
    const downB = btn('download', txt('app.imgview.download'), download), openB = btn('open', txt('app.imgview.open_original'), () => window.open(list[at].url, '_blank', 'noopener'));
    head.append(name, count, prevB, nextB, zout, zoomTxt, zin, btn('fit', txt('app.imgview.fit_key'), () => { fit(); apply(); }),
      markB = btn('mark', txt('app.imgview.bookmark'), toggleMarks), downB, openB, btn('close', txt('app.imgview.close'), close));
    for (const b of [name, count, prevB, nextB, zout, zin, markB, downB, openB]) b.classList.add('edit-hide'); // 좁은 화면 마크업 중에는 숨겨 그림 칸을 넓게
    editB = btn('edit', txt('app.imgview.markup'), () => setEdit(!edit)); editB.classList.add('att-fit');
    markB.classList.add('att-fit');
    frame = viewFrame(ov, { kind: 'img', inline: false, refit: refitSoon, close: () => close() }); // 임베드 = 닫고 항목 안의 그림으로
    openB.after(frame.buttons.inline, frame.buttons.pop, frame.buttons.split, frame.buttons.full);
    rawB = btn('settings', txt('app.imgview.raw_edit'), openRawEdit); rawB.classList.add('att-fit'); rawB.hidden = true;
    markB.after(editB, rawB); // 단추 차례는 모든 보기에서 같게: 찾기 · 북마크 · 마크업 · 편집 · 내려받기 · 화면 가득 · 닫기
    // 북마크 칸: '영역 지정' + 목록 (누르면 그 영역으로 · 이름 고치기 · 링크 복사 · 지우기)
    markPanel = mk('div', 'att-pdfmarks'); markPanel.hidden = true;
    markAddB = mk('button', 'att-btn att-markadd'); markAddB.type = 'button'; markAddB.onclick = () => setMarking(!marking);
    marksUi = markList({
      kind: 'img', url: () => list[at]?.url, sort: (a, b) => a.r[1] - b.r[1] || a.r[0] - b.r[0],
      go: (m) => goMark(m), link: (m) => markHref('img', list[at].url, m), refocus: () => ov.focus({ preventScroll: true }),
    });
    markPanel.append(markAddB, marksUi.find, marksUi.list);
    setMarking(false);
    document.addEventListener('imgmarks', () => { if (!ov.hidden) paintMarks(); });
    // 마크업 막대: 도구 · 색 · 굵기 · 되돌리기 · 취소 · 저장
    bar = mk('div', 'att-pdfbar imgview-bar'); bar.hidden = true;
    tools = [['pen', 'pen', txt('app.imgview.pen')], ['hl', 'hl', txt('app.imgview.marker')], ['erase', 'erase', txt('app.imgview.eraser')], ['text', 'text', txt('app.imgview.text_tool')],
      ['ref', 'refLine', txt('app.imgview.ref_tool')], ['measure', 'ruler', txt('app.imgview.measure_tool')]]
      .map(([v, icon, label]) => { const b = btn(icon, label, () => setTool(tool === v ? null : v)); b.classList.add('att-fit'); b.dataset.tool = v; return b; });
    layB = btn('layers', txt('app.imgview.layers'), () => { layerUi.el.hidden = !layerUi.el.hidden; layB.setAttribute('aria-pressed', String(!layerUi.el.hidden)); });
    layB.classList.add('att-fit'); layB.setAttribute('aria-pressed', 'true');
    penOpts = mk('span', 'att-pdfopts'); penOpts.hidden = true;
    bUndo = btn('undo', txt('app.imgview.undo'), doUndo);
    ends = saveButtons(); ends.cancelB.onclick = () => setEdit(false); ends.saveB.onclick = save;
    bExport = btn('export', txt('app.imgview.export'), exportLayers);
    const acts = mk('span', 'att-pdfacts'); acts.append(bUndo, ends.info, layB, bExport, ends.cancelB, ends.saveB);
    bar.append(...tools, penOpts, acts);
    stage = mk('div', 'att-pdfview imgview-stage');
    img = mk('img', 'imgview-img'); img.alt = ''; img.draggable = false;
    img.addEventListener('load', () => { sizeInk(); if (pending) { const v = pending; pending = null; place(v); } showFlash(); });
    // 큰 이미지를 받는 동안 맨 위 진행 막대 (src가 바뀔 때마다)
    let loadingJob = null;
    const endLoad = () => { loadingJob?.done(); loadingJob = null; };
    new MutationObserver(() => { endLoad(); if (img.getAttribute('src') && !img.complete) loadingJob = loadingBar(); }).observe(img, { attributes: true, attributeFilter: ['src'] });
    img.addEventListener('load', endLoad); img.addEventListener('error', endLoad);
    ink = document.createElementNS(SVG, 'svg'); ink.setAttribute('class', 'imgview-ink');
    boxes = mk('div', 'imgview-boxes');
    const refocus = () => ov.focus({ preventScroll: true });
    meas = makeMeasure({ stage, imgPt, scale: () => s, unit, layer: () => (edit ? L() : null), remember: snap, repaint: paintInk, done: () => { paintInk(); showEdit(); }, toTool: setTool, refocus });
    layerUi = layerPanel({
      get: () => ({ layers, cur }), refocus,
      pick: (i, inChange) => { cur = i; meas.reset(); if (!inChange) { paintInk(); showEdit(); } },
      change: (fn) => { snap(); fn(); meas.reset(); paintInk(); showEdit(); },
    });
    stage.append(img, ink, meas.svg, boxes);
    const side = markSide(markPanel, stage); side.insertBefore(layerUi.el, stage);
    ov.append(head, bar, side);
    new ResizeObserver(refitSoon).observe(stage); // 팝업 너비 · 분할 칸 너비가 바뀌어도 본 영역 그대로
    document.body.append(ov);
    // 휠: 커서 자리를 중심으로 확대 · 축소 (트랙패드 두 손가락 이동은 이동)
    stage.addEventListener('wheel', (e) => {
      e.preventDefault();
      const r = stage.getBoundingClientRect();
      if (e.ctrlKey || e.metaKey || Math.abs(e.deltaY) >= 40 && !e.deltaX) zoomAt(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.002)), e.clientX - r.left, e.clientY - r.top);
      else { tx -= e.deltaX; ty -= e.deltaY; apply(); }
    }, { passive: false });
    // 끌어서 이동 · 두 손가락 벌리기로 확대
    const pts = new Map();
    let last = null;
    stage.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      if (e.pointerType === 'touch' && abortDraw) { const f = abortDraw(); pts.set(f.id, { x: f.x, y: f.y }); } // 마크업 중에도 두 손가락이면 확대 · 이동
      if (marking && !pts.size) return drawMark(e);
      if (edit && !pts.size && markDown(e)) return; // 마크업 중이면 그리기 · 지우기 · 글자 (도구가 없으면 평소처럼 이동)
      try { stage.setPointerCapture(e.pointerId); } catch { /* 이미 끝난 손가락 */ }
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      last = null;
      stage.classList.add('grabbing');
    });
    stage.addEventListener('pointermove', (e) => {
      if (!pts.has(e.pointerId)) return;
      const p = pts.get(e.pointerId);
      if (pts.size === 1) { tx += e.clientX - p.x; ty += e.clientY - p.y; apply(); }
      p.x = e.clientX; p.y = e.clientY;
      if (pts.size === 2) {
        const [a, b] = [...pts.values()], r = stage.getBoundingClientRect();
        const d = Math.hypot(a.x - b.x, a.y - b.y), cx = (a.x + b.x) / 2 - r.left, cy = (a.y + b.y) / 2 - r.top;
        if (last) { tx += cx - last.cx; ty += cy - last.cy; zoomAt(d / last.d, cx, cy); }
        last = { d, cx, cy };
      }
    });
    const up = (e) => { pts.delete(e.pointerId); last = null; if (!pts.size) stage.classList.remove('grabbing'); };
    stage.addEventListener('pointerup', up); stage.addEventListener('pointercancel', up);
    stage.addEventListener('dblclick', (e) => { if (edit && meas.dbl()) return; /* 기준선 · 재기 중엔 확대 대신 경로 잇기 끝 */ const r = stage.getBoundingClientRect(); if (s > fitS * 1.05) { fit(); apply(); } else zoomAt(2.5, e.clientX - r.left, e.clientY - r.top); });
    ov.addEventListener('keydown', (e) => {
      if (edit && e.key === 'z' && (e.metaKey || e.ctrlKey) && !e.shiftKey) { e.preventDefault(); e.stopPropagation(); return doUndo(); }
      if (edit && meas.key(e)) { e.preventDefault(); e.stopPropagation(); return; } // 재기: 고른 점 · 경로 지우기 · 고른 것 풀기
      if (marking && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); return setMarking(false); }
      const k = { ArrowLeft: () => go(at - 1), ArrowRight: () => go(at + 1), Escape: close, '+': () => zoomBy(1.4), '=': () => zoomBy(1.4), '-': () => zoomBy(1 / 1.4), 0: () => { fit(); apply(); } }[e.key];
      if (e.key === 'c' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); e.stopPropagation(); return copyLink(); }
      if (!k || e.metaKey || e.ctrlKey || e.altKey) return;
      e.preventDefault(); e.stopPropagation(); k();
    });
    addEventListener('resize', () => { if (!ov.hidden && img.complete) place(view(lastW, lastH)); }); // 크기가 바뀌기 전 화면으로 본 영역을 그대로
  }
  function apply() {
    const [w, h] = nat(), sw = w * s, sh = h * s;
    // 화면보다 작으면 가운데, 크면 가장자리 밖으로 너무 나가지 않게
    tx = sw <= W() ? (W() - sw) / 2 : Math.min(0, Math.max(W() - sw, tx));
    ty = sh <= H() ? (H() - sh) / 2 : Math.min(0, Math.max(H() - sh, ty));
    img.style.transform = ink.style.transform = meas.svg.style.transform = `translate(${tx}px, ${ty}px) scale(${s})`;
    if (edit && layers.some((x) => !x.hidden && meas.hasText(x))) relabel(); else meas.overlay(); // 점 손잡이 · 재기 글은 화면에서 같은 크기
    lastW = W(); lastH = H();
    posBoxes();
    zoomTxt.textContent = `${Math.round(s * 100)}%`;
  }
  let relabelAt = 0;
  /** 확대 · 축소할 때 재기 글을 다시 (한 장면에 한 번) */
  const relabel = () => { if (!relabelAt) relabelAt = requestAnimationFrame(() => { relabelAt = 0; paintInk(); }); };
  function fit() { const [w, h] = nat(); fitS = Math.min(W() / w, H() / h, 1); s = fitS; tx = (W() - w * s) / 2; ty = (H() - h * s) / 2; }
  function zoomAt(f, cx, cy) {
    const ns = Math.min(Math.max(s * f, fitS * 0.5, 0.02), Math.max(fitS * 40, 8));
    tx = cx - (cx - tx) * (ns / s); ty = cy - (cy - ty) * (ns / s); s = ns;
    apply();
  }
  const zoomBy = (f) => zoomAt(f, W() / 2, H() / 2);
  // 지금 보이는 영역 (이미지 기준 0~1 비율) — 화면 크기가 달라도 같은 영역이 보이게
  function view(sw = W(), sh = H()) {
    const [w, h] = nat(), r = (v) => Math.round(v * 10000) / 10000;
    const x0 = Math.max(0, -tx / s / w), y0 = Math.max(0, -ty / s / h);
    const x1 = Math.min(1, (sw - tx) / s / w), y1 = Math.min(1, (sh - ty) / s / h);
    return [r(x0), r(y0), r(x1 - x0), r(y1 - y0)];
  }
  // 영역(없으면 화면에 맞추기)으로 보여 주기
  function place(v) {
    fit();
    if (v && v.length === 4 && v.every(Number.isFinite) && v[2] > 0 && v[3] > 0 && (v[2] < 0.999 || v[3] < 0.999)) {
      const [w, h] = nat();
      s = Math.min(W() / (v[2] * w), H() / (v[3] * h));
      tx = W() / 2 - (v[0] + v[2] / 2) * w * s; ty = H() / 2 - (v[1] + v[3] / 2) * h * s;
    }
    apply();
  }
  function go(i, v = null) {
    if (i < 0 || i >= list.length || !leaveEdit()) return;
    at = i;
    const it = list[at];
    name.textContent = it.label;
    count.textContent = list.length > 1 ? `${at + 1} / ${list.length}` : '';
    prevB.disabled = at === 0; nextB.disabled = at === list.length - 1;
    prevB.hidden = nextB.hidden = list.length < 2;
    pending = v || 'fit';
    layers = []; cur = 0; undo = []; if (ink) paintInk();
    paintMarks();
    meas.reset();
    rawB.hidden = !isRaw(it.url);
    if (img.getAttribute('src') === it.url && img.complete) { pending = null; place(v); showFlash(); } else img.src = it.url;
  }
  /** 카메라 RAW: 보정 화면을 열고, 닫을 때 바뀌었으면 화면의 그 사진들(여기 · 항목 안)을 새 그림으로 */
  async function openRawEdit() {
    if (edit) return toast(txt('app.imgview.busy_markup_raw'));
    const it = list[at], url = it.url;
    const { rawEditor } = await import('./raw.js');
    rawEditor({ url, name: it.label }, async (changed) => {
      if (changed) { pending = 'fit'; await refreshRaw(url); }
      ov.focus({ preventScroll: true });
    });
  }
  function open(items, i, v = null) {
    if (!ov) build();
    list = items;
    ov.hidden = false;
    frame.reveal();
    ov.focus({ preventScroll: true });
    requestAnimationFrame(() => go(i, v)); // 크기가 잡힌 뒤에 맞추기
  }
  function close() {
    if (!ov || ov.hidden || !leaveEdit()) return;
    frame.hide(); // 분할로 닫았으면 다음엔 화면 가득으로, 팝업은 팝업으로 열려요
    if (location.search.includes('img=')) history.replaceState(null, '', location.pathname + location.hash); // 링크로 열었으면 주소를 원래대로
  }
  // ---- 마크업 ----
  const unit = () => Math.max(...nat()) / 700; // 굵기 · 글자 크기: 이미지 크기에 비례 (PDF 한 쪽 ≈ 700)
  const TEXT_SIZE = [16, 24, 36];
  function sizeInk() { const [w, h] = nat(); ink.setAttribute('width', w); ink.setAttribute('height', h); ink.setAttribute('viewBox', `0 0 ${w} ${h}`); meas?.size(w, h); }
  /** 도구 바꾸기 (기준선 · 재기는 imgmeasure.js가 누르기를 받아요) */
  function setTool(t) { tool = t; meas.setMode(edit ? t : null); paintInk(); showEdit(); }
  /** 그린 것을 저장하지 않고 나가도 되면 true (묻고 나서 마크업을 끝내요) */
  function leaveEdit() {
    if (!edit) return true;
    if (changed() && !confirm(txt('app.imgview.leave_confirm'))) return false;
    setEdit(false, true);
    return true;
  }
  /** 지금 이미지를 내려받기 — 올린 파일이면 글에 적힌 이름으로, 바깥 주소면 브라우저에 맡겨요 */
  function download() {
    const url = list[at]?.url; if (!url) return;
    const a = mk('a');
    if (/^\/files\/[^/?#]+$/.test(url)) return downloadAttachment(url, list[at].label || url.split('/').pop()); // 북마크가 있으면 파일에 담아서
    a.href = url; a.download = ''; a.target = '_blank'; a.rel = 'noopener';
    a.click();
  }
  async function setEdit(on, force = false) {
    if (!on && !force && changed() && !confirm(txt('app.imgview.discard_confirm'))) return;
    if (on && !markPanel.hidden) toggleMarks(); // 마크업과 북마크는 하나씩
    const url = list[at]?.url, d = on ? imgInk.get(url) : null;
    if (!on && editBase) { pending = view(); img.src = url; } // 원본에서 고치다 그만두면 저장한 이미지로
    edit = on; layers = []; cur = 0; undo = []; editBase = null;
    if (d && d.base === url) layers = readLayers(d); // 원본 그대로에 레이어만 (보이는 것이 없을 때 저장한 것)
    else if (d) { // 전에 마크업한 이미지: 원본을 불러와 그 위에 레이어를 다시 (하나하나 지우고 · 옮기고 · 더할 수 있게)
      const ok = await new Promise((res) => { const t = new Image(); t.onload = () => res(t.naturalWidth === img.naturalWidth && t.naturalHeight === img.naturalHeight); t.onerror = () => res(false); viewable(d.base).then((u) => { t.src = u; }, () => res(false)); }); // HEIC 원본은 바꾼 그림으로 견줘요
      if (ok && edit && list[at]?.url === url) { editBase = d.base; layers = readLayers(d); pending = view(); img.src = d.base; }
      else if (!ok) toast(txt('app.imgview.no_original'), 3500);
    }
    if (!edit) layers = [];
    else if (!layers.length) layers = [newLayer()];
    cur = Math.max(0, layers.findLastIndex((x) => !x.hidden));
    loaded = JSON.stringify(layers);
    layerUi.el.hidden = !on || layB.getAttribute('aria-pressed') !== 'true';
    if (on && !tool) tool = 'pen';
    meas.setMode(on ? tool : null);
    paintInk(); showEdit();
  }
  function showEdit() {
    editB.setAttribute('aria-pressed', edit); bar.hidden = !edit; ov.classList.toggle('editing', edit);
    stage.dataset.tool = edit && tool ? tool : '';
    for (const b of tools) b.setAttribute('aria-pressed', tool === b.dataset.tool);
    bUndo.disabled = !undo.length; ends.saveB.disabled = !changed() || busy; bExport.disabled = busy || !hasItems(layers);
    ends.info.textContent = meas.info() || (L()?.items.length ? txt('app.imgview.strokes', { n: L().items.length }) : '');
    layerUi.paint();
    // 색 · 굵기 (글자는 펜 색 · 크기 3단계)
    penOptions(penOpts, tool === 'hl' ? 'hl' : tool === 'pen' || tool === 'text' ? 'pen' : null, showEdit, { big: tool === 'text' });
  }
  const snap = () => { undo.push(JSON.stringify({ layers, cur })); if (undo.length > 200) undo.shift(); };
  function doUndo() { if (!undo.length) return; const st = JSON.parse(undo.pop()); layers = st.layers; cur = Math.min(st.cur, layers.length - 1); meas.reset(); paintInk(); showEdit(); }
  function inkPath(m) {
    const p = document.createElementNS(SVG, 'path');
    p.setAttribute('d', svgPathD(m.pts)); p.setAttribute('stroke', rgbCss(m.color)); p.setAttribute('stroke-opacity', m.alpha); p.setAttribute('stroke-width', m.width);
    if (m.alpha < 1) p.setAttribute('class', 'hl');
    return p;
  }
  function textEl(m, i) {
    const t = document.createElementNS(SVG, 'text');
    t.setAttribute('x', m.x); t.setAttribute('y', m.y); t.setAttribute('fill', rgbCss(m.color)); t.setAttribute('font-size', m.size); t.dataset.i = i;
    m.text.split('\n').forEach((line, k) => { const sp = document.createElementNS(SVG, 'tspan'); sp.setAttribute('x', m.x); sp.setAttribute('dy', k ? m.size * 1.2 : 0); sp.textContent = line || ' '; t.append(sp); });
    return t;
  }
  const isInk = (m) => Array.isArray(m?.pts) && (m.t === 'ink' || !m.t); // 펜 · 형광펜 자국
  /** 레이어마다 한 묶음(g), 아래 레이어부터 — 숨긴 레이어는 비워요. 지금 레이어(cur)의 글자만 끌 수 있어요 */
  function paintInk() {
    ink.replaceChildren(...layers.map((Ly, li) => {
      const g = document.createElementNS(SVG, 'g');
      if (Ly.hidden) return g;
      if (li === cur) g.setAttribute('class', 'cur');
      Ly.items.forEach((m, i) => { if (m.t === 'text') g.append(textEl(m, i)); else if (isInk(m)) g.append(inkPath(m)); });
      meas.draw(g, Ly, li === cur);
      return g;
    }));
    meas.overlay();
  }
  const imgPt = (e) => { const r = stage.getBoundingClientRect(), [w, h] = nat(); return [clamp((e.clientX - r.left - tx) / s, 0, w), clamp((e.clientY - r.top - ty) / s, 0, h)]; };
  async function askMarkText(m) {
    const r = await askText(m ? txt('app.imgview.edit_text') : txt('app.imgview.add_text'), m?.text ?? '', m
      ? [{ label: txt('app.imgview.delete'), value: 'del', danger: true }, { label: txt('common.cancel'), value: null }, { label: txt('app.imgview.edit'), value: 'ok', primary: true }]
      : [{ label: txt('common.cancel'), value: null }, { label: txt('app.imgview.add'), value: 'ok', primary: true }]);
    ov.focus({ preventScroll: true });
    return r;
  }
  /** 마크업 중 누르기: 처리했으면 true */
  function markDown(e) {
    const hitText = e.target.closest?.('.imgview-ink g.cur text');
    if (hitText && (!tool || tool === 'text')) { dragText(e, +hitText.dataset.i); return true; }
    if (!tool || !L()) return false;
    if (L().hidden) { snap(); delete L().hidden; paintInk(); showEdit(); } // 숨긴 레이어에 그리면 다시 보여요
    if (tool === 'ref' || tool === 'measure') return e.pointerType !== 'touch' && meas.down(e); // 두 손가락은 확대 · 이동
    e.preventDefault();
    if (tool === 'text') {
      const [x, y] = imgPt(e), q = penPick.pen;
      askMarkText(null).then((r) => {
        if (r?.action !== 'ok' || !r.text) return;
        const size = TEXT_SIZE[q.w] * unit();
        snap(); L().items.push({ t: 'text', x, y: y + size * 0.85, text: r.text, color: PEN.pen.colors[q.c] ?? PEN.pen.colors[0], size }); // 누른 자리가 글의 왼쪽 위 (y는 첫 줄 기준선)
        paintInk(); showEdit();
      });
      return true;
    }
    if (tool === 'erase') { eraseDrag(e); return true; }
    drawDrag(e);
    return true;
  }
  function dragText(e, i) {
    const m = L().items[i], el = ink.querySelector(`g.cur text[data-i="${i}"]`), [x0, y0] = imgPt(e), mx = m.x, my = m.y;
    let moved = false;
    try { stage.setPointerCapture(e.pointerId); } catch {}
    const move = (ev) => {
      const [x, y] = imgPt(ev);
      if (!moved && Math.hypot(x - x0, y - y0) * s < 4) return;
      if (!moved) { moved = true; snap(); el.classList.add('dragging'); }
      m.x = mx + x - x0; m.y = my + y - y0;
      el.setAttribute('x', m.x); el.setAttribute('y', m.y); for (const sp of el.children) sp.setAttribute('x', m.x);
    };
    const up = () => {
      if (moved) { paintInk(); showEdit(); return; }
      askMarkText(m).then((r) => {
        if (!r?.action) return;
        snap();
        if (r.action === 'del' || !r.text) L().items.splice(i, 1); else m.text = r.text;
        paintInk(); showEdit();
      });
    };
    dragPointer({ move, up, on: stage });
  }
  function eraseDrag(e) {
    let snapped = false;
    const rub = (ev) => {
      const [x, y] = imgPt(ev), d = 8 / s;
      const its = L().items, keep = its.filter((m) => !(isInk(m) && nearPolyline(m.pts, x, y, d + m.width / 2)) && !meas.near(m, x, y, d)); // 지금 레이어의 펜 자국 · 재기 경로
      if (keep.length === its.length) return;
      if (!snapped) { snap(); snapped = true; }
      L().items = keep; paintInk(); showEdit();
    };
    let last = { id: e.pointerId, x: e.clientX, y: e.clientY };
    const track = (ev) => { last = { id: ev.pointerId, x: ev.clientX, y: ev.clientY }; rub(ev); };
    rub(e);
    const stop = dragPointer({ move: track, up: () => { abortDraw = null; } });
    abortDraw = () => { stop(); abortDraw = null; return last; };
  }
  function drawDrag(e) {
    const st = penStyle(tool), m = { t: 'ink', pts: [imgPt(e)], color: st.color, alpha: st.alpha, width: st.width * unit() };
    const path = inkPath(m); ink.append(path);
    let last = null;
    const track = (ev) => { last = { id: ev.pointerId, x: ev.clientX, y: ev.clientY }; };
    track(e);
    const stop = dragStroke(e, {
      at: imgPt, unit: 1 / s, track, paint: (pts) => path.setAttribute('d', svgPathD(pts)),
      done: (pts) => { abortDraw = null; snap(); L().items.push({ ...m, pts: simplifyPts(pts, 0.4 / s) }); paintInk(); showEdit(); },
    });
    abortDraw = () => { stop(); path.remove(); abortDraw = null; return last; }; // 두 번째 손가락이 닿으면 긋던 선은 버리고 확대 · 이동으로
  }
  /** 고른 레이어(ids)를 이미지 위에 입힌 캔버스 — 지금 화면의 그림(img) = 원본 */
  function render(ids) {
    const [w, h] = nat(), c = document.createElement('canvas');
    c.width = w; c.height = h;
    const g = c.getContext('2d'), font = getComputedStyle(document.body).fontFamily;
    g.drawImage(img, 0, 0);
    for (const Ly of layers) {
      if (!ids.includes(Ly.id)) continue;
      for (const m of Ly.items) {
        g.save();
        if (m.t === 'text') {
          g.fillStyle = rgbCss(m.color); g.font = `${m.size}px ${font}`; g.textBaseline = 'alphabetic';
          m.text.split('\n').forEach((line, k) => g.fillText(line, m.x, m.y + k * m.size * 1.2));
        } else if (isInk(m)) {
          g.globalAlpha = m.alpha; if (m.alpha < 1) g.globalCompositeOperation = 'multiply';
          g.strokeStyle = rgbCss(m.color); g.lineWidth = m.width; g.lineCap = g.lineJoin = 'round';
          g.stroke(new Path2D(svgPathD(m.pts)));
        }
        g.restore();
      }
      meas.burn(g, Ly, font); // 기준선 · 재기 경로 · 길이 글
    }
    return c;
  }
  const isPhoto = (url) => /\.(jpe?g|heic|heif)$/i.test(url) || isRaw(url); // 사진(HEIC · RAW 포함)은 JPEG로
  const toBlob = (c, jpg) => new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error(txt('app.imgview.render_failed')))), jpg ? 'image/jpeg' : 'image/png', 0.92));
  const fileName = (it, jpg) => `${(it.label || 'image').replace(/[\\/:*?"<>|]/g, '').slice(0, 40) || 'image'}.${jpg ? 'jpg' : 'png'}`;
  /** 저장: 보이는 레이어를 입힌 새 이미지를 올리고, 이 이미지가 든 항목의 첨부를 그 파일로 바꿔요 (원래 파일은 첨부 관리에서 지울 수 있어요)
   *  원본 + 레이어 전부(숨긴 것까지)는 img_ink에 — 보이는 것이 없으면 새 파일 없이 원본으로, 레이어는 원본 주소에 기억해요 */
  async function save() {
    if (!changed() || busy) return;
    const it = list[at], url = it.url, base = editBase || url;
    const nid = it.el?.closest('.node')?.dataset.nid;
    let n = state.nodes.get(nid != null ? +nid : state.zoom);
    if (!n?.content.includes(url)) n = [...state.nodes.values()].find((x) => x.content?.includes(url));
    if (!n) return toast(txt('app.imgview.no_item'), 4000);
    busy = true; showEdit();
    const keep = hasItems(layers) ? JSON.parse(JSON.stringify(layers)) : null;
    const finish = (u, msg) => {
      const v = view();
      layers = []; cur = 0; undo = []; edit = false; editBase = null; loaded = '[]';
      it.url = u; it.el = null;
      if (img.getAttribute('src') === u && img.complete) place(v); else { pending = v; img.src = u; }
      meas.setMode(null); layerUi.el.hidden = true;
      paintInk(); toast(txt(msg));
    };
    return ends.saving(async () => {
      if (!hasItems(layers, false)) {
        await flushAll();
        if (url !== base) { copyMarks('img', url, base); await swapFile(n, url, base); }
        if (keep) imgInk.set(base, { base, layers: keep }); else imgInk.delete(base);
        saveImgInk();
        return finish(base, keep ? 'app.imgview.saved_hidden' : 'app.imgview.reverted');
      }
      const jpg = isPhoto(url);
      const blob = await toBlob(render(layers.filter((x) => !x.hidden).map((x) => x.id)), jpg);
      const r = await uploadFile(blob, fileName(it, jpg));
      await flushAll();
      copyMarks('img', url, r.url); // 북마크도 새 파일로 (영역은 그대로)
      imgInk.set(r.url, { base, layers: keep }); // 원본 + 레이어를 기억해 다음에 다시 고칠 수 있게
      if (imgInk.get(base)?.base === base) imgInk.delete(base); // 원본에 붙여 두었던 레이어는 이제 새 이미지 쪽에
      saveImgInk();
      await swapFile(n, url, r.url);
      return finish(r.url, 'app.imgview.saved');
    }, { busy: txt('app.imgview.saving'), failed: (e) => toast(txt('app.imgview.save_failed', { message: e.message }), 4000), done: () => { busy = false; showEdit(); } });
  }
  /** 내보내기: 레이어를 골라 (여러 개) 그 레이어만 입힌 그림을 내려받아요 — 저장과 상관없이 지금 그린 그대로 */
  async function exportLayers() {
    if (busy || !hasItems(layers)) return;
    const ids = await askLayers(layers);
    ov.focus({ preventScroll: true });
    if (!ids) return;
    const it = list[at], jpg = isPhoto(editBase || it.url);
    try {
      saveFile(await toBlob(render(ids), jpg), fileName(it, jpg));
      toast(txt('app.imgview.exported', { n: ids.length }));
    } catch (err) { toast(txt('app.imgview.save_failed', { message: err.message }), 4000); }
  }
  // ---- 북마크 ----
  const curMarks = () => (list[at] ? imgMarks.get(list[at].url) || [] : []);
  function setMarking(on) {
    marking = on; stage?.classList.toggle('marking', on);
    markAddB.innerHTML = ICONS.markAdd; markAddB.append(on ? txt('app.imgview.area_hint') : txt('app.imgview.area_title'));
    markAddB.setAttribute('aria-pressed', on);
  }
  function toggleMarks() {
    if (edit) return toast(txt('app.imgview.busy_markup'));
    markPanel.hidden = !markPanel.hidden;
    ov.classList.toggle('marks', !markPanel.hidden);
    if (markPanel.hidden) setMarking(false);
    paintMarks();
  }
  function paintMarks() {
    if (!ov) return;
    markB.setAttribute('aria-pressed', !markPanel.hidden);
    marksUi.paint();
    boxes.replaceChildren(...curMarks().map((m) => {
      const el = mk('div', 'att-pdfmark'); el.dataset.id = m.id; el._r = m.r;
      const tag = mk('span', 'att-pdfmarktag'); tag.textContent = m.name; el.append(tag);
      return editableMark(el, m, { // 끌어 옮기기 · 모서리 · 변으로 크기 (영역 지정 중에는 빼고)
        size: () => { const [w, h] = nat(); return [w * s, h * s]; }, place: (r) => { el._r = r; posBoxes(); },
        active: () => !marking && !markPanel.hidden, save: (r) => updateMark('img', list[at].url, m.id, { r }),
      });
    }));
    posBoxes();
  }
  /** 영역 상자들을 지금 배율 · 위치에 맞춰 (테두리 굵기는 그대로) */
  function posBoxes() {
    if (!boxes) return;
    const [w, h] = nat();
    for (const el of boxes.children) {
      const r = el._r;
      if (r) Object.assign(el.style, { left: `${tx + r[0] * w * s}px`, top: `${ty + r[1] * h * s}px`, width: `${r[2] * w * s}px`, height: `${r[3] * h * s}px` });
    }
  }
  /** 영역이 화면 가운데 보이게 (둘레에 여유를 두고) */
  const around = (r) => { const p = 0.12, x = Math.max(0, r[0] - r[2] * p), y = Math.max(0, r[1] - r[3] * p); return [x, y, Math.min(1, r[0] + r[2] * (1 + p)) - x, Math.min(1, r[1] + r[3] * (1 + p)) - y]; };
  function showFlash() {
    if (!flashR) return;
    const r = flashR; flashR = null;
    let el = [...boxes.children].find((x) => x._r && x._r.every((v, i) => Math.abs(v - r[i]) < 0.0002));
    if (!el) { el = mk('div', 'att-pdfmark'); el._r = r; boxes.append(el); posBoxes(); }
    el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash');
    setTimeout(() => el.classList.remove('flash'), 2600);
  }
  function goMark(m) { place(around(m.r)); flashR = m.r; showFlash(); }
  async function drawMark(e) {
    e.preventDefault();
    const [w, h] = nat(), el = mk('div', 'att-pdfmark drawing'); boxes.append(el);
    const r = await dragBox(e, { // 이미지 안쪽으로만
      area: () => { const b = stage.getBoundingClientRect(); return { left: b.left + tx, top: b.top + ty, width: w * s, height: h * s }; },
      place: (x) => { el._r = x; posBoxes(); },
    });
    el.remove();
    if (!r) return toast(txt('app.markup.area_too_small'));
    const url = list[at].url, m = await newMark('img', url, { r }, txt('app.imgview.area_name', { v1: (imgMarks.get(url)?.length || 0) + 1 }));
    ov.focus({ preventScroll: true });
    if (m) setMarking(false);
  }
  async function copyLink() {
    const it = list[at];
    const q = new URLSearchParams({ img: it.url });
    const v = view();
    if (v[2] < 0.999 || v[3] < 0.999) q.set('v', v.join(','));
    const url = `${location.origin}/?${q}${state.zoom === null ? '' : `#${state.zoom}`}`;
    try { await navigator.clipboard.writeText(url); toast(txt('app.imgview.link_copied')); } catch { toast(url, 6000); }
  }
  // 화면에 있는 이미지들 (문서 순서) → 보기 목록
  const onScreen = () => [...document.querySelectorAll('#titleatt .att-img, #tree .att-img')].map((a) => {
    const url = a.getAttribute('href');
    const nid = a.closest('.node')?.dataset.nid;
    const node = state.nodes.get(nid != null ? +nid : state.zoom);
    const text = node ? node.content.replace(/!?\[[^\]]*\]\([^)]*\)/g, '').trim() : '';
    return { url, label: text || a.querySelector('img')?.alt || url.split('/').pop(), el: a };
  });
  return {
    // 첨부 이미지를 눌렀을 때
    openFrom(a) { const items = onScreen(); const i = items.findIndex((x) => x.el === a); open(items, Math.max(0, i)); },
    // 링크로: 그 이미지(화면에 있으면 앞뒤도 함께) · 영역
    openUrl(url, v, r) {
      const items = onScreen();
      let i = items.findIndex((x) => x.url === url);
      if (i < 0) { items.splice(0, items.length, { url, label: url.split('/').pop() }); i = 0; }
      if (r) { flashR = r; v = around(r); } // 북마크 링크: 그 영역을 가운데 · 잠깐 강조
      open(items, i, v);
    },
    close,
    isOpen: () => !!ov && !ov.hidden,
    /** 마크업 중인 레이어 (복사본) · 지금 레이어 번호 — 살펴보기용 (테스트) */
    layers: () => ({ layers: JSON.parse(JSON.stringify(layers)), cur, edit }),
  };
})();

export { imgViewer };
