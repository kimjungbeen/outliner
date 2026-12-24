// 카메라 RAW 보정 계산 (raw.js가 써요) — 화면을 몰라요. 순수 함수만: 보정값 → 색 표 · 픽셀 · 히스토그램 · 자르기 자리
//   들어오는 그림은 선형 sRGB 16비트 (RGB 3칸 — LibRaw가 카메라 화이트밸런스 · 색 행렬까지 한 것)
//   1. 화이트밸런스(색온도 · 색조) × 노출 × 기본 밝기(look.base) → 2. 감마(sRGB) → 3. 톤(하이라이트 · 섀도 · 흰색 · 검은색 · 대비) → 4. 생동감 · 채도
//   1~3은 채널마다 65536칸 표(LUT) 하나로 묶어서 픽셀마다 표만 찾아요. 4는 픽셀마다 계산
//   원본은 그대로 — 보정값(settings)만 저장하고 그릴 때마다 원본에서 다시 계산해요 (비파괴)

/** 보정값 기본 (모두 0 = 원본 그대로) — 저장할 때는 기본과 다른 것만 */
export const DEFAULTS = Object.freeze({
  temp: 0, tint: 0, // 화이트밸런스: 촬영 시 기준 ± (−100 차갑게 … +100 따뜻하게 · −100 초록 … +100 자홍)
  exp: 0, con: 0, hi: 0, sh: 0, wh: 0, bl: 0, // 노출(EV) · 대비 · 하이라이트 · 섀도 · 흰색 계열 · 검은색 계열
  vib: 0, sat: 0, vig: 0, // 생동감 · 채도 · 비네팅
  rot: 0, flip: false, angle: 0, crop: null, aspect: 'free', // 90° 돌리기(0~3, 시계 방향) · 좌우 뒤집기 · 수평 맞추기(°) · 자르기 { x, y, w, h } (수평 맞춘 틀 안 0~1) · 자르기 비율
});
/** 밀대 — [키, 최소, 최대, 한 칸, 묶음] */
export const SLIDERS = [
  ['temp', -100, 100, 1, 'wb'], ['tint', -100, 100, 1, 'wb'],
  ['exp', -5, 5, 0.05, 'tone'], ['con', -100, 100, 1, 'tone'], ['hi', -100, 100, 1, 'tone'], ['sh', -100, 100, 1, 'tone'], ['wh', -100, 100, 1, 'tone'], ['bl', -100, 100, 1, 'tone'],
  ['vib', -100, 100, 1, 'color'], ['sat', -100, 100, 1, 'color'], ['vig', -100, 100, 1, 'fx'],
  ['angle', -45, 45, 0.1, 'geo'],
];
export const ASPECTS = { free: 0, orig: -1, '1:1': 1, '4:5': 4 / 5, '3:2': 3 / 2, '4:3': 4 / 3, '16:9': 16 / 9 };
const T_RANGE = 1, M_RANGE = 0.5; // 색온도 ±100 = 빨강 · 파랑 ±1 스톱, 색조 ±100 = 초록 ±0.5 스톱

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
/** 저장된 값(빠진 것 · 이상한 것 포함) → 쓸 수 있는 보정값 */
export function normalize(s) {
  const o = { ...DEFAULTS };
  if (!s || typeof s !== 'object') return o;
  for (const [k, lo, hi] of SLIDERS) if (Number.isFinite(+s[k])) o[k] = clamp(+s[k], lo, hi);
  o.rot = ((Math.round(+s.rot) || 0) % 4 + 4) % 4;
  o.flip = !!s.flip;
  if (s.aspect in ASPECTS) o.aspect = s.aspect;
  const c = s.crop;
  if (c && [c.x, c.y, c.w, c.h].every(Number.isFinite) && c.w > 0.01 && c.h > 0.01) {
    const w = clamp(c.w, 0.01, 1), h = clamp(c.h, 0.01, 1);
    o.crop = { x: clamp(c.x, 0, 1 - w), y: clamp(c.y, 0, 1 - h), w, h };
    if (o.crop.x === 0 && o.crop.y === 0 && w === 1 && h === 1) o.crop = null;
  }
  return o;
}
/** 기본과 다른 것만 (저장용) — 다 기본이면 null */
export function compact(s) {
  const o = {};
  for (const k of Object.keys(DEFAULTS)) if (k === 'crop' ? s.crop : s[k] !== DEFAULTS[k]) o[k] = s[k];
  return Object.keys(o).length ? o : null;
}
export const isDefault = (s) => !compact(normalize(s));
/** 색 · 톤만 기본으로 (자르기 · 돌리기는 그대로) — 보정 전 보기 */
export const toneless = (s) => ({ ...DEFAULTS, rot: s.rot, flip: s.flip, angle: s.angle, crop: s.crop, aspect: s.aspect });

