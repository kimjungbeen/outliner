// 플러그인 UI 부품 (앱 바탕) — 플러그인은 api.ui로만 써요. 모든 플러그인 창이 같은 디자인 언어(모양 · 움직임 · 말투)를 쓰게 앱이 줘요.
//   화면 짜기: sheet(상태 · body로 그린 창) + VStack · HStack · Text · Button · TextField … (view/view.js — SwiftUI처럼 코드로)
//   층: ① 원자(view.js — 배치 · 글 · 입력 · 표시) ② 그릇(sheet 창 · floating 떠 있는 막대 · popover 붙는 작은 칸(popover.js) · toast)
//       ③ 조합(PickList 치고 고르는 목록 · form 칸 + 미리 보기 · choose/confirmDelete 고르기 · 입력 기록) ④ 플러그인은 ③에 값과 함수만
//   창: form(칸 · 미리 보기 — 데이터로) · prompt(고르는 입력창 — PickList) · dialog · choose · ask · confirmDelete · shell · toast
//   글: 창에 넣는 글은 rich 글 — 글자 그대로에 **굵게** · `코드` · 줄바꿈만 (플러그인은 HTML을 쓰지 않아요)
//   부품: el · esc · icon
//   입력 기록: remember(칸, 값) · loadHistory(칸) · toggleFavValue(칸, 값) ★ · forget(칸, 값) 한 줄 지우기 · clearHistory(칸, { favs }) 비우기 — 기록 줄마다 ✕ · ⇧Delete · ⌘⌫
//   CSS 클래스(style.css '플러그인 UI 부품'): wfx-input · wfx-btn(ghost · danger) · wfx-seg · wfx-flag · wfx-row · wfx-split · wfx-col · wfx-preview · wfx-presets · wfx-pill · wfx-help · wfx-more · wfx-after · wfx-actions …
import { http, toast as coreToast } from './base.js';
import { askText, modal, modalShell } from './dialog.js';

import { through } from './answers.js';
import { rich, makeForm, keepForm, sayForm, useForm } from './uiform.js';
import { claimSplit, releaseSplit } from './split.js';
import { floatWindow } from './front.js';
import { mount, VStack, Text, Button, Marked } from './view/view.js';
import { PickList, hitParts } from './view/pick.js';
import { txt } from './text.js';
import { icon as appIcon } from './icons.js';
import { dragCorner } from './kit/drag.js';
import { readLocal, writeLocal } from './kit/local.js';
// 코드로 화면 짜기 (SwiftUI처럼) — view.js 그대로. 쓰는 법은 view/README.md
export { mount, VStack, HStack, ZStack, Grid, Spacer, Divider, Section, List, ForEach, Disclosure, Text, Rich, Marked, LabeledValue, Badge,
  Button, IconButton, Chip, Element, Segmented, TextField, Toggle, Checkbox, Link, Picker, Embed, ColorWell, Swatch, Image, Audio, Meter, Dot, Spinner, Icon, Lines, Actions } from './view/view.js';
// 치고 고르는 목록 (⌘/ · prompt · jump · find가 같은 것) — view/pick.js
export { PickList, PickRow, hitParts } from './view/pick.js';
// 붙는 작은 칸 (태그 목록 · 태그 메뉴 · 글자 메뉴 · 툴팁이 같은 자리 잡기) — popover.js
export { popover, anchor } from './popover.js';
export { rich };
export { escapeHtml as esc } from './kit/text.js';

export function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

/** 예전 이름 — 모양은 이제 style.css에 늘 있어요 */
export function injectStyle() {}

