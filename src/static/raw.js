// 카메라 RAW 사진(.CR2 · .CR3 · .NEF · .ARW · .DNG · .RAF · .ORF · .RW2 …) — 보이는 곳은 다른 사진과 같은 이미지 카드 · 이미지 보기예요 (heic.js가 <img>를 rawToJpeg 그림으로 갈아 끼워요)
//   여기는 그 그림을 만드는 일(rawToJpeg)과 이미지 보기의 '보정' 단추로 여는 보정 화면(rawEditor)
// 푸는 일은 LibRaw(vendor/libraw — WebAssembly, 일꾼 안에서)가 해요: 파일 → 선형 16비트 RGB (카메라 화이트밸런스 · 색 행렬까지). 1.4MB라 처음 RAW 사진이 보일 때 한 번
//   화면에는 반 크기로 풀어 긴 변 2400픽셀까지 줄인 것을 써요 (밀대를 끄는 동안은 1200픽셀로 — 빠르게). 내보낼 때만 원래 크기로 다시 풀어요
//   LibRaw가 못 푸는 파일이면 파일 안에 카메라가 넣어 둔 JPEG 미리 보기로 보여 주고 보정해요 (안내가 나와요)
// 보정 화면(라이트룸의 '기본' 패널처럼): 화이트밸런스(촬영 시 · 자동 · 스포이트 · 색온도 · 색조) · 노출 · 대비 · 하이라이트 · 섀도 · 흰색 · 검은색 · 생동감 · 채도 · 비네팅 · 자동 톤
//   자르기 · 돌리기: 90° 돌리기 · 좌우 뒤집기 · 수평 맞추기(각도) · 비율(자유 · 원본 · 1:1 · 4:5 · 3:2 · 4:3 · 16:9) · 자르기 손잡이
//   히스토그램(R · G · B) · 촬영 정보 · 보정 전(\) · 되돌리기(⌘Z · ⇧⌘Z) · 밀대 두 번 누르면 0으로 · Esc 닫기
// 원본 파일은 그대로 (비파괴) — 보정값만 앱에 저장해요 (DB plugin_data 'core' raw_edit: 파일 주소 → 기본과 다른 값). 이미지 카드에는 보정한 그림이 보여요. 내보내기는 JPEG 새 파일로 내려받아요
import { fetchFile } from './attachfile.js';
import { mk, toast } from './base.js';
import { coreMap } from './coremap.js';
import { modalOpen } from './dialog.js';
import { cached, lazy, sleep } from './kit/async.js';
import { saveFile } from './kit/dom.js';
import { dragPointer } from './kit/drag.js';
import { clamp } from './kit/geom.js';
import { safeName } from './kit/text.js';
import { downloadAttachment } from './marks.js';
import { zoomView } from './markup.js';
import { txt } from './text.js';
import { iconBtn } from './icons.js';
import { ASPECTS, DEFAULTS, SLIDERS, autoTone, baseExposure, buildLuts, compact, develop, drawGeom, drawVignette, findJpeg, fitAspect, geometry, normalize, outSize, srgbDec, tiffOrientation, toneless, wbFor } from './rawdev.js';

const LIB = '/vendor/libraw/index.js';
const PREV = 2400, ROUGH = 1200; // 화면용 긴 변 · 끄는 동안
const RAW_LOOK_CON = 0.25; // RAW는 대비 없이 풀려서 기본 대비를 조금 (카메라 JPEG처럼)
/** LibRaw는 함께 쓰는 메모리(shared)로 만들어져서, 그걸 못 만드는 브라우저면 바로 안의 JPEG로 (일꾼이 멈춘 채 기다리지 않게) */
const sharedOk = (() => { try { return !!new WebAssembly.Memory({ initial: 1, maximum: 1, shared: true }); } catch { return false; } })();
const rawLib = lazy(async () => {
  try { if (!sharedOk) throw new Error('shared memory'); return (await import(LIB)).default; } catch (e) { throw new Error(txt('app.raw.load_failed', { v1: e.message || e })); }
});

// 푸는 일은 한 번에 하나만 (한 장에 수백 MB를 써요)
let chain = Promise.resolve();
const queued = (fn) => { const p = chain.then(fn, fn); chain = p.catch(() => {}); return p; };
const fetchBuf = async (url) => (await fetchFile(url)).arrayBuffer();

