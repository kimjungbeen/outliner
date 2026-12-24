// 파일 보기 카드의 뼈대 — 모든 보기(PDF · 문서 · 표 · 한글 · 슬라이드 · 압축)가 같은 머리 줄 · 같은 단추 차례를 써요. 그리는 일은 각 보기가
//   단추 차례: 이름 · (보기마다의 것: 찾기 · 북마크 · 마크업 · 편집) · 내려받기 · 자리 넷 (viewframe.js)
import { mk } from './base.js';
import { iconBtn, setIcon } from './icons.js';
import { until } from './kit/async.js';
import { downloadAttachment } from './marks.js';
import { txt } from './text.js';
import { viewFrame } from './viewframe.js';

/** f: { url, name } · cls: 카드 클래스 · title: 머리 줄 이름 · download: 내려받기 단추 설명 · 나머지는 viewFrame 그대로 (kind · viewOf · refit · escOk …)
 *  → { card, head, name, downB, frame, fill(...단추들) } — fill: 이름과 내려받기 사이에 이 보기의 단추들 */
export function viewCard(f, { cls, title, download, ...place }) {
  const card = mk('div', cls); card.dataset.url = f.url;
  const head = mk('div', 'att-pdfhead'), name = mk('span', 'att-name'); name.textContent = title; name.title = f.name;
  const downB = iconBtn('download', download);
  downB.onclick = () => downloadAttachment(f.url, f.name); // 이름은 글에 적힌 이름으로 · 북마크는 파일 안에 담아요
  const frame = viewFrame(card, place), { inline, pop, split, full } = frame.buttons;
  head.append(name, downB, inline, pop, split, full);
  return { card, head, name, downB, frame, fill: (...own) => name.after(...own) };
}

/** 편집 막대의 끝: 안내 글 · 취소 · 저장 → { info, cancelB, saveB, saving(하는 일, { busy, failed, done }) }
 *  saving: 저장하는 동안 단추를 잠그고 글을 바꿔요 · 겹쳐 누르면 무시 · 실패하면 failed(오류), 끝나면(되든 안 되든) done() */
export function saveButtons() {
  const info = mk('span', 'att-pdfinfo');
  const cancelB = mk('button', 'att-btn'); cancelB.type = 'button'; setIcon(cancelB, 'close', txt('common.cancel'));
  const saveB = mk('button', 'att-btn primary'); saveB.type = 'button'; setIcon(saveB, 'check', txt('common.save'));
  let on = false;
  async function saving(work, { busy, failed, done = () => {} }) {
    if (on) return;
    on = true; saveB.textContent = busy;
    try { await work(); } catch (e) { failed(e); } finally { on = false; setIcon(saveB, 'check', txt('common.save')); done(); }
  }
  return { info, cancelB, saveB, saving };
}

/** 쪽(wrap)을 칸(view) 너비에 맞춰요 — 쪽이 더 넓으면 줄이고, 좁으면 그대로 × 사용자가 키운 비율(view.dataset.zoom). 보던 자리는 그대로 */
export function fitWidth(view, wrap) {
  if (!wrap) return;
  const sl = view.scrollLeft, st = view.scrollTop;
  wrap.style.zoom = '';
  const room = view.clientWidth - 16, w = wrap.scrollWidth, z = +view.dataset.zoom || 1;
  wrap.style.zoom = String((w > room && room > 0 ? room / w : 1) * z);
  view.scrollLeft = sl; view.scrollTop = st;
}

/** 여는 중이면 다 열릴 때까지 (열렸거나 실패할 때까지 10초) → 열렸는지 */
export const opened = async (view, test) => { await until(() => test() || view.classList.contains('err')); return !!test(); };

/** 화면에 있는 그 파일의 카드 (막 넣은 첨부면 그려질 때까지 2초 기다려요) → 카드 | null */
export const cardOnScreen = (cls, url) => until(() => document.querySelector(`.${cls}[data-url="${CSS.escape(url)}"]`), { tries: 40 });
