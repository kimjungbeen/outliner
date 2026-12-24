// PDF 파일 다루기 (화면 없이): PDF.js 불러오기 · 열기(같은 파일은 한 번) · 쪽마다의 글 · 노트 PDF 만들기 · pdf-lib 주석 쓰기
// 보는 카드는 pdf.js, 여기는 카드 · 찾기 · note 플러그인이 같이 써요
import { fileText } from './filetext.js';
import { lazy } from './kit/async.js';
import { smoothSegs } from './kit/geom.js';
import { pdfLib } from './markup.js';
import { txt } from './text.js';

const pdfDocs = new Map();
const PDFJS = '/vendor/pdfjs/';
const pdfProg = new Map(); // 파일 주소 → 받는 중 진행을 들을 함수들 (같은 PDF를 여러 카드가 열 때)
const pdfjs = lazy(async () => { const m = await import(PDFJS + 'pdf.mjs'); m.GlobalWorkerOptions.workerSrc = PDFJS + 'pdf.worker.mjs'; return m; });
/** PDF 열기 (같은 파일은 한 번만 받아요). onProgress(받은 바이트, 전체) — 큰 파일을 받는 동안 */
function loadPdf(url, onProgress = null) {
  if (onProgress) (pdfProg.get(url) ?? pdfProg.set(url, new Set()).get(url)).add(onProgress);
  if (!pdfDocs.has(url)) pdfDocs.set(url, pdfjs().then((m) => {
    const task = m.getDocument({ url, ...pdfOpts });
    task.onProgress = ({ loaded, total }) => { for (const fn of pdfProg.get(url) || []) fn(loaded, total); };
    return task.promise.finally(() => pdfProg.delete(url));
  }));
  return pdfDocs.get(url);
}
// ---- 노트 PDF: 줄 노트 · 모눈 · 점 · 빈 종이 (선은 벡터라 확대해도 선명) — note 플러그인과 PDF 편집의 '쪽 추가'가 같이 써요 ----
// 종이 종류는 PDF 키워드(outliner-note:종류)에 남겨, 쪽을 더할 때 같은 종이로 이어져요
const NOTE_SIZES = { portrait: [595.28, 841.89], landscape: [841.89, 595.28], square: [700, 700] }; // A4 세로 · 가로 (pt)
function drawNotePage(L, pd, paper, w, h) {
  const p = pd.addPage([w, h]), mm5 = 14.173, rgb = (c) => L.rgb(...c);
  p.drawRectangle({ x: 0, y: 0, width: w, height: h, color: rgb([1, 0.992, 0.973]) });
  const line = (x1, y1, x2, y2, c, t) => p.drawLine({ start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness: t, color: rgb(c) });
  if (paper === 'lined') { // 8mm 줄 · 왼쪽 여백 선
    const S = 22.68;
    for (let y = h - S * 3; y > S; y -= S) line(0, y, w, y, [0.79, 0.84, 0.91], 0.8);
    line(S * 2.6, 0, S * 2.6, h, [0.94, 0.7, 0.7], 0.8);
  } else if (paper === 'grid') { // 5mm 칸 · 2cm마다 조금 진하게
    for (let i = 1, x = mm5; x < w; i++, x += mm5) line(x, 0, x, h, i % 4 ? [0.88, 0.91, 0.94] : [0.76, 0.81, 0.87], 0.5);
    for (let i = 1, y = h - mm5; y > 0; i++, y -= mm5) line(0, y, w, y, i % 4 ? [0.88, 0.91, 0.94] : [0.76, 0.81, 0.87], 0.5);
  } else if (paper === 'dot') { // 5mm 점
    for (let y = h - mm5; y > 0; y -= mm5) for (let x = mm5; x < w; x += mm5) p.drawCircle({ x, y, size: 0.75, color: rgb([0.68, 0.73, 0.8]) });
  }
  return p;
}
/** 노트 PDF 바이트: { paper: lined|grid|dot|blank, size: portrait|landscape|square, pages } */
async function notePdf({ paper = 'lined', size = 'portrait', pages = 1 } = {}) {
  const L = await pdfLib(), pd = await L.PDFDocument.create(), [w, h] = NOTE_SIZES[size] || NOTE_SIZES.portrait;
  for (let i = 0; i < Math.max(1, Math.min(200, pages)); i++) drawNotePage(L, pd, paper, w, h);
  pd.setTitle(txt('app.pdfdoc.note')); pd.setKeywords([`outliner-note:${paper}`]);
  return pd.save();
}
/** 쪽 하나의 PDF.js 글(getTextContent) → 이은 글 + 글 조각마다 그 글의 어디인지 (뷰어 찾기 · 여러 PDF 찾기가 같이 써요)
 *  줄은 띄어 잇고, 줄 사이가 글자 높이의 1.8배보다 벌어지면 문단이 바뀐 걸로 보고 '\n'으로 나눠요 (여러 PDF 찾기가 문단째 보여줘요) */
