// 보기 안에서 찾기 칸 — PDF · 문서 · 표 · 한글 · 슬라이드 · 압축이 같은 모양 · 같은 키를 써요
//   findBar : 칸 · 단추 · 키만 (Enter 다음 · ⇧Enter 이전 · Esc 닫기 · 화면 가득일 때 ⌘F). 어떻게 찾는지는 몰라요
//   findHits: findBar + 결과 목록 (n / 전체 · 다음 · 이전). 보기는 찾기(search) · 칠하기(paint) · 그 결과로 가기(show)만 줘요
import { mk } from './base.js';
import { modalOpen } from './dialog.js';
import { iconBtn } from './icons.js';
import { debounce } from './kit/async.js';
import { findRe } from './kit/text.js';
import { txt } from './text.js';

const bars = new WeakMap(); // 보기 카드 → 그 찾기 칸
addEventListener('keydown', (e) => { // 화면 가득인 보기에서 ⌘F · Ctrl+F = 그 파일에서 찾기
  if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey || e.code !== 'KeyF' || e.isComposing || modalOpen()) return;
  const bar = [...document.querySelectorAll('.vf-full')].map((c) => bars.get(c)).find(Boolean);
  if (bar) { e.preventDefault(); e.stopPropagation(); bar.set(true); }
}, true);

/** button: 켜고 끄는 단추 · label: 칸 이름 · hint: 흐린 안내 글 (기본 label)
 *  run(): 글 · 정규식이 바뀌면 (delay ms 모아서) · enter(back): Enter (back: ⇧) · opened() · closed(): 켜고 끈 뒤 · steps: 정규식 · 이전 · 다음 단추가 있는지
 *  → { bar(놓을 칸), set(켜기), isOpen(), query(), regex(), fill(글, 정규식), say(개수 글) } */
export function findBar(card, { button, label, hint = label, delay = 200, steps = true, run, enter, step = () => {}, opened = () => {}, closed = () => {} }) {
  const bar = mk('div', 'att-pdffind'); bar.hidden = true;
  const input = mk('input', 'att-pdffindq'); input.type = 'search'; input.placeholder = hint; input.setAttribute('aria-label', label); input.spellcheck = false;
  const count = mk('span', 'att-pdffindn'); count.setAttribute('role', 'status');
  const close = iconBtn('close', txt('app.findbar.close'));
  const rx = mk('input'); rx.type = 'checkbox';
  const later = debounce(run, delay);
  if (steps) {
    // '정규식': 찾기 창들(jump · find)과 같은 켜고 끄기 (view.js Toggle과 같은 모양 · 눌러도 찾기 칸의 커서는 그대로)
    const rxBox = mk('label', 'v-toggle att-pdfrx'), mark = mk('span'); mark.textContent = '.*';
    rxBox.title = txt('app.findbar.regex'); rxBox.append(rx, mark);
    rxBox.onmousedown = (e) => e.preventDefault();
    rxBox.onclick = (e) => { if (e.target !== rx) { e.preventDefault(); rx.click(); } };
    rx.onchange = () => run();
    const prev = iconBtn('up', txt('app.findbar.prev')), next = iconBtn('down', txt('app.findbar.next'));
    prev.onclick = () => step(-1); next.onclick = () => step(1);
    bar.append(input, rxBox, count, prev, next, close);
    bars.set(card, { set: (on) => set(on) });
  } else bar.append(input, count, close);

  const show = (on) => { bar.hidden = !on; button.setAttribute('aria-pressed', String(on)); if (on) { input.focus(); input.select(); } };
  const set = (on) => { show(on); return on ? opened() : closed(); };
  button.setAttribute('aria-pressed', 'false');
  button.onclick = () => set(bar.hidden);
  close.onclick = () => set(false);
  input.addEventListener('input', later);
  input.addEventListener('keydown', (e) => {
    e.stopPropagation(); // 앱 단축키로 새지 않게
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === 'Enter') { e.preventDefault(); later.cancel(); enter(e.shiftKey); }
    else if (e.key === 'Escape') { e.preventDefault(); set(false); }
  });
  return {
    bar, set, show,
    isOpen: () => !bar.hidden,
    query: () => input.value.trim(),
    regex: () => rx.checked,
    fill(q, regex = false) { input.value = q; rx.checked = !!regex; },
    say: (t) => { count.textContent = t; },
  };
}

/** ready(): 찾기를 켜면 먼저 (아직 안 그렸으면 그리기) · search(정규식, 글) → 결과들 | null(아직 못 찾아요) · re(): 정규식을 만드는 법 (기본 kit/text.js findRe)
 *  paint(결과들, 지금 것): 칠하기 · show(결과, 번호): 그 결과가 보이게 · first(결과들) → 처음 갈 번호
 *  → findBar의 것 + { run(), refresh()(켜져 있으면 다시 찾기), go(번호), find(글, { regex, nth }), hits() } */
export function findHits(card, { ready = () => {}, search, re = (q, regex) => findRe(q, { regex }), paint, show, first = () => 0, ...opts }) {
  let hits = [], at = -1;
  const tell = () => ui.say(!ui.query() ? '' : hits.length ? `${at + 1} / ${hits.length}` : txt('common.none'));
  const clear = () => { hits = []; at = -1; };
  function run() {
    clear();
    const q = ui.query();
    let rx;
    try { rx = q && re(q, ui.regex()); } catch { paint(hits, at); ui.say(txt('app.findbar.regex_error')); return; }
    hits = (q && search(rx, q)) || [];
    if (hits.length) go(first(hits)); else { paint(hits, at); tell(); }
  }
  function go(i) {
    if (!hits.length) return;
    at = (i + hits.length) % hits.length;
    paint(hits, at); tell();
    show(hits[at], at);
  }
  const step = (d) => go(at + d);
  const ui = findBar(card, {
    ...opts, run, step,
    enter: (back) => (hits.length ? step(back ? -1 : 1) : run()),
    opened: async () => { await ready(); if (ui.query()) run(); },
    closed: () => { clear(); paint(hits, at); tell(); },
  });
  return Object.assign(ui, { run, go, hits: () => hits, at: () => at, refresh: () => { if (ui.isOpen() && ui.query()) run(); } });
}