// ---- 입력 기록: 명령마다 최근에 넣은 값 · ★ 즐겨찾기 (DB plugin_data 'wfx' / 'hist-<명령>' 에 저장 → 다른 창 · 기기도 같아요) ----
const HIST_MAX = 30;
const hk = (v) => JSON.stringify(v);
const histUrl = (key) => `/api/plugin-data/wfx/hist-${encodeURIComponent(key)}`; // 명령마다 입력 기록 ('wfx' / 'hist-<명령>')
export async function loadHistory(key) {
  try {
    const v = (await http(histUrl(key))).value || {};
    return { recent: Array.isArray(v.recent) ? v.recent : [], favs: Array.isArray(v.favs) ? v.favs : [] };
  } catch { return { recent: [], favs: [] }; }
}
function saveHistory(key, h) {
  return http(histUrl(key), 'PUT', { value: h }).catch(() => {});
}
/** 실행한 값을 '최근'에 올려요 (같은 값은 하나만, 맨 앞으로) */
export async function remember(key, v) {
  if (v == null || (typeof v === 'string' && !v.trim())) return;
  const h = await loadHistory(key);
  h.recent = [{ v, t: Date.now() }, ...h.recent.filter((x) => hk(x.v) !== hk(v))].slice(0, HIST_MAX);
  await saveHistory(key, h);
}
/** ★ 넣기/빼기 → 바뀐 기록 */
export async function toggleFavValue(key, v) {
  const h = await loadHistory(key);
  const i = h.favs.findIndex((x) => hk(x) === hk(v));
  if (i >= 0) h.favs.splice(i, 1); else h.favs.push(v);
  await saveHistory(key, h);
  return h;
}
/** 기록에서 그 값 지우기 (최근 · ★ 모두) → 바뀐 기록 */
export async function forget(key, v) {
  const h = await loadHistory(key);
  h.recent = h.recent.filter((x) => hk(x.v) !== hk(v));
  h.favs = h.favs.filter((x) => hk(x) !== hk(v));
  await saveHistory(key, h);
  return h;
}
/** 기록 비우기 — favs: true면 ★ 고정도 같이 (기본은 최근만) → 바뀐 기록 */
export async function clearHistory(key, { favs = false } = {}) {
  const h = await loadHistory(key);
  h.recent = [];
  if (favs) h.favs = [];
  await saveHistory(key, h);
  return h;
}
export function ago(t) {
  const s = Math.max(0, (Date.now() - t) / 1000);
  if (s < 60) return txt('app.ui.just_now');
  if (s < 3600) return txt('app.ui.minutes_ago', { floor: Math.floor(s / 60) });
  if (s < 86400) return txt('app.ui.hours_ago', { floor: Math.floor(s / 3600) });
  if (s < 86400 * 30) return txt('app.ui.days_ago', { floor: Math.floor(s / 86400) });
  return new Date(t).toLocaleDateString('sv-SE');
}
/** 기록 → 보여 줄 항목들: ★ (넣은 순) → 최근 (★ 제외, 최근 순) */
function historyEntries(h) {
  const favKeys = new Set(h.favs.map(hk));
  return [
    ...h.favs.map((v) => ({ v, kind: 'fav', t: h.recent.find((x) => hk(x.v) === hk(v))?.t })),
    ...h.recent.filter((x) => !favKeys.has(hk(x.v))).map((x) => ({ v: x.v, kind: 'recent', t: x.t })),
  ];
}
// ---- 고르는 입력창 (prompt) ----
// 앱의 치고 고르는 목록(view/pick.js — ⌘/ · jump · find와 같은 모양)을 위쪽 찾기 창(sheet 'palette')에 띄워요.
// resultItems: 문자열 목록(입력으로 걸러져요). 반환: 입력한 글자 / 고른 항목 / 취소하면 null
// 화살표로 항목을 고른 뒤 Enter를 누르면 고른 항목이, 그렇지 않으면 입력한 글자가 반환돼요.
// pick: true면 항상 강조된 항목을 우선 반환해요(명령 팔레트용).
// history: '명령 이름'을 주면 그 명령의 ★ 즐겨찾기 · 최근 입력이 목록 맨 위에 나오고, 실행한 값은 최근 기록에 쌓여요.
//          ☆를 누르거나 ⇧Enter(고른 줄, 아무것도 안 골랐으면 입력한 글자)로 ★. 입력칸이 비어 있으면 Enter는 맨 위 줄을 실행해요.
// 줄의 ✎ 또는 Tab: 그 줄의 글자를 실행하지 않고 입력칸에 넣어요 — 고쳐서 Enter로 실행.
// numbers: true면 앞 아홉 줄에 번호를 달고, 숫자 키(입력칸이 비었을 때 · 숫자 키패드는 언제나)로 그 줄을 바로 골라요.
// source(글) → [{ v, label, sub }]: 목록을 그때그때 받아 올 때 (서버 검색 등) — 고르면 그 줄의 v를 돌려줘요 (글자를 걸러 보지 않아요). '치고 고르는 창'은 모두 이 모양 하나예요
let prompting = false;
let pickedLabel = null; // 마지막으로 고른 줄의 글 (받아 온 목록이면 값과 달라요)
/** 줄 끝 작은 단추 (★ · ✕ · ✎): 눌러도 입력 칸의 커서를 빼앗지 않고, 줄을 누른 것으로 치지 않아요 */
const rowBtn = (label, title, fn, { show = false, cls = '' } = {}) => {
  const b = Button(label).style('plain').size('sm').cls(`v-rowbtn ${cls}`).tooltip(title).label(title)
    .event('mousedown', (e) => e.preventDefault()).event('click', (e) => { e.stopPropagation(); fn(); });
  return show ? b : b.revealOnHover();
};
export const prompt = (...a) => through('pick', () => askPrompt(...a), { say: (v) => String(pickedLabel ?? (typeof v === 'object' ? '' : v)).slice(0, 60) });
async function askPrompt(message = txt('app.ui.type_here'), resultItems = [], { pick = false, history = null, value: initial = '', source = null, numbers = false } = {}) { // value: 입력 칸에 미리 넣을 글 (고른 글자)
  if (prompting) return null;
  prompting = true; pickedLabel = null;
  let hist = history ? await loadHistory(history).catch(() => null) : null;
  const build = () => {
    const h = hist ? historyEntries(hist) : [], seen = new Set(h.map((e) => hk(e.v)));
    return [...h, ...resultItems.filter((x) => !seen.has(hk(x))).map((v) => ({ v, kind: 'preset' }))];
  };
  const listOf = (s) => (source ? s.got : s.all.filter((it) => String(it.v).toLowerCase().includes(s.q.toLowerCase())));
  let seq = 0, wait = 0;
  const fetchList = (q, set) => { // 받아 오는 목록: 고친 글로 다시 받아요 (늦게 온 옛 답은 버려요)
    const my = ++seq;
    Promise.resolve(source(q)).then((list) => { if (my === seq) set({ got: (list || []).map((x) => ({ ...x, kind: 'src' })), at: 0 }); }).catch(() => {});
  };
  try {
    const value = await sheet({
      size: 'palette', cls: 'v-prompt',
      state: { q: String(initial ?? ''), at: 0, nav: false, all: build(), got: [] },
      task: (s, set) => { if (source) fetchList(s.q, set); },
      body: (s, set, close) => {
        const list = listOf(s), at = Math.min(s.at, Math.max(0, list.length - 1));
        const toggleStar = async (v) => {
          if (!hist || v == null || v === '') return;
          hist = await toggleFavValue(history, v);
          const all = build();
          set({ all, at: Math.max(0, listOf({ ...s, all }).findIndex((it) => it.v === v)) });
        };
        const drop = async (v) => { // 기록 한 줄 지우기 (✕ · ⇧Delete · ⌘⌫)
          if (!hist) return;
          hist = await forget(history, v);
          set({ all: build() });
        };
        const putIn = (v) => { // 고른 줄의 글자를 입력칸에 넣기만 해요(실행하지 않음) — 이제 Enter는 입력칸의 글자를 실행해요
          const q = String(v);
          set({ q, nav: false, at: Math.max(0, listOf({ ...s, q }).findIndex((it) => String(it.v) === q)) });
          requestAnimationFrame(() => { const i = document.querySelector('.v-prompt [data-f=search]'); if (i) { i.focus({ preventScroll: true }); i.setSelectionRange(q.length, q.length); } });
        };
        const done = (it) => { if (it.kind === 'src') pickedLabel = it.label ?? null; close(it.kind === 'src' ? it.v : String(it.v).trim()); };
        return PickList({
          q: s.q, placeholder: message, items: list, at, numbers,
          onType: (q) => {
            if (source) { set({ q }); clearTimeout(wait); wait = setTimeout(() => fetchList(q, set), 120); return; }
            const exact = listOf({ ...s, q }).findIndex((it) => String(it.v).toLowerCase() === q.toLowerCase());
            set({ q, at: Math.max(0, exact), nav: false });
          },
          onAt: (i) => set({ at: i }),
          onPick: done,
          onEnter: () => {
            if (source) { if (list.length) done(list[at]); return; } // 받아 온 목록은 줄을 골라야 해요
            close((pick || s.nav || (hist && !s.q)) && list.length ? String(list[at].v) : s.q);
          },
          onKey: (e, it) => {
            const plain = !e.metaKey && !e.ctrlKey && !e.altKey;
            if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && plain && !e.shiftKey) {
              if (list.length) set({ nav: true, at: Math.max(0, Math.min(list.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1))) });
              return true;
            }
            if (e.key === 'Tab' && plain && !e.shiftKey) { if (it && !source) putIn(it.v); return true; } // 포커스가 입력칸을 벗어나지 않게
            if (hist && it && it.kind !== 'preset' && it.kind !== 'src' && ((e.key === 'Delete' && e.shiftKey) || (e.key === 'Backspace' && (e.metaKey || e.ctrlKey) && (s.nav || !s.q)))) { drop(it.v); return true; }
            if (e.key === 'Enter' && e.shiftKey && hist) { toggleStar((s.nav || !s.q) && it ? it.v : s.q); return true; }
            return false;
          },
          empty: txt('app.ui.no_match'),
          row: (it) => {
            if (it.kind === 'src') return VStack({ gap: 1 }, Text(it.label ?? String(it.v)), it.sub && Text(it.sub).font('caption').color('mute').lines(1)).grow();
            const fav = it.kind === 'fav';
            return [
              hist && rowBtn(fav ? '★' : '☆', fav ? txt('app.ui.unfav') : txt('app.ui.fav_key'), () => toggleStar(it.v), { show: fav, cls: fav ? 'on' : '' }),
              Marked(hitParts(String(it.v), s.q)).wrap().grow(),
              it.kind !== 'preset' && it.t && Text(ago(it.t)).font('caption').color('mute'),
              hist && it.kind !== 'preset' && rowBtn('✕', txt('app.ui.forget_key'), () => drop(it.v)),
              rowBtn('✎', txt('app.ui.fill_input'), () => putIn(it.v)),
            ];
          },
        });
      },
    });
    if (history && value != null && value !== '') remember(history, value);
    return value;
  } finally { prompting = false; clearTimeout(wait); }
}

