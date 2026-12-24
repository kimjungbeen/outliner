// 명령 창에서 고른 것 적기 · 다시 넣기 — 사람이 한 일 지켜보기(actions.js)가 적고, api.actions.run이 사람 대신 골라요. 창을 띄우는 플러그인은 아무것도 몰라도 돼요
//   값을 돌려주는 창(ui.js의 form · prompt · choose · confirmDelete)은 고른 값을 통째로: { k, v, say } → 실행할 때 창을 띄우지 않고 그 값을 돌려줘요
//   직접 그린 창(sheet …)은 그 안에서 한 일을 차례로: { k: 'do', do: 'tap' | 'check' | 'type' | 'key', f · t · tip · n(어느 것), v, say } → 창을 띄우고 같은 것을 눌러요
//   say: 순서 목록에 보일 말 · sure: 지우는 단추를 눌렀어요 (매크로가 실행 전에 한 번 물어요)
//   적을 수 없는 창(그리기 · 파일 고르기 …)이면 { ask } — 실행할 때 사람이 골라요. 다시 넣다가 맞는 것이 없으면 거기서부터 사람이 이어서 골라요
import { toast } from './base.js';
import { modalCount } from './dialog.js';
import { txt } from './text.js';

const MAX = 4000; // 고른 값 하나의 길이 — 이보다 길면 적지 않아요
const TAP = '[data-tap], button, a[href], input[type=checkbox], input[type=radio]';
const EDIT_KEYS = new Set(['Backspace', 'Delete', 'ArrowLeft', 'ArrowRight', 'Home', 'End']);
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
const topWindow = () => [...document.querySelectorAll('.dlg-ov[data-plugin-ui]')].at(-1) ?? null;
let rec = null; // 적는 중: { list, deep(값을 돌려주는 창이 떠 있는 수), hard(적을 수 없는 것이 있었어요), off(마지막 창을 취소했어요), typed(마지막으로 친 때) }
let play = null; // 다시 넣는 중: { list(남은 것), error }

/** 값을 돌려주는 창 하나를 거쳐요 (ui.js가 불러요). show(): 창을 띄워 고른 값 · say(값): 쉬운 말 · keep(값): 적을 것만 · use(적힌 값): 이번에 돌려줄 값 (던지면 매크로가 멈춰요) */
export async function through(k, show, { say = () => '', keep = (v) => v, use = (v) => v, sure = false } = {}) {
  const next = play?.list[0];
  if (next?.k === k) {
    play.list.shift();
    try { return await use(next.v); } catch (e) { if (play) { play.error = e.message; play.list = []; } return null; }
  }
  if (next && next.k !== 'do') play.list = []; // 적을 때와 다른 창이 떴어요 — 여기부터는 사람이
  const r = rec;
  if (!r) return show();
  r.deep++;
  try {
    const v = await show();
    r.off = v == null || v === false;
    if (!r.off) {
      const s = plain(v) ? JSON.stringify(keep(v)) : '';
      if (s && s.length <= MAX) r.list.push({ k, v: JSON.parse(s), say: say(v), ...(sure ? { sure } : {}) }); else r.hard = true;
    }
    return v;
  } finally { r.deep--; }
}
/** 글로 적었다 되살려도 같은 값인지 (함수 · Node · 파일 …이 들어 있으면 아니에요) */
const plain = (v) => v === null || ['string', 'number', 'boolean', 'undefined'].includes(typeof v)
  || (typeof v === 'object' && [Object.prototype, Array.prototype].includes(Object.getPrototypeOf(v)) && Object.values(v).every(plain));

// ---- 적기 ----
/** 명령을 부르기 직전에 시작 → 끝내는 함수: { answers } | { ask } | { none: 아무것도 고르지 않고 닫았어요 · seen: 보기만 했어요 } | null(창이 없었어요) */
export function watchAnswers() {
  const r = rec = { list: [], deep: 0, hard: false, off: false, typed: 0 };
  return () => {
    if (rec === r) rec = null;
    if (r.hard) return { ask: true };
    const last = r.list.at(-1), did = r.list.some((a) => a.k !== 'do' || (a.do !== 'type' && !a.end));
    if (r.off || last?.end === 'cancel' || (r.list.length && !did && last.end)) return { none: true, seen: !r.off && r.list.length === 1 };
    return r.list.length ? { answers: r.list.map(({ end, ...a }) => a) } : null;
  };
}
const spot = (e) => { // 지금 적을 창 안에서 사람이 한 일인지
  if (!rec || rec.deep || !e.isTrusted) return null;
  const ov = e.target.closest?.('.dlg-ov[data-plugin-ui]');
  return ov && ov === topWindow() ? ov : null;
};
const sameSpot = (a, b) => a?.do === b.do && a.f === b.f && a.t === b.t && a.n === b.n;
const note = (a) => rec.list.push({ k: 'do', ...a });

