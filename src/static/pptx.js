// 파워포인트(.pptx) 보기 — 첨부 카드: 이름 · 확대 · 슬라이드 넘기기(‹ n / 전체 ›) · 찾기 · 내려받기 · 자리(항목 안 · 팝업 · 분할 · 화면 가득), 아래에 슬라이드 한 장
// 읽고 그리는 일은 pptx-renderer(vendor/pptx — Apache-2.0)가 해요: 파일 → 슬라이드마다 HTML · SVG (도형 · 글 · 표 · 그림 · 차트 · 배경). 보기만 해요 (고치기는 파워포인트에서)
//   그리는 도구(2.4MB)는 처음 슬라이드 카드가 화면에 보일 때 한 번 불러요. 슬라이드는 지금 보는 한 장만 그려요 (장이 많아도 가볍게)
//   넘기기: ‹ › 단추 · 슬라이드를 누른 뒤 ← → · PageUp/PageDown · Home/End (화면 가득일 때는 누르지 않아도)
//   글꼴은 이 컴퓨터에 있는 것으로 (파일에 든 글꼴은 그 글꼴로) — 애니메이션 · 화면 전환 · 발표자 노트는 없어요
// 찾기: 슬라이드의 글(도형 · 표 칸)에서 찾아 그 도형 · 표 자리에 칠한 칸을 얹어요 (PDF · 문서 · 한글 찾기와 같은 칸 · 정규식 · n / 전체 · 이전 · 다음, 화면 가득일 때 ⌘F)

import { opened, viewCard } from './viewcard.js';
import { fetchFile } from './attachfile.js';
import { mk } from './base.js';
import { modalOpen } from './dialog.js';
import { fileText, isBlob } from './filetext.js';
import { findHits } from './findbar.js';
import { cached, lazy } from './kit/async.js';
import { revealRect, whenNear } from './kit/dom.js';
import { clamp } from './kit/geom.js';
import { zoomView } from './markup.js';
import { txt } from './text.js';
import { iconBtn } from './icons.js';

const LIB = '/vendor/pptx/pptx-renderer.js';
// 내 컴퓨터의 첨부라 도구의 권장 한도(한 조각 32MB)보다 넉넉하게 — 영상이 든 발표 파일도 열려요. 그래도 끝없이 풀리는 압축 파일은 막아요
const LIMITS = { maxEntries: 20000, maxEntryUncompressedBytes: 1024 ** 3, maxTotalUncompressedBytes: 4 * 1024 ** 3, maxMediaBytes: 4 * 1024 ** 3, maxConcurrency: 8 };
const pptxLib = lazy(() => import(LIB).catch((e) => { throw new Error(txt('app.pptx.load_failed', { v1: e.message || e })); }));

/** 파일 주소 → { m, pres, n } (첨부 파일은 내용이 바뀌지 않아요 — 카드 · 글 꺼내기가 같이 써요) */
const docs = cached(async (url) => {
  const [m, buf] = await Promise.all([pptxLib(), fetchFile(url).then((r) => r.arrayBuffer())]);
  let pres;
  try { pres = m.buildPresentation(await m.parseZipLazyMedia(buf, LIMITS), { lazySlides: true }); } catch (e) { throw new Error(String(e?.message || e)); }
  if (!pres?.slides?.length) throw new Error(txt('app.pptx.no_slides'));
  return { m, pres, n: pres.slides.length };
});

/** 슬라이드마다 글 조각 → [[{ text, box: { x, y, w, h } } …] …] — 도형 하나 · 표 칸 하나가 한 조각, 차례는 슬라이드에 놓인 차례 */
const pieces = new WeakMap();
function slidePieces({ m, pres, n }) {
  if (!pieces.has(pres)) {
    m.materializeAllSlideNodes(pres);
    const out = Array.from({ length: n }, () => []);
    for (const e of m.buildTextIndex(pres)) {
      const t = String(e.text ?? '');
      if (t.trim() && out[e.slideIndex]) out[e.slideIndex].push({ text: t, box: e.bounds });
    }
    pieces.set(pres, out);
  }
  return pieces.get(pres);
}

