// 마크다운 읽기 (화면과 무관한 순수 함수): 링크 조각 · 형광펜 색 · 편집 화면의 서식 조각(mdSegments — 표 · 코드 블록 · 인용 포함)
// 화면에 칠하는 쪽은 paint.js, 인쇄용 HTML은 pdfexport.js
import { FILE_RE } from './lib.js';

/** 글 속의 [글자](https://주소) 위치들: [{index, end, label, url}] */
// 글자 안의 [ ]는 짝이 맞을 때만 (CommonMark처럼): **[**[글자](주소) 의 앞 [는 그냥 글자. 앞에 !가 붙으면 링크가 아니라 이미지 (MD_IMG_RE)
export const MD_LINK_RE = /(?<!!)\[((?:[^[\]\n]|\[[^[\]\n]*\])+)\]\((https?:\/\/[^\s)]+|mailto:[^\s)]+)\)/giu;
/** 글 속 바깥 이미지 ![설명](https://주소) — 항목 아래에 미리보기로 보여요 (attach.js). 설명은 비워도 돼요 */
export const MD_IMG_RE = /!\[([^[\]\n]*)\]\((https?:\/\/[^\s)]+)\)/gi;
/** 글 속 바깥 이미지들 [{index, end, alt, url}] */
export function mdImages(text) {
  const src = String(text ?? '');
  if (!src.includes('![')) return [];
  return [...src.matchAll(MD_IMG_RE)].map((m) => ({ index: m.index, end: m.index + m[0].length, alt: m[1], url: m[2] }));
}
/** 글 → 링크 · 첨부 표시를 나눈 조각들 [{ t, k }] — k: '' 보통 글 · 'lsrc' 기호와 주소 · 'ltext' 링크 글자 · 'lfile' 첨부 · 바깥 이미지 설명. 없으면 null */
export function linkParts(text) {
  const src = String(text ?? '');
  if (!src.includes('](')) return null;
  const hits = [];
  for (const m of src.matchAll(FILE_RE)) hits.push({ at: m.index, end: m.index + m[0].length, labelAt: m.index + m[1].length + 1, label: m[2], k: m[1] ? 'lfile' : 'ltext' }); // 느낌표 없는 첨부는 링크처럼
  for (const m of src.matchAll(MD_LINK_RE)) hits.push({ at: m.index, end: m.index + m[0].length, labelAt: m.index + 1, label: m[1], k: 'ltext' });
  for (const m of src.matchAll(MD_IMG_RE)) hits.push({ at: m.index, end: m.index + m[0].length, labelAt: m.index + 2, label: m[1], k: 'lfile' }); // 바깥 이미지: 첨부처럼 설명만 보여요
  if (!hits.length) return null;
  hits.sort((a, b) => a.at - b.at);
  const out = []; let pos = 0;
  for (const h of hits) {
    if (h.at < pos) continue;
    if (h.at > pos) out.push({ t: src.slice(pos, h.at), k: '' });
    out.push({ t: src.slice(h.at, h.labelAt), k: 'lsrc' });
    if (h.label) out.push({ t: h.label, k: h.k });
    out.push({ t: src.slice(h.labelAt + h.label.length, h.end), k: 'lsrc' });
    pos = h.end;
  }
  if (pos < src.length) out.push({ t: src.slice(pos), k: '' });
  return out;
}
export function mdLinks(text) {
  return [...text.matchAll(MD_LINK_RE)].map((m) => ({ index: m.index, end: m.index + m[0].length, label: m[1], url: m[2] }));
}
/** 느낌표 없는 첨부 [이름](/files/…) 위치들 — 링크처럼 눌러 열어요 [{index, end, label, url}] */
export function fileLinks(text) {
  return [...String(text ?? '').matchAll(FILE_RE)].filter((m) => !m[1]).map((m) => ({ index: m.index, end: m.index + m[0].length, label: m[2], url: m[3] }));
}



