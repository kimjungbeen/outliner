// 이미지 거리 재기 (축척) — 마크업(imgview.js)의 두 도구예요. 그린 것은 다른 마크업처럼 레이어(imglayers.js)의 한 항목이에요:
//   ① 기준선 { t: 'ref', a, b, value, unit } — 레이어마다 하나. 길이를 아는 두 점(축척 막대 · 문 폭 · 자)을 이어 긋고 실제 길이를 적어요 (5 m · 30cm · 2 km · 10 ft)
//      그 레이어에 새로 그으면 원래 기준선을 바꿔요
//   ② 재기 { t: 'path', pts, closed? } — 두 점을 이어 그으면 새 경로, 같은 레이어 기준선으로 실제 거리가 선 위에 나와요 (Shift: 가로 · 세로 · 45°로).
//      기준선이 없는 레이어에서는 선만 보여요. 고른 경로는 빈 곳을 누를 때마다 점이 이어 붙어 꺾인 경로가 되고, 합이 끝점에 나와요
//   ③ 고치기: 점을 끌어 옮기고, 선 가운데를 끌면 점을 새로 넣어요. 고른 점 · 경로는 Delete로 (Alt+누르기: 그 점을 바로) 지워요 · ⌘Z는 마크업 되돌리기
//      기준선 끝점도 끌어 고칠 수 있어요 (길이는 그대로, 축척이 다시 맞춰져요)
//   ④ 넓이: 점이 셋 이상인 경로의 첫 점을 누르면 닫혀서(폐회로) 넓이 · 둘레가 나와요. 닫힌 경로의 첫 점을 다시 누르면 열려요
// 좌표는 이미지 픽셀, 선 굵기는 이미지 크기에 비례(unit) — 같은 목록(shapes)을 SVG와 캔버스에 그려요.
// 길이 · 넓이 글은 화면에서 확대 비율과 상관없이 같은 크기예요. 저장 · 내보낸 그림에는 이미지 크기에 비례한 크기로 들어가요 (BURN_TEXT).
import { toast } from './base.js';
import { askText } from './dialog.js';
import { dragPointer } from './kit/drag.js';
import { clamp, nearPolyline } from './kit/geom.js';
import { txt } from './text.js';

const SVG = 'http://www.w3.org/2000/svg';
const METRIC = { mm: 0.001, cm: 0.01, m: 1, km: 1000 }; // 미터 단위는 길이에 맞게 바꿔 보여요 (0.05 km → 50 m)

/** '5 m' · '30cm' · '1,200 ft' · '7' → { value, unit } | null */
export function parseLength(s) {
  const m = /^\s*([\d.,]+)\s*([^\d\s.,][^\s]*)?\s*$/.exec(String(s ?? ''));
  const value = m && Number(m[1].replace(/,/g, ''));
  return value > 0 ? { value, unit: (m[2] || '').trim() } : null;
}
/** 값 → 보기 좋은 글 (유효숫자 3자리, 미터 단위는 알맞은 단위로) */
export function formatLength(value, unit) {
  const k = METRIC[unit.toLowerCase()];
  if (k) {
    const meters = value * k;
    [value, unit] = meters >= 1000 ? [meters / 1000, 'km'] : meters >= 1 ? [meters, 'm'] : meters >= 0.01 ? [meters * 100, 'cm'] : [meters * 1000, 'mm'];
  }
  const digits = value >= 100 ? 0 : value >= 10 ? 1 : 2;
  return `${value.toFixed(digits).replace(/\.(\d*?)0+$/, '.$1').replace(/\.$/, '')}${unit ? ` ${unit}` : ''}`;
}
const dist = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
/** Shift: 가로 · 세로 · 45°로 */
const snap = (a, b) => {
  const dx = b[0] - a[0], dy = b[1] - a[1], ang = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4), d = Math.hypot(dx, dy);
  return [a[0] + Math.cos(ang) * d, a[1] + Math.sin(ang) * d];
};

