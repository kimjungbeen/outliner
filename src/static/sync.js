// 여러 창 맞추기: 다른 창의 변경을 받아 다시 그려요
import { $, CLIENT_ID, drag, http, state } from './base.js';
import { caretOffset, composing, keepScroll, setKeepScroll } from './caret.js';
import { loadCmdPrefs, paletteOpen } from './commands.js';
import { flushAll, logErr } from './data.js';
import { fmtBar } from './format.js';
import { paintMenuBar, paintSel, rangeDrag } from './select.js';
import { patchNode } from './livepatch.js';
import { restoreAnchor, scrollAnchor } from './anchor.js';
import { loadZoom } from './render.js';

// ---- 여러 브라우저 동기화 ----
// 다른 화면에서 바뀌면 서버가 알려줘요 → 내 미저장 글을 먼저 저장한 뒤 현재 화면을 다시 받아 그려요 (커서 · 선택은 유지).
let remoteTimer = 0, remoteBusy = false, sseOpened = false;
function scheduleRemote(delay = 300) { clearTimeout(remoteTimer); remoteTimer = setTimeout(applyRemote, delay); }
async function applyRemote() {
  if (remoteBusy) return scheduleRemote();
  if (composing || drag.on || rangeDrag.active || paletteOpen()) return scheduleRemote(500); // 한글 조합 · 드래그 중에는 끝난 뒤에
  remoteBusy = true;
  try {
    await flushAll();
    const a = document.activeElement;
    if (a?.classList?.contains('text') && a.dataset.id) { state.focusId = +a.dataset.id; state.focusPos = caretOffset(a); }
    const anchor = scrollAnchor();
    setKeepScroll(anchor);
    const tree = $('#tree');
    tree.style.minHeight = tree.offsetHeight + 'px'; // 다시 그리는 동안 높이가 잠깐 줄어 화면이 튀지 않게
    document.documentElement.style.overflowAnchor = 'none'; // 브라우저의 자동 스크롤 보정 대신 아래에서 직접 맞춰요
    setTimeout(() => { tree.style.minHeight = ''; document.documentElement.style.overflowAnchor = ''; }, 1000);
    let drew = true;
    try { drew = (await loadZoom({ skipSame: true })) !== false; } finally { restoreAnchor(anchor); }
    if (!drew) { state.focusId = state.focusPos = null; setKeepScroll(null); return; } // 그대로라 커서도 그대로
    const again = () => { if (keepScroll === anchor) restoreAnchor(anchor); };
    requestAnimationFrame(() => requestAnimationFrame(again));
    for (const ms of [50, 150, 400, 900]) setTimeout(again, ms);
    setTimeout(() => { if (keepScroll === anchor) setKeepScroll(null); }, 2000);
  } catch (e) { logErr(e); } finally { remoteBusy = false; }
}
let syncEpoch = null;
// 실시간 연결은 브라우저마다 '하나'만 열어요. 브라우저는 한 주소에 동시에 6개까지만 연결해서, 창(탭)마다 실시간 연결을 열어 두면
// 창을 6개 넘게 띄웠을 때 새 창 · 새로고침이 빈자리를 기다리며 '계속 로딩'에 멈춰요.
// 그래서 창들 중 하나(Web Locks로 정한 담당)만 연결하고, 받은 소식은 BroadcastChannel로 다른 창에 나눠 줘요.
// 담당 창이 닫히면 다른 창이 자동으로 이어받아요.
function onSyncData(raw) {
  let d = null;
  try { d = JSON.parse(raw); } catch { /* 형식이 이상하면 그냥 새로 받아요 */ }
  if (d?.epoch) { // DB가 통째로 바뀌었으면 새로고침: 미리 받아 둔 새 항목 번호가 새 DB의 항목과 겹쳐 덮어쓰지 않게
    if (syncEpoch && d.epoch !== syncEpoch) { location.reload(); return; }
    syncEpoch = d.epoch;
  }
  const keys = (d?.data || []).filter(([, o]) => o !== CLIENT_ID).map(([k]) => k);
  if (keys.length) onDataChanged(keys);
  if (d && d.origins.every((o) => o === CLIENT_ID)) return; // 항목은 그대로 (설정만 바뀌었거나 내가 바꾼 것)
  scheduleRemote();
}
/** 다른 창(다른 기기)이 설정 · 기록을 바꿨어요 → 그것만 다시 읽어요. 명령 설정(⌘/의 ★ · 막대 · 글자 · 태그 · 메뉴 · 단축키)은 여기서,
 *  나머지는 문서 이벤트 'plugindata'(detail = 'plugin/key')로 — 북마크 · 마크업 · 구간 반복 · 보조 키는 각자 듣고 다시 읽어요 */
