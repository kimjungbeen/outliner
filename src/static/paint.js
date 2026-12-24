// 글자 모양: 마크다운 기호 · 태그 · 링크 색 · 링크와 태그 누르기
import { $, mk, state } from './base.js';
import { popover } from './popover.js';
import { Element } from './view/view.js';
import { caretOffset, composing, setCaret } from './caret.js';
import { inTagMenu, paletteCommands, runCommandNow } from './commands.js';
import { hooks, updateNode } from './data.js';
import { fileLinks, hlDark, linkParts, mdLinks, mdSegments, TASK_RE } from './markdown.js';
import { SYNTAX_TYPES, syntaxTokens } from './syntax.js';
import { copyButton } from './codecopy.js'; // 코드 블록 오른쪽 위의 복사 단추
import { txt } from './text.js';

// ---- 커서 ----

// ---- 마크다운 모양 (앱 기본): 글(기호 포함)은 그대로 두고 보이는 모양만 꾸며요 (**굵게** · *기울임* · `코드` · ~~취소~~ · ==형광== · # 제목 · > 인용 · ---) ----
// 어디가 서식인지는 markdown.js의 mdSegments (plain · 내보내기도 같은 규칙). 플러그인은 글 모양에 끼어들지 않아요 — 서식을 넣는 명령(bold · highlight …)만 있어요
const segSig = (x) => `${x.k}${x.bg ?? ''}${x.span ?? ''}${x.t.length}${x.kids ? `(${x.kids.map(segSig).join(',')})` : ''}`;
const mdSig = (md, links) => `${md ? `${md.block}${md.lang ?? ''}|${md.segs.map(segSig).join(',')}` : ''}${links ? '|l' : ''}`;
/** 글 조각 → 노드들. 링크 · 첨부 표시는 [ · 글자 · ](주소)로 나눠요 — 기호와 주소는 커서가 없을 때 보이지 않아요 (CSS만, 글은 그대로) */
const linkNodes = (t) => (linkParts(t) || [{ t }]).map((p) => {
  if (!p.k) return document.createTextNode(p.t);
  const sp = document.createElement('span'); sp.className = `md-${p.k}`; sp.textContent = p.t;
  return sp;
});
/** 글자 칸의 생김새: 글자 조각마다 [감싼 태그 · 서식 이름들] + 글자 (복사 단추처럼 고칠 수 없는 건 빼요) */
function textShape(root) {
  const out = [], w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let t = w.nextNode(); t; t = w.nextNode()) {
    if (t.parentElement.closest('[contenteditable="false"]')) continue;
    const path = [];
    for (let e = t.parentElement; e && e !== root; e = e.parentElement) path.push(`${e.tagName}.${e.className}`);
    out.push(`${path.join('<')}\u0000${t.nodeValue}`);
  }
  return out.join('\u0001');
}
/** el에 글을 넣으며 서식 조각으로 나눠요. 같은 모양이면 건드리지 않아요 (커서가 흔들리지 않게)
 *  check: 타이핑으로 브라우저가 고친 칸 — 글은 같아도 글자가 엉뚱한 조각(숨는 링크 주소 · 기호, 브라우저가 넣은 <font>)에 들어갔을 수 있어 생김새까지 봐요 */
