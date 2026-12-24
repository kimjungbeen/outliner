// 뒤로 · 앞으로 가기면 그 화면에서 보던 스크롤 자리로 (새로 들어가면 맨 위부터 — render.js stableRebuild가 불러요)
//   · 자리 = 맨 위에 보이던 행과 그 높이 (scrollAnchor). 이 창에서 떠날 때 잰 것을 먼저, 없으면 그 방문 기록 칸(history.state.at)에 둔 것
//   · 방문 기록 칸은 주소를 바꾸지 않고, 새로고침한 뒤에 뒤로 가도 남아요. 사파리는 30초에 100번까지라 0.4초에 한 번만 적어요
//   · 주소는 #항목 그대로 (커서 항목을 주소에 넣는 건 사용자가 빼기로 함 2026-12-06 — 예전 #항목/숫자 주소도 항목으로 읽어요)
const mem = new Map();
let histNav = false, timer = 0, anchorOf = null;
if ('scrollRestoration' in history) history.scrollRestoration = 'manual'; // 브라우저가 그리기 전에 먼저 옮기지 않게
addEventListener('popstate', () => { histNav = true; clearTimeout(timer); timer = 0; }); // hashchange보다 먼저 와요
addEventListener('hashchange', () => { clearTimeout(timer); timer = 0; }); // 못 적은 자리가 새 기록 칸에 들어가지 않게
addEventListener('scroll', () => {
  if (timer || !anchorOf) return;
  timer = setTimeout(() => {
    timer = 0;
    const { id, top, y } = anchorOf();
    try { history.replaceState({ ...(history.state || {}), at: { id, top, y } }, ''); } catch { /* 너무 자주 */ }
  }, 400);
}, { passive: true });

/** 화면이 다른 항목으로 바뀔 때: 떠나는 화면(from)의 자리를 기억하고, 뒤로 · 앞으로면 돌아갈 자리(없으면 null) */
export function switchView(from, to, anchor) {
  anchorOf = anchor;
  if (from !== undefined) mem.set(from, anchor());
  const back = histNav ? mem.get(to) ?? history.state?.at ?? null : null;
  histNav = false;
  return back && { ...back, focus: false };
}
export function sameView() { histNav = false; }

/** #12 → { zoom } (예전 #12/34 주소도 12로) */
export function parseHash(h = location.hash) {
  const m = /^#?(\d*)/.exec(h);
  return { zoom: m[1] ? +m[1] : null };
}
export const hashTarget = () => parseHash().zoom;
