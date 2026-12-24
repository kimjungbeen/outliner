// '더 보기' 줄: 스크롤해서 화면 가까이 오면 저절로 다음 쪽을 불러와요 (누르기 · Enter도 그대로)
//   불러오면 그 자리가 다시 그려져 새 줄이 생기고, 그 줄도 아직 화면 안이면 이어서 불러와요 — 화면이 찰 때까지
const busy = new WeakSet();
const run = (el) => {
  if (busy.has(el) || !el.isConnected) return;
  busy.add(el);
  Promise.resolve(el.loadMore?.()).catch(() => {}).finally(() => busy.delete(el)); // 실패하면 다음에 다시 보일 때 또
};
const io = typeof IntersectionObserver === 'function'
  ? new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting) run(e.target); }, { rootMargin: '0px 0px 800px 0px' }) // 아래로 화면 하나쯤 남았을 때 미리
  : null;

/** '더 보기 (N개 남음)' 줄 → 화면 가까이 오면 load() */
export function moreRow(mk, label, load) {
  const more = mk('div', 'more');
  more.textContent = label;
  more.tabIndex = 0;
  more.loadMore = load;
  more.onclick = () => run(more);
  more.onkeydown = (e) => { if (e.key === 'Enter') run(more); };
  io?.observe(more); // 다시 그려 문서에서 빠진 줄은 브라우저가 알아서 놓아줘요 (WeakSet · isConnected)
  return more;
}