function paintText(el, content, { block = true, check = false } = {}) {
  const md = mdSegments(content), links = !!linkParts(content), sig = mdSig(md, links);
  if (el.textContent === content && (el._md ?? '') === sig && (!check || sameShape(el, content, md))) return false;
  el._md = sig;
  if (block && md?.block) el.dataset.md = md.block; else delete el.dataset.md;
  if (md?.cols) el.style.setProperty('--md-cols', md.cols); else el.style.removeProperty('--md-cols'); // 표: 칸 수
  if (md?.lang) el.dataset.lang = md.lang; else delete el.dataset.lang; // 코드 블록: 언어 이름
  if (!md && !links) { el.textContent = content; return true; }
  el.replaceChildren(...mdNodes(content, md));
  freshen(el);
  if (md?.block === 'codeblock') el.append(copyButton(el)); // 글자 없는 단추라 글은 그대로
  return true;
}
/** 새로 그린 기호는 움직이지 않고 바로 제 모양으로 (드러나는 움직임은 커서를 놓고 뺄 때만 — style.css). 두 번 그린 뒤 풀어요 */
function freshen(el) {
  if (el._fresh) return;
  el._fresh = true; el.classList.add('md-fresh');
  requestAnimationFrame(() => requestAnimationFrame(() => { el._fresh = false; el.classList.remove('md-fresh'); }));
}
/** 지금 칸의 글자 조각들이 새로 그린 것과 같은지 */
function sameShape(el, content, md) {
  const tmp = document.createElement('div'); tmp.append(...mdNodes(content, md));
  return textShape(el) === textShape(tmp);
}
/** 글 → 서식 조각 노드들 */
function mdNodes(content, md) {
  const draw = (x) => {
    if (!x.k) return linkNodes(x.t);
    const sp = document.createElement('span'); sp.className = x.k.split(' ').map((k) => `md-${k}`).join(' ');
    if (x.kids) sp.append(...x.kids.flatMap(draw)); // 표의 칸: 칸 안의 서식까지
    else if (x.k === 'mk' || x.k === 'tsep' || x.k === 'pre' || x.k.split(' ').includes('code')) sp.textContent = x.t; else sp.append(...linkNodes(x.t)); // 기호 · 코드는 글자 그대로
    if (x.span) sp.style.gridColumn = `span ${x.span}`; // 칸이 모자란 줄은 마지막 칸이 나머지를 채워요
    if (x.bg) { sp.style.backgroundColor = x.bg; sp.style.color = hlDark(x.bg) ? '#fff' : '#1d1d1f'; } // 형광펜: Gem처럼 불투명한 색 · 어두운 색이면 흰 글자
    return [sp];
  };
  return (md?.segs || [{ t: content }]).flatMap(draw);
}

/** 타이핑하는 동안: 잠깐 멈추면 모양을 다시 맞춰요 (커서 자리 그대로, 한글 조합 · 글자 선택 중에는 기다려요) */
function scheduleMdPaint(el, getContent, block = true) {
  clearTimeout(el._mdT);
  const again = () => {
    el._mdT = 0;
    if (!el.isConnected) return;
    if (composing || (document.activeElement === el && !getSelection().isCollapsed)) { el._mdT = setTimeout(again, 300); return; }
    const content = getContent();
    const focused = document.activeElement === el, pos = focused ? caretOffset(el) : 0;
    if (!paintText(el, content, { block, check: true })) return;
    if (focused) setCaret(el, pos, true);
    scheduleMarks(0, el); // 새로 그린 글자에 태그 · 주소 색도 다시 (벗어난 칸도)
  };
  el._mdT = setTimeout(again, 250);
  el._mdNow = again;
}
// 칸을 벗어나면 기다리던 모양 맞추기를 바로 해요 (글자를 고른 채 벗어나도 잠깐 옛 모양이 남지 않게)
document.addEventListener('focusout', (e) => {
  const el = e.target;
  if (!el?._mdT) return;
  clearTimeout(el._mdT);
  el._mdT = setTimeout(() => el._mdNow?.(), 0);
}, true);

/** ↑·↓를 브라우저에 맡긴 뒤, 첫 줄/마지막 줄이라 커서가 그대로면 글의 처음/끝으로 보내요 */
function edgeAfterDefault(el, before, back) {
  requestAnimationFrame(() => {
    if (document.activeElement !== el || !getSelection().isCollapsed) return;
    if (caretOffset(el) === before) setCaret(el, back ? 0 : 'end');
  });
}
/** 커서를 둘 글자 칸: 트리의 그 항목, 그 항목이 지금 들어와 있는 항목이면 제목 */
const textElOf = (id) => document.querySelector(`#tree .text[data-id="${id}"]`) ?? (id != null && id === state.zoom && !$('#title').hidden ? $('#title') : null);