/** LibRaw로 풀기 → { w, h, data: 선형 16비트 RGB, meta } */
async function decodeRaw(buf, half) {
  const LibRaw = await rawLib();
  return queued(async () => {
    const raw = new LibRaw();
    raw.worker?.addEventListener('error', () => raw.dispose()); // 일꾼이 죽으면 기다리던 일을 오류로
    const stop = setTimeout(() => raw.dispose(), half ? 120000 : 300000); // 고장 난 파일에 일꾼이 멈추면 끊어요 (기다리던 일은 오류로 → 안의 JPEG로)
    try {
      await raw.open(new Uint8Array(buf).slice(), { useCameraWb: true, outputBps: 16, noAutoBright: true, gamm: [1, 1], highlight: 2, halfSize: half, userQual: 3 });
      const meta = await raw.metadata().catch(() => ({}));
      const img = await raw.imageData();
      if (!img?.data?.length || img.colors !== 3) throw new Error(txt('app.raw.no_image'));
      return { w: img.width, h: img.height, data: img.data instanceof Uint16Array ? img.data : new Uint16Array(img.data.buffer), meta };
    } finally { clearTimeout(stop); raw.dispose(); }
  });
}
/** 긴 변이 max 이하가 되게 정수 배로 줄여요 (칸 평균) */
function shrink(src, max) {
  const f = Math.ceil(Math.max(src.w, src.h) / max);
  if (f <= 1) return src;
  const w = Math.floor(src.w / f), h = Math.floor(src.h / f), d = src.data, out = new Uint16Array(w * h * 3), n = f * f;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let r = 0, g = 0, b = 0;
    for (let yy = 0; yy < f; yy++) { let i = ((y * f + yy) * src.w + x * f) * 3; for (let xx = 0; xx < f; xx++, i += 3) { r += d[i]; g += d[i + 1]; b += d[i + 2]; } }
    const o = (y * w + x) * 3; out[o] = r / n; out[o + 1] = g / n; out[o + 2] = b / n;
  }
  return { w, h, data: out };
}
const DEC8 = Uint16Array.from({ length: 256 }, (_, v) => Math.round(srgbDec(v / 255) * 65535));
/** 파일 안 JPEG 미리 보기 → 선형 16비트 (max: 긴 변, 0이면 원래 크기) */
async function decodeJpeg(buf, max) {
  const u8 = new Uint8Array(buf), at = findJpeg(u8);
  if (!at) throw new Error(txt('app.raw.no_preview'));
  let bmp = await createImageBitmap(new Blob([u8.subarray(at[0], at[1])], { type: 'image/jpeg' }));
  const o = tiffOrientation(u8), turn = (o === 6 || o === 8) && bmp.width > bmp.height ? (o === 6 ? 1 : 3) : 0; // 미리 보기에 방향이 안 들었으면 RAW의 방향으로
  const k = max ? Math.min(1, max / Math.max(bmp.width, bmp.height)) : 1;
  const bw = Math.round(bmp.width * k), bh = Math.round(bmp.height * k), w = turn ? bh : bw, h = turn ? bw : bh;
  const c = new OffscreenCanvas(w, h), g = c.getContext('2d');
  g.translate(w / 2, h / 2); g.rotate((turn * Math.PI) / 2); g.drawImage(bmp, -bw / 2, -bh / 2, bw, bh);
  bmp.close(); bmp = null;
  const px = g.getImageData(0, 0, w, h).data, data = new Uint16Array(w * h * 3);
  for (let i = 0, j = 0; i < px.length; i += 4, j += 3) { data[j] = DEC8[px[i]]; data[j + 1] = DEC8[px[i + 1]]; data[j + 2] = DEC8[px[i + 2]]; }
  return { w, h, data };
}

/** 화면용 원본: 파일 주소 → { src, lo, look, meta, fallback } — 한 번 푼 것은 기억해요 (최근 6장) */
const sources = cached(async (url) => {
  const buf = await fetchBuf(url);
  let src, meta = {}, fallback = '';
  try { const r = await decodeRaw(buf, true); meta = r.meta || {}; src = shrink(r, PREV); }
  catch (e) { fallback = String(e?.message || e); src = await decodeJpeg(buf, PREV); }
  const look = fallback ? { base: 1, con: 0 } : { base: baseExposure(src), con: RAW_LOOK_CON };
  return { src, lo: shrink(src, ROUGH), look, meta, fallback };
}, { max: 6 });
const openRaw = (url) => sources.get(url);