// ---- 대화상자 · 알림 ----
/** 대화상자 → 눌린 단추의 value(없으면 label) · close(v)로 닫은 값 · Esc · 바깥 = null
 *  dialog(제목, 내용, 단추들) — 내용: HTML | Node | (close) => Node. 단추: [{ label, value?, cls?('ghost' · 'danger'), primary? }]
 *  dialog({ title, body, buttons, cls, onKey, focus, outside, still }) — 키 · 바깥 누르기 · 움직임까지 정할 때 (still: 나타나는 움직임 없이)
 *  close(v, { instant: true }): 사라지는 움직임 없이 바로 닫기 (같은 자리에 다른 창을 바로 열 때) */
export function dialog(title, content, actions = [], opts = {}) {
  if (title && typeof title === 'object') return modal({ plugin: true, ...title, body: typeof title.body === 'string' ? rich(title.body) : title.body });
  return modal({ ...opts, title, body: typeof content === 'string' ? rich(content) : content, plugin: true, buttons: actions.map((a) => ({ label: a.label, cls: a.cls, primary: a.primary, danger: a.danger, ...('value' in a ? { value: a.value } : {}) })) });
}
const rank = (b) => (b.primary ? 0 : b.value === null ? 2 : 1);
/** 단추 고르기 → 고른 단추의 value (value가 없으면 번호, 0부터) · 취소하면 null. labels: ['A-Z', 'Z-A'] · [{ label, value, primary }] */
export const choose = (title, html, labels) => { // 기본 단추(primary)만 파랗게 맨 위에, 나머지는 옅게, 취소(value: null)는 맨 아래 조용히
  const buttons = labels.map((l, i) => { const o = typeof l === 'object' ? { ...l, value: 'value' in l ? l.value : i } : { label: l, value: i }; return o.primary || o.danger || o.cls ? o : { ...o, cls: o.value === null ? 'quiet' : 'ghost' }; })
    .sort((a, b) => rank(a) - rank(b));
  return through('choice', () => dialog(title, html, buttons, { cls: 'narrow' }), { say: (v) => String(buttons.find((b) => b.value === v)?.label ?? '') });
};
/** 글 받기 (여러 줄) → { action: 누른 단추의 value, text } · 취소하면 null */
export const ask = (title, value, buttons, note = '') => askText(title, value, buttons, rich(note));
/** 지우기 · 삭제 전에 한 번 더 물어요 (취소 · 빨간 단추) → 지우면 true */
export const confirmDelete = (title, html, verb = txt('app.ui.delete')) =>
  through('sure', () => dialog({ title, body: html, cls: 'narrow', buttons: [{ label: verb, value: true, cls: 'danger' }, { label: txt('common.cancel'), value: false, cls: 'quiet' }], focus: (d) => d.querySelector('.wfx-btn.danger') }).then((v) => v === true), { say: () => verb, sure: true }); // 앱의 지우기 확인처럼 Enter = 지우기
