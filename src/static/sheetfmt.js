// 엑셀 칸 읽기 (화면과 무관한 순수 함수): 칸 주소 · 색 · 글꼴 · 테두리 → CSS · 숫자 · 날짜 서식 → 보이는 글 · 수식 글 (_xlfn.)
// 표 카드(sheet.js)와 수식 계산(sheetcalc.js)이 같이 써요

// ---- 주소 ----
const colName = (n) => { let s = ''; for (; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; };
const colNum = (s) => [...s].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);
const addr = (r, c) => `${colName(c)}${r}`;
const parseAddr = (a) => { const m = /^([A-Z]{1,3})(\d+)$/.exec(a); return m ? { r: +m[2], c: colNum(m[1]) } : null; };
const parseRange = (s) => { const [a, b] = String(s).split(':'); const p = parseAddr(a), q = parseAddr(b || a); return p && q ? { r1: Math.min(p.r, q.r), c1: Math.min(p.c, q.c), r2: Math.max(p.r, q.r), c2: Math.max(p.c, q.c) } : null; };
const rangeStr = (g) => (g.r1 === g.r2 && g.c1 === g.c2 ? addr(g.r1, g.c1) : `${addr(g.r1, g.c1)}:${addr(g.r2, g.c2)}`);

// ---- 색 · 글꼴 · 테두리 ----
const THEME = ['FFFFFF', '000000', 'E7E6E6', '44546A', '4472C4', 'ED7D31', 'A5A5A5', 'FFC000', '5B9BD5', '70AD47', '0563C1', '954F72']; // 기본 Office 테마
const INDEXED = ['000000', 'FFFFFF', 'FF0000', '00FF00', '0000FF', 'FFFF00', 'FF00FF', '00FFFF', '000000', 'FFFFFF', 'FF0000', '00FF00', '0000FF', 'FFFF00', 'FF00FF', '00FFFF', '800000', '008000', '000080', '808000', '800080', '008080', 'C0C0C0', '808080'];
function color(c) {
  if (!c) return null;
  let hex = c.argb ? c.argb.slice(-6) : c.theme != null ? THEME[c.theme] : c.indexed != null ? INDEXED[c.indexed] : null;
  if (!hex) return null;
  if (c.tint) { // 밝게(+) · 어둡게(-)
    const v = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)).map((x) => Math.round(c.tint > 0 ? x + (255 - x) * c.tint : x * (1 + c.tint)));
    hex = v.map((x) => x.toString(16).padStart(2, '0')).join('');
  }
  return `#${hex}`;
}
const BORDER = { thin: '1px solid', hair: '1px solid', medium: '2px solid', thick: '3px solid', dashed: '1px dashed', mediumDashed: '2px dashed', dotted: '1px dotted', double: '3px double', dashDot: '1px dashed', mediumDashDot: '2px dashed', dashDotDot: '1px dotted', slantDashDot: '2px dashed' };
function cellCss(cell) {
  const st = {}, f = cell.font, fill = cell.fill, al = cell.alignment, b = cell.border;
  if (f) {
    if (f.bold) st.fontWeight = '700';
    if (f.italic) st.fontStyle = 'italic';
    const deco = [f.underline && 'underline', f.strike && 'line-through'].filter(Boolean);
    if (deco.length) st.textDecoration = deco.join(' ');
    if (f.size && f.size !== 11) st.fontSize = `${(f.size * 4) / 3}px`;
    const fc = color(f.color); if (fc) st.color = fc;
    if (f.name && !/^(Calibri|맑은 고딕|Malgun Gothic|Arial)$/i.test(f.name)) st.fontFamily = `"${f.name}", var(--xl-font)`;
  }
  if (fill?.type === 'pattern' && fill.pattern && fill.pattern !== 'none') { const bg = color(fill.fgColor) || color(fill.bgColor); if (bg) st.backgroundColor = bg; } // background 줄임말이면 고른 칸 · 복사 표시(background-image)가 지워져요
  if (al) {
    if (al.horizontal && al.horizontal !== 'general') st.textAlign = { centerContinuous: 'center', distributed: 'justify', fill: 'left' }[al.horizontal] || al.horizontal;
    if (al.vertical) st.verticalAlign = { center: 'middle', distributed: 'middle', justify: 'middle' }[al.vertical] || al.vertical;
    if (al.wrapText) st.whiteSpace = 'pre-wrap';
    if (al.indent) st.paddingLeft = `${4 + al.indent * 9}px`;
    if (al.textRotation === 'vertical') st.writingMode = 'vertical-rl';
  }
  if (b) for (const side of ['top', 'right', 'bottom', 'left']) { const e = b[side]; if (e?.style) st[`border${side[0].toUpperCase()}${side.slice(1)}`] = `${BORDER[e.style] || '1px solid'} ${color(e.color) || '#000'}`; }
  return st;
}