/** 슬라이드마다 글 → ['1번 슬라이드 글', …] — 화면의 찾기와 같은 글 */
const pptxText = fileText(async (url) => {
  const doc = await docs.get(url);
  if (isBlob(url)) docs.delete(url); // 압축 안의 문서: 한 번 읽고 놓아요
  return slidePieces(doc).map((ps) => ps.map((p) => p.text).join('\n'));
});

function pptxCard(f) {
  const view = mk('div', 'att-docview'); view.tabIndex = 0; view.setAttribute('aria-label', txt('app.pptx.view_label'));
  const { card, head, name, fill } = viewCard(f, { cls: 'att-doc att-pptx', title: txt('app.pptx.title', { name: f.name }), download: txt('app.pptx.download'), kind: 'pptx', viewOf: () => view, refit: () => fit() });
  const prevB = iconBtn('prev', txt('app.pptx.prev')), nextB = iconBtn('next', txt('app.pptx.next'));
  const at = mk('span', 'pptx-at'); at.setAttribute('role', 'status');
  const findB = iconBtn('find', txt('app.pptx.find_title'));
  fill(prevB, at, nextB, findB);
  const finder = findHits(card, { button: findB, label: txt('app.pptx.find'), ready: () => draw(), search: (re) => searchSlides(re), paint: () => paintHits(), show: (h) => showHit(h) });
  const zoomUi = zoomView(view, {
    get: () => +view.dataset.zoom || 1,
    set: (z) => { view.dataset.zoom = z; fit(); zoomUi.show(z); },
  });
  name.after(zoomUi.out, zoomUi.txt, zoomUi.inn);
  card.append(head, finder.bar, view);

  let D = null, stage = null, slideEl = null, hitsEl = null, handle = null, cur = 0, drawn = false; // D: { m, pres, n }
  const media = new Map(); // 그림 · 영상의 blob 주소 — 슬라이드를 넘겨도 다시 풀지 않게 같이 써요

  /** 슬라이드를 칸에 맞춰요 (너비에, 화면 가득 · 분할이면 높이에도) × 사용자가 키운 비율 */
  function fit() {
    if (!slideEl) return;
    const W = D.pres.width, H = D.pres.height, z = +view.dataset.zoom || 1;
    const roomW = view.clientWidth - 16, roomH = view.clientHeight - 16;
    let s = roomW > 0 ? roomW / W : 1;
    if (card.matches('.full, .split') && roomH > 0) s = Math.min(s, roomH / H);
    slideEl.style.zoom = String(s * z);
  }
  const showAt = () => {
    at.textContent = D ? txt('app.pptx.at', { cur: cur + 1, n: D.n }) : '';
    prevB.disabled = !D || cur <= 0; nextB.disabled = !D || cur >= D.n - 1;
  };
  /** i번째 슬라이드를 그려요 (지금 보던 것은 치워요) */
  function show(i) {
    if (!D) return;
    i = clamp(i, 0, D.n - 1);
    if (i === cur && handle) return;
    cur = i;
    handle?.dispose(); handle = null;
    slideEl.replaceChildren(hitsEl);
    try {
      handle = D.m.renderSlide(D.pres, D.pres.slides[i], { mediaUrlCache: media, pdfjs: false, externalMedia: 'block' });
      slideEl.prepend(handle.element);
    } catch (e) {
      const err = mk('div', 'pptx-err'); err.textContent = txt('app.pptx.slide_failed', { page: i + 1, v1: e?.message || e }); slideEl.prepend(err);
    }
    showAt(); paintHits();
  }

  async function draw() {
    if (drawn || view.hidden) return;
    drawn = true;
    view.textContent = txt('app.pptx.loading'); view.classList.remove('err');
    try {
      D = await docs.get(f.url);
      stage = mk('div', 'pptx-stage');
      slideEl = mk('div', 'pptx-slide');
      slideEl.style.width = `${D.pres.width}px`; slideEl.style.height = `${D.pres.height}px`;
      hitsEl = mk('div', 'pptx-hits');
      slideEl.append(hitsEl); stage.append(slideEl);
      view.replaceChildren(stage);
      fit();
      handle = null; show(cur);
      finder.refresh();
    } catch (e) {
      D = null; showAt();
      view.textContent = txt('app.pptx.open_failed', { v1: e.message || e });
      view.classList.add('err');
    }
  }
  whenNear(card, draw);
  new ResizeObserver(() => fit()).observe(view);
  showAt();

  // ---- 넘기기 ----
  prevB.onclick = () => show(cur - 1);
  nextB.onclick = () => show(cur + 1);
  const KEYS = { ArrowLeft: -1, ArrowUp: -1, PageUp: -1, ArrowRight: 1, ArrowDown: 1, PageDown: 1, ' ': 1 };
  /** 넘기는 키면 넘기고 true */
  function flip(e) {
    if (!D || e.metaKey || e.ctrlKey || e.altKey || e.isComposing) return false;
    if (e.key === 'Home') show(0);
    else if (e.key === 'End') show(D.n - 1);
    else if (KEYS[e.key] && !(e.key === ' ' && e.shiftKey)) show(cur + KEYS[e.key]);
    else return false;
    e.preventDefault(); e.stopPropagation();
    return true;
  }
  view.addEventListener('keydown', flip);
  view.addEventListener('pointerdown', () => view.focus({ preventScroll: true }));

  // ---- 찾기 ----
  /** 지금 슬라이드에 있는 결과를 칠해요 (슬라이드를 넘길 때도) */
  function paintHits() {
    hitsEl?.replaceChildren(...finder.hits().flatMap((h, k) => {
      if (h.slide !== cur || !h.box) return [];
      const b = mk('div', k === finder.at() ? 'pptx-hit cur' : 'pptx-hit');
      Object.assign(b.style, { left: `${h.box.x}px`, top: `${h.box.y}px`, width: `${h.box.w}px`, height: `${h.box.h}px` });
      return [b];
    }));
  }
  /** → [{ slide, box }] — 줄마다 (jump의 '파일 내용'과 같은 차례) */
  const searchSlides = (re) => D && slidePieces(D).flatMap((ps, slide) => ps.flatMap((p) => p.text.split('\n').flatMap((line) => [...line.matchAll(re)].filter((m) => m[0]).map(() => ({ slide, box: p.box })))));
  function showHit(h) {
    if (h.slide !== cur) show(h.slide);
    const b = hitsEl.querySelector('.pptx-hit.cur');
    if (b) revealRect(view, b.getBoundingClientRect());
  }
  /** 찾기 칸에 글자를 넣고 nth번째 결과로 (jump의 '파일 내용'에서 고를 때) — page번째 슬라이드부터 */
  card._goFind = async (q, regex = false, nth = 0, page = 1) => {
    finder.fill(q, regex);
    await finder.set(true);
    await opened(view, () => D); // 아직 여는 중이면 기다려요
    card.scrollIntoView({ block: 'nearest' });
    if (!D) return;
    finder.run();
    const first = finder.hits().findIndex((h) => h.slide >= page - 1);
    if (first >= 0) finder.go(first + nth);
  };
  addEventListener('keydown', (e) => { // 화면 가득일 때: ← → 등 = 넘기기 (글 칸에 있지 않으면)
    if (!card.classList.contains('full') || !card.isConnected || modalOpen() || e.isComposing) return;
    if (!e.target.closest?.('input, textarea, [contenteditable="true"]')) flip(e);
  }, true);
  return card;
}

export { pptxCard, pptxText };