// ---- 편집 화면의 마크다운 서식: 글자(기호 포함)는 그대로 두고, 조각마다 서식 종류만 알려줘요 ----
// 기호(**, `, # …)는 'mk' 조각으로 따로 — 화면에서 옅게 보여요. 링크·주소·첨부·태그 안은 건드리지 않아요 (주소 속 _ 등).
const MD_HINT = /[*_`~=#>|-]/;
/** 할 일: 맨 앞의 [ ] · [x] (마크다운 목록처럼 '- [ ] '도) → [통째, 목록 기호, 칸 안 글자] */
export const TASK_RE = /^\s*([-*+]\s+)?\[( |x|X)\](?=\s|$)\s?/;
const MD_URL_RE = /\b(?:https?:\/\/|www\.)[^\s<>"'）)\]]+[^\s<>"'）)\].,;:!?]/giu;
const MD_TAG_RE = /(?<![\p{L}\p{N}_])[#@][\p{L}\p{N}][\p{L}\p{N}_:-]*/gu;
/** 형광펜 색 (Gem과 같은 파스텔 6색): ==글자==는 노랑, =={green}글자== 처럼 이름, =={ff8800}글자== 처럼 헥스(3·6자리, # 없이 — #은 언제나 태그예요) */
export const HL_PALETTE = { yellow: '#fefac3', green: '#dff0cb', blue: '#d1eafd', purple: '#ded4ee', pink: '#f3cddc', orange: '#f9dec7' };
const HL_ALIAS = { red: 'pink' }; // 예전 이름
export const HL_COLOR_RE = /^\{(yellow|green|blue|purple|pink|orange|red|(?:[0-9a-fA-F]{3}){1,2})\}(?=\S)/;
/** 색 이름·헥스 → '#rrggbb' */
export const hlHex = (c) => {
  const name = HL_ALIAS[c] ?? c;
  if (HL_PALETTE[name]) return HL_PALETTE[name];
  return '#' + (c.length === 3 ? [...c].map((h) => h + h).join('') : c).toLowerCase();
};
/** 이 배경색 위에서는 흰 글자를 써야 하나 (Gem과 같은 밝기 기준) */
export function hlDark(hex) {
  const n = parseInt(hex.slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255;
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 < 0.55;
}
const MD_INLINE_RE = new RegExp([
  '(`)([^`\\n]+?)(`)',
  '(\\*\\*\\*)(?=[^\\s*])(.+?)(?<=[^\\s*])(\\*\\*\\*)(?!\\*)',
  '(\\*\\*)(?=\\S)(.+?)(?<=\\S)(\\*\\*)',
  '(~~)(?=\\S)(.+?)(?<=\\S)(~~)',
  '(==)(?=\\S)(.+?)(?<=\\S)(==)',
  '(?<![\\p{L}\\p{N}_])(__)(?=\\S)(.+?)(?<=\\S)(__)(?![\\p{L}\\p{N}_])',
  '(?<![*\\p{L}\\p{N}])(\\*)(?=[^\\s*])(.+?)(?<=[^\\s*])(\\*)(?![*\\p{L}\\p{N}])',
  '(?<![\\p{L}\\p{N}_])(_)(?=[^\\s_])(.+?)(?<=[^\\s_])(_)(?![\\p{L}\\p{N}_])',
].join('|'), 'gu');
const MD_KINDS = ['code', 'b i', 'b', 's', 'hl', 'b', 'i', 'i'];
/** text → { block: 'h1'…'h6' | 'quote' | 'hr' | null, segs: [{ t, k }] } (k: '' 보통 · 'mk' 기호 · 'b' 'i' 's' 'hl' 'code'). 꾸밀 게 없으면 null.
 *  segs의 t를 이으면 언제나 원래 글과 같아요 (글자를 바꾸지 않아요) */
