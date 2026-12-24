// 떠 있는 창들의 앞뒤 (보기 팝업 · AI 같은 떠 있는 패널): 누르거나 안에 커서가 가면 그 창이 맨 위로 올라와요.
// 화면 가득 보기(9980)보다 위, 분할 손잡이(9986) · 글자 메뉴 · 대화창보다 아래의 칸(9981 ~ 9985)을 나눠 써요 — 맨 위 다섯 창까지 차례가 지켜지고, 그 밑은 같은 높이예요.
// 높이는 CSS 변수 --win-z로만 줘요 (모양 · 자리는 각 창의 CSS 그대로). 이 파일은 창의 내용을 몰라요
const TOP = 9985, BOTTOM = 9981;
let stack = []; // 아래 → 위

const paint = () => {
  stack = stack.filter((el) => el.isConnected);
  stack.forEach((el, i) => el.style.setProperty('--win-z', String(Math.max(BOTTOM, TOP - (stack.length - 1 - i)))));
};

/** 그 창을 맨 위로 */
export function raise(el) {
  if (stack.at(-1) === el) return;
  stack = stack.filter((x) => x !== el);
  stack.push(el);
  paint();
}

/** 떠 있는 창으로 맡겨요: 지금 맨 위로 올리고, 누르거나 커서가 가면 다시 맨 위로 → 그만 맡기기 */
export function floatWindow(el) {
  const up = () => raise(el);
  el.addEventListener('pointerdown', up, true);
  el.addEventListener('focusin', up);
  raise(el);
  return () => {
    el.removeEventListener('pointerdown', up, true);
    el.removeEventListener('focusin', up);
    stack = stack.filter((x) => x !== el);
    el.style.removeProperty('--win-z');
    paint();
  };
}
