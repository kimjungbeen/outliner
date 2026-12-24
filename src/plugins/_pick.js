// 항목 고르기 규칙 (pick · each 창의 줄임 · 도움말 — 실제 계산은 서버 backend/pick.py가 같은 규칙으로): 정규식 · 순서(first · last · 3 · even · n % 2 == 0 …) · 단계(1 · 2-3 · 2+ · leaf · d == 2 …)로 항목을 골라요. 화면 · api는 몰라요
import { compile } from './_expr.js';

export const PRESETS = [
  ['본문', '^[^#]'],
  ['# 제목', '^#\\s'],
  ['## 제목', '^##\\s'],
  ['- 목록', '^[-*+]\\s'],
  ['1. 번호', '^\\d+\\.'],
  ['할 일', '^\\[ \\]'],
  ['날짜', '\\d{4}-\\d{2}-\\d{2}'],
];
export const ORDER_PRESETS = [['첫 번째', 'first'], ['마지막', 'last'], ['짝수', 'even'], ['홀수', 'odd'], ['3개마다', '3n']];
export const ORDER_HELP = `**n** = 몇 번째(1부터, 화면 아래 모든 항목을 문서 차례로) · **last** = 전체 개수 · **text** 글 · **d** 단계(1부터) · **kids** 하위 개수
줄임: **first** · **last** · **3** · **-1**(마지막) · **-2**(끝에서 두 번째) · **2-4**(2~4번째) · **-3~-1**(끝에서 세 개) · **5+**(5번째부터) · **even** · **odd** · **3n** · **2n+1**(CSS nth-child처럼) · **1,3,5**(쉼표로 여러 개)
식: **n % 2 == 0** · **n > 3 && n < last** · **text.length > 20** (= 하나도 같다로 읽어요: n%2=0)`;
export const LEVEL_PRESETS = [['1단계', '1'], ['2단계', '2'], ['3단계', '3'], ['2단계부터 아래', '2+'], ['하위 있는 것', 'kids > 0'], ['하위 없는 것', 'leaf']];
export const LEVEL_HELP = `**d** = 단계(1 = 화면 바로 아래) · **h** = 아래로 몇 단계 더 있나(말단 = 0) · **last** = 가장 깊은 단계 · **kids** 하위 개수 · **text** 글 · **n** 몇 번째
줄임: **2** · **2-3** · **2+**(2단계부터 아래) · **last** · **-1**(가장 깊은 단계) · **-2**(그 위 단계) · **leaf**(하위 없는 항목) · **1,3** (쉼표로 여러 개)
식: **d >= 2 && kids > 0** · **h <= 2 && kids > 0**(말단에서 2단계까지) · **d == 1 && text.startsWith('#')** (= 하나도 같다로 읽어요)`;
export const cut = (s, n = 90) => { const t = String(s ?? '').replace(/\n/g, ' ⏎ '); return t.length > n ? `${t.slice(0, n)}…` : t; };

/** '정규식' 또는 '/정규식/플래그' → RegExp (틀리면 오류를 던져요) */
export function regexOf(src) {
  const s = String(src ?? '').trim();
  if (!s) return null;
  const lit = /^\/(.+)\/([a-z]*)$/.exec(s);
  if (lit) return new RegExp(lit[1], lit[2].replace(/[gy]/g, ''));
  return new RegExp(s.length > 1 && s.startsWith('/') ? s.slice(1) : s); // '/^abc'처럼 닫는 / 없이 써도 돼요
}

const SHORT = { first: 'V == 1', '처음': 'V == 1', last: 'V == L', '마지막': 'V == L', even: 'V % 2 == 0', '짝수': 'V % 2 == 0', odd: 'V % 2 == 1', '홀수': 'V % 2 == 1', leaf: 'kids == 0', '말단': 'kids == 0' };
/** 줄임 하나 → 식 글 | null (V = 세는 이름 n · d, L = 그 끝 last) */
function shortOf(p, v) {
  const s = p.trim().toLowerCase(), put = (x) => x.replace(/V/g, v).replace(/L/g, 'last');
  if (SHORT[s]) return put(SHORT[s]);
  let m;
  if ((m = /^(-?\d+)$/.exec(s))) return put(+m[1] >= 0 ? `V == ${+m[1]}` : `V == L + 1 - ${-m[1]}`);
  if ((m = /^(\d+)\s*\+$/.exec(s))) return put(`V >= ${+m[1]}`);
  if ((m = /^(\d+)\s*[-~]\s*(\d+)$/.exec(s))) return put(`V >= ${+m[1]} && V <= ${+m[2]}`);
  if ((m = /^(-?\d+)\s*~\s*(-?\d+)$/.exec(s))) { const at = (k) => (k >= 0 ? `${k}` : `(L + 1 - ${-k})`); return put(`V >= ${at(+m[1])} && V <= ${at(+m[2])}`); } // -3~-1: 끝에서 세 개
  if ((m = /^(-?\d*)n\s*(?:([+-])\s*(\d+))?$/.exec(s))) { // an+b: V = a·k + b (k = 0, 1, 2 …)
    const a = m[1] === '' ? 1 : m[1] === '-' ? -1 : +m[1], b = m[2] ? (m[2] === '-' ? -1 : 1) * +m[3] : 0;
    return put(a === 0 ? `V == ${b}` : `((V - ${b}) / ${a}) >= 0 && (V - ${b}) % ${a} == 0`);
  }
  return null;
}
/** 고르기 글 → (ctx { n, d, h, last, kids, text, depth }) => 고르나 (틀리면 오류를 던져요). by: 'nth'(줄임은 n으로) · 'depth'(줄임은 d로) */
export function orderOf(src, by = 'nth') {
  const s = String(src ?? '').trim();
  if (!s) return null;
  const v = by === 'depth' ? 'd' : 'n', shorts = s.split(',').map((x) => shortOf(x, v));
  const expr = shorts.every(Boolean) ? shorts.map((x) => `(${x})`).join(' || ') : s.replace(/(?<![=!<>])=(?!=)/g, '==');
  const fn = compile(expr);
  fn({ n: 1, d: 1, h: 0, last: 1, kids: 0, text: '', depth: 0 }); // 문법 · 이름 오류는 여기서
  const f = (ctx) => !!fn(ctx);
  f.by = by;
  return f;
}
export const levelOf = (src) => orderOf(src, 'depth');

/** 글에 맞나 — 빈 글자만 맞으면 맞지 않은 걸로 */
export const hits = (re, text) => { const m = re.exec(String(text ?? '')); return !!m && m[0].length > 0; };

/** 항목마다 고르나: items [{ text, depth(0부터), kids?, height?(말단 = 0) }] · 정규식 또는 orderOf · levelOf 함수 → [bool]
 *  순서면 last = 항목 수, 단계면 last = 가장 깊은 단계 (d · last는 1부터) */
export function pickOf(items, target) {
  if (target instanceof RegExp) return items.map((it) => hits(target, it.text));
  const last = target.by === 'depth' ? items.reduce((m, it) => Math.max(m, it.depth + 1), 0) : items.length;
  return items.map((it, i) => target({ n: i + 1, d: it.depth + 1, h: it.height ?? 0, last, kids: it.kids ?? 0, text: String(it.text ?? ''), depth: it.depth }));
}