// ---- 색 ----
const srgbEnc = (x) => (x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055); // 1보다 크면 그대로 이어져요 (하이라이트를 되살릴 수 있게)
export const srgbDec = (v) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));

/** 화이트밸런스 곱 [r, g, b] — 밝기(Y)는 그대로 */
export function wbMults(s) {
  const t = (s.temp / 100) * T_RANGE, m = (s.tint / 100) * M_RANGE;
  const r = 2 ** t, b = 2 ** -t, g = 2 ** -m, y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return [r / y, g / y, b / y];
}
/** 이 픽셀(선형, 지금 화이트밸런스 전)이 회색이 되는 색온도 · 색조 — 스포이트 · 자동 화이트밸런스 */
export function wbFor(r, g, b) {
  if (!(r > 0 && g > 0 && b > 0)) return null;
  const t = 0.5 * Math.log2(b / r), m = Math.log2(g / Math.sqrt(r * b));
  return { temp: Math.round(clamp((t / T_RANGE) * 100, -100, 100)), tint: Math.round(clamp((m / M_RANGE) * 100, -100, 100)) };
}

/** 톤 곡선 하나: 감마 공간 값 p(0~, 1이 넘을 수 있음) → 0~1 */
export function tone(p, s, look = {}) {
  const h = s.hi / 100, sh = s.sh / 100;
  if (p > 0.5) { // 하이라이트: 음수면 밝은 쪽을 눌러서 1이 넘던 것도 되살려요 · 양수면 밝게
    const d = p - 0.5;
    p = h < 0 ? 0.5 + d / (1 - h * 2.2 * d) : 0.5 + d * (1 + h * 0.8 * d);
  }
  if (p > 0 && p < 1) p += sh * 0.9 * p * (1 - p) ** 3; // 섀도: 어두운 쪽(0.25 근처)을 올리거나 내려요
  const lo = -(s.bl / 100) * 0.08, top = 1 - (s.wh / 100) * 0.25; // 검은색 · 흰색 계열: 끝점 옮기기
  p = (p - lo) / (top - lo);
  const c = (look.con ?? 0) + (s.con / 100) * 0.75; // 대비: 가운데(0.5)를 두고 S자 — 기본 대비(look.con)는 카메라 사진처럼 보이게
  if (p > 0 && p < 1) p += c * 0.16 * Math.sin(2 * Math.PI * (p - 0.5));
  return clamp(p, 0, 1);
}
/** 채널마다 표: 16비트 선형 값 → 0~1 (화이트밸런스 · 노출 · 감마 · 톤) */
export function buildLuts(s, look = {}) {
  const k = (look.base ?? 1) * 2 ** s.exp, mul = wbMults(s), out = [];
  for (let c = 0; c < 3; c++) {
    const L = new Float32Array(65536), f = (k * mul[c]) / 65535;
    for (let i = 0; i < 65536; i++) L[i] = tone(srgbEnc(i * f), s, look);
    out.push(L);
  }
  return out;
}

/** 원본(선형 16비트 RGB) → 화면 픽셀(RGBA 8비트) — rows [y0, y1)만 (큰 그림은 나눠서). hist: Uint32Array(768)면 R · G · B 256칸씩 더해요 */
export function develop(src, s, luts, out, y0 = 0, y1 = src.h, hist = null) {
  const [Lr, Lg, Lb] = luts, d = src.data, w = src.w;
  const sat = s.sat / 100, vib = s.vib / 100, plain = !sat && !vib;
  for (let y = y0; y < y1; y++) {
    let i = y * w * 3, o = y * w * 4;
    for (let x = 0; x < w; x++, i += 3, o += 4) {
      let r = Lr[d[i]], g = Lg[d[i + 1]], b = Lb[d[i + 2]];
      if (!plain) {
        const Y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        const mx = r > g ? (r > b ? r : b) : g > b ? g : b, mn = r < g ? (r < b ? r : b) : g < b ? g : b;
        const cs = mx - mn; // 지금 채도 (0~1)
        let f = 1 + sat;
        if (vib) f *= 1 + vib * (vib > 0 ? (1 - cs) ** 2 : 1); // 생동감: 덜 진한 색을 더 많이
        r = Y + (r - Y) * f; g = Y + (g - Y) * f; b = Y + (b - Y) * f;
      }
      const R = (r * 255 + 0.5) | 0, G = (g * 255 + 0.5) | 0, B = (b * 255 + 0.5) | 0;
      out[o] = R; out[o + 1] = G; out[o + 2] = B; out[o + 3] = 255; // Uint8ClampedArray라 0~255로 잘려요
      if (hist) { hist[R < 0 ? 0 : R > 255 ? 255 : R]++; hist[256 + (G < 0 ? 0 : G > 255 ? 255 : G)]++; hist[512 + (B < 0 ? 0 : B > 255 ? 255 : B)]++; }
    }
  }
}