// ---- 보정값 저장 (파일 주소 → 기본과 다른 값) ----
const edits = coreMap('raw_edit', { valid: (v) => v && typeof v === 'object', delay: 400, lazy: true, failed: (message) => txt('app.raw.save_failed', { message }) });
function saveEdit(url, s) {
  const c = compact(s);
  if (c) edits.map.set(url, c); else edits.map.delete(url);
  edits.save();
}
const savedEdit = async (url) => { await edits.ready(); return normalize(edits.map.get(url)); };

/** 보정한 그림(src 크기 캔버스) */
function developed(src, s, look, hist = null) {
  const c = new OffscreenCanvas(src.w, src.h), g = c.getContext('2d'), im = g.createImageData(src.w, src.h);
  develop(src, s, buildLuts(s, look), im.data, 0, src.h, hist);
  g.putImageData(im, 0, 0);
  return c;
}
/** 보정 · 자르기까지 한 그림 → 캔버스 (k: 배율) */
function finished(src, s, look, k = 1) {
  const dev = developed(src, s, look), [ow, oh] = outSize(s, src.w, src.h);
  const c = new OffscreenCanvas(Math.max(1, Math.round(ow * k)), Math.max(1, Math.round(oh * k))), g = c.getContext('2d');
  drawGeom(g, dev, s, src.w, src.h, c.width / ow);
  drawVignette(g, s.vig, c.width, c.height);
  return c;
}
/** RAW → 저장된 보정으로 JPEG Blob (긴 변 max 픽셀) — AI 창 · 인쇄용 */
async function rawToJpeg(url, max = 2048) {
  const [{ src, look }, s] = await Promise.all([openRaw(url), savedEdit(url)]);
  const [ow, oh] = outSize(s, src.w, src.h);
  return finished(src, s, look, Math.min(1, max / Math.max(ow, oh))).convertToBlob({ type: 'image/jpeg', quality: 0.9 });
}

/** 원래 크기로 풀어 보정해서 JPEG로 내려받아요 (row마다 나눠서 — 화면이 멈추지 않게) */
async function exportJpeg(url, name, s, look, fallback, onStep) {
  const buf = await fetchBuf(url);
  onStep(txt('app.raw.export_decoding'));
  const src = fallback ? await decodeJpeg(buf, 0) : await decodeRaw(buf, false);
  const luts = buildLuts(s, look), im = new ImageData(src.w, src.h);
  for (let y = 0; y < src.h; y += 256) {
    develop(src, s, luts, im.data, y, Math.min(src.h, y + 256));
    onStep(txt('app.raw.export_progress', { pct: Math.round((100 * y) / src.h) }));
    await sleep();
  }
  src.data = null;
  const dev = new OffscreenCanvas(im.width, im.height);
  dev.getContext('2d').putImageData(im, 0, 0);
  const [ow, oh] = outSize(s, im.width, im.height), out = new OffscreenCanvas(ow, oh), g = out.getContext('2d');
  drawGeom(g, dev, s, im.width, im.height, 1);
  drawVignette(g, s.vig, ow, oh);
  onStep(txt('app.raw.export_saving'));
  const blob = await out.convertToBlob({ type: 'image/jpeg', quality: 0.92 });
  saveFile(blob, `${safeName(name).replace(/\.[a-z0-9]{2,4}$/i, '')}.jpg`);
  return [ow, oh, blob.size];
}

/** 촬영 정보 한 줄 (카메라 · ISO · 셔터 · 조리개 · 초점 거리) */
function shotInfo(m) {
  const out = [];
  const cam = [m.camera_make, m.camera_model].filter(Boolean).join(' ').replace(/^(\S+) \1 /i, '$1 ');
  if (cam) out.push(cam);
  if (m.iso_speed) out.push(`ISO ${Math.round(m.iso_speed)}`);
  if (m.shutter > 0) out.push(m.shutter >= 0.5 ? `${+m.shutter.toFixed(1)}s` : `1/${Math.round(1 / m.shutter)}s`);
  if (m.aperture > 0) out.push(`f/${+m.aperture.toFixed(1)}`);
  if (m.focal_len > 0) out.push(`${Math.round(m.focal_len)}mm`);
  return out.join(' · ');
}

