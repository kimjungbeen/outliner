// 코드 문법 색 (syntax) — 글 → 색칠할 조각 [{ type, start, end }]. 화면 · DOM을 모르는 순수 함수예요 (paint.js가 CSS Highlight로 칠해요).
// 종류: comment · string · number · keyword · literal(true · null …) · func(이름 뒤에 '(') · tag · attr(속성 · 키) · var($변수)
// 언어마다 규칙(키워드 · 주석 · 글자 따옴표)만 달라요. 모르는 언어 · 언어가 없으면 흔한 규칙(// # /* */ 주석, 따옴표, 숫자)으로
const words = (s) => new Set(s.split(/\s+/).filter(Boolean));
const JS_KW = 'break case catch class const continue debugger default delete do else export extends finally for from function if import in instanceof let new of return static super switch this throw try typeof var void while with yield async await get set';
const C_KW = 'auto break case char const continue default do double else enum extern float for goto if inline int long register return short signed sizeof static struct switch typedef union unsigned void volatile while bool class namespace new delete template typename public private protected virtual override using try catch throw this operator friend final';
const LANGS = {
  js: { kw: JS_KW, lit: 'true false null undefined NaN Infinity', line: ['//'], block: ['/*', '*/'], quotes: '\'"`' },
  ts: { kw: `${JS_KW} interface type enum implements private public protected readonly declare namespace abstract as keyof is infer satisfies`, lit: 'true false null undefined NaN Infinity', line: ['//'], block: ['/*', '*/'], quotes: '\'"`', types: true },
  py: { kw: 'and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield match case print', lit: 'True False None self cls', line: ['#'], quotes: '\'"', triple: true },
  sh: { kw: 'if then else elif fi for while until do done case esac in function return local export readonly unset shift source alias echo exit cd set', lit: 'true false', line: ['#'], quotes: '\'"', vars: true },
  json: { kw: '', lit: 'true false null', quotes: '"', keys: true },
  yaml: { kw: '', lit: 'true false null yes no on off', line: ['#'], quotes: '\'"', keys: true },
  sql: { kw: 'select from where insert into update delete join left right inner outer full cross on group by order having limit offset as and or not is in values set create table drop alter index primary key foreign references distinct union all case when then else end exists between like default view with returning asc desc', lit: 'null true false', line: ['--'], block: ['/*', '*/'], quotes: '\'"', nocase: true },
  c: { kw: C_KW, lit: 'true false NULL nullptr', line: ['//'], block: ['/*', '*/'], quotes: '\'"', pre: true, types: true },
  java: { kw: 'abstract assert boolean break byte case catch char class const continue default do double else enum extends final finally float for goto if implements import instanceof int interface long native new package private protected public return short static strictfp super switch synchronized this throw throws transient try void volatile while var record yield', lit: 'true false null', line: ['//'], block: ['/*', '*/'], quotes: '\'"', types: true },
  go: { kw: 'break case chan const continue default defer else fallthrough for func go goto if import interface map package range return select struct switch type var', lit: 'true false nil iota', line: ['//'], block: ['/*', '*/'], quotes: '\'"`', types: true },
  rust: { kw: 'as async await break const continue crate dyn else enum extern fn for if impl in let loop match mod move mut pub ref return self Self static struct super trait type unsafe use where while', lit: 'true false None Some Ok Err', line: ['//'], block: ['/*', '*/'], quotes: '"', types: true },
  swift: { kw: 'as associatedtype break case catch class continue default defer do else enum extension fallthrough for func guard if import in init inout internal is let open operator private protocol public repeat rethrows return self Self static struct subscript super switch throw throws try typealias var where while async await', lit: 'true false nil', line: ['//'], block: ['/*', '*/'], quotes: '"', types: true },
  kotlin: { kw: 'as break class continue do else for fun if in interface is object package return super this throw try typealias val var when while by catch constructor finally get import init set data sealed open override private public internal companion suspend', lit: 'true false null', line: ['//'], block: ['/*', '*/'], quotes: '\'"', types: true },
  ruby: { kw: 'alias and begin break case class def defined do else elsif end ensure for if in module next not or redo rescue retry return self super then undef unless until when while yield require puts', lit: 'true false nil', line: ['#'], quotes: '\'"', vars: true },
  php: { kw: 'abstract and array as break callable case catch class clone const continue declare default do echo else elseif empty enddeclare endfor endforeach endif endswitch endwhile extends final finally fn for foreach function global goto if implements include instanceof insteadof interface isset list match namespace new or print private protected public readonly require return static switch throw trait try unset use var while xor yield', lit: 'true false null', line: ['//', '#'], block: ['/*', '*/'], quotes: '\'"', vars: true },
  css: 'css', html: 'html',
  any: { kw: '', lit: 'true false null nil None', line: ['//', '#'], block: ['/*', '*/'], quotes: '\'"`' },
};
const ALIAS = {
  javascript: 'js', jsx: 'js', mjs: 'js', cjs: 'js', node: 'js', typescript: 'ts', tsx: 'ts', python: 'py', python3: 'py',
  bash: 'sh', shell: 'sh', zsh: 'sh', console: 'sh', shellscript: 'sh', yml: 'yaml', 'c++': 'c', cpp: 'c', cc: 'c', h: 'c', hpp: 'c', 'c#': 'java', cs: 'java', csharp: 'java',
  golang: 'go', rs: 'rust', kt: 'kotlin', rb: 'ruby', scss: 'css', less: 'css', xml: 'html', svg: 'html', vue: 'html', htm: 'html', jsonc: 'json', json5: 'json', postgres: 'sql', mysql: 'sql', sqlite: 'sql',
};
const compiled = new Map();
function profile(lang) {
  const key = ALIAS[String(lang || '').toLowerCase()] || String(lang || '').toLowerCase();
  const name = LANGS[key] ? key : 'any';
  if (!compiled.has(name)) {
    const p = LANGS[name];
    compiled.set(name, typeof p === 'string' ? p : { ...p, kw: words(p.nocase ? p.kw.toLowerCase() : p.kw), lit: words(p.nocase ? p.lit.toLowerCase() : p.lit) });
  }
  return compiled.get(name);
}

