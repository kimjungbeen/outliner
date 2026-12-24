// 마크업 공용: PDF 편집 · 이미지 마크업 · 북마크 파일 담기(marks.js)가 함께 쓰는 것
//  · 단추 아이콘 · pdf-lib 불러오기 · 펜 색과 굵기 고르기 (펜 자국 계산은 kit/geom.js)
//  · 북마크 저장소 (PDF · 이미지 · 오디오 · 영상) · 이미지 마크업 기록 (DB plugin_data 'core': pdf_marks · img_marks · media_marks · img_ink)
// 이 파일은 바탕(base · coremap · kit)만 써요 → pdf · imgview · marks가 서로를 부르지 않아도 돼요.
import { mk } from './base.js';
import { coreMap } from './coremap.js';
import { lazy } from './kit/async.js';
import { dragPointer } from './kit/drag.js';
import { clamp } from './kit/geom.js';
import { readJson, writeJson } from './kit/local.js';
import { txt } from './text.js';
import { iconBtn } from './icons.js';

// ---- 확대 · 축소: 모든 보기가 같은 단추(− 100% +)와 손짓(⌘/Ctrl+휠 · 트랙패드 오므리기 · 두 손가락)을 써요 ----
/** 단추로 한 칸: 25%씩, 사이에 있으면 가까운 눈금으로 */
function nextZoom(z, dir) {
  const g = Math.round(z * 4) / 4;
  return Math.max(0.25, dir > 0 ? (g > z + 0.01 ? g : g + 0.25) : (g < z - 0.01 ? g : g - 0.25));
}
/** − 100% + 단추 묶음. step(+1 | -1) · reset(): 가운데를 누르면 맞춤 크기로 */
function zoomBtns(step, reset) {
  const out = iconBtn('zout', txt('app.markup.zoom_out')), inn = iconBtn('zin', txt('app.markup.zoom_in')), pct = mk('button', 'att-btn att-pdfzoom');
  pct.type = 'button'; pct.title = txt('app.markup.actual_size'); pct.textContent = '100%';
  out.onclick = () => step(-1); inn.onclick = () => step(1); pct.onclick = reset;
  return { out, txt: pct, inn, show: (z) => { pct.textContent = `${Math.round(z * 100)}%`; }, hide: (h) => { out.hidden = pct.hidden = inn.hidden = h; } };
}
/** 손짓: zoomAt(비율, 칸 안 x, y)를 불러요 — skip()이 참이면(펜을 긋는 중 등) 그대로 둬요 */
function zoomGestures(el, zoomAt, skip = () => false) {
  el.addEventListener('wheel', (e) => {
    if (!(e.ctrlKey || e.metaKey) || skip()) return;
    e.preventDefault();
    const r = el.getBoundingClientRect();
    zoomAt(Math.exp(-e.deltaY * 0.01), e.clientX - r.left, e.clientY - r.top);
  }, { passive: false });
  let d = 0;
  const dist = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  el.addEventListener('touchstart', (e) => { if (e.touches.length === 2 && !skip()) d = dist(e.touches) || 1; }, { passive: true });
  el.addEventListener('touchmove', (e) => {
    if (!d || e.touches.length < 2) return;
    e.preventDefault();
    const r = el.getBoundingClientRect(), n = dist(e.touches) || 1;
    zoomAt(n / d, (e.touches[0].clientX + e.touches[1].clientX) / 2 - r.left, (e.touches[0].clientY + e.touches[1].clientY) / 2 - r.top);
    d = n;
  }, { passive: false });
  const end = (e) => { if (e.touches.length < 2) d = 0; };
  el.addEventListener('touchend', end); el.addEventListener('touchcancel', end);
}
/** 스크롤 칸 안의 내용을 키우는 보기(문서 · 표): 잡은 곳이 제자리에 있게 스크롤을 맞춰요 */
function zoomView(view, { get, set, min = 0.25, max = 4, skip }) {
  const at = (r, cx = view.clientWidth / 2, cy = view.clientHeight / 2) => {
    const z0 = get(), z = clamp(z0 * r, min, max);
    if (z === z0) return;
    const ax = view.scrollLeft + cx, ay = view.scrollTop + cy;
    set(z);
    view.scrollLeft = (ax * z) / z0 - cx; view.scrollTop = (ay * z) / z0 - cy;
  };
  zoomGestures(view, at, skip);
  return zoomBtns((dir) => at(nextZoom(get(), dir) / get()), () => at(1 / get()));
}
const pdfLib = lazy(() => import('/vendor/pdf-lib/pdf-lib.esm.min.js'));
// 펜 · 형광펜 색과 굵기 (PDF 단위 pt) — 마지막에 고른 것을 기억해요
const PEN = {
  pen: { colors: [[0.1, 0.1, 0.12], [0.86, 0.15, 0.15], [0.12, 0.38, 0.9], [0.1, 0.6, 0.32], [0.95, 0.52, 0.1]], widths: [0.8, 1.6, 3.2], alpha: 1 },
  hl: { colors: [[1, 0.85, 0.1], [0.45, 0.9, 0.35], [1, 0.5, 0.72], [0.35, 0.8, 1]], widths: [7, 12, 20], alpha: 0.4 },
  note: { colors: [[1, 0.85, 0.3], [0.55, 0.85, 0.4], [1, 0.6, 0.75], [0.5, 0.75, 1], [1, 0.6, 0.25]] }, // 메모 아이콘 색
};
const penPick = { pen: { c: 1, w: 1 }, hl: { c: 0, w: 1 }, note: { c: 0 } };
const PEN_KEY = 'outliner.pdfpen';
{ const v = readJson(PEN_KEY, {}); for (const k of ['pen', 'hl', 'note']) Object.assign(penPick[k], v[k]); }
const penStyle = (kind) => { const P = PEN[kind], q = penPick[kind]; return { color: P.colors[q.c] ?? P.colors[0], width: P.widths[q.w] ?? P.widths[1], alpha: P.alpha }; };
const rgbCss = (c) => `rgb(${c.map((v) => Math.round(v * 255)).join(',')})`;
/** 펜 막대의 색 · 굵기 단추 (PDF · 문서 · 이미지): box에 kind('pen' · 'hl' · 'note' | null이면 숨김)의 고르기를 그려요
 *  changed(): 고르면 — 단추를 다시 그려 주세요 · big: 글자 도구라 굵기를 '글자 크기'로 불러요 */