/** 기본 밝기: 밝은 쪽 0.5%가 흰색 바로 아래에 오게 (LibRaw의 자동 밝기와 같은 생각 — 대신 잘라내지 않아요) */
export function baseExposure(src) {
  const d = src.data, n = src.w * src.h, H = new Uint32Array(1024);
  const step = Math.max(1, Math.floor(n / 200000));
  let cnt = 0;
  for (let p = 0; p < n; p += step) { const i = p * 3, m = Math.max(d[i], d[i + 1], d[i + 2]); H[m >> 6]++; cnt++; }
  let acc = 0, k = 1023;
  for (; k > 0; k--) { acc += H[k]; if (acc > cnt * 0.005) break; }
  const p995 = (k + 1) / 1024;
  return clamp(0.9 / p995, 1, 16);
}

/** 자동 톤: 가운데 밝기 · 끝점을 맞춰요 → { exp, con, hi, sh, wh, bl } (색온도는 그대로) */
export function autoTone(src, s, look) {
  const base = { ...s, exp: 0, con: 0, hi: 0, sh: 0, wh: 0, bl: 0, vib: s.vib, sat: s.sat };
  const lumHist = (st) => {
    const L = buildLuts(st, look), d = src.data, n = src.w * src.h, H = new Uint32Array(256), step = Math.max(1, Math.floor(n / 150000));
    let cnt = 0;
    for (let p = 0; p < n; p += step) { const i = p * 3; H[Math.min(255, (255 * (0.2126 * L[0][d[i]] + 0.7152 * L[1][d[i + 1]] + 0.0722 * L[2][d[i + 2]])) | 0)]++; cnt++; }
    const pct = (q) => { let a = 0; for (let k = 0; k < 256; k++) { a += H[k]; if (a >= cnt * q) return k / 255; } return 1; };
    return { pct, clipHi: H[255] / cnt, clipLo: H[0] / cnt };
  };
  let h = lumHist(base);
  const med = h.pct(0.5), exp = clamp(Math.log2(srgbDec(0.46) / Math.max(1e-4, srgbDec(med))), -3, 3);
  const st = { ...base, exp: Math.round(exp * 20) / 20 };
  h = lumHist(st);
  const hi = h.clipHi > 0.002 ? -Math.round(clamp(h.clipHi * 2000, 15, 70)) : 0;
  const sh = h.pct(0.15) < 0.12 ? Math.round(clamp((0.12 - h.pct(0.15)) * 300, 5, 40)) : 0;
  const p99 = h.pct(0.995), p01 = h.pct(0.005);
  const wh = p99 < 0.93 ? Math.round(clamp((0.97 - p99) * 200, 0, 40)) : 0;
  const bl = p01 > 0.04 ? -Math.round(clamp(p01 * 300, 0, 30)) : 0;
  return { exp: st.exp, con: 10, hi, sh, wh, bl };
}

// ---- 자르기 · 돌리기 ----
/** 그림 w × h에 이 보정값의 자리 → { W, H: 90° 돌린 뒤 크기, th: 수평 각(라디안), fw, fh: 수평 맞춘 틀(기울여도 빈 곳이 없는 가장 큰 원래 비율 네모), cx, cy, cw, ch: 자른 곳(틀 가운데 기준 · 픽셀) } */
export function geometry(s, w, h) {
  const odd = s.rot % 2 === 1, W = odd ? h : w, H = odd ? w : h;
  const th = (s.angle * Math.PI) / 180, c = Math.abs(Math.cos(th)), sn = Math.abs(Math.sin(th));
  const k = Math.min(W / (W * c + H * sn), H / (W * sn + H * c));
  const fw = W * k, fh = H * k, cr = s.crop || { x: 0, y: 0, w: 1, h: 1 };
  return { W, H, th, fw, fh, cx: (cr.x + cr.w / 2 - 0.5) * fw, cy: (cr.y + cr.h / 2 - 0.5) * fh, cw: cr.w * fw, ch: cr.h * fh };
}
/** 자른 그림의 크기 (픽셀) */
export const outSize = (s, w, h) => { const g = geometry(s, w, h); return [Math.max(1, Math.round(g.cw)), Math.max(1, Math.round(g.ch))]; };
/** ctx에 그림(img, w × h — 보정한 원본 방향)을 자른 자리대로 그려요. k: 배율 (자른 그림 1픽셀 = 캔버스 k픽셀), whole: 자르지 않고 수평 맞춘 틀 전체
 *  → 그림 좌표 → 캔버스 좌표 행렬 (스포이트 · 자르기 손잡이용) */
