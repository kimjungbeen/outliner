// HEIC · HEIF 사진(아이폰 사진) 보기 — 파일은 HEIC 그대로 두고(내려받기도 원본), 브라우저가 못 열면(크롬 · 파이어폭스 · 엣지) JPEG로 바꿔 보여 줘요
//   사파리처럼 바로 여는 브라우저에서는 아무것도 하지 않아요
// 어디에 그려지든(항목 안 그림 · 이미지 보기 · 첨부 목록 · AI 창) <img>가 HEIC를 못 열면 문서 전체에서 그 오류를 받아 바꾼 그림으로 갈아 끼워요
//   — 그래서 이미지 보기의 확대 · 북마크 · 마크업 · 거리 재기가 그대로 돼요 (마크업을 저장하면 JPEG로)
// 바꾸는 일은 일꾼(heicworker.js · libheif)이 화면 밖에서 한 장씩. 바꾼 그림은 이 창이 열려 있는 동안 기억해요
//   카메라 RAW 사진(.CR2 · .ARW · .DNG …)도 같은 길로: 어느 브라우저든 앱에 저장한 보정대로 만든 JPEG(raw.js rawToJpeg)로 갈아 끼워요
//   — 그래서 RAW도 다른 사진과 같은 이미지 카드 · 이미지 보기예요. 보정을 바꾸면 refreshRaw(주소)로 다시 그려요
import { cached } from './kit/async.js';
import { txt } from './text.js';
import { RAW_RE } from './lib.js';

const HEIC = /\.(heic|heif)(?:[?#]|$)/i;
/** HEIC · HEIF 파일 주소인가요 */
export const isHeic = (url) => HEIC.test(String(url || ''));
/** 카메라 RAW 파일 주소인가요 */
export const isRaw = (url) => RAW_RE.test(String(url || '').split(/[?#]/)[0].split('.').pop());

let worker = null, seq = 0;
const jobs = new Map(); // 일 번호 → { ok, no }
function work(src) {
  if (!worker) {
    worker = new Worker('/heicworker.js');
    worker.onmessage = ({ data: { id, blob, error } }) => { const j = jobs.get(id); jobs.delete(id); if (error) j?.no(new Error(error)); else j?.ok(blob); };
    worker.onerror = (e) => { e.preventDefault(); for (const j of jobs.values()) j.no(new Error(e.message || 'worker')); jobs.clear(); worker.terminate(); worker = null; };
  }
  const id = ++seq;
  return new Promise((ok, no) => { jobs.set(id, { ok, no }); worker.postMessage({ id, src }); });
}

/** HEIC(주소 또는 Blob) → JPEG Blob (투명한 곳이 있으면 PNG) — AI에게 보낼 때처럼 브라우저와 상관없이 바꿔야 할 때 */
export function heicToJpeg(src) {
  return work(src).catch((e) => { throw new Error(txt('app.heic.failed', { v1: e.message })); });
}

const toJpeg = async (url) => (isRaw(url) ? (await import('./raw.js')).rawToJpeg(url, 2400) : heicToJpeg(url));
const shown = cached(async (url) => URL.createObjectURL(await toJpeg(url))); // HEIC 주소 → 보여 줄 주소 (바꾼 그림의 blob: 주소)
const converted = (url) => shown.get(url);
let native = null; // 이 브라우저가 HEIC를 바로 여나요 (처음 한 번 알아봐요)
const opens = (url) => (native ??= new Promise((res) => { const t = new Image(); t.onload = () => res(t.naturalWidth > 0); t.onerror = () => res(false); t.src = url; }));

/** 이 주소를 <img>에 넣어 보일 수 있는 주소로 — HEIC가 아니거나 브라우저가 바로 열면 그대로, 아니면 바꾼 그림 */
export async function viewable(url) {
  if (isRaw(url)) return converted(url);
  if (!isHeic(url)) return url;
  return (await opens(url)) ? url : converted(url);
}

/** 문서(앱 화면 · 인쇄 틀) 안의 <img>가 HEIC를 못 열면 바꾼 그림으로 갈아 끼워요 — 한 번만 달면 돼요 */
export function heicFallback(doc = document) {
  const swap = (e) => {
    const im = e.target, src = im?.tagName === 'IMG' ? im.getAttribute('src') : null;
    const raw = isRaw(src);
    if (!(raw || (e.type === 'error' && isHeic(src))) || im._heicFailed === src) return; // 바꾸다 실패한 그림은 다시 하지 않아요
    if (!raw) native = Promise.resolve(false);
    im.classList.add('heic-wait');
    converted(src).then((u) => { if (im.getAttribute('src') === src) { if (raw) im.dataset.rawSrc = src; im.src = u; } })
      .catch((err) => { im._heicFailed = src; im.title = err.message; })
      .finally(() => im.classList.remove('heic-wait'));
  };
  doc.addEventListener('error', swap, true); // 그림의 오류는 위로 올라오지 않아서 내려가는 길(capture)에서 받아요
  doc.addEventListener('load', swap, true); // RAW를 바로 여는 브라우저(사파리)여도 보정한 그림으로
}

/** 이 RAW의 보정이 바뀌었어요 — 화면의 그 사진들을 새 그림으로 */
export function refreshRaw(url) {
  shown.delete(url);
  const ims = [...document.querySelectorAll('img')].filter((im) => im.dataset.rawSrc === url || im.getAttribute('src') === url);
  if (!ims.length) return Promise.resolve();
  return converted(url).then((u) => { for (const im of ims) { im.dataset.rawSrc = url; im.src = u; } }).catch(() => {});
}

/** 인쇄 · PDF 미리 보기 틀처럼 다 불러온 뒤에 쓰는 문서: HEIC 그림을 먼저 보일 수 있는 주소로 바꿔 둬요 */
export function heicImages(doc) {
  return Promise.all([...doc.images].map(async (im) => {
    const src = im.getAttribute('src');
    if (!isHeic(src) && !isRaw(src)) return;
    try { const u = await viewable(src); if (u !== src) im.src = u; } catch { /* 못 바꾸면 그대로 (그림 자리만 비어요) */ }
  }));
}