/** 점 p에서 선분 ab까지 거리 · 가장 가까운 자리 */
function toSeg(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy;
  const t = L ? clamp(((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L, 0, 1) : 0;
  const q = [a[0] + t * dx, a[1] + t * dy];
  return { d: dist(p, q), q };
}
/** 경로 길이 (닫힌 경로는 둘레 — 끝점에서 첫 점까지 포함) */
const pathLen = (pts, closed) => pts.slice(1).reduce((n, p, i) => n + dist(pts[i], p), 0) + (closed ? dist(pts[pts.length - 1], pts[0]) : 0);
/** 닫힌 경로의 넓이 (px², 신발끈 공식) · 무게중심 (글 자리) */
export function polyArea(pts) {
  let a = 0, cx = 0, cy = 0;
  pts.forEach((p, i) => { const q = pts[(i + 1) % pts.length], c = p[0] * q[1] - q[0] * p[1]; a += c; cx += (p[0] + q[0]) * c; cy += (p[1] + q[1]) * c; });
  if (!a) return { area: 0, c: pts[0] };
  return { area: Math.abs(a / 2), c: [cx / (3 * a), cy / (3 * a)] };
}
/** 넓이 → 보기 좋은 글 (미터 단위는 mm² · cm² · m² · km² 중 알맞게, 그 밖의 단위는 ft² 처럼) */
export function formatArea(value, unit) {
  const k = METRIC[unit.toLowerCase()];
  if (k) {
    const m2 = value * k * k;
    [value, unit] = m2 >= 1e6 ? [m2 / 1e6, 'km'] : m2 >= 0.01 ? [m2, 'm'] : m2 >= 1e-4 ? [m2 * 1e4, 'cm'] : [m2 * 1e6, 'mm'];
  }
  const digits = value >= 100 ? 0 : value >= 10 ? 1 : 2;
  return `${value.toFixed(digits).replace(/\.(\d*?)0+$/, '.$1').replace(/\.$/, '')}${unit ? ` ${unit}²` : ''}`;
}
const round = (p) => [Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10];
const isPath = (m) => m?.t === 'path' && Array.isArray(m.pts) && m.pts.length >= 2;
const isRef = (m) => m?.t === 'ref' && Array.isArray(m.a) && Array.isArray(m.b);
/** 레이어의 기준선 (없으면 null) · 1 px = 몇 (단위) */
export const refOf = (L) => L?.items?.find(isRef) || null;
const perOf = (r) => (r && dist(r.a, r.b) > 0 ? r.value / dist(r.a, r.b) : 0);
// 저장한 그림과 화면이 같은 색 (테마를 따르지 않아요)
const COLOR = { meas: '#ff3b30', ref: '#0a7cff', fill: 'rgba(255,59,48,0.12)', fillSel: 'rgba(255,59,48,0.2)', text: '#1d1d1f', halo: '#ffffff' };

/** 레이어 하나의 기준선 · 재기 경로 → 그릴 것 목록. 선 { pts, closed, kind: 'ref' | 'meas', sel } · 글 { text, x, y, size, part }
 *  u: 이미지 크기 단위 (굵기 · 글 크기) · sel: 고른 것 (고른 경로는 마디마다 길이도 — 화면에서만) */
export function shapes(L, u, sel = null, t = u) {
  const out = [], r = refOf(L), per = perOf(r);
  const len = (px) => (per ? formatLength(px * per, r.unit) : '');
  const label = (x, y, text, size = 12, part = false) => { if (text) out.push({ text, x, y: y - 8 * t, size: size * t, part }); };
  for (const [i, m] of (L?.items || []).entries()) {
    if (isRef(m)) {
      out.push({ pts: [m.a, m.b], kind: 'ref', sel: !!sel?.ref });
      label((m.a[0] + m.b[0]) / 2, (m.a[1] + m.b[1]) / 2, txt('app.imgmeasure.base_of', { formatLength: formatLength(m.value, m.unit) }));
      continue;
    }
    if (!isPath(m)) continue;
    const pts = m.pts, closed = !!m.closed && pts.length >= 3, on = sel?.i === i;
    out.push({ pts, closed, kind: 'meas', sel: on });
    const total = len(pathLen(pts, closed));
    if (pts.length === 2) { label((pts[0][0] + pts[1][0]) / 2, (pts[0][1] + pts[1][1]) / 2, total); continue; }
    if (on && per) for (let j = 1; j <= (closed ? pts.length : pts.length - 1); j++) { const a = pts[j - 1], b = pts[j % pts.length]; label((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, len(dist(a, b)), 10, true); }
    if (closed) {
      const { area, c } = polyArea(pts);
      if (per) { label(c[0], c[1], formatArea(area * per * per, r.unit), 14); label(c[0], c[1] + 16 * t, txt('app.imgmeasure.perimeter', { formatLength: total }), 10, true); }
      continue;
    }
    const e = pts[pts.length - 1]; label(e[0], e[1] - 4 * t, total);
  }
  return out;
}
const HALO = 3.5; // 글 테두리 (바탕색) 굵기
const BURN_TEXT = 2 / 3; // 저장 · 내보내기: 글 단위 = 이미지 단위 × 이만큼 (긴 변 700 px 그림에서 길이 글 8 px)
const lineW = (s, u) => (s.sel ? 3 : 2) * u;
/** 목록 → SVG (g 안에) */
function toSvg(g, list, u, t) {
  for (const s of list) {
    if (s.pts) {
      const e = el(s.closed ? 'polygon' : 'polyline', { points: s.pts.map((p) => p.join(',')).join(' '), class: `${s.kind}${s.sel ? ' sel' : ''}`,
        stroke: COLOR[s.kind], 'stroke-width': lineW(s, u), fill: s.closed ? (s.sel ? COLOR.fillSel : COLOR.fill) : 'none' });
      if (s.kind === 'ref') e.setAttribute('stroke-dasharray', `${6 * u} ${4 * u}`);
      g.append(e);
    } else {
      const e = el('text', { x: s.x, y: s.y, 'font-size': s.size, 'stroke-width': HALO * t, 'text-anchor': 'middle', fill: COLOR.text, stroke: COLOR.halo, class: s.part ? 'part' : '' });
      e.textContent = s.text; g.append(e);
    }
  }
}
/** 목록 → 캔버스 (저장 · 내보내기) */
function toCanvas(g, list, u, t, font) {
  for (const s of list) {
    g.save();
    if (s.pts) {
      g.beginPath(); s.pts.forEach((p, j) => (j ? g.lineTo(...p) : g.moveTo(...p)));
      if (s.closed) { g.closePath(); g.fillStyle = COLOR.fill; g.fill(); }
      g.strokeStyle = COLOR[s.kind]; g.lineWidth = lineW(s, u); g.lineCap = g.lineJoin = 'round';
      if (s.kind === 'ref') g.setLineDash([6 * u, 4 * u]);
      g.stroke();
    } else {
      g.font = `${s.part ? 500 : 600} ${s.size}px ${font}`; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
      g.lineWidth = HALO * t; g.lineJoin = 'round'; g.strokeStyle = COLOR.halo; g.strokeText(s.text, s.x, s.y);
      if (s.part) g.globalAlpha = 0.85;
      g.fillStyle = COLOR.text; g.fillText(s.text, s.x, s.y);
    }
    g.restore();
  }
}
function el(tag, attrs) { const e = document.createElementNS(SVG, tag); for (const [k, v] of Object.entries(attrs)) if (v !== '') e.setAttribute(k, v); return e; }

/** 도구 둘(기준선 · 재기). stage: 이미지 칸 · imgPt(e): 화면 → 이미지 픽셀 · scale(): 확대 배율 · unit(): 이미지 크기 단위
 *  layer(): 지금 레이어 { items } · remember(): 바꾸기 직전 (마크업 되돌리기) · repaint(): 다시 그리기 · done(): 바꾼 뒤 (다시 그리기 · 저장 단추)
 *  toTool(name): 도구 바꾸기 (기준선을 맞추면 재기로) · refocus(): 창으로 커서 */
export function makeMeasure({ stage, imgPt, scale, unit, layer, remember, repaint, done, toTool, refocus }) {
  const svg = el('svg', { class: 'imgview-ink imgview-meas' }); // 점 손잡이 · 긋는 중인 선: 화면에서 같은 크기 (그림에는 안 들어가요)
  let mode = null, live = null, hover = null;
  /** 고른 것: { ref: true } 기준선 · { i } 항목 i (재기 경로) — pt: 고른 점 (없으면 경로 전체) */
  let sel = null;
  const items = () => layer()?.items || [];
  const pathAt = (i) => (isPath(items()[i]) ? items()[i] : null);
  const ref = () => refOf(layer());

  /** 손잡이 · 긋는 중인 선 · 이을 자리 (지금 레이어만) */
  function overlay() {
    svg.replaceChildren();
    if (!mode || !layer() || layer().hidden) return;
    const k = 1 / scale(), r = ref();
    const dot = (p, cls, big) => svg.append(el('circle', { cx: p[0], cy: p[1], r: (big ? 6 : cls.includes('sel') ? 4.5 : 3.5) * k, class: cls }));
    if (r) [r.a, r.b].forEach((p, j) => dot(p, `ref${sel?.ref ? ' sel' : ''}${sel?.ref && sel.pt === j ? ' on' : ''}`, sel?.ref && sel.pt === j));
    items().forEach((m, i) => { if (isPath(m)) m.pts.forEach((p, j) => dot(p, `meas${sel?.i === i ? ' sel' : ''}${sel?.i === i && sel.pt === j ? ' on' : ''}`, sel?.i === i && sel.pt === j)); });
    const cur = sel && !sel.ref && pathAt(sel.i);
    if (cur && !cur.closed && hover && !live && mode === 'measure') { const e = cur.pts[cur.pts.length - 1]; svg.append(el('line', { x1: e[0], y1: e[1], x2: hover[0], y2: hover[1], class: 'meas next' })); }
    if (live) {
      const kind = mode === 'ref' ? 'ref' : 'meas', per = perOf(r), d = dist(live.a, live.b);
      svg.append(el('line', { x1: live.a[0], y1: live.a[1], x2: live.b[0], y2: live.b[1], class: `${kind} live` }));
      const t = kind === 'ref' ? txt('app.imgmeasure.base_line') : per ? formatLength(d * per, r.unit) : '';
      if (t) { const e = el('text', { x: (live.a[0] + live.b[0]) / 2, y: (live.a[1] + live.b[1]) / 2 - 8 * k, 'font-size': 13 * k, 'stroke-width': 4 * k, 'text-anchor': 'middle' }); e.textContent = t; svg.append(e); }
    }
  }
  const paintAll = () => { repaint(); overlay(); };

  async function setRef(a, b) {
    const old = ref();
    refocus();
    const ans = await askText(txt('app.imgmeasure.base_length'), old ? formatLength(old.value, old.unit) : '1 m',
      [{ label: txt('common.cancel'), value: null }, { label: txt('app.imgmeasure.apply'), value: 'ok', primary: true }], txt('app.imgmeasure.length_placeholder'), { select: true, line: true });
    refocus();
    if (!ans || !layer()) return paintAll();
    const len = parseLength(ans.text);
    if (!len) { toast(txt('app.imgmeasure.need_length'), 3000, true); return paintAll(); }
    remember();
    const L = layer(), m = { t: 'ref', a: round(a), b: round(b), value: len.value, unit: len.unit }, at = L.items.findIndex(isRef);
    if (at >= 0) L.items[at] = m; else L.items.push(m); // 레이어마다 하나
    sel = null; done(); toTool('measure');
  }

  /** 누른 자리에 무엇이 있나 → { ref?, i?, pt?, seg? } (점이 선보다 먼저, 고른 경로가 먼저) — 지금 레이어만 */
  function hit(p) {
    const R = 8 / scale(), r = ref(), cands = [];
    items().forEach((m, i) => { if (isPath(m) && mode === 'measure') cands.push({ i, pts: m.pts, closed: !!m.closed }); });
    if (r) cands.push({ ref: true, pts: [r.a, r.b] });
    const isSel = (c) => (c.ref ? sel?.ref : sel && !sel.ref && sel.i === c.i);
    cands.sort((x, y) => isSel(y) - isSel(x));
    let best = null;
    for (const c of cands) c.pts.forEach((q, pt) => { const d = dist(p, q); if (d <= R && (!best || d < best.d)) best = { d, ref: c.ref, i: c.i, pt }; });
    if (best) return best;
    for (const c of cands) for (let j = 1; j <= (c.closed ? c.pts.length : c.pts.length - 1); j++) {
      const { d, q } = toSeg(p, c.pts[j - 1], c.pts[j % c.pts.length]);
      if (d <= 6 / scale() && (!best || d < best.d)) best = { d, ref: c.ref, i: c.i, seg: j, q };
    }
    return best;
  }
  /** 닫힌 경로 안쪽인가 (눌러서 고르기) → 항목 번호 | -1 */
  function inside(p) {
    const its = items();
    for (let i = its.length - 1; i >= 0; i--) {
      const m = its[i]; if (!isPath(m) || !m.closed) continue;
      let inn = false;
      for (let a = 0, b = m.pts.length - 1; a < m.pts.length; b = a++) {
        const [xa, ya] = m.pts[a], [xb, yb] = m.pts[b];
        if ((ya > p[1]) !== (yb > p[1]) && p[0] < (xb - xa) * (p[1] - ya) / (yb - ya) + xa) inn = !inn;
      }
      if (inn) return i;
    }
    return -1;
  }
  /** 고른 열린 경로의 첫 점이면 누를 때 닫혀요 (점이 셋 이상) — 닫힌 경로의 첫 점은 다시 열어요 */
  const closer = (h) => h && !h.ref && h.pt === 0 && sel && !sel.ref && sel.i === h.i && pathAt(h.i)?.pts.length >= 3;
  const ptsOf = (h) => (h.ref ? null : pathAt(h.i).pts);

  /** 끌기 공통: 처음 움직일 때 first() · 움직이면 onMove(점, ev) · 놓으면 onUp(움직였나, ev) */
  function drag(e, onMove, onUp, first = remember) {
    e.preventDefault();
    try { stage.setPointerCapture(e.pointerId); } catch { /* 이미 끝난 손가락 */ }
    const x0 = e.clientX, y0 = e.clientY;
    let moved = false;
    const mv = (ev) => {
      if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 4) return;
      if (!moved) first?.();
      moved = true; onMove(imgPt(ev), ev);
    };
    const up = (ev) => {
      onUp(moved && ev.type !== 'pointercancel', ev);
    };
    dragPointer({ move: mv, up, on: stage });
  }
  /** 점 하나 지우기 (경로에 점이 둘뿐이면 경로째) */
  function removePoint(i, pt) {
    remember();
    const m = pathAt(i);
    if (m.pts.length <= 2) { items().splice(i, 1); sel = null; } else { m.pts.splice(pt, 1); if (m.pts.length < 3) delete m.closed; sel = { i }; }
    done(); overlay();
  }
  function removeSel() {
    if (!sel) return;
    if (sel.ref) { remember(); const L = layer(); L.items = L.items.filter((m) => !isRef(m)); sel = null; done(); return overlay(); }
    if (sel.pt != null) return removePoint(sel.i, sel.pt);
    remember(); items().splice(sel.i, 1); sel = null; done(); overlay();
  }
  /** 점을 끌어 옮기기 — 기준선 점이면 축척이 다시 맞춰져요 (길이는 그대로) */
  function movePoint(e, h) {
    const toggle = closer(h);
    sel = h.ref ? { ref: true, pt: h.pt } : { i: h.i, pt: h.pt };
    paintAll();
    const get = () => { const r = ref(); return h.ref ? [r.a, r.b] : ptsOf(h); };
    drag(e, (p, ev) => {
      const pts = get(), nb = pts[h.pt > 0 ? h.pt - 1 : 1], q = ev.shiftKey && nb ? snap(nb, p) : p;
      if (h.ref) ref()[h.pt ? 'b' : 'a'] = q; else pts[h.pt] = q;
      paintAll();
    }, (moved) => {
      if (!moved && toggle) { // 첫 점을 누르기만 했으면 닫기 · 열기
        remember();
        const m = pathAt(h.i);
        if (m.closed) delete m.closed; else m.closed = true;
        sel = { i: h.i }; done(); return overlay();
      }
      if (!moved) return paintAll();
      if (h.ref) { const r = ref(); r.a = round(r.a); r.b = round(r.b); } else { const pts = get(); pts[h.pt] = round(pts[h.pt]); }
      done(); overlay();
    });
  }

  /** 이미지 위를 누르면 → 처리했으면 true */
  function down(e) {
    if (!mode || e.button !== 0 || !layer()) return false;
    const p = imgPt(e), h = hit(p);
    hover = null;
    // 점: Alt+누르기는 지우기, 아니면 고르고 끌어 옮기기
    if (h && h.pt != null) {
      e.preventDefault();
      if (e.altKey && !h.ref) { removePoint(h.i, h.pt); return true; }
      movePoint(e, h);
      return true;
    }
    // 선: 누르면 그 경로 고르기, 끌면 그 자리에 점을 넣어 옮기기 (기준선은 고르기만)
    if (h && h.seg) {
      sel = h.ref ? { ref: true } : { i: h.i };
      paintAll();
      if (h.ref) { e.preventDefault(); return true; }
      let added = false;
      drag(e, (q) => {
        const pts = pathAt(h.i).pts;
        if (!added) { pts.splice(h.seg, 0, q); added = true; sel = { i: h.i, pt: h.seg }; }
        pts[h.seg] = q; paintAll();
      }, (moved) => {
        if (!moved || !added) return paintAll();
        const pts = pathAt(h.i).pts; pts[h.seg] = round(pts[h.seg]); done(); overlay();
      });
      return true;
    }
    // 빈 곳: 끌면 새 경로(또는 기준선) · 누르기만 하면 고른 경로에 점을 이어 붙여요
    const a = p;
    live = { a, b: a };
    drag(e, (q, ev) => { live.b = ev.shiftKey ? snap(a, q) : q; overlay(); }, (moved, ev) => {
      const line = live; live = null;
      if (!moved || dist(line.a, line.b) * scale() < 6) {
        const cur = mode === 'measure' && sel && !sel.ref && ev.type !== 'pointercancel' && pathAt(sel.i);
        if (cur && !cur.closed) {
          const end = cur.pts[cur.pts.length - 1];
          remember(); cur.pts.push(round(ev.shiftKey ? snap(end, a) : a)); sel = { i: sel.i, pt: cur.pts.length - 1 }; done();
        } else if (mode === 'measure' && inside(a) >= 0) sel = { i: inside(a) }; // 닫힌 경로 안을 누르면 그 경로를 골라요
        else sel = null;
        return paintAll();
      }
      if (mode === 'ref') { overlay(); return setRef(line.a, line.b); }
      remember();
      const its = items(); its.push({ t: 'path', pts: [round(line.a), round(line.b)] });
      sel = { i: its.length - 1, pt: 1 };
      done(); overlay();
    }, null);
    return true;
  }
  // 커서: 점 위는 옮기기, 선 위는 점 넣기 · 고른 경로가 있으면 이을 자리를 미리 보여요
  stage.addEventListener('pointermove', (e) => {
    if (!mode || e.buttons || live || e.pointerType === 'touch' || !layer()) return;
    const p = imgPt(e), h = hit(p);
    stage.dataset.mhit = h ? (closer(h) ? 'close' : h.pt != null ? 'pt' : h.ref ? 'ref' : 'seg') : '';
    const want = closer(h) ? pathAt(h.i).pts[0] : h ? null : p; // 첫 점 위면 닫힐 선을 미리
    if (sel && !sel.ref) { hover = want; overlay(); } else hover = null;
  });
  stage.addEventListener('pointerleave', () => { if (hover) { hover = null; overlay(); } });

  return {
    svg, down, overlay,
    /** 레이어 하나의 기준선 · 경로를 그려요 — cur: 지금 레이어(고른 것을 보여요) */
    draw(g, L, cur) { const t = 1 / scale(); toSvg(g, shapes(L, unit(), cur && mode ? sel : null, t), unit(), t); }, // 글은 화면에서 같은 크기
    /** 저장 · 내보내기: 캔버스에 */
    burn(g, L, font) { const t = unit() * BURN_TEXT; toCanvas(g, shapes(L, unit(), null, t), unit(), t, font); },
    /** 이 레이어에 글이 있나 (확대할 때 다시 그릴지) */
    hasText: (L) => !!L?.items?.some((m) => isRef(m) || isPath(m)),
    /** 지우개: (x, y)에서 d 안쪽인 재기 경로 */
    near: (m, x, y, d) => isPath(m) && nearPolyline(m.closed ? [...m.pts, m.pts[0]] : m.pts, x, y, d + unit()),
    /** 도구: 'ref' | 'measure' | null */
    setMode(m) { mode = m === 'ref' || m === 'measure' ? m : null; live = null; hover = null; sel = null; stage.classList.toggle('measuring', !!mode); if (!mode) stage.dataset.mhit = ''; },
    mode: () => mode,
    /** 상태 줄 글 (도구가 아니면 '') */
    info() {
      if (!mode) return '';
      const r = ref(), per = perOf(r), its = items();
      if (mode === 'ref') return r ? txt('app.imgmeasure.ref_replace', { formatLength: formatLength(r.value, r.unit) }) : txt('app.imgmeasure.base_status');
      if (sel?.ref) return txt('app.imgmeasure.ref_sel');
      if (!r) return txt('app.imgmeasure.need_ref');
      const len = (px) => (per ? formatLength(px * per, r.unit) : `${Math.round(px)} px`);
      const m = sel && pathAt(sel.i);
      if (m) return m.closed && m.pts.length >= 3
        ? txt('app.imgmeasure.area_sel', { n: m.pts.length, formatLength: len(pathLen(m.pts, true)), area: per ? formatArea(polyArea(m.pts).area * per * per, r.unit) : `${Math.round(polyArea(m.pts).area)} px²` })
        : txt('app.imgmeasure.path_sel', { n: m.pts.length, formatLength: len(pathLen(m.pts, false)) });
      const ps = its.filter(isPath), total = ps.reduce((n, x) => n + pathLen(x.pts, !!x.closed), 0);
      return ps.length > 1 ? txt('app.imgmeasure.lines_sum', { n: ps.length, formatLength: len(total) }) : ps.length ? txt('app.imgmeasure.edit_hint') : txt('app.imgmeasure.scale_status', { formatLength: formatLength(r.value, r.unit) });
    },
    /** 키 → 처리했으면 true (Esc: 고른 것 풀기 · Delete: 고른 것 지우기) */
    key(e) {
      if (!mode) return false;
      if ((e.key === 'Delete' || e.key === 'Backspace') && sel) { removeSel(); return true; }
      if (e.key === 'Escape' && sel) { sel = null; hover = null; paintAll(); return true; }
      return false;
    },
    /** 더블클릭: 확대 대신 경로 잇기를 끝내요 → 처리했으면 true */
    dbl() { if (!mode) return false; sel = null; hover = null; paintAll(); return true; },
    /** 이미지 크기가 정해지면 (viewBox를 이미지 픽셀로) */
    size(w, h) { svg.setAttribute('width', w); svg.setAttribute('height', h); svg.setAttribute('viewBox', `0 0 ${w} ${h}`); overlay(); },
    /** 다른 이미지 · 다른 레이어로 · 되돌리기 뒤 */
    reset() { live = null; sel = null; hover = null; overlay(); },
  };
}