export function mdSegments(text) {
  const src = String(text ?? '');
  const task = TASK_RE.exec(src);
  if (!task && !MD_HINT.test(src)) return null;
  const segs = [];
  let block = null, body = src, head = '';
  let m;
  if (!task && (m = mdCodeBlock(src) || mdTable(src) || mdQuote(src))) return m; // 코드 블록 (```언어 … ```) · 표 (| 머리 | … | 아래 |---|---|) · 여러 줄 인용 (첫 줄만 > …)
  if (task) { block = task[2] === ' ' ? 'todo' : 'done'; head = task[0]; } // 할 일 [ ] · 끝낸 일 [x] — 여러 줄이어도 첫머리만 봐요
  else if (!src.includes('\n')) {
    if ((m = /^(#{1,6})(\s+)/.exec(src))) { block = `h${m[1].length}`; head = m[0]; }
    else if ((m = /^>\s?/.exec(src))) { block = 'quote'; head = m[0]; }
    else if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(src)) return { block: 'hr', segs: [{ t: src, k: 'mk' }] };
  }
  if (head) { segs.push({ t: head, k: task ? 'mk task' : 'mk' }); body = src.slice(head.length); } // 할 일 표시는 서식이 아니라 내용이에요 (plain이 빼지 않아요)
  const inner = mdInlineSegs(body, '');
  if (!block && !inner.some((x) => x.k)) return null;
  segs.push(...inner);
  return { block, segs };
}
// ---- 여러 줄 인용: 첫 줄이 > 로 시작하면 항목 전체가 인용 (한 줄 인용은 아래 mdSegments에서) ----
// 조각: '> '는 서식 기호(mk — 다음 줄에도 >를 썼다면 그것도), 나머지는 그 줄의 글자 서식, 줄바꿈은 그대로
function mdQuote(src) {
  if (!src.includes('\n') || src[0] !== '>') return null;
  const lines = src.split('\n');
  const segs = [];
  lines.forEach((l, i) => {
    const head = /^>\s?/.exec(l)?.[0] || '';
    segs.push({ t: head, k: 'mk' }, ...mdInlineSegs(l.slice(head.length), ''));
    if (i < lines.length - 1) segs.push({ t: '\n' });
  });
  return { block: 'quote', segs: segs.filter((x) => x.t) };
}

// ---- 코드 블록: 첫 줄이 ```(또는 ~~~) + 언어, 끝 줄이 같은 울타리 ----
// 조각: 울타리 줄은 서식 기호(mk — 커서가 없으면 숨고, plain은 빼요), 안쪽은 { k: 'pre' } 한 조각 (서식 · 링크를 읽지 않아요). lang: 언어 이름
function mdCodeBlock(src) {
  const lines = src.split('\n');
  const open = lines.length >= 2 && /^(`{3,}|~{3,})[ \t]*([^\s`~]*)[^`\n]*$/.exec(lines[0]);
  if (!open) return null;
  const close = lines.at(-1).trimEnd();
  if (close[0] !== open[1][0] || !/^(`+|~+)$/.test(close) || close.length < open[1].length) return null;
  const segs = [{ t: `${lines[0]}\n`, k: 'mk' }];
  if (lines.length > 2) segs.push({ t: lines.slice(1, -1).join('\n'), k: 'pre' });
  segs.push({ t: `${lines.length > 2 ? '\n' : ''}${lines.at(-1)}`, k: 'mk' }); // 끝 줄바꿈은 울타리 쪽에 — 커서가 없을 때 빈 줄이 남지 않게
  return { block: 'codeblock', lang: open[2], segs };
}

// ---- 표: 둘째 줄이 |---|:--:| 같은 구분 줄이고 모든 줄에 |가 있으면 ----
// 조각: 칸은 { t: 칸 글, k: 'th' | 'td' (+ ' ac' · ' ar' 맞춤), kids: 칸 안의 서식 조각, span: 모자란 칸을 채울 칸 수 }, | · 줄바꿈 · 구분 줄은 'tsep'
// tsep은 서식 기호(mk)가 아니라 표의 내용이에요 — plain이 빼지 않아요. 글은 그대로라 커서를 놓으면 원래 글자로 보여요
const TABLE_SEP_RE = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;
const splitCells = (line) => line.split(/(?<!\\)\|/); // \| 는 칸 안의 글자
function mdTable(src) {
  const lines = src.split('\n');
  if (lines.length < 2 || !TABLE_SEP_RE.test(lines[1]) || !lines[1].includes('-') || !lines.every((l, i) => i === 1 || l.includes('|'))) return null;
  const rows = lines.map((l) => { const parts = splitCells(l), lead = parts[0].trim() === '', trail = parts.length > 1 && parts.at(-1).trim() === ''; return { parts, lead, trail, cells: parts.slice(lead ? 1 : 0, trail ? -1 : undefined) }; });
  const align = rows[1].cells.map((c) => { const t = c.trim(); return t.startsWith(':') && t.endsWith(':') ? ' ac' : t.endsWith(':') ? ' ar' : ''; });
  const cols = Math.max(...rows.filter((_, i) => i !== 1).map((r) => r.cells.length));
  if (cols < 1) return null;
  const segs = [];
  rows.forEach((row, i) => {
    const nl = i < lines.length - 1 ? '\n' : '';
    if (i === 1) { segs.push({ t: lines[1] + nl, k: 'tsep' }); return; }
    if (row.lead) segs.push({ t: `${row.parts[0]}|`, k: 'tsep' });
    row.cells.forEach((c, j) => {
      const kids = mdInlineSegs(c, ''), last = j === row.cells.length - 1;
      const cell = { t: c, k: `${i ? 'td' : 'th'}${align[j] || ''}` };
      if (kids.some((x) => x.k)) cell.kids = kids;
      if (last && row.cells.length < cols) cell.span = cols - j;
      segs.push(cell);
      if (!last || row.trail) segs.push({ t: last ? `|${row.parts.at(-1)}${nl}` : '|', k: 'tsep' });
      else if (nl) segs.push({ t: nl, k: 'tsep' });
    });
    if (!row.cells.length && nl) segs.push({ t: nl, k: 'tsep' });
  });
  return { block: 'table', cols, segs };
}