// ---- 태그 · 링크 색 (CSS Custom Highlight API: 글자를 고치지 않고 색만 입혀요. 지원하지 않는 브라우저에선 그냥 안 칠해져요) ----
const TAG_RE = /(?<![\p{L}\p{N}_])[#@][\p{L}\p{N}][\p{L}\p{N}_:-]*/gu;
const URL_RE = /\b(?:https?:\/\/|www\.)[^\s<>"'）)\]]+[^\s<>"'）)\].,;:!?]/giu;
let marksTimer = 0;
/** 미뤄 둔 칠하기를 지금 바로 (다시 그린 프레임에 함께) */
function flushMarks() { clearTimeout(marksTimer); marksTimer = 0; paintMarks(); }
function scheduleMarks(delay = 0, el = null) {
  if (!globalThis.CSS?.highlights) return;
  if (el && !marksTimer) { // 타이핑: 고친 칸만
    marksTimer = setTimeout(() => { marksTimer = 0; requestAnimationFrame(() => paintMarksOf(el)); }, delay);
    return;
  }
  clearTimeout(marksTimer);
  marksTimer = setTimeout(() => { marksTimer = 0; requestAnimationFrame(paintMarks); }, delay);
}
const markOf = new WeakMap(); // 글자 칸 → 그 칸에 칠한 범위들 (고친 칸만 다시 칠하려고)
const MARK_HINT = /[#@]|www\.|http|\/files\//i;
// [글자](주소)의 글자 · 기호는 paintText가 나눠서 CSS로 칠해요. 여기는 단독 주소와 태그
function marksFor(el, tags, ltext) {
  markOf.delete(el);
  const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let t = w.nextNode(); t; t = w.nextNode()) {
    const v = t.nodeValue;
    if (!v || !MARK_HINT.test(v) || t.parentElement.classList.contains('md-lsrc') || t.parentElement.closest('.md-pre')) continue; // 코드 안의 # · 주소는 코드예요
    const mine = [];
    for (const m of v.matchAll(URL_RE)) { const r = new Range(); r.setStart(t, m.index); r.setEnd(t, m.index + m[0].length); ltext.push(r); mine.push(r); }
    for (const m of v.matchAll(TAG_RE)) {
      if (isInLink(v, m.index)) continue; // 주소 안의 #조각은 링크 색으로
      const r = new Range(); r.setStart(t, m.index); r.setEnd(t, m.index + m[0].length); tags.push(r); mine.push(r);
    }
    if (mine.length) markOf.set(el, (markOf.get(el) || []).concat(mine));
  }
}
function paintMarks() { // 화면 전체 (다시 그린 뒤). 글자 칸에 # @ http www 가 없으면 건너뛰어 빨라요
  const tags = [], ltext = [];
  for (const el of document.querySelectorAll('#title:not([hidden]), #tree .text')) { // 줌인한 제목도 같은 색
    const s = el.textContent;
    if (s.length < 2 || !MARK_HINT.test(s)) continue;
    marksFor(el, tags, ltext);
  }
  CSS.highlights.set('tag', new Highlight(...tags));
  CSS.highlights.set('linktext', new Highlight(...ltext));
  const code = Object.fromEntries(SYNTAX_TYPES.map((k) => [k, []]));
  for (const el of document.querySelectorAll('#title:not([hidden])[data-md="codeblock"], #tree .text[data-md="codeblock"]')) codeFor(el, code);
  for (const k of SYNTAX_TYPES) CSS.highlights.set(`code-${k}`, new Highlight(...code[k]));
}
// ---- 코드 블록 문법 색 (syntax.js가 조각을 나누고, 여기서 그 글자 범위를 칠해요 — 글은 그대로라 고치는 중에도 색이 남아요) ----
const codeOf = new WeakMap(); // 글자 칸 → [[종류, 범위]] (고친 칸만 다시 칠하려고)
function codeFor(el, bucket) {
  codeOf.delete(el);
  const pre = el.querySelector(':scope > .md-pre'), t = pre?.firstChild;
  if (!t || t.nodeType !== 3) return;
  const mine = [];
  for (const k of syntaxTokens(t.nodeValue, el.dataset.lang)) {
    const r = new Range(); r.setStart(t, k.start); r.setEnd(t, k.end);
    bucket[k.type].push(r); mine.push([k.type, r]);
  }
  codeOf.set(el, mine);
}
function paintCodeOf(el) {
  for (const [k, r] of codeOf.get(el) || []) CSS.highlights.get(`code-${k}`)?.delete(r);
  codeOf.delete(el);
  if (el.dataset.md !== 'codeblock') return;
  const code = Object.fromEntries(SYNTAX_TYPES.map((k) => [k, []]));
  codeFor(el, code);
  for (const k of SYNTAX_TYPES) { const h = CSS.highlights.get(`code-${k}`); if (h) for (const r of code[k]) h.add(r); else CSS.highlights.set(`code-${k}`, new Highlight(...code[k])); }
}
function paintMarksOf(el) { // 타이핑 중에는 고친 칸 하나만 (전체를 훑지 않아요)
  const ht = CSS.highlights.get('tag'), hx = CSS.highlights.get('linktext');
  if (!ht || !hx) return paintMarks();
  for (const r of markOf.get(el) || []) { ht.delete(r); hx.delete(r); }
  markOf.delete(el);
  const tags = [], ltext = [];
  marksFor(el, tags, ltext);
  for (const r of tags) ht.add(r);
  for (const r of ltext) hx.add(r);
  paintCodeOf(el);
}
function isInLink(v, at) {
  for (const l of mdLinks(v)) if (at >= l.index && at < l.end) return true;
  for (const m of v.matchAll(URL_RE)) if (at >= m.index && at < m.index + m[0].length) return true;
  return false;
}
// 글 속 태그를 누르면: '태그'로 부르는 명령(api의 tag — ⌘/에서 켜고 끄기)을 불러요. 누른 태그가 첫 인자로 가요
// 하나면 바로, 여럿이면 태그 아래에 작은 메뉴(글자 메뉴와 같은 모양)로 골라요. 글자 자리에 정확히 눌렀을 때만 — 그 근처를 눌러 편집하는 건 그대로
const tagMenu = (() => { // 붙는 작은 칸(popover.js) — 글자 메뉴와 같은 모양(.fmt-bar), 단추는 명령 이름 그대로
  let pop = null;
  const hide = () => { pop?.close(); pop = null; };
  return { hide, show(rect, tag, list) {
    hide();
    pop = popover({
      rect, cls: 'fmt-bar tag-menu', role: 'menu', label: txt('app.paint.tag_title', { tag }), onClose: () => { pop = null; },
      body: (s, set, close) => list.map((c) => Element('button', c.title || c.name).attr('type', 'button').cls('fmt-btn txt').tooltip(c.label || c.name)
        .onTap(() => { close(); runCommandNow(c, tag); })),
    });
  } };
})();
let pressedTag = null; // 누르는 순간의 태그 (포커스를 받으면 숨긴 글자가 펼쳐져 자리가 밀려요)
document.addEventListener('mousedown', (e) => {
  pressedTag = null;
  if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || e.button !== 0) return;
  const el = e.target.closest?.('.text, #title');
  if (!el) return;
  const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let t = w.nextNode(); t; t = w.nextNode()) {
    if (t.parentElement.classList.contains('md-lsrc') || t.parentElement.closest('.md-pre')) continue; // 코드 안의 #은 태그가 아니에요
    for (const m of t.nodeValue.matchAll(TAG_RE)) {
      if (isInLink(t.nodeValue, m.index)) continue;
      const r = new Range(); r.setStart(t, m.index); r.setEnd(t, m.index + m[0].length);
      for (const q of r.getClientRects()) {
        if (e.clientX >= q.left && e.clientX <= q.right && e.clientY >= q.top && e.clientY <= q.bottom) { pressedTag = { tag: m[0], el, node: t, index: m.index, end: m.index + m[0].length }; return; }
      }
    }
  }
}, true);
document.addEventListener('click', (e) => {
  const p = pressedTag; pressedTag = null;
  if (!p || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || !getSelection().isCollapsed || !p.node.isConnected) return;
  const list = [...paletteCommands.values()].filter(inTagMenu);
  if (!list.length) return;
  const r = new Range(); r.setStart(p.node, p.index); r.setEnd(p.node, p.end);
  if (list.length === 1) runCommandNow(list[0], p.tag); else tagMenu.show(r.getBoundingClientRect(), p.tag, list);
});
// Ctrl/⌘+클릭으로 링크 열기. 포커스를 받으면 숨긴 글자가 펼쳐져 글자 자리가 밀리니, 무엇을 눌렀는지는 누르는 순간(mousedown)에 봐요
// 터치(⌘가 없어요): 커서가 없는 항목의 [글자](주소)는 그냥 눌러도 열려요 — 커서가 있으면 고치는 중이니까 글자 칸처럼
/** (x, y)가 그 자리 앞뒤 글자 하나의 모양 안인지 */
function onGlyph(node, off, x, y) {
  if (node.nodeType !== 3) return false;
  const r = document.createRange();
  for (const [a, b] of [[off - 1, off], [off, off + 1]]) {
    if (a < 0 || b > node.length) continue;
    r.setStart(node, a); r.setEnd(node, b);
    for (const q of r.getClientRects()) if (x >= q.left - 1 && x <= q.right + 1 && y >= q.top && y <= q.bottom) return true;
  }
  return false;
}
function linkAt(box, x, y) {
  const pos = document.caretPositionFromPoint?.(x, y), rng = pos ? null : document.caretRangeFromPoint?.(x, y);
  const node = pos?.offsetNode ?? rng?.startContainer, off = pos?.offset ?? rng?.startOffset;
  if (!node || !box.contains(node) || !onGlyph(node, off, x, y)) return null; // 글자 옆 여백(줄 끝 · 빈 칸)을 누르면 가장 가까운 글자로 잡혀요 → 실제 글자 위일 때만
  const r = document.createRange(); r.selectNodeContents(box); r.setEnd(node, off);
  const at = r.toString().length, v = box.textContent;
  for (const l of mdLinks(v)) if (at >= l.index && at <= l.end) return { url: l.url, md: true };
  for (const l of fileLinks(v)) if (at >= l.index && at <= l.end) return { url: l.url, md: true }; // 첨부 링크 (느낌표 없는)
  for (const m of v.matchAll(URL_RE)) if (at >= m.index && at <= m.index + m[0].length) return { url: m[0], md: false };
  return null;
}
// 할 일 체크박스: 커서가 없는 항목의 [ ] · [x]는 상자로 보여요 (style.css). 상자를 누르면 글을 고치지 않고 켜고 꺼요 — 커서가 있으면 글자 그대로라 직접 고쳐요
const TICK_EM = 1.45; // 상자 + 사이 (em)
document.addEventListener('mousedown', (e) => {
  const box = e.target.closest?.('.text[data-md="todo"], .text[data-md="done"], #title[data-md="todo"], #title[data-md="done"]');
  if (!box || e.button !== 0 || e.ctrlKey || e.metaKey || document.activeElement === box) return;
  const r = box.getBoundingClientRect(), cs = getComputedStyle(box), em = parseFloat(cs.fontSize), left = r.left + parseFloat(cs.paddingLeft);
  const line = parseFloat(cs.lineHeight) || em * 1.5;
  if (e.clientX < left - 4 || e.clientX > left + TICK_EM * em || e.clientY > r.top + line) return; // 상자 밖은 평소처럼 글자 칸
  const id = box.id === 'title' ? state.zoom : +box.dataset.id, n = state.nodes.get(id);
  if (!n) return;
  e.preventDefault(); e.stopPropagation(); // 커서를 옮기지 않아요
  updateNode(id, { content: n.content.replace(TASK_RE, (all) => all.replace(/\[( |x|X)\]/, (_, v) => (v === ' ' ? '[x]' : '[ ]'))) });
}, true);
// 마우스를 누르는 동안은 펼치고 접지 않아요: 누르는 순간 줄이 밀리면 커서가 엉뚱한 곳에 놓이고, 조금만 움직여도 글자가 골라져요. 떼면 펼쳐요
document.addEventListener('mousedown', (e) => {
  const box = e.target.closest?.('.text, #title'), cur = document.activeElement;
  if (!box || e.button !== 0 || cur === box) return;
  box.classList.add('md-keephide');
  if (cur?.matches?.('.text, #title')) cur.classList.add('md-keepshow');
}, true);
const releaseMdHold = () => { for (const el of document.querySelectorAll('.md-keephide, .md-keepshow')) el.classList.remove('md-keephide', 'md-keepshow'); };
for (const t of ['mouseup', 'dragend']) addEventListener(t, releaseMdHold, true);
addEventListener('blur', releaseMdHold); // 창을 떠나면 (칸의 blur는 여기로 오지 않아요)
let pressedLink = null;
document.addEventListener('mousedown', (e) => {
  pressedLink = null;
  const box = e.target.closest?.('.text, #title'), mod = e.ctrlKey || e.metaKey;
  if (!box || e.button !== 0) return;
  if (!mod && (document.activeElement === box || box.dataset.md === 'codeblock')) return; // 고치는 중인 칸 · 코드 블록: 그냥 누르면 커서 (링크는 ⌘ · Ctrl+클릭)
  const hit = linkAt(box, e.clientX, e.clientY); // 고치는 중이 아니면 링크를 누르는 대로 바로 열어요 (마우스 · 터치 모두)
  if (!hit) return;
  pressedLink = hit.url; e.preventDefault(); e.stopPropagation(); // 포커스를 옮기지 않아요 (펼쳐지지 않게)
}, true);
document.addEventListener('click', (e) => {
  if (!pressedLink) return;
  const url = pressedLink; pressedLink = null;
  e.preventDefault(); e.stopPropagation();
  if (!hooks.openLink(url)) window.open(/^https?:|^mailto:|^\/files\//i.test(url) ? url : `https://${url}`, '_blank', 'noopener'); // 첨부 링크는 이 앱 주소 그대로 (새 탭에서 브라우저가 보여 주거나 내려받아요)
}, true);

function updateAdd() { // '항목 추가' 버튼은 이 화면에 노드가 하나도 없을 때만
  const c = state.ch.get(state.zoom);
  $('#add').hidden = !(c && c.total === 0);
}

export { edgeAfterDefault, flushMarks, paintText, scheduleMarks, scheduleMdPaint, textElOf, updateAdd };