/** 빈 창 틀 → { dlg, close } — 다 직접 그릴 때 (plugin: false면 앱 창 모양 .pdf-dlg) */
export const shell = (o = {}) => modalShell({ plugin: true, ...o });
/** 아래쪽 알림 (앱과 같은 자리 · 모양). sec 초 · err면 빨간색 */
export const toast = (msg, sec = 2, err = false) => coreToast(msg, sec * 1000, err);
/** 앱이 쓰는 그림 (svg 글, 선 아이콘 · currentColor) — 플러그인도 앱과 같은 아이콘을 써요 (icons.js). 기본 14px
 *  'link' 🔗 · 'bookmark' 책갈피 · 그 밖에 앱 아이콘 이름(prev · next · download · close · open … · media.play) — 이름 목록은 api.icons() */
export const icon = (name, size = 14) => appIcon(name, size);

/** 칸 · 미리 보기 창 (데이터로) — 쓰는 법은 uiform.js */
const askForm = makeForm({ sheet, hist: { load: loadHistory, star: toggleFavValue, drop: forget, entries: historyEntries, ago, remember } });
export const form = (spec) => through('form', () => askForm(spec), { say: (v) => sayForm(spec, v), keep: (v) => keepForm(spec, v), use: (v) => useForm(spec, v) });