/** RAW 보정 화면 (화면 가득 · 이미지 보기의 '보정' 단추로) — 닫으면 onClose(바꿨나요) */
function rawEditor(f, onClose = () => {}) {
  const card = mk('div', 'att-doc att-raw full raw-ed');
  card.dataset.url = f.url; card.setAttribute('role', 'dialog'); card.setAttribute('aria-label', txt('app.raw.edit'));
  const head = mk('div', 'att-pdfhead');
  const name = mk('span', 'att-name'); name.textContent = txt('app.raw.title', { name: f.name }); name.title = f.name;
  const cropB = iconBtn('crop', txt('app.raw.crop')), beforeB = iconBtn('compare', txt('app.raw.before'));
  const exportB = iconBtn('export', txt('app.raw.export')), downB = iconBtn('download', txt('app.raw.download')), closeB = iconBtn('close', txt('app.raw.close'));
  for (const b of [cropB, beforeB]) b.setAttribute('aria-pressed', 'false');
  downB.onclick = () => downloadAttachment(f.url, f.name);
  const body = mk('div', 'raw-body');
  const view = mk('div', 'att-docview raw-view'); view.tabIndex = 0; view.setAttribute('aria-label', txt('app.raw.view_label'));
  const panel = mk('div', 'raw-panel');
  head.append(name, cropB, beforeB, exportB, downB, closeB);
  const zoomUi = zoomView(view, { get: () => +view.dataset.zoom || 1, set: (z) => { view.dataset.zoom = z; paint(); zoomUi.show(z); } });
  name.after(zoomUi.out, zoomUi.txt, zoomUi.inn);
  body.append(view, panel);
  card.append(head, body);

  const stage = mk('div', 'raw-stage'), canvas = mk('canvas', 'raw-canvas'), cropBox = mk('div', 'raw-crop');
  cropBox.hidden = true;
  for (const h of ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']) { const k = mk('span', `raw-h raw-h-${h}`); k.dataset.h = h; cropBox.append(k); }
  stage.append(canvas, cropBox);

  let R = null, s = normalize(null), before = false, cropping = false, picking = false, rough = false, changed = false;
  let dev = null, devKey = '', mat = null, cropUndo = null;
  const hist = new Uint32Array(768);
  const undo = [], redo = [];

  // ---- 그리기 ----
  const toneKey = (st) => ['temp', 'tint', 'exp', 'con', 'hi', 'sh', 'wh', 'bl', 'vib', 'sat'].map((k) => st[k]).join(',');
  let frameReq = 0;
  const paint = () => { if (!frameReq) frameReq = requestAnimationFrame(() => { frameReq = 0; paintNow(); }); };
  function paintNow() {
    if (!R) return;
    const st = before ? toneless(s) : s, src = rough ? R.lo : R.src, key = `${rough}|${toneKey(st)}`;
    if (key !== devKey) {
      hist.fill(0);
      dev = developed(src, st, R.look, rough ? null : hist);
      devKey = key;
      if (!rough) drawHist();
    }
    const g = geometry(st, src.w, src.h), ow = cropping ? g.fw : g.cw, oh = cropping ? g.fh : g.ch;
    // 칸에 맞춰요 × 사용자가 키운 비율
    const z = +view.dataset.zoom || 1, roomW = Math.max(40, view.clientWidth - 16), roomH = Math.max(40, view.clientHeight - 16);
    const fitK = Math.min(roomW / ow, roomH / oh);
    const cssW = Math.max(1, Math.round(ow * fitK * z)), cssH = Math.max(1, Math.round(oh * fitK * z));
    const dpr = Math.min(devicePixelRatio || 1, Math.sqrt(24e6 / (cssW * cssH))); // 크게 키워도 캔버스는 2400만 픽셀까지
    canvas.style.width = `${cssW}px`; canvas.style.height = `${cssH}px`;
    canvas.width = Math.round(cssW * dpr); canvas.height = Math.round(cssH * dpr);
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    mat = drawGeom(ctx, dev, st, src.w, src.h, canvas.width / ow, cropping);
    mat = { m: mat, scale: src === R.src ? 1 : R.src.w / src.w };
    if (!cropping) drawVignette(ctx, st.vig, canvas.width, canvas.height);
    if (cropping) placeCrop(g);
  }
  function drawHist() {
    const c = panel.querySelector('.raw-hist');
    if (!c) return;
    const g = c.getContext('2d'), W = c.width, H = c.height;
    g.clearRect(0, 0, W, H);
    let mx = 1;
    for (let k = 0; k < 768; k++) if (k % 256 > 1 && k % 256 < 254) mx = Math.max(mx, hist[k]);
    g.globalCompositeOperation = 'lighter';
    ['rgba(255,60,60,.75)', 'rgba(60,220,60,.75)', 'rgba(70,110,255,.85)'].forEach((col, ch) => {
      g.beginPath(); g.moveTo(0, H);
      for (let k = 0; k < 256; k++) g.lineTo((k / 255) * W, H - Math.min(1, Math.sqrt(hist[ch * 256 + k] / mx)) * H);
      g.lineTo(W, H); g.closePath(); g.fillStyle = col; g.fill();
    });
    g.globalCompositeOperation = 'source-over';
  }

  async function draw() {
    view.textContent = txt('app.raw.loading'); view.classList.remove('err');
    try {
      const [r, st] = await Promise.all([openRaw(f.url), savedEdit(f.url)]);
      R = r; s = st;
      view.replaceChildren(stage);
      buildPanel();
      paintNow();
    } catch (e) {
      R = null;
      view.textContent = txt('app.raw.open_failed', { v1: e.message || e });
      view.classList.add('err');
    }
    for (const b of [cropB, beforeB, exportB]) b.disabled = !R;
  }
  for (const b of [cropB, beforeB, exportB]) b.disabled = true;
  new ResizeObserver(() => paint()).observe(view);

  // ---- 보정값 바꾸기 ----
  /** 바꾸고 다시 그려요 — commit이면 되돌리기에 넣고 저장 */
  function set(patch, commit = true) {
    const prev = s;
    s = normalize({ ...s, ...patch });
    if (commit) { undo.push(prev); if (undo.length > 100) undo.shift(); redo.length = 0; saveEdit(f.url, s); changed = true; }
    syncPanel(); paint();
  }
  const step = (from, to) => { if (!from.length) return; to.push(s); s = from.pop(); saveEdit(f.url, s); changed = true; syncPanel(); paint(); };

  // ---- 보정 패널 ----
  const rows = new Map(); // 키 → { input, out }
  let wbSel = null, aspSel = null, pickB = null, lastAuto = null;
  function buildPanel() {
    if (panel.firstChild) return;
    const histC = mk('canvas', 'raw-hist'); histC.width = 256; histC.height = 72;
    const info = mk('div', 'raw-info');
    info.textContent = shotInfo(R.meta); info.hidden = !info.textContent;
    panel.append(histC, info);
    if (R.fallback) { const n = mk('div', 'raw-note'); n.textContent = txt('app.raw.fallback'); n.title = R.fallback; panel.append(n); }
    const group = (key, extra = []) => {
      const sec = mk('section', 'raw-group'), h = mk('div', 'raw-ghead'), t = mk('span'); t.textContent = txt(`app.raw.g_${key}`);
      h.append(t, ...extra); sec.append(h);
      for (const [k, lo, hi, st, grp] of SLIDERS) if (grp === key) sec.append(slider(k, lo, hi, st));
      panel.append(sec); return sec;
    };
    // 화이트밸런스: 촬영 시 · 자동 · 사용자 + 스포이트
    wbSel = mk('select', 'raw-sel'); wbSel.setAttribute('aria-label', txt('app.raw.wb'));
    for (const v of ['shot', 'auto', 'custom']) { const o = mk('option'); o.value = v; o.textContent = txt(`app.raw.wb_${v}`); wbSel.append(o); }
    wbSel.onchange = () => {
      if (wbSel.value === 'shot') set({ temp: 0, tint: 0 });
      else if (wbSel.value === 'auto') { lastAuto = grayWorld(); if (lastAuto) set(lastAuto); }
      else syncPanel();
    };
    pickB = iconBtn('picker', txt('app.raw.picker')); pickB.setAttribute('aria-pressed', 'false');
    pickB.onclick = () => setPicking(!picking);
    group('wb', [wbSel, pickB]);
    const autoB = mk('button', 'att-btn raw-auto'); autoB.type = 'button'; autoB.textContent = txt('app.raw.auto'); autoB.title = txt('app.raw.auto_title');
    autoB.onclick = () => set(autoTone(R.src, s, R.look));
    group('tone', [autoB]);
    group('color'); group('fx');
    // 자르기 · 돌리기
    const rotL = iconBtn('rotL', txt('app.raw.rot_left')), rotR = iconBtn('rotate', txt('app.raw.rot_right')), flipB = iconBtn('flipH', txt('app.raw.flip'));
    rotL.onclick = () => turn(3); rotR.onclick = () => turn(1);
    flipB.onclick = () => set({ flip: !s.flip, crop: s.crop && { ...s.crop, x: 1 - s.crop.x - s.crop.w } });
    aspSel = mk('select', 'raw-sel'); aspSel.setAttribute('aria-label', txt('app.raw.aspect'));
    for (const v of Object.keys(ASPECTS)) { const o = mk('option'); o.value = v; o.textContent = v.includes(':') ? v : txt(`app.raw.aspect_${v}`); aspSel.append(o); }
    aspSel.onchange = () => { const g = geometry(s, R.src.w, R.src.h); set({ aspect: aspSel.value, crop: fitAspect(s.crop, aspSel.value, g.fw, g.fh, g.W, g.H) }); };
    group('geo', [rotL, rotR, flipB, aspSel]);
    const foot = mk('div', 'raw-foot');
    const undoB = iconBtn('undo', txt('app.raw.undo')), resetB = mk('button', 'att-btn'); resetB.type = 'button'; resetB.textContent = txt('app.raw.reset');
    undoB.onclick = () => step(undo, redo);
    resetB.onclick = () => set({ ...DEFAULTS });
    foot.append(undoB, resetB);
    panel.append(foot);
    syncPanel();
  }
  function slider(k, lo, hi, st) {
    const row = mk('label', 'raw-row'), t = mk('span', 'raw-lbl'), input = mk('input'), out = mk('span', 'raw-val');
    t.textContent = txt(`app.raw.s_${k}`);
    Object.assign(input, { type: 'range', min: lo, max: hi, step: st });
    let from = null; // 끄는 동안(input)은 되돌리기에 안 넣고, 놓을 때(change) 끌기 전 값으로 한 번
    input.addEventListener('pointerdown', () => { rough = true; from = s; });
    input.addEventListener('pointerup', () => { if (rough) { rough = false; paint(); } });
    input.addEventListener('input', () => { from ??= s; set({ [k]: +input.value }, false); });
    input.addEventListener('change', () => {
      rough = false;
      const f0 = from ?? s; from = null;
      if (f0 !== s) { undo.push(f0); if (undo.length > 100) undo.shift(); redo.length = 0; saveEdit(f.url, s); changed = true; }
      syncPanel(); paint();
    });
    const zero = (e) => { e.preventDefault(); rough = false; set({ [k]: DEFAULTS[k] }); };
    row.addEventListener('dblclick', zero);
    row.append(t, input, out);
    rows.set(k, { input, out, st });
    return row;
  }
  function syncPanel() {
    for (const [k, { input, out, st }] of rows) {
      input.value = s[k];
      out.textContent = k === 'exp' ? `${s[k] > 0 ? '+' : ''}${s[k].toFixed(2)}` : k === 'angle' ? `${s[k].toFixed(1)}°` : `${s[k] > 0 ? '+' : ''}${Math.round(s[k] / st) * st}`;
      input.closest('.raw-row').classList.toggle('changed', s[k] !== DEFAULTS[k]);
    }
    if (wbSel) wbSel.value = !s.temp && !s.tint ? 'shot' : lastAuto && lastAuto.temp === s.temp && lastAuto.tint === s.tint ? 'auto' : 'custom';
    if (aspSel) aspSel.value = s.aspect;
    beforeB.setAttribute('aria-pressed', before);
  }
  const turn = (q) => {
    const st = normalize({ ...s, rot: s.rot + q, crop: null }), g = geometry(st, R.src.w, R.src.h);
    set({ rot: st.rot, crop: s.aspect === 'free' ? null : fitAspect(null, s.aspect, g.fw, g.fh, g.W, g.H) });
  };
  /** 자동 화이트밸런스: 너무 어둡거나 밝은 곳을 뺀 평균이 회색이 되게 */
  function grayWorld() {
    const d = R.src.data, n = R.src.w * R.src.h, step = Math.max(1, Math.floor(n / 200000));
    let r = 0, g = 0, b = 0;
    for (let p = 0; p < n; p += step) {
      const i = p * 3, mx = Math.max(d[i], d[i + 1], d[i + 2]);
      if (mx < 600 || mx > 60000) continue;
      r += d[i]; g += d[i + 1]; b += d[i + 2];
    }
    return wbFor(r, g, b);
  }

  // ---- 스포이트: 회색이어야 할 곳을 누르면 ----
  function setPicking(on) {
    picking = on && !!R;
    card.classList.toggle('picking', picking);
    pickB?.setAttribute('aria-pressed', picking);
  }
  canvas.addEventListener('click', (e) => {
    if (!picking || !mat) return;
    const r = canvas.getBoundingClientRect(), k = canvas.width / r.width;
    const p = mat.m.inverse().transformPoint(new DOMPoint((e.clientX - r.left) * k, (e.clientY - r.top) * k));
    const S = R.src, cx = Math.round(p.x * mat.scale), cy = Math.round(p.y * mat.scale);
    let sr = 0, sg = 0, sb = 0, n = 0;
    for (let y = cy - 2; y <= cy + 2; y++) for (let x = cx - 2; x <= cx + 2; x++) {
      if (x < 0 || y < 0 || x >= S.w || y >= S.h) continue;
      const i = (y * S.w + x) * 3; sr += S.data[i]; sg += S.data[i + 1]; sb += S.data[i + 2]; n++;
    }
    const wb = n && wbFor(sr, sg, sb);
    setPicking(false);
    if (wb) set(wb); else toast(txt('app.raw.picker_bad'));
  });

  // ---- 자르기 ----
  function setCropping(on) {
    if (!R) return;
    if (on && !cropping) cropUndo = s;
    cropping = on;
    cropB.setAttribute('aria-pressed', on); card.classList.toggle('cropping', on); cropBox.hidden = !on;
    if (on) { setPicking(false); view.focus({ preventScroll: true }); }
    paint();
  }
  /** 자르기 네모를 캔버스 위 자리에 (틀 전체를 그린 화면에서) */
  function placeCrop() {
    const c = s.crop || { x: 0, y: 0, w: 1, h: 1 }, W = parseFloat(canvas.style.width), H = parseFloat(canvas.style.height);
    Object.assign(cropBox.style, { left: `${canvas.offsetLeft + c.x * W}px`, top: `${canvas.offsetTop + c.y * H}px`, width: `${c.w * W}px`, height: `${c.h * H}px` });
  }
  cropBox.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    e.preventDefault(); e.stopPropagation();
    cropBox.setPointerCapture(e.pointerId);
    const h = e.target.dataset.h || 'move', c0 = s.crop || { x: 0, y: 0, w: 1, h: 1 }, W = parseFloat(canvas.style.width), H = parseFloat(canvas.style.height);
    const g = geometry(s, R.src.w, R.src.h), want = s.aspect === 'orig' ? g.W / g.H : ASPECTS[s.aspect]; // 픽셀 비율 (0 = 자유)
    const x0 = e.clientX, y0 = e.clientY, start = s, MIN = 0.04;
    const move = (ev) => {
      const dx = (ev.clientX - x0) / W, dy = (ev.clientY - y0) / H;
      let { x, y, w, h: hh } = c0;
      if (h === 'move') { x = clamp(x + dx, 0, 1 - w); y = clamp(y + dy, 0, 1 - hh); }
      else {
        let l = x, t = y, r = x + w, b = y + hh;
        if (h.includes('w')) l = Math.min(Math.max(0, l + dx), r - MIN);
        if (h.includes('e')) r = Math.max(Math.min(1, r + dx), l + MIN);
        if (h.includes('n')) t = Math.min(Math.max(0, t + dy), b - MIN);
        if (h.includes('s')) b = Math.max(Math.min(1, b + dy), t + MIN);
        x = l; y = t; w = r - l; hh = b - t;
        if (want) { // 비율 고정: 끈 쪽을 기준으로 나머지를 맞추고, 넘치면 줄여요
          const byW = h === 'e' || h === 'w' || (h.length === 2 && Math.abs(dx * W) >= Math.abs(dy * H));
          if (byW) hh = (w * g.fw) / want / g.fh; else w = (hh * g.fh * want) / g.fw;
          if (h.includes('n')) y = b - hh; else if (!h.includes('s')) y = c0.y + c0.h / 2 - hh / 2;
          if (h.includes('w')) x = r - w; else if (!h.includes('e')) x = c0.x + c0.w / 2 - w / 2;
          const k = Math.min(1, x < 0 ? (w + x) / w : 1, y < 0 ? (hh + y) / hh : 1, x + w > 1 ? (1 - x) / w : 1, y + hh > 1 ? (1 - y) / hh : 1);
          if (k < 1) { const nw = w * k, nh = hh * k; if (h.includes('w')) x = r - nw; else if (!h.includes('e')) x += (w - nw) / 2; if (h.includes('n')) y = b - nh; else if (!h.includes('s')) y += (hh - nh) / 2; w = nw; hh = nh; }
          x = Math.max(0, x); y = Math.max(0, y);
        }
      }
      s = normalize({ ...s, crop: { x, y, w, h: hh } });
      placeCrop();
    };
    dragPointer({ move, up: () => { const now = s; s = start; set({ crop: now.crop }); }, on: cropBox });
  });

  // ---- 단추 · 키 ----
  cropB.onclick = () => setCropping(!cropping);
  beforeB.onclick = () => { before = !before; syncPanel(); paint(); };
  exportB.onclick = async () => {
    if (!R || exportB.disabled) return;
    exportB.disabled = true;
    const say = (m) => toast(m, 60000);
    try {
      const [w, h, n] = await exportJpeg(f.url, f.name, s, R.look, R.fallback, say);
      toast(txt('app.raw.exported', { w, h, mb: (n / 1048576).toFixed(1) }), 4000);
    } catch (e) { toast(txt('app.raw.export_failed', { v1: e.message || e }), 5000, true); }
    exportB.disabled = false;
  };
  function onKey(e) {
    if (e.key === 'Escape' && !R && !e.isComposing) { close(); e.preventDefault(); return true; }
    if (!R || e.isComposing || e.target.closest?.('input:not([type=range]), select, textarea')) return false;
    const mod = e.metaKey || e.ctrlKey;
    if (mod && !e.altKey && e.code === 'KeyZ') { step(e.shiftKey ? redo : undo, e.shiftKey ? undo : redo); }
    else if (mod || e.altKey) return false;
    else if (e.key === '\\') beforeB.click();
    else if (cropping && e.key === 'Enter') setCropping(false);
    else if (cropping && e.key === 'Escape') { const c = cropUndo; setCropping(false); if (c) set({ crop: c.crop, aspect: c.aspect }); }
    else if (picking && e.key === 'Escape') setPicking(false);
    else if (e.key === 'Escape') close();
    else return false;
    e.preventDefault(); e.stopPropagation();
    return true;
  }
  view.addEventListener('pointerdown', () => view.focus({ preventScroll: true }));
  // 열려 있는 동안 키는 이 화면 몫이에요 (뒤의 이미지 보기 · 앱 단축키로 새지 않게)
  const keys = (e) => {
    if (modalOpen() || !card.isConnected) return;
    if (onKey(e)) { e.stopImmediatePropagation(); return; }
    if (!e.target.closest?.('input, textarea, select, [contenteditable="true"]')) e.stopImmediatePropagation();
  };
  addEventListener('keydown', keys, true);
  function close() {
    if (!card.isConnected) return;
    removeEventListener('keydown', keys, true);
    card.remove();
    document.documentElement.classList.toggle('pdf-full', !!document.querySelector('.vf-full:not([hidden]), .imgview:not([hidden])'));
    onClose(changed);
  }
  closeB.onclick = close;
  document.body.append(card);
  view.focus({ preventScroll: true });
  draw();
  return { close };
}

export { rawEditor, rawToJpeg };