async function onDataChanged(keys) {
  if (keys.some((k) => k.startsWith('core/cmd_'))) { await loadCmdPrefs(); paintMenuBar(); paintSel(); fmtBar.update(); }
  for (const k of new Set(keys)) document.dispatchEvent(new CustomEvent('plugindata', { detail: k }));
}
const onSyncOpen = () => { if (sseOpened) scheduleRemote(0); sseOpened = true; }; // 끊겼다 다시 연결되면 놓친 변경을 받아요
function openEventSource(bc) {
  const es = new EventSource('/api/events');
  es.onopen = () => { onSyncOpen(); bc?.postMessage({ type: 'open' }); };
  es.onmessage = (e) => { onSyncData(e.data); bc?.postMessage({ type: 'msg', data: e.data }); };
  return es;
}
function connectSync() {
  shareTyping();
  if (!globalThis.EventSource) return;
  if (!navigator.locks || !globalThis.BroadcastChannel) { openEventSource(null); return; } // 아주 오래된 브라우저: 창마다
  const bc = new BroadcastChannel('outliner-sync');
  bc.onmessage = (e) => { if (e.data?.type === 'msg') onSyncData(e.data.data); else if (e.data?.type === 'open') onSyncOpen(); };
  http('/api/ping').then((r) => { if (r?.epoch && !syncEpoch) syncEpoch = r.epoch; }).catch(() => {}); // 담당이 아니어도 DB 교체를 알아채게
  navigator.locks.request('outliner-sync-leader', () => new Promise(() => { // 이 창이 담당이 되면 연결을 열고, 창이 닫힐 때까지 쥐고 있어요
    let es = openEventSource(bc);
    addEventListener('pagehide', () => es.close());
    addEventListener('pageshow', (e) => { if (e.persisted && es.readyState === 2) es = openEventSource(bc); });
  }));
}

// 같은 브라우저의 다른 창(분할 · 팝업 · 임베드 · 탭)에는 치는 글자를 곧바로 나눠요 — 저장(0.4초 뒤) · 서버 알림 · 화면 다시 받기를 기다리지 않게.
//   저장은 치던 창이 그대로 하고, 서버 알림이 오면 livepatch.js patchInPlace가 맞춰 봐요(같으면 아무것도 안 해요). 다른 기기는 전처럼 서버로
const live = globalThis.BroadcastChannel ? new BroadcastChannel('outliner-typing') : null;
const typed = new Map();
let typedFrame = 0;
function shareTyping() {
  if (!live) return;
  document.addEventListener('input', (e) => {
    const el = e.target.closest?.('#tree .text[data-id]');
    if (!el) return;
    typed.set(+el.dataset.id, el.textContent);
    typedFrame ||= requestAnimationFrame(() => { // 한 화면 그릴 때 한 번만
      typedFrame = 0;
      live.postMessage([...typed]);
      typed.clear();
    });
  });
  live.onmessage = (e) => {
    for (const [id, content] of e.data) {
      const o = state.nodes.get(id);
      if (o && o.content !== content) patchNode({ ...o, content });
    }
  };
}

export { connectSync };
