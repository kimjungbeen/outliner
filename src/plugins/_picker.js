// pick · each가 같이 쓰는 고르기: 창의 고르기 칸 · 서버에 묻기(ask) · 서버 결과를 미리 보기로(viewOf). 계산은 서버(backend/pick.py)
import { PRESETS, ORDER_PRESETS, ORDER_HELP, LEVEL_PRESETS, LEVEL_HELP, cut } from './_pick.js';
import { escapeRe } from '/kit/text.js';

const PREVIEW = 150;
export const BY = [['re', '글로'], ['nth', '순서로'], ['depth', '단계로']];
const WHAT = { re: '글', nth: '순서', depth: '단계' };
const byRe = (v) => v.by !== 'nth' && v.by !== 'depth';

/** 창의 고르기 칸들 (by · re · isRe(정규식인가) · nth · level) */
export const PICK_FIELDS = [
  { key: 'by', type: 'seg', label: '어떤 항목을', options: BY },
  { key: 're', type: 'text', label: '이 글이 있는 항목', placeholder: '찾을 글', show: byRe },
  { key: 'isRe', type: 'check', label: '정규식', inline: true, show: byRe },
  { key: 're', type: 'presets', items: PRESETS.map(([l, re]) => [l, { re, isRe: true, $focus: 're' }]), show: byRe },
  { key: 'nth', type: 'text', label: '몇 번째 항목', placeholder: '3 · 2-4 · 1,3,5', show: (v) => v.by === 'nth' },
  { key: 'nth', type: 'presets', items: ORDER_PRESETS, show: (v) => v.by === 'nth' },
  { type: 'help', label: '더 자세히 고르기', text: ORDER_HELP, show: (v) => v.by === 'nth' },
  { key: 'level', type: 'text', label: '몇 단계 항목 (1 = 맨 위)', placeholder: '2 · 2+ · 1-2', show: (v) => v.by === 'depth' },
  { key: 'level', type: 'presets', items: LEVEL_PRESETS, show: (v) => v.by === 'depth' },
  { type: 'help', label: '더 자세히 고르기', text: LEVEL_HELP, show: (v) => v.by === 'depth' },
];
/** 기억해 둔 값 → 창의 처음 값 (정규식 켜기가 없던 때의 기억은 모두 정규식이에요) */
export const pickValues = (last, by) => ({ by: WHAT[last.by] ? last.by : by, re: last.re ?? '', isRe: last.isRe ?? last.re != null, nth: last.nth ?? 'first', level: last.level ?? (by === 'depth' ? '1' : '2') });
/** 기록 · 기억에 둘 값 */
export const pickSaved = (v) => ({ by: v.by, re: v.re, isRe: v.isRe ?? true, nth: v.nth, level: v.level });
/** 기록 줄에 보일 글 */
export const pickText = (v) => (v.by === 'nth' ? `${v.nth} 번째` : v.by === 'depth' ? `${v.level} 단계` : v.isRe === false ? `"${v.re}"` : `/${v.re}/`);
/** 값 { re, nth, level } 중 준 것 → by (없으면 null) */
export const byOf = ({ re = '', nth = '', level = '' }) => (String(level).trim() ? 'depth' : String(nth).trim() ? 'nth' : String(re).trim() ? 're' : null);

// ---- 서버에서 고르기 (api.nodes.pick — 항목이 수십만 개여도 브라우저로 다 불러오지 않아요) ----
/** 창 값 { by, re, isRe, nth, level } → 고를 글 (정규식을 끄면 글자 그대로 · 대소문자는 가리지 않아요) */
export const valueOf = (v) => String((v.by === 'nth' ? v.nth : v.by === 'depth' ? v.level : v.re) ?? '').trim();
const HINT = '글을 적거나 아래에서 고르세요';
/** 서버 결과 → 창의 미리 보기 { ok, note, rows } (r.error면 오류 줄) */
export function viewOf(r) {
  if (!r) return { ok: false, rows: [{ muted: true, text: HINT }] };
  if (r.error) return { ok: false, rows: [{ err: true, text: r.error }] };
  const rows = [...r.rows.map((x) => ({ depth: x.depth, mark: x.hit ? '●' : '•', text: cut(x.text), changed: x.hit, muted: !x.hit })),
    ...(r.total > r.rows.length ? [{ muted: true, text: `… 외 ${r.total - r.rows.length}개` }] : [])];
  return { ok: r.picked > 0, note: r.picked ? `${r.total}개 중 ${r.picked}개` : '고른 항목이 없어요', rows };
}
/** 창 값 → 서버 고르기 조건 { by, value } (값이 비었으면 null) — api.nodes.apply의 where로도 */
export function whereOf(v) {
  const by = WHAT[v.by] ? v.by : 're', value = valueOf({ ...v, by });
  return value ? { by, value: by === 're' && v.isRe === false ? `/${escapeRe(value)}/i` : value } : null;
}
/** 창 값으로 서버에 묻기 — 고르기만 (값이 비었으면 null) — extra: { act(바뀔 수 세기), ids, preview … } */
export async function ask(api, v, extra = {}) {
  const w = whereOf(v);
  return w ? api.nodes.pick({ ...w, preview: PREVIEW, ...extra }) : null;
}
/** 창 값으로 고르고 고른 항목마다 do (서버에서 · ⌘Z 한 번에) → apply 결과 { count, picked, total } | null */
export async function act(api, v, what, opts) {
  const w = whereOf(v);
  return w ? api.nodes.apply([{ where: w, do: what }], opts) : null;
}