/** 끌어서 옮기기 (재생 막대와 같아요): 놓은 곳에서 가까운 화면 모서리로 튕기듯 붙고, 다음에도 그 모서리에 → 멈추는 함수 */
function movable(box, skip, key) {
  const was = key && readLocal(key);
  if (/^[tb][lr]$/.test(was)) box.dataset.corner = was;
  const onDown = (e) => {
    if (e.button || e.target.closest(skip) || box.matches('.full, .split')) return; // 화면 가득 · 화면 분할은 옮기지 않아요
    dragCorner(e, box, (c) => { box.dataset.corner = c; if (key) writeLocal(key, c); });
  };
  box.addEventListener('pointerdown', onDown);
}
/** 창을 막지 않는 작은 막대 (화면 왼쪽 아래): floating({ state, body: (상태, set, close) => 뷰 }) → { state, set, close }
 *  떠 있어도 글을 계속 쓸 수 있고, 눌러도 글 칸의 커서를 빼앗지 않아요 — 녹음처럼 뒤에서 도는 일을 보여 줄 때
 *  panel: true면 오른쪽 아래의 패널 — 안에 입력 칸을 둘 수 있어요 (단추만 커서를 빼앗지 않아요)
 *  빈 곳을 끌면 놓은 곳에서 가까운 화면 모서리로 붙어요 (재생 막대와 같아요). id를 주면 그 모서리를 기억해요
 *  layout: 처음 모양 · setLayout('float' · 'split' · 'full') → 됐는지: 떠 있기 · 화면 분할(split.js) · 화면 가득 · layout() → 지금 모양
 *  분할 칸은 하나예요: 다른 쪽이 가져가면 떠 있기로 바뀌고 onLayout('float'), 그쪽이 내놓으면 돌아오고 onLayout('split').
 *  keepSplit() → 참이면 칸을 뺏기지 않아요 (그때 상대의 setLayout('split')은 false) */
