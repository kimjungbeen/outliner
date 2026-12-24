// 코드 블록 복사 단추 — 코드 블록의 오른쪽 위에 심어 둔 아이콘. paint.js가 코드 블록을 그릴 때 글 칸 안에 넣어요.
// 글자가 없는 단추(아이콘만, 고칠 수 없게)라 글 칸의 글 · 커서 자리는 그대로예요. 누르면 울타리(``` 줄)를 뺀 안쪽 코드를 복사해요 — 고치는 중이어도 지금 글 그대로
import { toast } from './base.js';
import { copyText } from './commands.js';

import { txt } from './text.js';
import { ICONS, iconBtn } from './icons.js';

/** 울타리를 뺀 코드 */
const codeOf = (el) => { const lines = el.textContent.split('\n'); return lines.slice(1, lines.length > 1 ? -1 : undefined).join('\n'); };

/** 코드 블록 글 칸(el)에 넣을 복사 단추 */
export function copyButton(el) {
  const b = iconBtn('copy', txt('app.codecopy.copy_code'));
  b.classList.add('code-copy');
  b.contentEditable = 'false';
  let done = 0;
  b.addEventListener('mousedown', (e) => { e.preventDefault(); e.stopPropagation(); }); // 글 칸에 커서를 놓지 않게
  b.addEventListener('click', async (e) => {
    e.preventDefault(); e.stopPropagation();
    try { await copyText(codeOf(el)); } catch (err) { return toast(txt('app.codecopy.copy_failed', { message: err.message }), 3000, true); } // 클립보드 API가 막힌 곳(다른 기기의 http 주소 등)은 예전 방법으로
    b.innerHTML = ICONS.check; b.classList.add('done');
    clearTimeout(done); done = setTimeout(() => { b.innerHTML = ICONS.copy; b.classList.remove('done'); }, 1200);
  });
  return b;
}