/** 눈에 보이는 이름: 목록의 줄은 큰 글 (옆의 작은 글 — 자리 · '3분 전' — 은 바뀌어요) · 체크는 옆 글 */
function nameOf(el) {
  const own = el.matches('.v-row') ? [...el.querySelectorAll('.v-text:not(.v-font-caption, .v-pick-num)')].map((x) => x.textContent.trim()).find(Boolean) : null;
  return (own || el.textContent.trim() || el.closest('label')?.textContent.trim() || el.getAttribute('aria-label') || el.placeholder || '').slice(0, 200);
}
const tipOf = (el) => el.title || el.dataset.tip || '';
/** 그 창에서 그것을 다시 찾을 단서. 글이 아주 짧으면(달력의 날 · 그림 단추) 풍선 글까지 */
function clue(ov, el) {
  const c = { f: el.closest('[data-f]') === el ? el.dataset.f : undefined, t: nameOf(el) }, tip = c.t.length <= 2 && tipOf(el);
  if (tip) c.tip = tip;
  const n = same(ov, c, el.matches('input:not([type=checkbox], [type=radio]), textarea, select')).indexOf(el);
  if (n > 0) c.n = n;
  return c;
}
const same = (ov, c, field) => [...ov.querySelectorAll(field ? 'input, textarea, select' : TAP)]
  .filter((x) => (c.f == null || x.dataset.f === c.f) && (field ? c.f != null || nameOf(x) === c.t : nameOf(x) === c.t) && (!c.tip || tipOf(x) === c.tip));