function joinText(tc) {
  let s = '', prevY = null, prevH = 0; const parts = [];
  for (const it of tc.items) {
    if (typeof it.str !== 'string') continue;
    const t = it.transform, h = it.height || Math.hypot(t[2], t[3]) || 10;
    if (it.str.trim()) {
      if (prevY != null && s && !s.endsWith('\n') && Math.abs(t[5] - prevY) > Math.max(h, prevH) * 1.8) s = s.replace(/ $/, '') + '\n';
      prevY = t[5]; prevH = h;
    }
    parts.push({ a: s.length, b: s.length + it.str.length, it, font: tc.styles?.[it.fontName]?.fontFamily || 'sans-serif' }); s += it.str;
    if (it.hasEOL && !s.endsWith(' ') && !s.endsWith('-')) s += ' '; // 줄 끝은 띄어 이어요 (줄을 넘는 낱말 · 문장도 찾게)
  }
  return { s, parts };
}
const TEXT_BATCH = 8; // 쪽을 이만큼씩 한꺼번에 요청해요 (하나씩 기다리면 큰 PDF가 오래 걸려요)
/** PDF의 쪽마다 글 → ['1쪽 글', …] (그림만 있는 쪽은 ''). 화면에 연 PDF면 그 문서를 그대로 읽어요 */
const pdfText = fileText(async (url) => {
  const m = await pdfjs(), open = pdfDocs.get(url);
  const d = open ? await open : await m.getDocument({ url, ...pdfOpts }).promise, out = [];
  try {
    for (let k = 1; k <= d.numPages; k += TEXT_BATCH) {
      const ks = Array.from({ length: Math.min(TEXT_BATCH, d.numPages - k + 1) }, (_, i) => k + i);
      out.push(...await Promise.all(ks.map(async (n) => joinText(await (await d.getPage(n)).getTextContent()).s)));
    }
  } finally { if (!open) d.destroy(); }
  return out;
});
const pdfOpts = { cMapUrl: PDFJS + 'cmaps/', cMapPacked: true, standardFontDataUrl: PDFJS + 'standard_fonts/' };
const annotNum = (id) => parseInt(String(id), 10); // pdf.js 주석 id "12R" → PDF 객체 번호 12

// ---- 주석 쓰기 (pdf-lib): 저장할 때 원본 PDF에 펜 · 형광펜 · 메모 · 글자를 넣고 빼요 ----
const annotsOf = (pd, L, i) => {
  const node = pd.getPage(i).node;
  let a = node.lookup(L.PDFName.of('Annots'));
  if (!a) { a = pd.context.obj([]); node.set(L.PDFName.of('Annots'), a); }
  return a;
};
function findAnnot(pd, i, id) {
  const a = pd.getPage(i).node.Annots(), want = annotNum(id);
  for (let j = 0; a && j < a.size(); j++) { const r = a.get(j); if (r?.objectNumber === want) return pd.context.lookup(r); }
  return null;
}
function removeAnnot(pd, i, id) {
  const a = pd.getPage(i).node.Annots(), want = annotNum(id);
  for (let j = a ? a.size() - 1 : -1; j >= 0; j--) if (a.get(j)?.objectNumber === want) a.remove(j);
}
const addAnnot = (pd, L, i, dict) => {
  const ref = pd.context.register(pd.context.obj({ Type: 'Annot', F: 4, T: L.PDFHexString.fromText('outliner'), M: L.PDFString.fromDate(new Date()), ...dict }));
  annotsOf(pd, L, i).push(ref);
};
/** 펜 · 형광펜 자국 → Ink 주석 (다른 PDF 앱에서도 똑같이 보이게 모양(AP)도 함께 넣어요) */
function addInk(pd, L, i, pts, st) {
  const pad = st.width;
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const rect = [Math.min(...xs) - pad, Math.min(...ys) - pad, Math.max(...xs) + pad, Math.max(...ys) + pad];
  const n = (v) => +v.toFixed(2);
  let cp = null; // 화면과 같은 부드러운 곡선 (2차 곡선 → PDF의 3차 곡선)
  const path = smoothSegs(pts).map(([t, a, b]) => {
    if (t !== 'Q') { cp = a; return `${n(a[0])} ${n(a[1])} ${t === 'M' ? 'm' : 'l'}`; }
    const c1 = [cp[0] + (2 / 3) * (a[0] - cp[0]), cp[1] + (2 / 3) * (a[1] - cp[1])], c2 = [b[0] + (2 / 3) * (a[0] - b[0]), b[1] + (2 / 3) * (a[1] - b[1])];
    cp = b;
    return `${n(c1[0])} ${n(c1[1])} ${n(c2[0])} ${n(c2[1])} ${n(b[0])} ${n(b[1])} c`;
  }).join(' ');
  const content = `/GS0 gs ${st.color.join(' ')} RG ${st.width} w 1 J 1 j ${path} S`;
  const ap = pd.context.register(pd.context.stream(content, {
    Type: 'XObject', Subtype: 'Form', BBox: rect,
    Resources: { ExtGState: { GS0: { Type: 'ExtGState', CA: st.alpha, ...(st.alpha < 1 ? { BM: 'Multiply' } : {}) } } },
  }));
  addAnnot(pd, L, i, { Subtype: 'Ink', Rect: rect, InkList: [pts.flatMap(([x, y]) => [n(x), n(y)])], C: st.color, CA: st.alpha, BS: { W: st.width }, AP: { N: ap } });
}
/** 저장: 원본 PDF에 ops를 차례로 적용 → 바이트 */

export { pdfjs, pdfDocs, PDFJS, loadPdf, pdfText, joinText, NOTE_SIZES, drawNotePage, notePdf, pdfOpts, annotNum, annotsOf, findAnnot, removeAnnot, addAnnot, addInk };