const NUM = /0[xX][\da-fA-F_]+|0[bB][01_]+|(?:\d[\d_]*\.?\d*|\.\d+)(?:[eE][+-]?\d+)?[a-zA-Z%]*/y;
const WORD = /[A-Za-z_$À-￿][\w$À-￿]*/y;
const at = (re, s, i) => { re.lastIndex = i; const m = re.exec(s); return m ? m[0] : null; };
/** 따옴표 글자의 끝 (이스케이프 건너뛰기 · ` 아닌 따옴표는 줄 끝에서 끝나요) */
function stringEnd(s, i, q, multi) {
  for (let j = i + 1; j < s.length; j++) {
    if (s[j] === '\\') { j++; continue; }
    if (s[j] === q) return j + 1;
    if (s[j] === '\n' && !multi) return j;
  }
  return s.length;
}

/** 일반 언어 (C · JS · 파이썬 · 셸 …) */
function scan(s, p) {
  const out = [], push = (type, a, b) => { if (b > a) out.push({ type, start: a, end: b }); };
  let i = 0, lineStart = true;
  while (i < s.length) {
    const c = s[i];
    if (c === '\n') { i++; lineStart = true; continue; }
    if (lineStart && /\s/.test(c)) { i++; continue; }
    const first = lineStart; lineStart = false;
    if (p.block && s.startsWith(p.block[0], i)) { const e = s.indexOf(p.block[1], i + p.block[0].length); const end = e < 0 ? s.length : e + p.block[1].length; push('comment', i, end); i = end; continue; }
    if (p.line?.some((l) => s.startsWith(l, i) && (l !== '#' || !p.pre))) { const e = s.indexOf('\n', i); const end = e < 0 ? s.length : e; push('comment', i, end); i = end; continue; }
    if (p.pre && first && c === '#') { const e = s.indexOf('\n', i); const end = e < 0 ? s.length : e; push('keyword', i, end); i = end; continue; } // C의 #include
    if (p.triple && (s.startsWith('"""', i) || s.startsWith("'''", i))) { const q = s.slice(i, i + 3), e = s.indexOf(q, i + 3), end = e < 0 ? s.length : e + 3; push('string', i, end); i = end; continue; }
    if (p.quotes.includes(c)) {
      const end = stringEnd(s, i, c, c === '`');
      push(p.keys && /^\s*:/.test(s.slice(end, end + 4)) ? 'attr' : 'string', i, end); // JSON · YAML의 키
      i = end; continue;
    }
    if (p.vars && c === '$') { const w = at(/\$(?:\{[^}\n]*\}|[\w@#?*!-]+)/y, s, i); if (w) { push('var', i, i + w.length); i += w.length; continue; } }
    if (/\d/.test(c) || (c === '.' && /\d/.test(s[i + 1] || ''))) {
      if (!/[\w$]/.test(s[i - 1] || '')) { const n = at(NUM, s, i); if (n) { push('number', i, i + n.length); i += n.length; continue; } }
    }
    const w = at(WORD, s, i);
    if (w) {
      const k = p.nocase ? w.toLowerCase() : w;
      if (p.keys && /^\s*:(?!:)/.test(s.slice(i + w.length, i + w.length + 4)) && first) push('attr', i, i + w.length); // YAML 키
      else if (p.kw.has(k)) push('keyword', i, i + w.length);
      else if (p.lit.has(k)) push('literal', i, i + w.length);
      else if (/^\s*\(/.test(s.slice(i + w.length, i + w.length + 4)) && !p.keys) push('func', i, i + w.length);
      else if (p.types && /^[A-Z][a-z]/.test(w)) push('type', i, i + w.length); // 대문자로 시작하는 이름은 타입 · 클래스로
      i += w.length; continue;
    }
    i++;
  }
  return out;
}

/** CSS: 주석 · 글자 · @규칙 · 속성 이름 · 숫자(단위) · #색 */
function scanCss(s) {
  const out = [], push = (type, a, b) => { if (b > a) out.push({ type, start: a, end: b }); };
  let depth = 0, paren = 0; // { } 안 · ( ) 안 (@media (max-width: 600px))
  for (let i = 0; i < s.length;) {
    const c = s[i];
    if (c === '(') paren++; else if (c === ')') paren = Math.max(0, paren - 1);
    if (s.startsWith('/*', i)) { const e = s.indexOf('*/', i + 2), end = e < 0 ? s.length : e + 2; push('comment', i, end); i = end; continue; }
    if (c === '"' || c === "'") { const end = stringEnd(s, i, c, false); push('string', i, end); i = end; continue; }
    if (c === '{') { depth++; i++; continue; }
    if (c === '}') { depth = Math.max(0, depth - 1); i++; continue; }
    if (c === '@') { const w = at(/@[\w-]+/y, s, i); push('keyword', i, i + w.length); i += w.length; continue; }
    if (c === '#' && depth) { const w = at(/#[\da-fA-F]{3,8}\b/y, s, i); if (w) { push('number', i, i + w.length); i += w.length; continue; } }
    if (/[\d.]/.test(c) && (depth || paren) && !/[\w-]/.test(s[i - 1] || '')) { const n = at(NUM, s, i); if (n && /\d/.test(n)) { push('number', i, i + n.length); i += n.length; continue; } }
    const w = at(/-*[A-Za-z_][\w-]*/y, s, i);
    if (w) {
      if ((depth || paren) && /^\s*:/.test(s.slice(i + w.length, i + w.length + 4))) push('attr', i, i + w.length); // 속성 이름
      else if (!depth && !paren) push('tag', i, i + w.length); // 선택자
      else if (/^\s*\(/.test(s.slice(i + w.length, i + w.length + 2))) push('func', i, i + w.length);
      i += w.length; continue;
    }
    i++;
  }
  return out;
}

/** HTML · XML: 주석 · 태그 이름 · 속성 이름 · 속성 값 */
function scanHtml(s) {
  const out = [], push = (type, a, b) => { if (b > a) out.push({ type, start: a, end: b }); };
  for (let i = 0; i < s.length;) {
    if (s.startsWith('<!--', i)) { const e = s.indexOf('-->', i + 4), end = e < 0 ? s.length : e + 3; push('comment', i, end); i = end; continue; }
    if (s[i] === '<' && /[\w!/?]/.test(s[i + 1] || '')) {
      const name = at(/<\/?[!?]?[\w:-]+/y, s, i);
      if (!name) { i++; continue; }
      push('tag', i, i + name.length);
      let j = i + name.length;
      while (j < s.length && s[j] !== '>') {
        if (s[j] === '"' || s[j] === "'") { const end = stringEnd(s, j, s[j], true); push('string', j, end); j = end; continue; }
        const a = at(/[\w:@.-]+/y, s, j);
        if (a) { push('attr', j, j + a.length); j += a.length; continue; }
        j++;
      }
      if (s[j] === '>') push('tag', s[j - 1] === '/' ? j - 1 : j, j + 1);
      i = j + 1; continue;
    }
    if (s[i] === '&') { const e = at(/&#?\w+;/y, s, i); if (e) { push('literal', i, i + e.length); i += e.length; continue; } }
    i++;
  }
  return out;
}

/** 코드 글 · 언어 이름 → 색칠할 조각들 (차례대로, 겹치지 않아요) */
export function syntaxTokens(code, lang) {
  const s = String(code ?? '');
  if (!s || s.length > 200_000) return []; // 아주 긴 코드는 칠하지 않아요 (타이핑이 느려지지 않게)
  const p = profile(lang);
  return p === 'css' ? scanCss(s) : p === 'html' ? scanHtml(s) : scan(s, p);
}
export const SYNTAX_TYPES = ['comment', 'string', 'number', 'keyword', 'literal', 'func', 'type', 'tag', 'attr', 'var'];