export function floating({ state = {}, body, panel = false, id = '', layout = 'float', onLayout = null, keepSplit = null } = {}) {
  const box = el('div', panel ? 'v-host ui-float panel' : 'v-host ui-float');
  const NO_DRAG = 'button, input, textarea, select, a, .v-scroll'; // 누르거나 글을 고르는 곳
  box.addEventListener('mousedown', (e) => { if (!panel || !e.target.closest('input, textarea, select, a, .v-scroll')) e.preventDefault(); });
  movable(box, NO_DRAG, id && `outliner.float.corner.${id}`);
  const unfloat = floatWindow(box); // 누르면 맨 위로 (보기 팝업과 같은 차례)
  let now = 'float';
  const moved = (mode) => { now = mode; onLayout?.(mode); }; // 다른 쪽이 분할 칸을 가져가거나 돌려줬어요
  const setLayout = (mode) => {
    if (mode === 'split' && !claimSplit(box, { leave: () => moved('float'), resume: () => moved('split'), keep: keepSplit })) return false;
    box.classList.toggle('full', mode === 'full');
    if (mode !== 'split') releaseSplit(box);
    now = mode;
    dispatchEvent(new Event('resize')); // 열려 있는 파일 보기가 바뀐 너비에 맞춰요
    return true;
  };
  const close = () => { m.stop(); unfloat(); releaseSplit(box); box.remove(); };
  document.body.append(box);
  const m = mount(box, state, (s, set) => body(s, set, close));
  if (layout !== 'float') setLayout(layout);
  return { state: m.state, set: m.set, close, setLayout, layout: () => now };
}

/** 코드로 그린 창: sheet({ title, state, body: (상태, set, close) => 뷰, size: 'auto'|'wide', still, onKey: (e, 상태, set, close) => 받았으면 true }) → close(값) · Esc · 바깥 = null
 *  task(상태, set, close): 연 뒤 한 번 (불러오기) · size 'wide' 넓게 · 'full' 화면 가득 (달력처럼) · 'palette' 위쪽 찾기 창 (결과가 아래로) · 앱 창 틀(움직임 · 겹친 창 · 단축키 막기)은 그대로, 안은 view.js로 */
export function sheet({ title = '', state = {}, body, task = null, size = 'auto', still = false, onKey = null, outside = true, cls = '', blur = false } = {}) { // blur: 뒤 화면을 흐리게 (복습 카드처럼 미리 보면 안 될 때)
  let m = null;
  if (blur) document.body.classList.add('ui-blur-behind');
  return modal({
    plugin: true, title, still, outside, cls: [{ wide: 'split', full: 'full', palette: 'palette' }[size] || '', cls].filter(Boolean).join(' '),
    onKey: onKey && ((e, close) => onKey(e, m.state, m.set, close)),
    body: (close) => { const host = el('div', 'v-host'); m = mount(host, state, (s, set) => body(s, set, close), { task: task && ((s, set) => task(s, set, close)) }); return host; },
    focus: (dlg) => dlg.querySelector('[data-autofocus]') || dlg.querySelector('input, textarea') || dlg.querySelector('.v-btn.v-primary') || dlg.querySelector('button'),
  }).finally(() => { m?.stop(); if (blur) document.body.classList.remove('ui-blur-behind'); }); // 닫히는 동안 다시 그리거나 커서를 가져가지 않게
}
