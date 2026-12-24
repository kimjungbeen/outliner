// 화면(DOM)과 상관없는 순수 함수들 — Node로 단독 테스트할 수 있어요 (tests/lib.test.mjs)

/** 검색어 규칙: 공백 = AND · "구절"(따옴표 안은 글자 그대로: 공백 포함·대소문자 구분) · -제외. (서버 server.py의 parse_query와 같은 규칙)
 *  exact = 따옴표로 묶은 조각들 */
import { txt } from './text.js';
export function parseQuery(q) {
  const pos = [], neg = [], exact = [];
  for (const m of q.matchAll(/(-?)"([^"]+)"|(-?)"([^"]*)$|(-?)(\S+)/g)) {
    const quoted = m[2] !== undefined || m[4] !== undefined; // 닫는 따옴표를 아직 안 쓴 입력 중인 구절도 구절로
    const text = m[2] !== undefined ? m[2] : m[4] !== undefined ? m[4] : m[6].trim();
    const isNeg = (m[2] !== undefined ? m[1] : m[4] !== undefined ? m[3] : m[5]) === '-';
    if ((quoted && !text.trim()) || (!quoted && !text.replace(/"/g, ''))) continue; // 빈 따옴표("")는 무시
    if (text && !(text === '-' && !quoted)) { (isNeg ? neg : pos).push(text); if (quoted) exact.push(text); } // 입력 중인 '-'만 있는 조각은 무시
  }
  return { pos, neg, exact };
}

/** text를 [{t, hit}] 조각으로 나눠요. terms와 겹치는 부분(대소문자 무시)이 hit. exact에 든 항목은 대소문자까지 그대로 */
export const TAG_TERM = /^[#@][\p{L}\p{N}][\p{L}\p{N}_:-]*$/u;
const TAG_BEFORE = /^[\p{L}\p{N}_]$/u, TAG_AFTER = /^[\p{L}\p{N}_:-]$/u;
export function splitHighlight(text, terms, exact = []) {
  const low = text.toLowerCase();
  if (low.length !== text.length || !terms.length) return [{ t: text, hit: false }];
  const marks = new Array(text.length).fill(false);
  for (const term of terms) {
    const ex = exact.includes(term), t = ex ? term : term.toLowerCase(), hay = ex ? text : low;
    if (!t) continue;
    const tag = TAG_TERM.test(term); // 태그는 그대로인 곳만 (#태 가 #태그 안에서 칠해지지 않게)
    for (let i = hay.indexOf(t); i >= 0; i = hay.indexOf(t, i + 1)) {
      if (tag && (TAG_BEFORE.test(text[i - 1] ?? '') || TAG_AFTER.test(text[i + t.length] ?? ''))) continue;
      marks.fill(true, i, i + t.length);
    }
  }
  const out = [];
  for (let i = 0; i < text.length;) {
    let j = i;
    while (j < text.length && marks[j] === marks[i]) j++;
    out.push({ t: text.slice(i, j), hit: marks[i] });
    i = j;
  }
  return out.length ? out : [{ t: text, hit: false }];
}

/** 붙여넣기 텍스트 → [{depth, text}]. 들여쓰기(탭=4칸 · 전각 공백=2칸 · 줄바꿈 없는 공백도)와 글머리표로 계층을 복원해요.
 *  keepNumbers: true면 '1.' '2)' 같은 번호는 글에 남겨요 (붙여넣기 — 번호도 내용이라서). false면 지워요 (.md/.txt 가져오기). */
const BULLET = '-*+•▪▫◦‣○●■□◆◇►▶➤✓✔·∙–—';
const BULLET_RE = new RegExp(`^[${BULLET.replace(/[-\]\\^]/g, '\\$&')}](?:\\s+|$)`);
export function parsePaste(raw, { keepNumbers = false } = {}) {
  const stack = [], items = [];
  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const ind = /^[ \t\u00a0\u2002\u2003\u3000]*/.exec(line)[0];
    let rest = line.slice(ind.length);
    const b = BULLET_RE.exec(rest);
    if (b) rest = rest.slice(b[0].length);
    else if (!keepNumbers) rest = rest.replace(/^\d+[.)]\s+/, '');
    const m = [null, ind, rest];
    const w = [...m[1]].reduce((sum, c) => sum + (c === '\t' ? 4 : c === '\u3000' || c === '\u2003' ? 2 : 1), 0);
    while (stack.length && stack.at(-1) >= w) stack.pop();
    items.push({ depth: stack.length, text: m[2].trim() });
    stack.push(w);
  }
  return items;
}

/**
 * HTML → [{depth, text}]. root = DOMParser로 만든 body(또는 아무 요소).
 * <ul>/<ol>의 중첩은 그대로 계층이 되고(Workflowy 등 HTML 내보내기), 제목(h1~h6)은 그 아래 내용의 부모가 돼요.
 * 문단/블록은 한 항목, 표는 행마다 한 항목(셀은 " | "로 연결). script/style은 무시해요.
 */
export function parseHtml(root) {
  const out = [], heads = [];
  const SKIP = new Set(['SCRIPT', 'STYLE', 'HEAD', 'TITLE', 'META', 'LINK', 'NOSCRIPT', 'TEMPLATE']);
  const LIST = new Set(['UL', 'OL']);
  const BLOCK = new Set(['UL', 'OL', 'LI', 'P', 'DIV', 'SECTION', 'ARTICLE', 'BLOCKQUOTE', 'PRE', 'TABLE', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'DL', 'HEADER', 'FOOTER', 'MAIN', 'NAV', 'ASIDE', 'FIGURE']);
  const clean = (t) => t.replace(/\s+/g, ' ').trim();
  const hasBlock = (el) => [...el.children].some((c) => BLOCK.has(c.tagName));
  // 블록 자식을 뺀 "자기 글자"
  const own = (el) => clean([...el.childNodes].filter((c) => c.nodeType === 3 || (c.nodeType === 1 && !BLOCK.has(c.tagName) && !SKIP.has(c.tagName))).map((c) => c.textContent).join(''));
  const push = (depth, text) => { if (text) out.push({ depth: Math.max(depth, heads.length), text }); }; // 제목 아래 내용은 그 제목의 자식
  function walk(el, base) {
    let prev = null; // 바로 앞에 낸 글 항목의 깊이 — 뒤따르는 <ul>은 그 항목의 자식이에요 (Workflowy 최상위 항목)
    let buf = '';    // 이어진 글자/인라인 요소는 한 항목으로 모아요
    const flush = () => { const t = clean(buf); buf = ''; if (t) { push(base, t); prev = Math.max(base, heads.length); } };
    for (const c of el.childNodes) {
      if (c.nodeType === 3) { buf += c.textContent; continue; }
      if (c.nodeType !== 1 || SKIP.has(c.tagName)) continue;
      const tag = c.tagName;
      if (!BLOCK.has(tag)) { buf += c.textContent; continue; }
      flush();
      if (/^H[1-6]$/.test(tag)) {
        const lv = +tag[1];
        while (heads.length && heads.at(-1) >= lv) heads.pop();
        push(Math.max(base, heads.length), clean(c.textContent));
        heads.push(lv);
        prev = null;
      } else if (LIST.has(tag)) { walk(c, prev === null ? base : prev + 1); prev = null; }
      else if (tag === 'LI') {
        const d = Math.max(base, heads.length); // 제목 아래라면 그만큼 더 들어가서
        // 항목 글: li 바로 안의 글자, 없으면 첫 블록(<div class="name"> · <p> · <h3> …)의 글자. <hr>은 구분선 "---"
        const lead = [...c.children].find((x) => BLOCK.has(x.tagName) && !LIST.has(x.tagName)) || [...c.children].find((x) => x.tagName === 'HR');
        let text = own(c);
        if (!text && lead) text = lead.tagName === 'HR' ? '---' : clean(lead.textContent);
        push(d, text);
        walk2(c, d + 1, text && !own(c) ? lead : null);
        prev = text ? d : null; // 바로 뒤에 형제로 붙은 <ul>(구글 문서 등)은 이 항목의 하위로
      } else if (tag === 'TABLE') {
        for (const tr of c.querySelectorAll('tr')) push(base, clean([...tr.children].map((x) => clean(x.textContent)).filter(Boolean).join(' | ')));
        prev = null;
      } else if (hasBlock(c)) { walk(c, Math.max(base, heads.length)); prev = null; }
      else {
        // 워드: <p style="mso-list:l0 level2 …"><span>·<span> </span></span>글</p> → 단계만큼 들여쓰고 글머리표는 빼요
        const lv = /mso-list:\s*\S+\s+level(\d+)/i.exec(c.getAttribute?.('style') || '');
        const al = +(c.getAttribute?.('aria-level') || 0);
        let t = clean(c.textContent);
        if (lv) t = t.replace(new RegExp(`^(?:[${BULLET.replace(/[-\]\\^]/g, '\\$&')}o§Ø]|\\d+[.)]|[a-z][.)])\\s*`), '');
        push(base + (lv ? +lv[1] - 1 : al > 1 ? al - 1 : 0), t);
        prev = null;
      }
    }
    flush();
  }
  // li 안: 항목 글로 이미 쓴 블록(skip)은 빼고 나머지 블록 자식(중첩 목록·문단)만 처리
  function walk2(li, d, skip) {
    for (const c of li.children) {
      if (c === skip || !BLOCK.has(c.tagName)) continue;
      if (LIST.has(c.tagName)) walk(c, d);
      else walk({ childNodes: [c] }, d);
    }
  }
  walk(root, 0);
  return out;
}

export function flattenJson(list, depth = 0, out = []) {
  if (!Array.isArray(list)) throw new Error(txt('app.lib.bad_json'));
  for (const n of list) {
    if (typeof n?.content !== 'string') throw new Error(txt('app.lib.bad_json'));
    out.push({ depth, text: n.content, collapsed: !!n.collapsed });
    if (n.children) flattenJson(n.children, depth + 1, out);
  }
  return out;
}

/** 드래그 중 포인터가 행의 어디에 있는지: 위쪽 30% = 앞에 · 아래쪽 30% = 뒤에 · 가운데 = 하위로 */
export function dropZone(y, top, height) {
  const r = (y - top) / Math.max(height, 1);
  return r < 0.3 ? 'before' : r > 0.7 ? 'after' : 'child';
}

/**
 * 드롭 위치 → 서버 /api/move 인자. row = 놓을 대상 {id, parent_id, open(펼쳐져 있나), firstChild(첫 자식 id|null)}
 * 반환: {parent, pos:{before?|after?}} 
 */
export function dropTarget(zone, row) {
  if (zone === 'before') return { parent: row.parent_id, pos: { before: row.id } };
  if (zone === 'after') {
    if (row.open && row.firstChild != null) return { parent: row.id, pos: { before: row.firstChild } }; // 펼쳐진 항목 바로 아래 = 첫 자식
    return { parent: row.parent_id, pos: { after: row.id } };
  }
  if (row.open && row.firstChild != null) return { parent: row.id, pos: { before: row.firstChild } };
  return { parent: row.id, pos: {} }; // 접힌 항목 위에 놓으면 맨 끝 자식
}

/** nodes(Map)에서 id의 조상 id들 (가까운 순) */
export function ancestorsOf(nodes, id) {
  const out = [];
  for (let p = nodes.get(id)?.parent_id; p != null; p = nodes.get(p)?.parent_id) out.push(p);
  return out;
}

/** ids 중 하나라도 parent 자신이거나 조상이면 true (자기 하위로 옮기려는 시도) */
export function movesIntoSelf(nodes, ids, parent) {
  if (parent == null) return false;
  const set = new Set(ids);
  return set.has(parent) || ancestorsOf(nodes, parent).some((a) => set.has(a));
}

// ---- 자식 목록(ch) 조작: {ids: [...불러온 앞부분], total: 전체 개수} ----
/** idx 자리에 id 삽입. 불러온 구간 안(또는 목록이 전부 불러와진 상태의 끝)이면 실제로 넣고 true */
export function chInsert(c, id, idx) {
  if (!c) return false;
  const complete = c.ids.length === c.total;
  // idx가 null이면 '진짜 맨 끝'(아직 안 불러온 항목들 뒤)이에요. 숫자로 준 idx는 서버에도 같은 번째로 들어가므로,
  // 불러온 구간 바로 뒤(idx === 길이)여도 구간에 붙여요 — 그 뒤 '더 보기'는 offset=길이부터 이어 받아서 순서가 맞아요.
  const atEnd = idx == null;
  if (atEnd) idx = c.ids.length;
  const inside = idx < c.ids.length || (idx === c.ids.length && (complete || !atEnd));
  if (inside) c.ids.splice(idx, 0, id);
  c.total++;
  return inside;
}
export function chRemove(c, id) {
  if (!c) return false;
  const i = c.ids.indexOf(id);
  if (i >= 0) c.ids.splice(i, 1);
  c.total = Math.max(0, c.total - 1);
  return i >= 0;
}

/** 정규식 일치 부분을 [{t, hit}] 조각으로 (빈 일치는 무시). re는 g 플래그가 없어도 돼요 */
export function splitHighlightRegex(text, re) {
  const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g');
  const out = [];
  let last = 0;
  for (const m of text.matchAll(g)) {
    if (!m[0]) continue;
    if (m.index > last) out.push({ t: text.slice(last, m.index), hit: false });
    out.push({ t: m[0], hit: true });
    last = m.index + m[0].length;
  }
  if (last < text.length || !out.length) out.push({ t: text.slice(last), hit: false });
  return out;
}

// ---- 첨부 표시 (![이름](/files/해시.확장자) — 보기로 · [이름](/files/…) — 링크만) ----
export const FILE_RE = /(!?)\[([^\]]*)\]\((\/files\/[0-9a-f]{24}\.([a-z0-9]{2,4}))\)/g;
export const AUDIO_RE = /^(mp3|wav|m4a|aac|ogg|oga|opus|flac|weba)$/i;
export const RAW_RE = /^(cr2|cr3|crw|nef|nrw|arw|srf|sr2|dng|raf|orf|rw2|rwl|pef|srw|x3f|3fr|fff|iiq|mos|mrw|kdc|dcr|erf)$/i; // 카메라 RAW (backend/config.py RAW_EXT와 같게)
export const fileKind = (ext) => (/^bin$/i.test(ext) ? 'file' : /^(png|jpe?g|gif|webp|avif|bmp|heic|heif)$/i.test(ext) || RAW_RE.test(ext) ? 'image' : /^pdf$/i.test(ext) ? 'pdf' : /^docx$/i.test(ext) ? 'doc' : /^xlsx$/i.test(ext) ? 'sheet' : /^hwpx?$/i.test(ext) ? 'hwp' : /^pptx$/i.test(ext) ? 'pptx' : /^zip$/i.test(ext) ? 'zip' : AUDIO_RE.test(ext) ? 'audio' : 'video');
/** 글 안의 첨부 표시들 → [{name, url, kind, embed}] — embed: 앞에 !가 있어 항목 아래에 보기로 보여요 (없으면 링크만, 파일은 그래도 이 글이 써요) */
export function fileTokens(text) {
  return [...String(text ?? '').matchAll(FILE_RE)].map((m) => ({ name: m[2], url: m[3], kind: fileKind(m[4]), embed: m[1] === '!' }));
}

// ---- 재생 시간 (오디오 · 영상의 조작부 · 북마크 · 구간 반복) ----
export { fmtTime, parseTime } from './kit/format.js';

/** 붙여넣기: 클립보드의 HTML에 있는 링크(<a href>)를 일반 글 속의 [글자](주소) 로 바꿔요. 구조(들여쓰기)는 text/plain 그대로 쓰고
 *  링크 글자만 순서대로 찾아 바꾸므로, 못 찾은 링크는 건너뛰어요. 글자가 주소와 같은 링크는 주소만 남겨요. */
export function linkifyPaste(plain, html, parse = (h) => new DOMParser().parseFromString(h, 'text/html')) {
  if (!html || !/<a\s/i.test(html)) return plain;
  let doc;
  try { doc = parse(html); } catch { return plain; }
  let out = '', at = 0;
  for (const a of doc.querySelectorAll('a[href]')) {
    const href = (a.getAttribute('href') || '').trim();
    const label = (a.textContent || '').replace(/\s+/g, ' ').trim();
    if (!/^(https?:\/\/|mailto:)/i.test(href) || !label || label === href || /[\]\n]/.test(label) || /[)\s]/.test(href)) continue;
    const i = plain.indexOf(label, at);
    if (i < 0) continue;
    out += plain.slice(at, i) + `[${label}](${href})`;
    at = i + label.length;
  }
  return out + plain.slice(at);
}