function noteCheck(ov, box, v) {
  const a = { do: 'check', ...clue(ov, box), v, say: v ? nameOf(box) : txt('app.answers.off', { name: nameOf(box) }) };
  if (sameSpot(rec.list.at(-1), a)) rec.list.pop(); // 켰다 껐다 — 마지막 것만
  note(a);
}
function noteTap(ov, el, e) {
  if (el.matches('input')) return noteCheck(ov, el, el.checked);
  const c = clue(ov, el), end = c.t === txt('common.cancel') || c.f === 'cancel' ? 'cancel' : c.t === txt('common.close') ? 'close' : undefined;
  const mod = e.metaKey || e.ctrlKey;
  note({ do: 'tap', ...c, ...(mod ? { mod } : {}), ...(el.matches('.danger, .v-danger') ? { sure: true } : {}), ...(end ? { end } : {}), say: end ? '' : c.tip || c.t.slice(0, 40) });
}
addEventListener('click', (e) => {
  if (spot(e) && !e.detail && ['Enter', ' '].includes(rec.list.at(-1)?.key)) rec.list.pop(); // 단추에서 Enter: 창이 그 키를 받지 않아 누른 것이 됐어요
  const ov = spot(e), box = ov && e.target.closest('label')?.control;
  if (box?.matches('[type=checkbox], [type=radio]')) return noteCheck(ov, box, box === e.target ? box.checked : box.type === 'radio' || !box.checked); // 이름표를 누르면 아직 바뀌기 전이에요
  const el = ov && e.target.closest(TAP);
  if (el && ov.contains(el)) noteTap(ov, el, e);
}, true);
addEventListener('pointerdown', (e) => {
  const ov = spot(e);
  if (!ov) return;
  if (e.target === ov) note({ do: 'key', key: 'Escape', end: 'close', say: '' }); // 바깥을 눌러 닫기
  else if (e.target.closest('canvas, video, audio, iframe, input[type=file], [contenteditable]')) rec.hard = true;
}, true);
const noteInput = (e) => {
  const ov = spot(e), el = e.target;
  if (!ov) return;
  if (el.type === 'file') { rec.hard = true; return; }
  if (el.type === 'checkbox' || el.type === 'radio' || !('value' in el)) return;
  const a = { do: 'type', ...clue(ov, el), v: el.value, say: el.tagName === 'SELECT' ? el.selectedOptions[0]?.textContent ?? '' : `“${el.value}”` }, last = rec.list.at(-1);
  rec.typed = performance.now();
  if (sameSpot(last, a)) rec.list.pop(); // 치는 중 — 마지막 글만
  note(a);
};
addEventListener('input', noteInput, true);
addEventListener('change', (e) => { if (e.target.tagName === 'SELECT') noteInput(e); }, true);
addEventListener('keydown', (e) => {
  const ov = spot(e);
  if (!ov || e.isComposing || e.keyCode === 229 || ['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) return;
  const typing = e.target.matches('input:not([type=checkbox], [type=radio]), textarea, select'), mod = e.ctrlKey || e.metaKey;
  if (typing && ((!mod && !e.altKey && (e.key.length === 1 || EDIT_KEYS.has(e.key))) || (mod && 'acvxz'.includes(e.key.toLowerCase())) || (e.key === 'Enter' && e.target.tagName === 'TEXTAREA' && !mod))) return; // 글로 적혀요
  const row = e.key === 'Enter' && e.target.dataset.f === 'search' && !e.shiftKey && !e.altKey && performance.now() - rec.typed > 600 && ov.querySelector('[data-f=hit][data-active=true]');
  if (row && row.matches(TAP)) { // 치고 고르는 목록: 몇 번째인지가 아니라 어느 줄인지 (방금 친 글의 결과가 아직이면 Enter 그대로)
    while (rec.list.at(-1)?.do === 'key' && /^Arrow(Up|Down)$/.test(rec.list.at(-1).key)) rec.list.pop();
    return noteTap(ov, row, e);
  }
  note({ do: 'key', key: e.key, code: e.code, ...(mod ? { mod } : {}), ...(e.shiftKey ? { shift: true } : {}), ...(e.altKey ? { alt: true } : {}), ...(e.key === 'Escape' ? { end: 'close' } : {}), say: '' });
}, true);

// ---- 다시 넣기 ----
/** run()으로 명령을 부르고, 뜨는 창에 answers를 차례로 넣어요 → { ok, message }. 창이 모두 닫히고 끝나야 돌아와요 */
export async function withAnswers(answers, run, busy) {
  const me = play = { list: answers.map((a) => ({ ...a })), error: '' };
  let ended = false;
  const before = modalCount(), done = Promise.resolve(run()).finally(() => { ended = true; });
  const over = () => ended && modalCount() <= before;
  try {
    while (me.list.length && !over()) {
      const a = me.list[0];
      if (a.k !== 'do') { await wait(30); continue; } // 그 창이 뜨면 스스로 받아 가요 (through)
      const el = await seek(a, before, over);
      if (me.list[0] !== a) continue;
      if (!el) { me.list = []; if (!over()) toast(txt('app.answers.stuck', { name: a.t || a.say || a.key }), 5000); break; }
      me.list.shift();
      act(el, a);
      await wait(a.do === 'type' ? 150 : 50);
    }
    await done;
    while (modalCount() > before || busy()) await wait(50);
  } finally { if (play === me) play = null; }
  return me.error ? { ok: false, message: me.error } : { ok: true, message: '', shown: true };
}
/** 창이 뜨고 그것이 보일 때까지 (목록을 받아 오는 창도 있어요) — 5초 */
async function seek(a, before, over) {
  for (const t0 = performance.now(); performance.now() - t0 < 5000 && !over(); await wait(40)) {
    const ov = modalCount() > before && topWindow();
    if (!ov) continue;
    if (a.do === 'key') return ov.contains(document.activeElement) ? document.activeElement : ov.querySelector('.wfx-dialog, .pdf-dlg') ?? ov;
    const list = same(ov, a, a.do === 'type'), el = list[a.n ?? 0] ?? (performance.now() - t0 > 1500 ? list.at(-1) : null);
    if (el && !el.disabled) return el;
  }
  return null;
}
function act(el, a) {
  const keys = { metaKey: false, ctrlKey: !!a.mod, shiftKey: !!a.shift, altKey: !!a.alt, bubbles: true, cancelable: true };
  if (a.do === 'key') return el.dispatchEvent(new KeyboardEvent('keydown', { key: a.key, code: a.code ?? '', ...keys }));
  if (a.do === 'check') { if (el.checked !== a.v) el.click(); return null; }
  if (a.do === 'tap') return el.dispatchEvent(new MouseEvent('click', keys));
  el.focus({ preventScroll: true });
  const proto = { SELECT: HTMLSelectElement, TEXTAREA: HTMLTextAreaElement }[el.tagName] ?? HTMLInputElement;
  Object.getOwnPropertyDescriptor(proto.prototype, 'value').set.call(el, a.v);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  return el.tagName === 'SELECT' && el.dispatchEvent(new Event('change', { bubbles: true }));
}
