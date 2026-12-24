// 임베드 보기 — 글 속 ![설명](주소)를 항목 아래에 보여줘요. 첨부(attach.js)는 자리만 내주고, 무엇을 어떻게 그릴지는 여기서 다 정해요
//   · 주소 종류마다 다르게 (EMBEDS — 앞에서부터 맞는 것 하나): 이미지 북마크 → 그 영역만 · 그림 주소 → 그림 · 영상 파일 → 플레이어 · 앱 링크 → 그 자리 앱 화면 · 유튜브·비메오 → 임베드 주소 · 웹 → 미리보기 카드
//   · 그림 · 항목 화면은 다른 보기처럼 자리 단추 넷 (임베드 · 팝업 · 분할 · 화면 가득 — viewframe.js)
import { mk, state } from './base.js';
import { hooks } from './data.js';
import { mediaEls, reuseMedia } from './media.js';
import { viewFrame } from './viewframe.js';
import { txt } from './text.js';
import { iconBtn } from './icons.js';

// ---- 임베드 ![설명](주소): 주소 종류마다 보여주는 방식이 달라요 (EMBEDS — 앞에서부터 맞는 것 하나) ----
// 그림(이미지 북마크 영역 · 그림 주소)은 그림으로, 그 밖의 모든 링크는 그 주소를 연 화면(iframe)으로 (사용자 결정 2026-12-06)
// iframe은 Outliner 항목 화면 · 유튜브 · 비메오 플레이어만. 바깥 사이트는 미리보기 카드 (대부분 iframe을 막고, 막지 않아도 무거워요 — 사용자 결정 2026-12-06)
// 모두 화면 가까이 와야 받아요 (loading=lazy) · 받는 동안 글자 칸을 막지 않아요 (decoding=async)
const appUrl = (url) => { try { const u = new URL(url); return u.origin === location.origin && u.pathname === '/' ? u : null; } catch { return null; } };
const IMG_URL = /\.(png|jpe?g|gif|webp|avif|svg|bmp|ico)(?:[?#]|$)/i; // 주소만 보고 그림인지 (모르면 화면으로 — 그림 주소도 화면에 그대로 보여요)
const VID_URL = /\.(mp4|webm|mov|m4v|ogv)(?:[?#]|$)/i;
/** 유튜브 · 비메오 주소 → 임베드용 주소 (그냥 주소는 그 사이트가 iframe을 막아요). 아니면 null */
function videoPage(url) {
  let u; try { u = new URL(url); } catch { return null; }
  const h = u.hostname.replace(/^(www|m)\./, '');
  const t = parseInt(u.searchParams.get('t') || u.searchParams.get('start') || '', 10);
  const at = Number.isFinite(t) && t > 0 ? `?start=${t}` : '';
  if (h === 'youtu.be') return `https://www.youtube-nocookie.com/embed/${u.pathname.slice(1)}${at}`;
  if (h === 'youtube.com') {
    const id = u.searchParams.get('v') || /^\/(?:shorts|live|embed)\/([\w-]+)/.exec(u.pathname)?.[1];
    return id ? `https://www.youtube-nocookie.com/embed/${id}${at}` : null;
  }
  if (h === 'vimeo.com' && /^\/\d+/.test(u.pathname)) return `https://player.vimeo.com/video/${u.pathname.split('/')[1]}`;
  return null;
}
// 임베드 안의 임베드: 몇 겹이든 화면으로, 자기 반복만 카드로 (사용자 결정 2026-12-06)
//   · 임베드 화면 주소의 embed=항목,항목,… = 바깥 창들에서 이미 펼쳐 보이는 항목들 (각 창의 임베드가 달린 항목과 그 조상, 임베드한 항목). 맨 위 화면은 r
//   · 보여 줄 항목이 그 목록에 있거나, 임베드가 달린 항목 자신 · 조상이면 끝없이 겹치니 카드로
const CHAIN = (new URLSearchParams(location.search).get('embed') || '').split(',').filter((x) => x && x !== '1');
const keyOf = (id) => (id == null ? 'r' : String(id));
/** 이 창에서 nid 항목과 그 조상들 (맨 위 r까지 — 지금 화면 경로 포함) */
function upFrom(nid) {
  const out = new Set(['r', keyOf(state.zoom), ...(state.path || []).map((p) => keyOf(p.id))]);
  for (let id = nid; id != null; id = state.nodes.get(id)?.parent_id) { out.add(keyOf(id)); if (!state.nodes.has(id)) break; }
  return out;
}
/** 앱 화면 주소 u(항목 · 보기 북마크)에 겹침 막기 목록(embed=…)을 붙인 iframe 주소. nid: 그 화면을 띄우는 항목 (앱 링크 임베드 · nodePage 둘 다 여기로) */
function pageUrl(u, nid) {
  const t = keyOf(u.hash.length > 1 ? parseInt(u.hash.slice(1), 10) : null);
  u.searchParams.set('embed', [...new Set([...CHAIN, ...upFrom(nid), t])].join(','));
  return u.href;
}
const EMBED_KIND = { img: 'common.kind_image', pdf: 'app.embed.pdf', doc: 'common.kind_doc', sheet: 'common.kind_sheet', media: 'app.embed.media' };
const EMBEDS = [
  (w) => { // 이미지 북마크 (?img=/files/…&r=x,y,w,h): 그 영역만 잘라서
    const u = appUrl(w.url), file = u?.searchParams.get('img'), r = (u?.searchParams.get('r') || '').split(',').map(Number);
    if (!file || r.length !== 4 || !r.every(Number.isFinite) || r[2] <= 0 || r[3] <= 0) return null;
    const a = embedLink(w, 'att-crop', txt('app.embed.open', { v1: w.alt || txt('common.kind_image') }));
    const im = lazyImg(file, w.alt);
    im.addEventListener('load', () => { // 잘린 영역의 비율 · 크기 (너무 크지 않게: 높이 24rem까지). 자리는 받은 뒤에 — 미리 칸 밖으로 옮기면 lazy가 '안 보인다'고 받지 않아요
      Object.assign(im.style, { width: `${100 / r[2]}%`, left: `${(-r[0] / r[2]) * 100}%`, top: `${(-r[1] / r[3]) * 100}%` });
      const cw = r[2] * im.naturalWidth, ch = r[3] * im.naturalHeight;
      a.style.aspectRatio = `${cw} / ${ch}`;
      a.style.setProperty('--crop-ar', cw / ch); // 분할 · 화면 가득에서 칸 높이에 맞출 때
      a.style.width = `${Math.round(Math.min(cw, (384 * cw) / ch))}px`;
    }, { once: true });
    a.append(im);
    return a;
  },
  (w, takeImg) => (appUrl(w.url) || !IMG_URL.test(w.url) ? null : webImg(w, takeImg)), // 바깥 이미지 주소 (확장자가 그림)
  (w) => (appUrl(w.url) || !VID_URL.test(w.url) ? null : webVideo(w)), // 바깥 영상 파일 주소 (.mp4 · .webm · .mov …)
  (w, _t, nid) => { // 자기 반복인 앱 링크: 작은 카드 — 끝없이 겹치지 않게 (누르면 그 자리로)
    const u = appUrl(w.url);
    if (!u) return null;
    const viewer = ['img', 'pdf', 'doc', 'sheet', 'media'].some((k) => u.searchParams.get(k)); // 보기 북마크: 그 보기가 앞에 떠요 — 바깥 창들에 이미 있을 때만 카드
    const seen = new Set([...CHAIN, ...(viewer ? [] : upFrom(nid))]);
    if (!seen.has(keyOf(u.hash.length > 1 ? parseInt(u.hash.slice(1), 10) : null))) return null;
    const kind = Object.keys(EMBED_KIND).find((k) => u.searchParams.get(k));
    const a = embedLink(w, 'att-embed', txt('app.embed.open', { v1: w.alt || w.url }));
    const k = mk('span', 'att-embed-kind'); k.textContent = txt(kind ? EMBED_KIND[kind] : 'app.embed.item');
    const name = mk('span', 'att-name'); name.textContent = w.alt || (kind ? u.searchParams.get(kind).split('/').pop() : state.nodes.get(+u.hash.slice(1))?.content || u.hash);
    a.append(k, name);
    return a;
  },
  (w, _t, nid) => { // 앱 안 링크 (항목 · PDF · 문서 · 표 · 영상 북마크): 그 자리로 연 앱 화면(iframe) — 고치면 여러 창 맞추기로 바로 반영
    const u = appUrl(w.url);
    return u ? frameOf(pageUrl(u, nid), w, false) : null;
  },
  (w) => { // 유튜브 · 비메오: 임베드용 주소로 iframe
    const v = videoPage(w.url);
    return v ? frameOf(v, w, true) : null;
  },
  (w) => { // 그 밖의 웹 주소: 미리보기 카드 (제목 · 설명 · 그림 — 서버가 한 번 읽어 봐요, backend/linkinfo.py). 그림 · 영상이면 그 보기로
    const box = mk('div', 'att-site'); // 자리 단추 없이 썸네일 카드만 (사용자 결정 2026-12-06)
    const io = new IntersectionObserver((es) => { // 화면 가까이 와야 물어봐요
      if (!es.some((e) => e.isIntersecting)) return;
      io.disconnect();
      const probe = new Image(); probe.referrerPolicy = 'no-referrer'; // 먼저 그림으로 받아 봐요 — 확장자 없는 그림 주소 (서버 없이도, 예전처럼)
      probe.onload = () => asMedia(box, webImg(w, () => { probe.loading = 'lazy'; probe.decoding = 'async'; probe.alt = w.alt; return probe; }));
      probe.onerror = () => askServer();
      probe.src = w.url;
    }, { rootMargin: '400px' });
    const askServer = () =>
      fetch(`/api/link-info?url=${encodeURIComponent(w.url)}`).then((r) => r.json()).catch(() => ({})).then((info) => {
        const type = info.type ?? '';
        if (/^image\//.test(type)) return asMedia(box, webImg(w, () => null)); // 확장자 없는 그림 주소 (…/photo?id=1): 그림으로
        if (/^video\//.test(type)) return asMedia(box, webVideo(w));
        box.replaceChildren(siteCard(w, info)); // 바깥 사이트는 늘 카드 — iframe은 Outliner 항목만 (사용자 결정 2026-12-06)
      });
    io.observe(box);
    return box;
  },
];
/** 바깥 그림: 그림만 — 누르면 새 탭으로 (이미지 보기의 북마크 · 마크업은 첨부만) */
function webImg(w, takeImg) {
  const a = mk('a', 'att-web'); a.href = w.url; a.target = '_blank'; a.rel = 'noopener noreferrer';
  a.title = txt('app.embed.web_title', { v1: w.alt || w.url });
  const im = takeImg(w.url) || lazyImg(w.url, w.alt, () => { a.classList.add('att-broken'); a.dataset.msg = txt('app.embed.web_failed', { v1: w.alt || w.url }); });
  im.referrerPolicy = 'no-referrer'; // 이 앱 주소를 바깥에 알리지 않아요
  a.append(im);
  return a;
}
/** 바깥 영상 파일: 브라우저 플레이어 — 화면 가까이 와야 받아요 (preload=none) */
function webVideo(w) {
  const v = mk('video', 'att-page att-webvid');
  v.controls = true; v.preload = 'none'; v.playsInline = true; v.src = w.url; v.title = w.alt || w.url;
  return v;
}
/** 서버가 보니 그림 · 영상이던 주소: 웹 칸을 그 보기로 바꿔요 (그림이면 카드도 그림 모양으로) */
function asMedia(box, el) {
  box.replaceWith(el);
}
/** iframe 하나. outside: 바깥 사이트 — 이 앱 주소를 알리지 않고, 이 앱을 건드리지 못하게 (sandbox) */
function frameOf(src, w, outside) {
  const f = mk('iframe', outside ? 'att-page' : 'att-page att-app');
  f.loading = 'lazy'; // 화면 가까이 와야 켜요 (앱 화면이면 iframe 하나가 앱 하나라 무거워요)
  f.title = txt('app.embed.page', { v1: w.alt || w.url });
  f.src = src;
  if (outside) {
    f.allow = 'fullscreen; picture-in-picture; encrypted-media; autoplay'; f.referrerPolicy = 'no-referrer';
    f.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox');
  }
  return f;
}
/** 바깥 사이트: 미리보기 카드 — 누르면 새 탭 */
function siteCard(w, info) {
  const a = mk('a', 'site-card'); a.href = info.url || w.url; a.target = '_blank'; a.rel = 'noopener noreferrer';
  a.title = txt('app.embed.new_tab');
  if (info.image) { const im = lazyImg(info.image, '', () => im.remove()); im.className = 'site-img'; im.referrerPolicy = 'no-referrer'; a.append(im); }
  const body = mk('div', 'site-body'), head = mk('div', 'site-head');
  if (info.icon) { const ic = lazyImg(info.icon, '', () => ic.remove()); ic.className = 'site-icon'; ic.referrerPolicy = 'no-referrer'; head.append(ic); }
  const site = mk('span', 'site-name'); site.textContent = info.site || new URL(w.url).hostname; head.append(site);
  const title = mk('div', 'site-title'); title.textContent = info.title || w.alt || w.url;
  body.append(head, title);
  if (info.desc) { const d = mk('div', 'site-desc'); d.textContent = info.desc; body.append(d); }
  a.append(body);
  return a;
}
/** 임베드 하나. 그림(바깥 이미지 · 이미지 북마크 영역) · 항목 화면은 다른 보기처럼 자리 단추 네 개 (임베드 · 팝업 · 분할 · 화면 가득 — viewframe.js) */
export function embedEl(w, { reuse = reuseMedia, takeImg = () => null, nid = null } = {}) {
  const key = `embed:${w.url}`;
  if (reuse === reuseMedia && mediaEls.has(key)) return reuseMedia(key); // 이미 만든 카드 (팝업 · 분할로 꺼낸 것도)
  const el = EMBEDS.reduce((x, f) => x || f(w, takeImg, nid), null); // takeImg: 다시 그리는 동안 옮겨 쓸 이미지 (attach.js holdImgs)
  if (!el.matches('.att-web, .att-crop, .att-page')) return el;
  return reuse(key, () => { // 팝업 · 분할로 꺼낸 채 다시 그려도 그 카드 하나 (영상 · PDF와 같게)
    const app = el.matches('iframe.att-app'); // Outliner 항목 화면 — 분할 · 화면 가득이면 띄운 창(nodeview.js)과 똑같이: 메뉴 막대 + 그 아래 떠 있는 자리 단추
    const card = mk('div', el.matches('.att-page') ? `att-emb page${app ? ' app' : ''}` : 'att-emb'), bar = mk('div', 'att-emb-bar');
    const fr = viewFrame(card, { kind: 'embed', onChange: app ? (mode) => asWindow(el, mode !== 'inline') : undefined });
    bar.append(...Object.values(fr.buttons));
    if (el.matches('.att-page')) { // 화면: 새 탭에서 열기 (막는 사이트는 iframe에 안 보여요)
      const o = iconBtn('open', txt('app.embed.new_tab')); o.onclick = () => window.open(w.url, '_blank', 'noopener');
      bar.append(o);
    }
    card.append(el, bar);
    return card;
  });
}
function lazyImg(src, alt, onFail = null) {
  const im = mk('img'); im.loading = 'lazy'; im.decoding = 'async'; im.alt = alt;
  if (onFail) im.addEventListener('error', onFail, { once: true });
  im.src = src;
  return im;
}
/** 앱 안 링크 임베드의 겉: 누르면 링크를 연 것처럼 (⌘ · Ctrl+클릭은 새 탭) */
function embedLink(w, cls, title) {
  const a = mk('a', cls); a.href = w.url; a.title = title;
  a.addEventListener('click', (e) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
    e.preventDefault();
    if (!hooks.openLink(w.url)) location.hash = new URL(w.url).hash; // 항목 주소: 그 항목으로
  });
  return a;
}
/** 항목 화면(iframe)을 '띄운 창'으로 · 다시 임베드로: 메뉴 막대가 보이고 안 보이고 (html.in-win — 주소의 win=1과 같은 뜻). 다시 받지 않고 그 자리에서 바꿔요 */
function asWindow(f, on) {
  f.dataset.win = on ? '1' : '';
  const set = () => { try { f.contentDocument?.documentElement.classList.toggle('in-win', !!f.dataset.win); } catch { /* 다른 출처 */ } };
  if (!f.dataset.winHook) { f.dataset.winHook = '1'; f.addEventListener('load', set); } // 아직 받는 중이면 다 받은 뒤에
  set();
}
/** 항목 화면 하나 (iframe) — 점 우클릭 '팝업 · 분할로 열기'(nodeview.js)가 써요. 임베드의 앱 링크와 같은 주소 · 같은 겹침 막기 */
export function nodePage(id) {
  const u = new URL(`${location.origin}/${id === null ? '' : `#${id}`}`); // null = 홈
  u.searchParams.set('win', '1'); // 따로 띄운 창: 메뉴 막대도 보여요 (main.js in-win)
  const src = pageUrl(u, id);
  const f = frameOf(src, { url: src, alt: (id === null ? '' : state.nodes.get(id)?.content) || '' }, false);
  f.loading = 'eager'; // 처음부터 앞에 보이는 칸이라 바로
  return f;
}
