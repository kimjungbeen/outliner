// 엑셀 수식 계산 · 채우기 (화면과 무관한 순수 함수): 작은 계산기(evalFormula · 함수 목록) · 행 · 열을 넣을 때 주소 옮기기 · 날짜 글 · 이어 채우기 · 표 글(TSV) 읽기
import { escapeRe } from './kit/text.js';
import { colName, colNum, parseRange, pad, fmtNumber } from './sheetfmt.js';
import { txt } from './text.js';

// ---- 수식 계산 (작은 계산기) — 엑셀이 계산해 둔 값이 없을 때 · 칸을 고치는 중에 (고친 값으로 다시) ----
// 되는 것: + - * / ^ & 비교(= <> < > <= >=) · 괄호 · 숫자 · "글" · 칸(A1 · $A$1 · 시트!A1 · '시트 이름'!A1) · 범위(A1:B9) · 아래 함수들
//   그 밖의 함수 · 오류면 null (엑셀이 계산해 둔 값을 그대로 써요). 함수는 인자를 그대로 받아요 — 범위는 2차원 배열 [[행…]…]
const flatArgs = (a) => a.flatMap((x) => (Array.isArray(x) ? x.flat() : [x]));
const numsOf = (a) => flatArgs(a).filter((x) => typeof x === 'number');
const sc = (x) => (Array.isArray(x) ? x[0]?.[0] ?? '' : x);
const nOf = (x) => { x = sc(x); return typeof x === 'number' ? x : x === '' || x == null ? 0 : typeof x === 'boolean' ? +x : Number.isFinite(+x) ? +x : NaN; };
const sOf = (x) => { x = sc(x); return x == null ? '' : typeof x === 'boolean' ? (x ? 'TRUE' : 'FALSE') : typeof x === 'object' ? x.error || '' : String(x); };
const isErr = (x) => !!(x && typeof x === 'object' && !Array.isArray(x) && x.error);
const NA = { error: '#N/A' }, VALUE = { error: '#VALUE!' };
const serial = (y, m, d) => (Date.UTC(y, m - 1, d) - Date.UTC(1899, 11, 30)) / 864e5; // 엑셀 날짜 일련번호
const fromSerial = (s) => new Date(Date.UTC(1899, 11, 30) + Math.floor(s) * 864e5);
/** 조건 글('>=10' · '<>사과' · '사*' · 5) → (값) => 맞는지 (SUMIF · COUNTIF …) */
function crit(c) {
  c = sc(c);
  if (typeof c === 'number' || typeof c === 'boolean') return (v) => v === c || (typeof v === 'string' && v !== '' && +v === c);
  const m = /^(>=|<=|<>|>|<|=)?(.*)$/s.exec(String(c)), op = m[1] || '=', rhs = m[2], num = rhs !== '' && Number.isFinite(+rhs);
  const wild = !num && /[*?]/.test(rhs) && new RegExp(`^${rhs.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')}$`, 'i');
  return (v) => {
    if (num && (typeof v === 'number' || (v !== '' && Number.isFinite(+v)))) { const x = +v, y = +rhs; return op === '=' ? x === y : op === '<>' ? x !== y : op === '>' ? x > y : op === '<' ? x < y : op === '>=' ? x >= y : x <= y; }
    const a = String(v ?? '').toLowerCase(), b = rhs.toLowerCase();
    if (op === '=') return wild ? wild.test(String(v ?? '')) : a === b;
    if (op === '<>') return wild ? !wild.test(String(v ?? '')) : a !== b;
    return num ? false : op === '>' ? a > b : op === '<' ? a < b : op === '>=' ? a >= b : a <= b;
  };
}
const ifs = (pairs) => { const ok = []; for (let i = 0; i < pairs.length; i += 2) { const r = pairs[i] || [[]], t = crit(pairs[i + 1]); ok.push(r.map((row) => row.map((v) => t(v)))); } return (ri, ci) => ok.every((g) => g[ri]?.[ci]); };
const at2 = (a, i, j) => (Array.isArray(a) ? a[i]?.[j] : i === 0 && j === 0 ? a : undefined);
const toRows = (a) => (Array.isArray(a) ? a : [[a]]);
/** 찾는 값의 자리: exact면 같은 것(글자는 대소문자 무시 · * ? 가능), 아니면 오름차순에서 넘지 않는 마지막 */
function lookIdx(list, want, exact) {
  if (exact) { const t = crit(typeof want === 'string' ? `=${want}` : want); return list.findIndex((v) => t(v)); }
  let k = -1; for (let i = 0; i < list.length; i++) { const v = list[i]; if (v === '' || v == null) continue; if ((typeof want === 'number' ? nOf(v) : String(v).toLowerCase()) <= (typeof want === 'number' ? want : String(want).toLowerCase())) k = i; else break; }
  return k;
}
const sd = (xs, pop) => { const m = xs.reduce((s, x) => s + x, 0) / xs.length; return Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / (xs.length - (pop ? 0 : 1))); };
/** 함수: [이름, 범주, 쓰는 법, 하는 일, 계산(인자 그대로)] — 함수 고르기 창 · 자동 완성 · 힌트도 이걸 써요 */
const FUNCS = [
  ['SUM', txt('app.sheetcalc.cat_math'), txt('app.sheetcalc.sum_usage'), txt('app.sheetcalc.sum_desc'), (a) => numsOf(a).reduce((s, x) => s + x, 0)],
  ['PRODUCT', txt('app.sheetcalc.cat_math'), txt('app.sheetcalc.product_usage'), txt('app.sheetcalc.product_desc'), (a) => numsOf(a).reduce((s, x) => s * x, 1)],
  ['ROUND', txt('app.sheetcalc.cat_math'), txt('app.sheetcalc.round_usage'), txt('app.sheetcalc.round_desc'), ([x, d = 0]) => { const k = 10 ** nOf(d); return Math.round(nOf(x) * k) / k; }],
  ['ROUNDUP', txt('app.sheetcalc.cat_math'), txt('app.sheetcalc.roundup_usage'), txt('app.sheetcalc.roundup_desc'), ([x, d = 0]) => { const k = 10 ** nOf(d), v = nOf(x); return Math.sign(v) * Math.ceil(Math.abs(v) * k) / k; }],
  ['ROUNDDOWN', txt('app.sheetcalc.cat_math'), txt('app.sheetcalc.rounddown_usage'), txt('app.sheetcalc.rounddown_desc'), ([x, d = 0]) => { const k = 10 ** nOf(d); return Math.trunc(nOf(x) * k) / k; }],
  ['INT', txt('app.sheetcalc.cat_math'), txt('app.sheetcalc.int_usage'), txt('app.sheetcalc.int_desc'), ([x]) => Math.floor(nOf(x))],
  ['ABS', txt('app.sheetcalc.cat_math'), txt('app.sheetcalc.abs_usage'), txt('app.sheetcalc.abs_desc'), ([x]) => Math.abs(nOf(x))],
  ['MOD', txt('app.sheetcalc.cat_math'), txt('app.sheetcalc.mod_usage'), txt('app.sheetcalc.mod_desc'), ([a, b]) => (nOf(b) === 0 ? { error: '#DIV/0!' } : nOf(a) - nOf(b) * Math.floor(nOf(a) / nOf(b)))],
  ['SQRT', txt('app.sheetcalc.cat_math'), txt('app.sheetcalc.sqrt_usage'), txt('app.sheetcalc.sqrt_desc'), ([x]) => Math.sqrt(nOf(x))],
  ['POWER', txt('app.sheetcalc.cat_math'), txt('app.sheetcalc.power_usage'), txt('app.sheetcalc.power_desc'), ([a, b]) => nOf(a) ** nOf(b)],
  ['CEILING', txt('app.sheetcalc.cat_math'), txt('app.sheetcalc.ceiling_usage'), txt('app.sheetcalc.ceiling_desc'), ([x, m = 1]) => Math.ceil(nOf(x) / nOf(m)) * nOf(m)],
  ['FLOOR', txt('app.sheetcalc.cat_math'), txt('app.sheetcalc.floor_usage'), txt('app.sheetcalc.floor_desc'), ([x, m = 1]) => Math.floor(nOf(x) / nOf(m)) * nOf(m)],
  ['PI', txt('app.sheetcalc.cat_math'), 'PI()', txt('app.sheetcalc.pi_desc'), () => Math.PI],
  ['AVERAGE', txt('app.sheetcalc.cat_stats'), txt('app.sheetcalc.average_usage'), txt('app.sheetcalc.average_desc'), (a) => { const n = numsOf(a); return n.length ? n.reduce((s, x) => s + x, 0) / n.length : { error: '#DIV/0!' }; }],
  ['MEDIAN', txt('app.sheetcalc.cat_stats'), txt('app.sheetcalc.median_usage'), txt('app.sheetcalc.median_desc'), (a) => { const n = numsOf(a).sort((x, y) => x - y), m = n.length >> 1; return !n.length ? { error: '#NUM!' } : n.length % 2 ? n[m] : (n[m - 1] + n[m]) / 2; }],
  ['MIN', txt('app.sheetcalc.cat_stats'), txt('app.sheetcalc.min_usage'), txt('app.sheetcalc.min_desc'), (a) => { const n = numsOf(a); return n.length ? n.reduce((m, x) => (x < m ? x : m)) : 0; }], // 큰 범위도 (Math.min(...배열)은 스택이 넘쳐요)
  ['MAX', txt('app.sheetcalc.cat_stats'), txt('app.sheetcalc.max_usage'), txt('app.sheetcalc.max_desc'), (a) => { const n = numsOf(a); return n.length ? n.reduce((m, x) => (x > m ? x : m)) : 0; }],
  ['LARGE', txt('app.sheetcalc.cat_stats'), txt('app.sheetcalc.large_usage'), txt('app.sheetcalc.large_desc'), ([r, k]) => numsOf([r]).sort((x, y) => y - x)[nOf(k) - 1] ?? { error: '#NUM!' }],
  ['SMALL', txt('app.sheetcalc.cat_stats'), txt('app.sheetcalc.small_usage'), txt('app.sheetcalc.small_desc'), ([r, k]) => numsOf([r]).sort((x, y) => x - y)[nOf(k) - 1] ?? { error: '#NUM!' }],
  ['RANK', txt('app.sheetcalc.cat_stats'), txt('app.sheetcalc.rank_usage'), txt('app.sheetcalc.rank_desc'), ([x, r, o = 0]) => { const v = nOf(x), n = numsOf([r]); return n.includes(v) ? 1 + n.filter((y) => (nOf(o) ? y < v : y > v)).length : NA; }],
  ['COUNT', txt('app.sheetcalc.cat_stats'), txt('app.sheetcalc.count_usage'), txt('app.sheetcalc.count_desc'), (a) => numsOf(a).length],
  ['COUNTA', txt('app.sheetcalc.cat_stats'), txt('app.sheetcalc.counta_usage'), txt('app.sheetcalc.counta_desc'), (a) => flatArgs(a).filter((x) => x !== '' && x != null).length],
  ['COUNTBLANK', txt('app.sheetcalc.cat_stats'), txt('app.sheetcalc.countblank_usage'), txt('app.sheetcalc.countblank_desc'), (a) => flatArgs(a).filter((x) => x === '' || x == null).length],
  ['STDEV', txt('app.sheetcalc.cat_stats'), txt('app.sheetcalc.stdev_usage'), txt('app.sheetcalc.stdev_desc'), (a) => { const n = numsOf(a); return n.length < 2 ? { error: '#DIV/0!' } : sd(n, false); }],
  ['STDEVP', txt('app.sheetcalc.cat_stats'), txt('app.sheetcalc.stdevp_usage'), txt('app.sheetcalc.stdevp_desc'), (a) => { const n = numsOf(a); return n.length ? sd(n, true) : { error: '#DIV/0!' }; }],
  ['VAR', txt('app.sheetcalc.cat_stats'), txt('app.sheetcalc.var_usage'), txt('app.sheetcalc.var_desc'), (a) => { const n = numsOf(a); return n.length < 2 ? { error: '#DIV/0!' } : sd(n, false) ** 2; }],
  ['IF', txt('app.sheetcalc.cat_logic'), txt('app.sheetcalc.if_usage'), txt('app.sheetcalc.if_desc'), ([c, a = true, b = false]) => (isErr(sc(c)) ? sc(c) : nOf(c) || (sc(c) === true) ? sc(a) : sc(b))],
  ['IFS', txt('app.sheetcalc.cat_logic'), txt('app.sheetcalc.ifs_usage'), txt('app.sheetcalc.ifs_desc'), (a) => { for (let i = 0; i + 1 < a.length; i += 2) if (sc(a[i]) === true || nOf(a[i])) return sc(a[i + 1]); return NA; }],
  ['IFERROR', txt('app.sheetcalc.cat_logic'), txt('app.sheetcalc.iferror_usage'), txt('app.sheetcalc.iferror_desc'), ([a, b]) => (isErr(sc(a)) ? sc(b) : sc(a))],
  ['AND', txt('app.sheetcalc.cat_logic'), txt('app.sheetcalc.and_usage'), txt('app.sheetcalc.and_desc'), (a) => flatArgs(a).every((x) => x === true || (typeof x === 'number' && x !== 0))],
  ['OR', txt('app.sheetcalc.cat_logic'), txt('app.sheetcalc.or_usage'), txt('app.sheetcalc.or_desc'), (a) => flatArgs(a).some((x) => x === true || (typeof x === 'number' && x !== 0))],
  ['NOT', txt('app.sheetcalc.cat_logic'), txt('app.sheetcalc.not_usage'), txt('app.sheetcalc.not_desc'), ([x]) => !(sc(x) === true || nOf(x))],
  ['SUMIF', txt('app.sheetcalc.cat_logic'), txt('app.sheetcalc.sumif_usage'), txt('app.sheetcalc.sumif_desc'), ([r, c, s]) => { const t = crit(c), R = toRows(r), S = toRows(s ?? r); let sum = 0; R.forEach((row, i) => row.forEach((v, j) => { if (t(v)) { const x = at2(S, i, j); if (typeof x === 'number') sum += x; } })); return sum; }],
  ['SUMIFS', txt('app.sheetcalc.cat_logic'), txt('app.sheetcalc.sumifs_usage'), txt('app.sheetcalc.sumifs_desc'), ([s, ...p]) => { const ok = ifs(p); let sum = 0; toRows(s).forEach((row, i) => row.forEach((x, j) => { if (ok(i, j) && typeof x === 'number') sum += x; })); return sum; }],
  ['COUNTIF', txt('app.sheetcalc.cat_logic'), txt('app.sheetcalc.countif_usage'), txt('app.sheetcalc.countif_desc'), ([r, c]) => { const t = crit(c); return flatArgs([r]).filter((v) => t(v)).length; }],
  ['COUNTIFS', txt('app.sheetcalc.cat_logic'), txt('app.sheetcalc.countifs_usage'), txt('app.sheetcalc.countifs_desc'), (p) => { const ok = ifs(p); let n = 0; toRows(p[0]).forEach((row, i) => row.forEach((_, j) => { if (ok(i, j)) n++; })); return n; }],
  ['AVERAGEIF', txt('app.sheetcalc.cat_logic'), txt('app.sheetcalc.averageif_usage'), txt('app.sheetcalc.averageif_desc'), ([r, c, s]) => { const t = crit(c), R = toRows(r), S = toRows(s ?? r), xs = []; R.forEach((row, i) => row.forEach((v, j) => { const x = at2(S, i, j); if (t(v) && typeof x === 'number') xs.push(x); })); return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : { error: '#DIV/0!' }; }],
  ['AVERAGEIFS', txt('app.sheetcalc.cat_logic'), txt('app.sheetcalc.averageifs_usage'), txt('app.sheetcalc.averageifs_desc'), ([s, ...p]) => { const ok = ifs(p), xs = []; toRows(s).forEach((row, i) => row.forEach((x, j) => { if (ok(i, j) && typeof x === 'number') xs.push(x); })); return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : { error: '#DIV/0!' }; }],
  ['VLOOKUP', txt('category.find'), txt('app.sheetcalc.vlookup_usage'), txt('app.sheetcalc.vlookup_desc'), ([w, t, k, approx = true]) => { const T = toRows(t), i = lookIdx(T.map((r) => r[0]), sc(w), !(sc(approx) === true || nOf(approx))); return i < 0 ? NA : T[i][nOf(k) - 1] ?? { error: '#REF!' }; }],
  ['HLOOKUP', txt('category.find'), txt('app.sheetcalc.hlookup_usage'), txt('app.sheetcalc.hlookup_desc'), ([w, t, k, approx = true]) => { const T = toRows(t), i = lookIdx(T[0], sc(w), !(sc(approx) === true || nOf(approx))); return i < 0 ? NA : T[nOf(k) - 1]?.[i] ?? { error: '#REF!' }; }],
  ['XLOOKUP', txt('category.find'), txt('app.sheetcalc.xlookup_usage'), txt('app.sheetcalc.xlookup_desc'), ([w, l, r, nf]) => { const L = flatArgs([l]), R = flatArgs([r]), i = lookIdx(L, sc(w), true); return i < 0 ? (nf === undefined ? NA : sc(nf)) : R[i] ?? NA; }],
  ['INDEX', txt('category.find'), txt('app.sheetcalc.index_usage'), txt('app.sheetcalc.index_desc'), ([r, i, j = 1]) => { const R = toRows(r), one = R.length === 1; const ri = one ? 1 : nOf(i), ci = one ? nOf(i) : nOf(j); return R[ri - 1]?.[ci - 1] ?? { error: '#REF!' }; }],
  ['MATCH', txt('category.find'), txt('app.sheetcalc.match_usage'), txt('app.sheetcalc.match_desc'), ([w, r, m = 1]) => { const i = lookIdx(flatArgs([r]), sc(w), nOf(m) === 0); return i < 0 ? NA : i + 1; }],
  ['CONCAT', txt('app.sheetcalc.cat_text'), txt('app.sheetcalc.concat_usage'), txt('app.sheetcalc.concat_desc'), (a) => flatArgs(a).map((x) => sOf(x)).join('')],
  ['CONCATENATE', txt('app.sheetcalc.cat_text'), txt('app.sheetcalc.concatenate_usage'), txt('app.sheetcalc.concat_desc'), (a) => flatArgs(a).map((x) => sOf(x)).join('')],
  ['TEXTJOIN', txt('app.sheetcalc.cat_text'), txt('app.sheetcalc.textjoin_usage'), txt('app.sheetcalc.textjoin_desc'), ([d, skip, ...a]) => flatArgs(a).map((x) => sOf(x)).filter((x) => !(sc(skip) === true || nOf(skip)) || x !== '').join(sOf(d))],
  ['LEN', txt('app.sheetcalc.cat_text'), txt('app.sheetcalc.len_usage'), txt('app.sheetcalc.len_desc'), ([x]) => sOf(x).length],
  ['LEFT', txt('app.sheetcalc.cat_text'), txt('app.sheetcalc.left_usage'), txt('app.sheetcalc.left_desc'), ([x, n = 1]) => sOf(x).slice(0, nOf(n))],
  ['RIGHT', txt('app.sheetcalc.cat_text'), txt('app.sheetcalc.right_usage'), txt('app.sheetcalc.right_desc'), ([x, n = 1]) => (nOf(n) ? sOf(x).slice(-nOf(n)) : '')],
  ['MID', txt('app.sheetcalc.cat_text'), txt('app.sheetcalc.mid_usage'), txt('app.sheetcalc.mid_desc'), ([x, a, n]) => sOf(x).substr(nOf(a) - 1, nOf(n))],
  ['UPPER', txt('app.sheetcalc.cat_text'), txt('app.sheetcalc.upper_usage'), txt('app.sheetcalc.upper_desc'), ([x]) => sOf(x).toUpperCase()],
  ['LOWER', txt('app.sheetcalc.cat_text'), txt('app.sheetcalc.lower_usage'), txt('app.sheetcalc.lower_desc'), ([x]) => sOf(x).toLowerCase()],
  ['TRIM', txt('app.sheetcalc.cat_text'), txt('app.sheetcalc.trim_usage'), txt('app.sheetcalc.trim_desc'), ([x]) => sOf(x).trim().replace(/ +/g, ' ')],
  ['SUBSTITUTE', txt('app.sheetcalc.cat_text'), txt('app.sheetcalc.substitute_usage'), txt('app.sheetcalc.substitute_desc'), ([x, a, b, k]) => { const t = sOf(x), f = sOf(a), r = sOf(b); if (!f) return t; if (k === undefined) return t.split(f).join(r); let n = 0; return t.replace(new RegExp(escapeRe(f), 'g'), (m) => (++n === nOf(k) ? r : m)); }],
  ['FIND', txt('app.sheetcalc.cat_text'), txt('app.sheetcalc.find_usage'), txt('app.sheetcalc.find_desc'), ([a, x, st = 1]) => { const i = sOf(x).indexOf(sOf(a), nOf(st) - 1); return i < 0 ? VALUE : i + 1; }],
  ['SEARCH', txt('app.sheetcalc.cat_text'), txt('app.sheetcalc.search_usage'), txt('app.sheetcalc.search_desc'), ([a, x, st = 1]) => { const i = sOf(x).toLowerCase().indexOf(sOf(a).toLowerCase(), nOf(st) - 1); return i < 0 ? VALUE : i + 1; }],
  ['REPT', txt('app.sheetcalc.cat_text'), txt('app.sheetcalc.rept_usage'), txt('app.sheetcalc.rept_desc'), ([x, n]) => sOf(x).repeat(Math.max(0, nOf(n)))],
  ['EXACT', txt('app.sheetcalc.cat_text'), txt('app.sheetcalc.exact_usage'), txt('app.sheetcalc.exact_desc'), ([a, b]) => sOf(a) === sOf(b)],
  ['TEXT', txt('app.sheetcalc.cat_text'), txt('app.sheetcalc.text_usage'), txt('app.sheetcalc.text_desc'), ([x, f]) => fmtNumber(nOf(x), sOf(f))],
  ['VALUE', txt('app.sheetcalc.cat_text'), txt('app.sheetcalc.value_usage'), txt('app.sheetcalc.value_desc'), ([x]) => { const v = +sOf(x).replace(/,/g, ''); return Number.isFinite(v) ? v : VALUE; }],
  ['TODAY', txt('common.date'), 'TODAY()', txt('app.sheetcalc.today_desc'), () => { const d = new Date(); return serial(d.getFullYear(), d.getMonth() + 1, d.getDate()); }],
  ['NOW', txt('common.date'), 'NOW()', txt('app.sheetcalc.now_desc'), () => { const d = new Date(); return serial(d.getFullYear(), d.getMonth() + 1, d.getDate()) + (d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds()) / 86400; }],
  ['DATE', txt('common.date'), txt('app.sheetcalc.date_usage'), txt('app.sheetcalc.date_desc'), ([y, m, d]) => serial(nOf(y), nOf(m), nOf(d))],
  ['YEAR', txt('common.date'), txt('app.sheetcalc.year_usage'), txt('app.sheetcalc.year_desc'), ([x]) => fromSerial(nOf(x)).getUTCFullYear()],
  ['MONTH', txt('common.date'), txt('app.sheetcalc.month_usage'), txt('app.sheetcalc.month_desc'), ([x]) => fromSerial(nOf(x)).getUTCMonth() + 1],
  ['DAY', txt('common.date'), txt('app.sheetcalc.day_usage'), txt('app.sheetcalc.day_desc'), ([x]) => fromSerial(nOf(x)).getUTCDate()],
  ['WEEKDAY', txt('common.date'), txt('app.sheetcalc.weekday_usage'), txt('app.sheetcalc.weekday_desc'), ([x, t = 1]) => { const w = fromSerial(nOf(x)).getUTCDay(); return nOf(t) === 2 ? ((w + 6) % 7) + 1 : nOf(t) === 3 ? (w + 6) % 7 : w + 1; }],
  ['DAYS', txt('common.date'), txt('app.sheetcalc.days_usage'), txt('app.sheetcalc.days_desc'), ([b, a]) => Math.floor(nOf(b)) - Math.floor(nOf(a))],
  ['ISBLANK', txt('app.sheetcalc.cat_info'), txt('app.sheetcalc.isblank_usage'), txt('app.sheetcalc.isblank_desc'), ([x]) => sc(x) === '' || sc(x) == null],
  ['ISNUMBER', txt('app.sheetcalc.cat_info'), txt('app.sheetcalc.isnumber_usage'), txt('app.sheetcalc.isnumber_desc'), ([x]) => typeof sc(x) === 'number'],
  ['ISTEXT', txt('app.sheetcalc.cat_info'), txt('app.sheetcalc.istext_usage'), txt('app.sheetcalc.istext_desc'), ([x]) => typeof sc(x) === 'string' && sc(x) !== ''],
  ['ISERROR', txt('app.sheetcalc.cat_info'), txt('app.sheetcalc.iserror_usage'), txt('app.sheetcalc.iserror_desc'), ([x]) => isErr(sc(x))],
];
const FN = Object.fromEntries(FUNCS.map(([n, , , , f]) => [n, f]));
const FN_INFO = Object.fromEntries(FUNCS.map(([n, cat, syn, desc]) => [n, { cat, syn, desc }]));
const LAZY = new Set(['IF', 'IFS', 'IFERROR', 'ISERROR']); // 오류를 값으로 받는 것 (나머지는 인자가 오류면 그 오류)
/** 수식 글 → 값 | null(못 함). get(시트, r, c) → 칸 값, used(시트) → 쓴 행 수 (열 전체 범위 A:C를 그만큼만) */
function evalFormula(src, sheet, get, used = () => 1000) {
  const toks = []; let i = 0;
  const re = /\s+|((?:'[^']+'|[\p{L}_][\p{L}\p{N}_.]*)!)?\$?([A-Z]{1,3}):\$?([A-Z]{1,3})(?![\w(])|("(?:[^"]|"")*")|((?:'[^']+'|[\p{L}_][\p{L}\p{N}_.]*)!)?(\$?[A-Z]{1,3}\$?\d+)(?::(\$?[A-Z]{1,3}\$?\d+))?(?![\w(])|(\d+(?:\.\d+)?(?:[eE][+-]?\d+)?%?)|([A-Za-z_][\w.]*)\s*\(|(<>|<=|>=|[-+*/^&=<>(),])|(TRUE|FALSE)\b|(#REF!|#N\/A|#DIV\/0!|#VALUE!|#NAME\?|#NUM!|#NULL!)/guy;
  while (i < src.length) {
    re.lastIndex = i; const m = re.exec(src); if (!m) return null;
    i = re.lastIndex;
    if (m[2]) { const sh = m[1] ? m[1].slice(0, -1).replace(/^'|'$/g, '') : sheet; toks.push({ t: 'ref', s: sh, a: `${m[2]}1`, b: `${m[3]}${Math.max(1, used(sh))}` }); } // 열 전체 (A:C) — 쓴 행까지
    else if (m[4]) toks.push({ t: 'str', v: m[4].slice(1, -1).replace(/""/g, '"') });
    else if (m[6]) toks.push({ t: 'ref', s: m[5] ? m[5].slice(0, -1).replace(/^'|'$/g, '') : sheet, a: m[6].replace(/\$/g, ''), b: m[7]?.replace(/\$/g, '') });
    else if (m[8]) toks.push({ t: 'num', v: m[8].endsWith('%') ? parseFloat(m[8]) / 100 : parseFloat(m[8]) });
    else if (m[9]) toks.push({ t: 'fn', v: m[9].toUpperCase().replace(/^_XL(FN|WS)\./, '') }); // 엑셀이 새 함수에 붙이는 _xlfn. 은 떼고
    else if (m[10]) toks.push({ t: 'op', v: m[10] });
    else if (m[11]) toks.push({ t: 'bool', v: m[11] === 'TRUE' });
    else if (m[12]) toks.push({ t: 'err', v: { error: m[12] } }); // 수식에 적힌 오류 (#REF! …)
  }
  let k = 0;
  const peek = () => toks[k], eat = (v) => (toks[k]?.t === 'op' && toks[k].v === v ? (k++, true) : false); // 연산자만 (글 "-" · "," 는 글)
  const num = (x) => (typeof x === 'number' ? x : x === '' || x == null ? 0 : typeof x === 'boolean' ? +x : Number.isFinite(+x) ? +x : NaN);
  const val = (x) => (Array.isArray(x) ? x[0]?.[0] ?? 0 : x);
  const PREC = [['=', '<>', '<', '>', '<=', '>='], ['&'], ['+', '-'], ['*', '/'], ['^']];
  function bin(l) {
    if (l === PREC.length) return unary();
    let a = bin(l + 1);
    while (peek()?.t === 'op' && PREC[l].includes(peek().v)) {
      const op = toks[k++].v, b = bin(l + 1), x = val(a), y = val(b);
      if (x?.error) return x; if (y?.error) return y;
      a = op === '&' ? `${x ?? ''}${y ?? ''}` : op === '+' ? num(x) + num(y) : op === '-' ? num(x) - num(y) : op === '*' ? num(x) * num(y) : op === '^' ? num(x) ** num(y)
        : op === '/' ? (num(y) === 0 ? { error: '#DIV/0!' } : num(x) / num(y))
        : op === '=' ? x == y : op === '<>' ? x != y : op === '<' ? x < y : op === '>' ? x > y : op === '<=' ? x <= y : x >= y; // eslint-disable-line eqeqeq
    }
    return a;
  }
  function unary() { if (eat('-')) return -num(val(unary())); if (eat('+')) return unary(); return atom(); }
  function atom() {
    const t = toks[k++];
    if (!t) throw 0;
    if (t.t === 'num' || t.t === 'str' || t.t === 'bool' || t.t === 'err') return t.v;
    if (t.t === 'ref') {
      const p = parseRange(t.b ? `${t.a}:${t.b}` : t.a);
      if (!t.b) return get(t.s, p.r1, p.c1);
      const out = []; for (let r = p.r1; r <= p.r2; r++) { const row = []; for (let c = p.c1; c <= p.c2; c++) row.push(get(t.s, r, c)); out.push(row); }
      return out;
    }
    if (t.t === 'op' && t.v === '(') { const v = bin(0); if (!eat(')')) throw 0; return v; }
    if (t.t === 'fn') {
      const f = FN[t.v]; if (!f) throw 0;
      const args = [];
      if (!eat(')')) { do args.push(bin(0)); while (eat(',')); if (!eat(')')) throw 0; }
      if (!LAZY.has(t.v)) for (const x of flatArgs(args)) if (isErr(x)) return x;
      const r = f(args); // 범위는 2차원 배열 그대로 (찾기 함수 · 조건 함수가 행 · 열을 써요)
      return typeof r === 'number' && !Number.isFinite(r) ? { error: '#NUM!' } : r;
    }
    throw 0;
  }
  try { const v = bin(0); return k === toks.length ? val(v) : null; } catch { return null; }
}
/** 행 · 열을 넣거나 뺀 뒤 수식 속 주소를 옮겨요 (ExcelJS는 옮기지 않아서) — 엑셀처럼: 뒤쪽은 밀리고, 지운 칸 하나는 #REF!, 범위는 줄어요
 *  f: 수식 글, own: 그 수식이 있는 시트, target: 행 · 열을 바꾼 시트, axis: 'r' | 'c', at: 시작 번호, k: 넣으면 +개수 · 빼면 -개수 */
function shiftRefs(f, own, target, axis, at, k) {
  const move = (n, edge) => { // edge: 범위의 앞(0) · 뒤(1) · 칸 하나(null)
    if (k > 0) return n >= at ? n + k : n;
    const end = at - k - 1; // 지운 마지막 번호
    if (n < at) return n;
    if (n > end) return n + k;
    return edge === 0 ? at : edge === 1 ? at - 1 : null; // 지운 곳 안: 범위 끝은 붙이고, 칸 하나면 #REF!
  };
  const one = (col, row, edge) => {
    let c = colNum(col.replace('$', '')), r = +row.replace('$', '');
    if (axis === 'r') { const m = move(r, edge); if (m == null) return null; r = m; } else { const m = move(c, edge); if (m == null) return null; c = m; }
    return `${col.startsWith('$') ? '$' : ''}${colName(c)}${row.startsWith('$') ? '$' : ''}${r}`;
  };
  return f.split(/("(?:[^"]|"")*")/).map((part, i) => (i % 2 ? part : part.replace(/((?:'[^']+'|[\p{L}_][\p{L}\p{N}_.]*)!)?(\$?[A-Z]{1,3})(\$?\d+)(?::(\$?[A-Z]{1,3})(\$?\d+))?(?![\w(])/gu, (m, pre, c1, r1, c2, r2) => {
    const sheet = pre ? pre.slice(0, -1).replace(/^'|'$/g, '') : own;
    if (sheet !== target) return m;
    if (c2) {
      const a = one(c1, r1, 0), b = one(c2, r2, 1);
      if (!a || !b || (axis === 'r' ? +b.replace(/\D+/g, '') < +a.replace(/\D+/g, '') : colNum(b.replace(/[\d$]/g, '')) < colNum(a.replace(/[\d$]/g, '')))) return `${pre || ''}#REF!`;
      return `${pre || ''}${a}:${b}`;
    }
    const a = one(c1, r1, null);
    return a ? `${pre || ''}${a}` : `${pre || ''}#REF!`;
  }))).join('');
}
// ---- 날짜 글: '2026-11-30' · '2026/11/30' · '2026.11.30' · '2026년 11월 30일' · '11월 30일' → { d: 날짜(UTC), fmt: 날짜 → 같은 모양의 글, numFmt } | null (없는 날짜면 null)
function textDate(t) {
  const realDate = (y, m, d) => { const x = new Date(Date.UTC(y, m - 1, d)); return x.getUTCMonth() === m - 1 && x.getUTCDate() === d ? x : null; };
  let m = /^(\d{4})([-/.])(\d{1,2})\2(\d{1,2})$/.exec(t);
  if (m) {
    const d = realDate(+m[1], +m[3], +m[4]), two = m[3].length === 2 && m[4].length === 2, sep = m[2], p2 = (n) => (two ? pad(n) : String(n));
    return d && { d, fmt: (x) => `${x.getUTCFullYear()}${sep}${p2(x.getUTCMonth() + 1)}${sep}${p2(x.getUTCDate())}`, numFmt: two ? `yyyy${sep}mm${sep}dd` : `yyyy${sep}m${sep}d` };
  }
  m = /^(\d{4})년(\s*)(\d{1,2})월(\s*)(\d{1,2})일$/.exec(t);
  if (m) { const d = realDate(+m[1], +m[3], +m[5]); return d && { d, fmt: (x) => txt('app.sheetcalc.date_ymd', { getUTCFullYear: x.getUTCFullYear(), v2: m[2], getUTCMonth: x.getUTCMonth() + 1, v4: m[4], getUTCDate: x.getUTCDate() }), numFmt: txt('app.sheetcalc.fmt_ymd', { v1: m[2], v2: m[4] }) }; }
  m = /^(\d{1,2})월(\s*)(\d{1,2})일$/.exec(t);
  if (m) { const d = realDate(new Date().getFullYear(), +m[1], +m[3]); return d && { d, fmt: (x) => txt('app.sheetcalc.date_md', { getUTCMonth: x.getUTCMonth() + 1, v2: m[2], getUTCDate: x.getUTCDate() }) }; } // 해가 없는 글은 글 그대로 두고 이어 가기만
  return null;
}
const lastDay = (y, m) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate(); // m: 0부터
const isMonthEnd = (x) => x.getUTCDate() === lastDay(x.getUTCFullYear(), x.getUTCMonth());
/** 날짜 잇기 → (k) => k번째 날짜. 하나면 하루씩(거꾸로면 하루 전), 둘 이상이면 그 간격 — 같은 날짜(또는 모두 말일)로 달만 다르면 달 단위로 (엑셀처럼: 10/15, 11/15 → 12/15 · 12/31, 1/31 → 2/28) */
function dateSeries(ds, back) {
  const n = ds.length, last = ds[n - 1], DAY = 864e5;
  if (n === 1) return (k) => new Date(last.getTime() + (back ? -DAY : DAY) * (k + 1));
  const months = ds.map((x) => x.getUTCFullYear() * 12 + x.getUTCMonth()), mStep = months[1] - months[0];
  const sameDay = ds.every((x) => x.getUTCDate() === ds[0].getUTCDate()), ends = ds.every(isMonthEnd);
  if (mStep !== 0 && (sameDay || ends) && months.every((m, i) => m === months[0] + mStep * i)) {
    const rest = last.getTime() % DAY; // 시각은 그대로
    return (k) => {
      const t = months[n - 1] + mStep * (k + 1), y = Math.floor(t / 12), m = t - y * 12;
      return new Date(Date.UTC(y, m, ends ? lastDay(y, m) : Math.min(ds[0].getUTCDate(), lastDay(y, m))) + rest);
    };
  }
  const step = (last - ds[0]) / (n - 1);
  return (k) => new Date(last.getTime() + step * (k + 1));
}
/** 수식을 다른 칸으로 옮길 때(자동 채우기 · 복사): 상대 주소만 dr행 · dc열 옮기고 $가 붙은 쪽은 그대로 — 1보다 작아지면 #REF! */
function moveRel(f, dr, dc) {
  return f.split(/("(?:[^"]|"")*")/).map((part, i) => (i % 2 ? part : part.replace(/((?:'[^']+'|[\p{L}_][\p{L}\p{N}_.]*)!)?(\$?)([A-Z]{1,3})(\$?)(\d+)(?![\w(])/gu, (m, pre, dC, col, dR, row) => {
    const c = dC ? colNum(col) : colNum(col) + dc, r = dR ? +row : +row + dr;
    return c < 1 || r < 1 ? '#REF!' : `${pre || ''}${dC}${colName(c)}${dR}${r}`;
  }))).join('');
}
// 자동 채우기에서 이어 가는 목록 (대소문자 · 앞뒤 그대로 맞춰요)
const FILL_LISTS = [
  [txt('app.sheetcalc.wd_sun'), txt('app.sheetcalc.wd_mon'), txt('app.sheetcalc.wd_tue'), txt('app.sheetcalc.wd_wed'), txt('app.sheetcalc.wd_thu'), txt('app.sheetcalc.wd_fri'), txt('app.sheetcalc.wd_sat')], [txt('app.sheetcalc.wd_sun_long'), txt('app.sheetcalc.wd_mon_long'), txt('app.sheetcalc.wd_tue_long'), txt('app.sheetcalc.wd_wed_long'), txt('app.sheetcalc.wd_thu_long'), txt('app.sheetcalc.wd_fri_long'), txt('app.sheetcalc.wd_sat_long')],
  [txt('app.sheetcalc.month_1'), txt('app.sheetcalc.month_2'), txt('app.sheetcalc.month_3'), txt('app.sheetcalc.month_4'), txt('app.sheetcalc.month_5'), txt('app.sheetcalc.month_6'), txt('app.sheetcalc.month_7'), txt('app.sheetcalc.month_8'), txt('app.sheetcalc.month_9'), txt('app.sheetcalc.month_10'), txt('app.sheetcalc.month_11'), txt('app.sheetcalc.month_12')], [txt('app.sheetcalc.quarter_1'), txt('app.sheetcalc.quarter_2'), txt('app.sheetcalc.quarter_3'), txt('app.sheetcalc.quarter_4')],
  ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
  ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
  ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
];
/** 자동 채우기: 고른 값들(src: 칸 값 · 같은 줄 차례) → k번째(0부터) 채울 값을 만드는 함수. 엑셀처럼:
 *  숫자 둘 이상 → 같은 간격 · 날짜(글로 적힌 것도) → 하루씩 달력대로(둘 이상이면 그 간격 · 달 단위 간격은 달로) · 요일 · 월(11월 → 12월 → 1월) → 다음 · '항목1' → 1씩(둘 이상이면 그 간격) · 그 밖(숫자 하나 포함) → 되풀이 */
