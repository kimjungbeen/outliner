// 클립보드 — 복사할 글 쓰기 · 붙여넣을 것 읽기 (매크로의 ⌘C · ⌘V처럼 사람이 직접 누르지 않은 복사 · 붙여넣기도)
import { mk } from './base.js';
import { txt } from './text.js';

let last = null; // 이 화면에서 마지막으로 복사한 글 — 브라우저가 클립보드 읽기를 막으면 이것으로. 다른 창에 다녀오면 거기서 복사했을 수 있어 잊어요
addEventListener('blur', () => { last = null; });
for (const k of ['copy', 'cut']) addEventListener(k, () => { last = getSelection().toString() || null; }, true);

export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); last = text; return; } catch { /* 전용 창 등 클립보드 API가 막힌 곳은 아래 방법으로 */ }
  const ta = mk('textarea');
  ta.value = text;
  ta.style.cssText = 'position:fixed;opacity:0;pointer-events:none';
  document.body.append(ta);
  ta.select();
  const ok = document.execCommand('copy');
  ta.remove();
  last = text;
  if (!ok) throw new Error(txt('app.commands.clipboard_failed'));
}

/** 클립보드에 있는 것 → DataTransfer (글 · 서식 있는 글 · 그림). 처음에는 브라우저가 허용할지 물어요 */
export async function readClip() {
  const dt = new DataTransfer();
  try {
    for (const it of await navigator.clipboard.read()) {
      for (const type of it.types) {
        const blob = await it.getType(type);
        if (type.startsWith('image/')) dt.items.add(new File([blob], `image.${type.slice(6).replace(/\+.*/, '')}`, { type }));
        else if (type === 'text/plain' || type === 'text/html') dt.setData(type, await blob.text());
      }
    }
  } catch {
    if (last === null) throw new Error(txt('app.commands.clipboard_blocked'));
    dt.setData('text/plain', last);
  }
  return dt;
}
