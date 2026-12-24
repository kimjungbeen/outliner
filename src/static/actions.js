// 사람이 하는 일 지켜보기 · 사람처럼 부르기 (api.actions) — 매크로처럼 '한 일을 적었다가 다시 하는' 플러그인이 써요. 앱은 지켜본 것을 알려 줄 뿐, 적고 저장하는 건 플러그인이에요
//   watch: 글 칸에서 누른 키 · 쓴 글 · 마우스로 누른 항목 · 부른 명령(그 창에서 고른 것까지 — answers.js)을 차례로 알려요. 창 안 · 떠 있는 막대 안에서 한 일은 빼요
//   click: 항목을 마우스로 누른 것처럼 (watch가 알려 준 것 그대로)
//   run: 명령을 사람이 부른 것처럼 열고, 뜬 창이 모두 닫힐 때까지 기다려요 (answers가 있으면 대신 골라요)
import { watchAnswers, withAnswers } from './answers.js';
import { comboOf, lineKey, state } from './base.js';
import { commandWatch, effectiveKeys, isModKey, overlayOpen, pal, paletteCommands, runCommandNow } from './commands.js';
import { modalCount, modalOpen } from './dialog.js';
import { selOffsets, selectOffsets } from './format.js';
import { textElOf } from './paint.js';
import { clearSel, selectRange, toggleSel, visibleIds } from './select.js';
import { sleep } from './kit/async.js';