function fillSeries(src, back = false) { // back: 위 · 왼쪽으로 채울 때 — 값이 하나면 거꾸로 (월 → 일 → 토)
  const n = src.length, vals = src.map((v) => (v && typeof v === 'object' && !(v instanceof Date) ? null : v));
  const cyc = (k) => src[k % n];
  if (vals.every((v) => typeof v === 'number') && n >= 2) { const step = (vals[n - 1] - vals[0]) / (n - 1); return (k) => +(vals[n - 1] + step * (k + 1)).toPrecision(15); }
  if (vals.every((v) => v instanceof Date)) return dateSeries(vals, back);
  const tds = vals.map((v) => (typeof v === 'string' ? textDate(v.trim()) : null));
  if (tds.every(Boolean)) { const next = dateSeries(tds.map((x) => x.d), back), fmt = tds[n - 1].fmt; return (k) => fmt(next(k)); } // 글로 적힌 날짜도 달력대로 (같은 모양의 글로)
  for (const list of FILL_LISTS) {
    const idx = vals.map((v) => (typeof v === 'string' ? list.findIndex((x) => x.toLowerCase() === v.toLowerCase()) : -1));
    if (idx.every((i) => i >= 0)) {
      const step = n >= 2 ? idx[1] - idx[0] || 1 : back ? -1 : 1, low = vals.every((v) => v === v.toLowerCase()), up = vals.every((v) => v === v.toUpperCase() && v !== v.toLowerCase());
      return (k) => { const x = list[(((idx[n - 1] + step * (k + 1)) % list.length) + list.length) % list.length]; return low ? x.toLowerCase() : up ? x.toUpperCase() : x; };
    }
  }
  const tn = vals.map((v) => (typeof v === 'string' ? /^(.*?)(\d+)(\D*)$/.exec(v) : null));
  if (tn.every((m) => m) && tn.every((m) => m[1] === tn[0][1] && m[3] === tn[0][3])) {
    const nums = tn.map((m) => +m[2]), step = n >= 2 ? (nums[n - 1] - nums[0]) / (n - 1) : back ? -1 : 1, w = tn[n - 1][2].length, lead = tn[n - 1][2].startsWith('0');
    if (Number.isInteger(step)) return (k) => { const x = nums[n - 1] + step * (k + 1); return `${tn[0][1]}${lead ? String(Math.max(0, x)).padStart(w, '0') : x}${tn[0][3]}`; };
  }
  return cyc;
}
/** 다른 곳에서 복사한 표 글(탭 · 줄바꿈, 엑셀처럼 "…" 안에는 탭 · 줄바꿈 · "" 가능) → [[글…]…] */
function parseTSV(text) {
  const rows = [[]]; let cell = '', i = 0, q = false;
  text = String(text).replace(/\r\n?/g, '\n').replace(/\n$/, '');
  while (i < text.length) {
    const ch = text[i];
    if (q) { if (ch === '"' && text[i + 1] === '"') { cell += '"'; i += 2; continue; } if (ch === '"') { q = false; i++; continue; } cell += ch; i++; continue; }
    if (ch === '"' && cell === '') { q = true; i++; continue; }
    if (ch === '\t') { rows.at(-1).push(cell); cell = ''; i++; continue; }
    if (ch === '\n') { rows.at(-1).push(cell); rows.push([]); cell = ''; i++; continue; }
    cell += ch; i++;
  }
  rows.at(-1).push(cell);
  return rows;
}
// 이 앱 안의 복사 (표 카드끼리): 값 · 서식 · 수식을 그대로 — 시스템 클립보드의 글이 이것과 같을 때만 써요 (다른 데서 복사했으면 글로)

export { FUNCS, FN, FN_INFO, evalFormula, shiftRefs, textDate, moveRel, fillSeries, parseTSV };