/** 글자 서식 조각들 (겹친 서식은 안쪽까지: **==굵게+형광==** → k 'b hl'). 손대지 않을 자리: 첨부 표시 · ![설명](주소) · [글자](주소) · 주소 · 태그
 *  헥스 색 형광펜 안의 조각에는 bg('#ff8800')가 붙어요 */
function mdInlineSegs(body, outer, bg = null) {
  const seg = (t, k) => (bg && k !== 'mk' ? { t, k, bg } : { t, k });
  const out = [];
  const keep = [];
  for (const re of [FILE_RE, MD_IMG_RE, MD_LINK_RE, MD_URL_RE, MD_TAG_RE]) for (const x of body.matchAll(new RegExp(re.source, re.flags))) keep.push([x.index, x.index + x[0].length]);
  // 서식이 손대지 않을 자리를 가로지르면 안 돼요. 통째로 감싸는 건 괜찮아요 (**[글자](주소)** · **#태그**)
  const blocked = (a, b) => keep.some(([x, y]) => a < y && x < b && !(a <= x && y <= b));
  let at = 0;
  for (const x of body.matchAll(MD_INLINE_RE)) {
    const a = x.index, b = a + x[0].length;
    if (blocked(a, b)) continue;
    const g = x.slice(1).findIndex((v) => v !== undefined), kind = MD_KINDS[g / 3];
    if (a > at) out.push(...plainSegs(body.slice(at, a), outer, bg));
    const k = outer ? `${outer} ${kind}` : kind;
    out.push({ t: x[g + 1], k: 'mk' });
    let body2 = x[g + 2], k2 = k, bg2 = bg;
    if (kind === 'hl') { // 형광펜: 색 표시가 있으면 그 색, 없으면 노랑 — 조각마다 bg로 붙어요
      const c = HL_COLOR_RE.exec(body2);
      if (c) { out.push({ t: c[0], k: 'mk' }); body2 = body2.slice(c[0].length); }
      bg2 = hlHex(c ? c[1] : 'yellow');
    }
    if (kind === 'code') out.push(seg(body2, k2));
    else out.push(...mdInlineSegs(body2, k2, bg2)); // 안쪽 서식도
    out.push({ t: x[g + 3], k: 'mk' });
    at = b;
  }
  if (at < body.length) out.push(...plainSegs(body.slice(at), outer, bg));
  return out;
}
/** 서식 밖의 글자 조각. [글자](주소)의 글자에 서식이 있으면 (**[**굵은 글자**](주소)**) 링크를 [ · 글자 조각들 · ](주소)로 나눠요
 *  — k에 'lsrc'(기호와 주소) · 'ltext'(링크 글자)가 붙어요. 서식 없는 링크는 예전처럼 한 조각 (paint.js가 나눠요) */
function plainSegs(text, outer, bg) {
  const seg = (t, k) => (bg && k !== 'mk' ? { t, k, bg } : { t, k });
  const join = (k) => (outer ? `${outer} ${k}` : k);
  const out = [];
  let at = 0;
  if (MD_HINT.test(text)) for (const x of text.matchAll(MD_LINK_RE)) {
    const label = mdInlineSegs(x[1], join('ltext'), bg);
    if (!label.some((p) => p.k === 'mk')) continue;
    if (x.index > at) out.push(seg(text.slice(at, x.index), outer));
    out.push(seg('[', join('lsrc')), ...label, seg(x[0].slice(x[1].length + 1), join('lsrc')));
    at = x.index + x[0].length;
  }
  if (at < text.length) out.push(seg(text.slice(at), outer));
  return out;
}