function penOptions(box, kind, changed, { big = false } = {}) {
  box.hidden = !kind;
  if (!kind) return;
  const P = PEN[kind], q = penPick[kind];
  const button = (cls, label, on, pick) => {
    const b = mk('button', cls); b.type = 'button'; b.setAttribute('aria-pressed', on); b.setAttribute('aria-label', label);
    b.onclick = () => { pick(); writeJson(PEN_KEY, penPick); changed(); };
    return b;
  };
  const sizes = big ? [txt('app.markup.small'), txt('app.markup.medium'), txt('app.markup.large')] : [txt('app.markup.thin'), txt('app.markup.medium'), txt('app.markup.thick')];
  box.replaceChildren(
    ...P.colors.map((c, i) => {
      const b = button('att-swatch', txt('app.markup.color_n', { v1: i + 1 }), q.c === i, () => { q.c = i; });
      b.style.setProperty('--c', rgbCss(c)); b.title = txt('app.markup.color');
      return b;
    }),
    ...(P.widths || []).map((_, i) => {
      const b = button('att-btn att-ico att-width', sizes[i], q.w === i, () => { q.w = i; });
      const dot = mk('span', 'att-dot'), px = kind === 'hl' ? 5 + i * 3 : 2 + i * 2.5;
      Object.assign(dot.style, { width: `${px}px`, height: `${px}px`, background: rgbCss(P.colors[q.c] ?? P.colors[0]) });
      b.append(dot); b.title = b.getAttribute('aria-label');
      return b;
    }),
  );
}
// ---- 북마크 저장소: 파일 주소 → [{ id, name, … }], 종류마다 DB(plugin_data 'core')의 한 칸 ----
// PDF: { page, r: [x, y, w, h] (페이지 기준 0~1) } → 링크 …/?pdf=파일&p=쪽&r=영역&n=항목#보던 화면
// Word 문서: PDF와 같은 모양 (그려진 쪽 기준) → 링크 …/?doc=파일&p=쪽&r=영역&n=항목#보던 화면
// 엑셀: { s: 시트 이름, c: 'B3:D9' } → 링크 …/?sheet=파일&s=시트&c=범위&n=항목#보던 화면
// 이미지: { r: [x, y, w, h] (이미지 기준 0~1) } → …/?img=파일&r=영역#보던 화면
// 오디오 · 영상: { t: 초 } → …/?media=파일&t=초&n=항목#보던 화면
// 바뀌면 문서에 이벤트(pdfmarks · imgmarks · mediamarks)를 보내요 → 목록 · 영역 상자 · 위치 막대 눈금을 다시 그려요
const markStore = (key, event, shape) => ({ key, event, shape, ...coreMap(key, { event, failed: (message) => txt('app.markup.mark_save_failed', { message }) }) });
const num = (v) => (v === null || v === '' || !Number.isFinite(+v) ? null : +v);
const rect = (r) => (Array.isArray(r) && r.length === 4 && r.every((x) => num(x) != null) ? r.map(Number) : null);
/** 종류별 저장소. shape(m): 밖에서 온 북마크(가져오기 · 파일에 담긴 것)를 이 종류의 모양으로 — 맞지 않으면 null */
const MARKS = {
  pdf: markStore('pdf_marks', 'pdfmarks', (m) => (rect(m?.r) && num(m.page) >= 1 ? { page: Math.round(+m.page), r: rect(m.r) } : null)),
  sheet: markStore('sheet_marks', 'sheetmarks', (m) => (typeof m?.s === 'string' && /^[A-Z]{1,3}\d+(:[A-Z]{1,3}\d+)?$/.test(m?.c || '') ? { s: m.s, c: m.c } : null)), // 엑셀: 시트 이름 · 칸 범위('B3:D9')
  doc: markStore('doc_marks', 'docmarks', (m) => (rect(m?.r) && num(m.page) >= 1 ? { page: Math.round(+m.page), r: rect(m.r) } : null)), // Word 문서: 쪽 · 영역 (PDF와 같은 모양)
  img: markStore('img_marks', 'imgmarks', (m) => (rect(m?.r) ? { r: rect(m.r) } : null)),
  media: markStore('media_marks', 'mediamarks', (m) => (num(m?.t) >= 0 ? { t: Math.round(+m.t * 10) / 10 } : null)),
};
const newMarkId = () => `m${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
/** 북마크 더하기 · 이름 고치기 · 지우기 (저장까지) */
function addMark(kind, url, m) {
  const S = MARKS[kind], full = { id: newMarkId(), ...m };
  S.map.set(url, [...(S.map.get(url) || []), full]); S.save();
  return full;
}
/** 북마크 고치기: patch = { name?, t? … } */
function updateMark(kind, url, id, patch) {
  const S = MARKS[kind];
  S.map.set(url, (S.map.get(url) || []).map((x) => (x.id === id ? { ...x, ...patch } : x))); S.save();
}
function removeMark(kind, url, id) {
  const S = MARKS[kind], l = (S.map.get(url) || []).filter((x) => x.id !== id);
  if (l.length) S.map.set(url, l); else S.map.delete(url);
  S.save();
}
/** 북마크 영역 상자를 고칠 수 있게: 상자를 끌면 옮기고, 모서리 · 변 손잡이를 끌면 크기를 바꿔요 (0~1 밖으로는 안 나가요 · 화면에서 8픽셀보다 작아지지 않아요)
 *  el: 상자(.att-pdfmark) · m: 북마크 { id, r } · size(): 0~1 공간의 화면 크기 [가로, 세로] 픽셀 · place(r): 끄는 동안 상자 자리 · active(): 지금 고칠 수 있나 · save(r): 놓았을 때 (바뀌었으면) */
const MARK_HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
function editableMark(el, m, { size, place, active = () => true, save }) {
  el.classList.add('editable'); el.title = txt('app.markup.mark_drag');
  for (const d of MARK_HANDLES) { const h = mk('i', `att-markh ${d}`); h.dataset.d = d; el.append(h); }
  el.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || !active()) return;
    e.preventDefault(); e.stopPropagation();
    const d = e.target.dataset?.d || '', [W, H] = size(), r0 = [...m.r], x0 = e.clientX, y0 = e.clientY;
    const mw = 8 / W, mh = 8 / H;
    let r = r0;
    el.classList.add('moving');
    const mv = (ev) => {
      const dx = (ev.clientX - x0) / W, dy = (ev.clientY - y0) / H;
      let [x, y, w, h] = r0, x2 = x + w, y2 = y + h;
      if (!d) { x = clamp(x + dx, 0, 1 - w); y = clamp(y + dy, 0, 1 - h); x2 = x + w; y2 = y + h; } else {
        if (d.includes('w')) x = clamp(x + dx, 0, x2 - mw);
        if (d.includes('e')) x2 = clamp(x2 + dx, x + mw, 1);
        if (d.includes('n')) y = clamp(y + dy, 0, y2 - mh);
        if (d.includes('s')) y2 = clamp(y2 + dy, y + mh, 1);
      }
      r = [x, y, x2 - x, y2 - y]; place(r);
    };
    const up = () => {
      el.classList.remove('moving');
      const nr = r.map((v) => Math.round(v * 10000) / 10000);
      if (nr.some((v, i) => v !== r0[i])) save(nr); // 링크는 북마크 id로 열어서 그대로 맞아요
    };
    dragPointer({ move: mv, up });
  });
  return el;
}
/** 북마크 목록을 보기 왼쪽 칸으로: [목록 | 보기]를 한 줄에 (목록은 북마크 단추로 켜고 끄기 — hidden) → 카드에 보기 대신 넣을 칸 */
function markSide(panel, view) { const row = mk('div', 'att-markside'); row.append(panel, view); return row; }
/** 퍼센트로 자리 잡는 상자 (PDF · Word 쪽 안) */
const placePct = (el, r) => Object.assign(el.style, { left: `${r[0] * 100}%`, top: `${r[1] * 100}%`, width: `${r[2] * 100}%`, height: `${r[3] * 100}%` });
/** 파일이 새 파일로 바뀔 때(편집 · 마크업 저장) 북마크를 함께 옮겨요 (같은 id는 하나만) */
function copyMarks(kind, from, to) {
  const S = MARKS[kind], src = S.map.get(from) || [], cur = S.map.get(to) || [];
  const add = src.filter((m) => !cur.some((x) => x.id === m.id));
  if (!add.length) return;
  S.map.set(to, [...cur, ...add]); S.save();
}
const { map: pdfMarks, load: loadPdfMarks, save: savePdfMarks } = MARKS.pdf;
const { map: imgMarks, load: loadImgMarks, save: saveImgMarks } = MARKS.img;
const { map: mediaMarks, load: loadMediaMarks } = MARKS.media;
// 마크업한 이미지: 저장한 이미지 주소 → { base: 원본 주소, layers: [{ id, name, hidden?, items }] (원본 픽셀 좌표) } — 다시 마크업하면 원본 위에 레이어를 하나하나 고칠 수 있어요
//   (layers: 레이어마다 (imglayers.js) · marks: 예전 모양)
const { map: imgInk, load: loadImgInk, save: saveImgInk } = coreMap('img_ink', { valid: (v) => v?.base && (Array.isArray(v.layers) || Array.isArray(v.marks)), failed: (message) => txt('app.markup.history_save_failed', { message }) });

export { nextZoom, zoomBtns, zoomGestures, zoomView, pdfLib, PEN, penOptions, penPick, penStyle, rgbCss, MARKS, addMark, updateMark, editableMark, placePct, markSide, removeMark, copyMarks, pdfMarks, loadPdfMarks, savePdfMarks, imgMarks, loadImgMarks, saveImgMarks, mediaMarks, loadMediaMarks, imgInk, loadImgInk, saveImgInk };