export function drawGeom(ctx, img, s, w, h, k = 1, whole = false) {
  const g = geometry(s, w, h);
  const ow = (whole ? g.fw : g.cw) * k, oh = (whole ? g.fh : g.ch) * k;
  ctx.save();
  ctx.imageSmoothingQuality = 'high';
  ctx.translate(ow / 2, oh / 2);
  ctx.scale(k, k);
  if (!whole) ctx.translate(-g.cx, -g.cy);
  ctx.rotate(g.th);
  ctx.rotate((s.rot * Math.PI) / 2);
  if (s.flip) ctx.scale(-1, 1);
  ctx.translate(-w / 2, -h / 2);
  const m = ctx.getTransform();
  ctx.drawImage(img, 0, 0, w, h);
  ctx.restore();
  return m;
}
/** 비네팅: 자른 그림(ow × oh) 둘레를 어둡게(음수) · 밝게(양수) */
export function drawVignette(ctx, amt, ow, oh) {
  if (!amt) return;
  const a = Math.abs(amt) / 100, r = Math.hypot(ow, oh) / 2;
  const gr = ctx.createRadialGradient(ow / 2, oh / 2, r * 0.35, ow / 2, oh / 2, r);
  const col = amt < 0 ? '0,0,0' : '255,255,255';
  gr.addColorStop(0, `rgba(${col},0)`); gr.addColorStop(0.55, `rgba(${col},${(a * 0.35).toFixed(3)})`); gr.addColorStop(1, `rgba(${col},${(a * 0.9).toFixed(3)})`);
  ctx.save(); ctx.fillStyle = gr; ctx.fillRect(0, 0, ow, oh); ctx.restore();
}
/** 자르기 네모를 비율에 맞춰요 (틀 fw × fh 안, 가운데 그대로) */
export function fitAspect(crop, aspect, fw, fh, W, H) {
  const want = aspect === 'orig' ? W / H : ASPECTS[aspect];
  if (!want) return crop;
  const c = crop || { x: 0, y: 0, w: 1, h: 1 }, cx = c.x + c.w / 2, cy = c.y + c.h / 2;
  let pw = c.w * fw, ph = c.h * fh; // 픽셀
  if (pw / ph > want) pw = ph * want; else ph = pw / want;
  let w = pw / fw, h = ph / fh;
  if (w > 1) { h /= w; w = 1; } if (h > 1) { w /= h; h = 1; }
  return { x: clamp(cx - w / 2, 0, 1 - w), y: clamp(cy - h / 2, 0, 1 - h), w, h };
}

// ---- 파일 ----
/** RAW 파일 안의 가장 큰 JPEG (카메라가 넣어 둔 미리 보기) → [시작, 끝] | null — LibRaw가 못 풀 때 이걸로 보정해요 */
export function findJpeg(u8) {
  let best = null;
  for (let i = 0; i < u8.length - 4; i++) {
    if (u8[i] !== 0xff || u8[i + 1] !== 0xd8 || u8[i + 2] !== 0xff) continue;
    const end = jpegEnd(u8, i);
    if (end > 0) {
      if (!best || end - i > best[1] - best[0]) best = [i, end];
      i = end - 1;
    }
  }
  return best && best[1] - best[0] > 512 ? best : null;
}
/** SOI 자리부터 JPEG 조각을 따라가 EOI 뒤 자리 (못 따라가면 −1) */
function jpegEnd(u8, i) {
  let p = i + 2;
  while (p + 4 <= u8.length) {
    if (u8[p] !== 0xff) return -1;
    const mk = u8[p + 1];
    if (mk === 0xff) { p++; continue; }
    if (mk === 0xd9) return p + 2;
    if (mk >= 0xd0 && mk <= 0xd7) { p += 2; continue; }
    const len = (u8[p + 2] << 8) | u8[p + 3];
    if (len < 2) return -1;
    p += 2 + len;
    if (mk === 0xda) { // 그림 자료: 다음 표시(FF xx, 00 · RST 아님)까지 건너뛰어요
      while (p + 1 < u8.length && !(u8[p] === 0xff && u8[p + 1] !== 0 && !(u8[p + 1] >= 0xd0 && u8[p + 1] <= 0xd7))) p++;
    }
  }
  return -1;
}
/** TIFF 바탕 RAW(CR2 · NEF · ARW · DNG …)의 방향(1 · 3 · 6 · 8) — 없으면 1 */
export function tiffOrientation(u8) {
  if (u8.length < 16) return 1;
  const le = u8[0] === 0x49 && u8[1] === 0x49, be = u8[0] === 0x4d && u8[1] === 0x4d;
  if (!le && !be) return 1;
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  try {
    const off = dv.getUint32(4, le), n = dv.getUint16(off, le);
    for (let k = 0; k < n; k++) {
      const e = off + 2 + k * 12;
      if (dv.getUint16(e, le) === 0x0112) return dv.getUint16(e + 8, le) || 1;
    }
  } catch { /* 고장 난 머리 */ }
  return 1;
}
