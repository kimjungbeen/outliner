// 항목을 따로 띄우기 — 점(●) · 위쪽 경로의 항목을 오른쪽 클릭하면 팝업 · 분할 아이콘 메뉴, 점을 ⌘ · Ctrl+클릭하면 바로 분할. 그냥 클릭(들어가기)은 그대로예요
//   띄운 항목은 그 항목 화면(iframe — 임베드의 앱 링크와 같은 화면, embed.js nodePage)이고, 자리는 다른 보기처럼 viewframe.js가 맡아요
//   (팝업 · 분할 · 화면 가득 — 분할 칸은 split.js가 한 번에 하나만). 한 번에 하나: 다른 항목을 띄우면 그 항목으로 바뀌어요
//   터치(모바일)는 점 길게 누르기가 '고르기'라 여기 메뉴는 마우스 오른쪽 클릭만 (mobile.js가 터치의 메뉴를 막아요)
import { mk } from './base.js';
import { modalOpen } from './dialog.js';
import { popover } from './popover.js';
import { IconButton } from './view/view.js';
import { viewFrame } from './viewframe.js';
import { nodePage } from './embed.js';
import { icon, iconBtn } from './icons.js';
import { txt } from './text.js';

let open = null; // { card, frame, id }

function close() {
  if (!open) return;
  open.frame.hide();
  open.card.remove();
  removeEventListener('keydown', onEsc, true);
  open = null;
}
/** 화면 가득에서 Esc: 그 전 자리로 (항목 자리가 없는 보기라 viewframe이 맡지 않아요) */
function onEsc(e) {
  if (e.key !== 'Escape' || e.isComposing || modalOpen() || !open || open.card.hidden || open.frame.mode() !== 'full') return;
  e.preventDefault(); e.stopPropagation();
  open.frame.exitFull();
}

// 다중 분할: 띄운 창이 그 안에서 또 나뉘면, 바깥 창의 자리 단추를 안쪽 칸 왼쪽(그 창 본 화면의 메뉴 막대 오른쪽 끝)으로 옮겨요 — 단추가 안쪽 칸의 단추를 덮지 않게
const host = (() => { try { return window.frameElement?.closest?.('.att-emb.app') || null; } catch { return null; } })();
if (host) {
  const sync = () => host.style.setProperty('--inner-split', getComputedStyle(document.body).paddingRight); // html.ui-split body의 오른쪽 여백 = 안쪽 칸 너비 (아래로 나뉘면 0)
  new MutationObserver(sync).observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style'] });
  addEventListener('resize', sync);
  addEventListener('DOMContentLoaded', sync);
}

/** id 항목(null = 홈)을 mode('pop' | 'split')로 띄워요 → 띄웠는지. 띄운 창 안에서 띄우면 그 창 안에서 또 나뉘어요 (다중 분할 — style.css html.in-win) */
export function openNode(id, mode) {
  close();
  const card = mk('div', 'att-emb page app node-view'), bar = mk('div', 'att-emb-bar');
  card.hidden = true;
  document.body.append(card);
  const frame = viewFrame(card, { kind: 'node', inline: false, modes: ['pop', 'split', 'full'] });
  const go = iconBtn('open', txt('app.nodeview.zoom')); go.onclick = () => { close(); location.hash = id === null ? '#' : `#${id}`; };
  const x = iconBtn('close', txt('app.nodeview.close')); x.onclick = close;
  bar.append(...Object.values(frame.buttons), go, x);
  card.append(nodePage(id), bar);
  open = { card, frame, id };
  addEventListener('keydown', onEsc, true);
  card.hidden = false;
  if (!frame.set(mode)) { close(); return false; } // 분할 칸을 다른 쪽이 붙잡고 있으면 (알림은 viewframe이)
  return true;
}

/** 누른 자리가 점 · 위쪽 경로 항목이면 그 항목 id (홈은 null), 아니면 undefined */
function targetOf(e) {
  const b = e.target.closest?.('#tree .bullet, #crumbs a');
  if (!b) return undefined;
  const id = b.matches('a') ? (b.hash.length > 1 ? +b.hash.slice(1) : null) : +b.closest('.row')?.dataset.id;
  return id === null || Number.isFinite(id) ? { b, id } : undefined;
}

// ---- ⌘ · Ctrl+클릭: 점이면 바로 분할 화면으로. 글자 쪽 ⌘+클릭(항목 하나씩 고르기) · 위쪽 경로 ⌘+클릭(새 탭)은 그대로 ----
const cmdClick = (e) => e.button === 0 && (e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.target.closest?.('#tree .bullet') && targetOf(e);
document.addEventListener('mousedown', (e) => { if (cmdClick(e)) { e.preventDefault(); e.stopPropagation(); } }, true); // 고르기(render.js)보다 먼저
document.addEventListener('click', (e) => {
  const t = cmdClick(e);
  if (!t) return;
  e.preventDefault(); e.stopPropagation(); // 들어가기 대신
  openNode(t.id, 'split');
}, true);

// ---- 점 · 위쪽 경로 오른쪽 클릭 메뉴 ----
let menu = null;
document.addEventListener('contextmenu', (e) => {
  const t = targetOf(e); // 항목의 점 · 위쪽 경로(빵부스러기)의 항목 (홈 포함)
  if (!t || e.defaultPrevented) return; // 터치는 mobile.js가 먼저 막아요 (길게 누르기 = 고르기). 창 안에서도 돼요 (그 창 안에서 또 나뉘어요)
  const { b, id } = t;
  e.preventDefault();
  menu?.close();
  const item = (name, label, fn) => IconButton(icon(name), () => { menu?.close(); fn(); }, label).attr('role', 'menuitem'); // 아이콘만 — 설명은 툴팁
  menu = popover({
    rect: b.getBoundingClientRect(), cls: 'fmt-bar node-menu', role: 'menu', label: txt('app.nodeview.menu'), gap: 4,
    onClose: () => { menu = null; },
    body: () => [item('pop', txt('app.nodeview.popup'), () => openNode(id, 'pop')), item('split', txt('app.nodeview.split'), () => openNode(id, 'split'))],
  });
});