const TEXT = '#tree .text, #title';
const EDIT_KEYS = new Set(['Tab', 'Enter', 'Backspace', 'Delete', 'Escape', 'Home', 'End', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);
let now = null; // { on, busy, quiet, comp(조합 중인 글), keyAt, down(누른 채인 마우스), pasting } — quiet: whole 명령이 도는 중 (그 명령이 누르는 키는 알리지 않아요)

/** 지켜보기 시작 → 그만두는 함수 (한 번에 하나 — 이미 지켜보는 중이면 예외)
 *  on.key('Mod+Up') · on.text('쓴 글') · on.click({ by, id, title, pick, at })(마우스로 누른 항목 — click에 그대로 줘요) · on.skip('mouse')(적을 수 없는 일: 점 · 화살표 · 링크를 누름)
 *  on.command(이름) 부르기 직전 → null(이 명령은 넘겨요) | { whole?, done? } — whole: 안에서 하는 일(키 · 창)은 보지 않아요
 *    done({ opened: 창이 떴어요, answers: 창에서 고른 것(run에 그대로 줘요) | null, cancelled: 고르지 않고 닫았어요, looked: 보기만 하고 닫았어요 }) */
export function watch(on) {
  if (now) throw new Error('actions.watch: already watching');
  const me = now = { on, busy: 0, quiet: false, comp: '', keyAt: 0, down: null, pasting: false };
  commandWatch.run = (c) => onCommand(me, c);
  return () => {
    if (now !== me) return;
    if (me.comp) on.text(me.comp); // 아직 조합 중이던 글자까지
    now = null; commandWatch.run = null;
  };
}

function onCommand(me, c) {
  const got = me.busy ? null : me.on.command(c.name); // 명령이 부른 명령은 알리지 않아요
  if (!got) return null;
  const before = modalCount(), end = got.whole ? null : watchAnswers();
  me.busy++; me.quiet = !!got.whole;
  return async (done) => {
    let over = false, opened = false;
    const look = () => { opened ||= modalCount() > before || overlayOpen(); };
    Promise.resolve(done).catch(() => {}).finally(() => { over = true; });
    do { look(); await sleep(30); } while (!over || modalCount() > before); // 창을 띄우고 먼저 끝나는 명령도 있어요
    look();
    const r = end?.();
    me.busy--; me.quiet = false;
    got.done?.({ opened, answers: r?.answers ?? null, cancelled: !!r?.none, looked: !!r?.seen });
  };
}

const live = (e) => now && !now.quiet && !modalOpen() && !overlayOpen() && !e.target.closest?.('.ui-float');
addEventListener('keydown', (e) => {
  if (!live(e) || isModKey(e) || e.isComposing || e.keyCode === 229) return;
  if (e.target.closest?.('input, textarea, select, [data-plugin-ui]')) return;
  const combo = comboOf(e);
  if (combo === 'Ctrl+/' || effectiveKeys()[combo]) return; // 명령은 명령으로 알려요 (onCommand)
  if (!/(^|\+)Ctrl\+/.test(combo) && !EDIT_KEYS.has(e.key)) return; // 글자는 글로 (아래)
  now.keyAt = performance.now();
  now.on.key(lineKey(e));
}, true);
document.addEventListener('compositionupdate', (e) => { if (live(e) && e.target.matches?.(TEXT)) now.comp = e.data || ''; }, true);
document.addEventListener('compositionend', (e) => { if (live(e) && e.target.matches?.(TEXT)) { now.comp = ''; if (!now.busy && e.data) now.on.text(e.data); } }, true);
document.addEventListener('beforeinput', (e) => {
  if (!live(e) || now.busy || now.pasting || e.isComposing || !e.target.closest?.(TEXT)) return;
  if (e.inputType === 'insertText' && e.data) now.on.text(e.data);
  else if (e.inputType === 'deleteContentBackward' && performance.now() - now.keyAt > 50) now.on.key('Backspace'); // 휴대폰 자판은 키 이름을 알려 주지 않아요
}, true);
// 복사 · 잘라내기 · 붙여넣기: 키로 했으면 위에서 이미 적혔어요 — 마우스 오른쪽 메뉴로 한 것만. 붙여넣기가 넣는 글은 쓴 글로 적지 않아요
for (const [name, key] of [['copy', 'Mod+C'], ['cut', 'Mod+X'], ['paste', 'Mod+V']]) {
  document.addEventListener(name, (e) => {
    if (!live(e) || now.busy || !e.target.closest?.(TEXT)) return;
    if (name === 'paste') { const me = now; me.pasting = true; setTimeout(() => { me.pasting = false; }); }
    if (performance.now() - now.keyAt > 300) now.on.key(key);
  }, true);
}

// ---- 마우스로 누른 항목 ----
/** 지금 자리: 고른 항목이 있으면 마지막에 고른 것, 없으면 커서 항목 (제목 · 없음은 null) — 누른 항목이 여기서 몇 줄 떨어졌는지로 적어요 */
function hereId() {
  if (state.sel.size) return state.head;
  const el = document.activeElement?.closest?.(TEXT);
  return el ? (el.id === 'title' ? null : +el.dataset.id) : pal.prevId ?? state.focusId;
}
const LIVE_SPOT = '.bullet, .chev, a, button, input, select, audio, video, iframe'; // 누르면 다른 일을 하는 곳
addEventListener('pointerdown', (e) => {
  if (!now) return;
  now.down = null;
  if (!live(e) || now.busy || e.button || !e.target.closest?.('#tree, #title')) return;
  const spot = e.target.closest('#tree .row, #title');
  if (!spot || e.target.closest(LIVE_SPOT)) return now.on.skip('mouse');
  now.down = { id: spot.id === 'title' ? null : +spot.dataset.id, from: hereId(), ids: visibleIds(), zoom: state.zoom, pick: e.shiftKey ? 'range' : e.ctrlKey || e.metaKey ? 'add' : '' };
}, true);
addEventListener('mouseup', () => {
  const me = now, d = me?.down;
  if (!d) return;
  me.down = null;
  setTimeout(() => { // 앱이 커서 · 고르기를 마친 뒤에 그 결과를 봐요
    if (now !== me || state.zoom !== d.zoom) return;
    const tell = (id, from, o) => me.on.click(id === null ? { title: true, ...o } : { by: d.ids.indexOf(id) - d.ids.indexOf(from), id, ...o });
    if (!state.sel.size) {
      const el = document.activeElement?.closest?.(TEXT), at = el && selOffsets(el);
      if (at) tell(el.id === 'title' ? null : +el.dataset.id, d.from, { at: spotOf(at, el.textContent.length) });
    } else if (d.id !== null && d.pick) tell(d.id, d.from, { pick: d.pick });
    else if (d.id !== null) { tell(d.id, d.from, { at: 'end' }); tell(state.head, d.id, { pick: 'range' }); } // 끌어서 여러 항목
  });
});
/** 커서 자리 · 고른 글자 → 'start' · 'end' · 'all' · '5' · '3-7' */
const spotOf = ({ start, end }, len) => (start !== end ? (!start && end >= len ? 'all' : `${start}-${end}`) : start >= len ? 'end' : start ? String(start) : 'start');

/** 항목을 누른 것처럼 → 됐나 (그 항목이 화면에 없으면 false). by: 지금 자리에서 몇 줄 아래(음수는 위) · id: 정한 항목(by보다 먼저) · title: 화면 제목
 *  pick: 'range' 여기까지 고르기(⇧클릭) · 'add' 더 고르기(⌘클릭) · 없으면 커서 두기 — at: 'start' · 'end'(기본) · 'all' · '5' · '3-7' */
export function click({ by = 0, id = null, title = false, pick = '', at = 'end' } = {}) {
  const ids = visibleIds(), from = hereId(), to = id ?? ids[ids.indexOf(from) + by];
  const el = title ? document.querySelector('#title:not([hidden])') : to != null && ids.includes(to) ? textElOf(to) : null;
  if (!el) return false;
  el.scrollIntoView({ block: 'nearest' });
  if (!title && pick === 'range') { selectRange(ids.includes(state.anchor) ? state.anchor : ids.includes(from) ? from : to, to); return true; }
  if (!title && pick === 'add') { toggleSel(to); return true; }
  clearSel();
  el.focus({ preventScroll: true });
  const len = el.textContent.length, [a, b = a] = at === 'all' ? [0, len] : at === 'start' ? [0] : at === 'end' ? [len] : String(at).split('-').map((x) => Math.min(len, +x || 0));
  selectOffsets(el, a, b);
  if (!title) { state.anchor = state.head = to; pal.prevId = to; }
  return true;
}

/** 사람이 부른 것처럼 → { ok, message, shown }. 뜬 창이 모두 닫혀야 돌아와요. answers: watch가 알려 준 것 — 있으면 대신 고르고, 맞는 것이 없으면 거기서부터 사람이 */
export async function run(name, answers = null) {
  const c = paletteCommands.get(name), call = () => c && runCommandNow(c);
  if (answers?.length) return withAnswers(answers, call, overlayOpen);
  const before = modalCount();
  await call();
  while (modalCount() > before || overlayOpen()) await sleep(50);
  return { ok: true, message: '', shown: true };
}
