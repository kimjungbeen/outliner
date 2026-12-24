// 브라우저에서 자주 하는 일 (앱의 화면 구조는 몰라요)

/** <script> 하나 불러오기 (모듈이 아닌 라이브러리) */
export const loadScript = (src) => new Promise((ok, no) => {
  const s = document.createElement('script'); s.src = src;
  s.onload = () => ok(); s.onerror = () => { s.remove(); no(new Error(src)); };
  document.head.append(s);
});

/** el이 화면 가까이(margin) 오면 한 번 fn() */
export function whenNear(el, fn, margin = '400px') {
  const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { io.disconnect(); fn(); } }, { rootMargin: margin });
  io.observe(el);
}

/** 스크롤 칸(view) 안에서 rect(화면 좌표)가 보이게 — 벗어났을 때만, 앞에서 1/3 자리로. 바깥 화면은 움직이지 않아요 */
export function revealRect(view, rect) {
  const v = view.getBoundingClientRect();
  if (rect.top < v.top + 8 || rect.bottom > v.bottom - 8) view.scrollTop += rect.top - v.top - view.clientHeight / 3;
  if (rect.left < v.left || rect.right > v.right) view.scrollLeft += rect.left - v.left - view.clientWidth / 3;
}

/** 파일로 내려받기 (Blob · 글 · 바이트) */
export function saveFile(data, name, type = '') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type })); a.download = name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

/** 파일 고르는 창 → File | null (취소) — 단추를 누른 흐름에서 불러요 */
export const pickFile = (accept = '') => new Promise((ok) => {
  const inp = document.createElement('input'); inp.type = 'file'; inp.accept = accept;
  inp.oncancel = () => ok(null);
  inp.onchange = () => ok(inp.files?.[0] || null);
  inp.click();
});