// ---- 값 → 보이는 글 (숫자 서식) ----
const pad = (n, k = 2) => String(n).padStart(k, '0');
function fmtDate(d, f) {
  const H = d.getHours(), ampm = /AM\/PM/i.test(f);
  return f.replace(/"[^"]*"|\[[^\]]*\]|yyyy|yy|mmmm|mmm|mm|m|dddd|ddd|dd|d|hh|h|ss|s|AM\/PM/gi, (t, off, all) => {
    if (t[0] === '"') return t.slice(1, -1);
    if (t[0] === '[') return '';
    const low = t.toLowerCase();
    const minute = (low === 'mm' || low === 'm') && (/h[^ymd]*$/i.test(all.slice(0, off)) || /^[^ymd]*s/i.test(all.slice(off + t.length))); // h 뒤 · s 앞의 m은 분
    if (minute) return low === 'mm' ? pad(d.getMinutes()) : String(d.getMinutes());
    switch (low) {
      case 'yyyy': return String(d.getFullYear()); case 'yy': return pad(d.getFullYear() % 100);
      case 'mmmm': return d.toLocaleString('ko', { month: 'long' }); case 'mmm': return d.toLocaleString('en', { month: 'short' });
      case 'mm': return pad(d.getMonth() + 1); case 'm': return String(d.getMonth() + 1);
      case 'dddd': return d.toLocaleString('ko', { weekday: 'long' }); case 'ddd': return d.toLocaleString('ko', { weekday: 'short' });
      case 'dd': return pad(d.getDate()); case 'd': return String(d.getDate());
      case 'hh': return pad(ampm ? (H % 12 || 12) : H); case 'h': return String(ampm ? (H % 12 || 12) : H);
      case 'ss': return pad(d.getSeconds()); case 's': return String(d.getSeconds());
      case 'am/pm': return H < 12 ? 'AM' : 'PM';
      default: return t;
    }
  });
}
function fmtNumber(v, f) {
  if (!f || /^general$/i.test(f) || f === '@') return Number.isInteger(v) ? String(v) : String(+v.toPrecision(11));
  const parts = f.split(';'), sec = v < 0 && parts[1] ? parts[1] : v === 0 && parts[2] ? parts[2] : parts[0];
  let x = v < 0 && parts[1] ? -v : v;
  const lit = sec.replace(/"([^"]*)"/g, '\u0001$1\u0002'); // 따옴표 안 글자는 그대로
  if (/[ymdhs]/i.test(lit.replace(/\u0001[^\u0002]*\u0002/g, '')) && !/[#0]/.test(lit)) return fmtDate(new Date(Math.round((x - 25569) * 864e5) + new Date().getTimezoneOffset() * 6e4), sec); // 날짜 일련번호
  const pct = /%/.test(lit); if (pct) x *= 100;
  const core = lit.match(/[#0,.]+/)?.[0] || '0', dec = (core.split('.')[1] || '').replace(/[^0#]/g, '').length, comma = /,/.test(core.split('.')[0]);
  let s = Math.abs(x).toFixed(dec);
  if (comma) { const [i, d] = s.split('.'); s = i.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (d ? `.${d}` : ''); }
  if (x < 0 && !parts[1]) s = `-${s}`;
  return lit.replace(/[#0,.]+/, s).replace(/[\\_*](.)/g, (m, ch) => (m[0] === '\\' ? ch : m[0] === '_' ? ' ' : '')).replace(/\u0001([^\u0002]*)\u0002/g, '$1');
}
/** 칸 → { text, rich: [{ t, st }] | null, link, num } */
function shown(cell, calc) {
  let v = cell.value;
  if (v && typeof v === 'object' && !(v instanceof Date)) {
    if ('formula' in v || 'sharedFormula' in v) { const c = calc?.(); v = c !== undefined && c !== null ? c : v.result ?? ''; }
    else if (v.richText) return { text: v.richText.map((r) => r.text).join(''), rich: v.richText.map((r) => ({ t: r.text, st: r.font ? cellCss({ font: r.font }) : {} })) };
    else if (v.hyperlink) return { text: typeof v.text === 'object' ? v.text.richText?.map((r) => r.text).join('') ?? '' : v.text ?? v.hyperlink, link: v.hyperlink };
    else if (v.error) return { text: v.error };
  }
  if (v && typeof v === 'object' && v.error) return { text: v.error };
  if (v == null) return { text: '' };
  if (v instanceof Date) return { text: fmtDate(new Date(v.getTime() + v.getTimezoneOffset() * 6e4), cell.numFmt && /[ymdhs]/i.test(cell.numFmt) ? cell.numFmt : 'yyyy-mm-dd'), num: true };
  if (typeof v === 'number') return { text: fmtNumber(v, cell.numFmt), num: true };
  if (typeof v === 'boolean') return { text: v ? 'TRUE' : 'FALSE', num: true };
  return { text: String(v) };
}
// 엑셀은 2010 뒤에 생긴 함수를 파일에 _xlfn.이름 으로 적어요 — 보일 때는 떼고, 저장할 때는 붙여요 (안 붙이면 엑셀에서 #NAME?)
const XLFN = ['IFS', 'XLOOKUP', 'TEXTJOIN', 'CONCAT', 'DAYS', 'STDEV.S', 'STDEV.P', 'VAR.S', 'MAXIFS', 'MINIFS', 'SWITCH', 'IFNA'];
const plainF = (f) => String(f).replace(/_xl(fn|ws)\./gi, '');
const fileF = (f) => plainF(f).split(/("(?:[^"]|"")*")/).map((p, i) => (i % 2 ? p : p.replace(new RegExp(`(?<![\\w.])(${XLFN.map((x) => x.replace('.', '\\.')).join('|')})\\s*\\(`, 'gi'), (m, n) => `_xlfn.${n.toUpperCase()}(`))).join('');
/** 칸에 적힌 그대로 (고칠 때 · 수식 줄): 수식은 '=…' */
function rawOf(cell) {
  const v = cell.value;
  if (v && typeof v === 'object') {
    if (v.formula) return `=${plainF(v.formula)}`;
    if (v.sharedFormula) return `=${plainF(cell.formula || v.sharedFormula)}`;
    if (v.richText) return v.richText.map((r) => r.text).join('');
    if (v.hyperlink) return typeof v.text === 'string' ? v.text : v.hyperlink;
    if (v instanceof Date) return shown(cell).text;
    if (v.error) return v.error;
  }
  return v == null ? '' : String(v);
}

export { colName, colNum, addr, parseRange, rangeStr, color, cellCss, pad, fmtDate, fmtNumber, shown, plainF, fileF, rawOf };
