// 첨부 목록 다루기 (file): 찾기 · 정렬 · 묶기. 화면을 몰라요 — 파일 목록을 받아 나눈 결과만 돌려줘요.
import { fmtSize, ymd } from '/kit/format.js';
export const KIND = { image: '이미지', video: '영상', audio: '오디오', pdf: 'PDF', doc: '문서', sheet: '표', hwp: '한글', pptx: '슬라이드', zip: '압축', file: '파일' };
export const SORTS = [['mtime', '날짜'], ['size', '크기'], ['name', '이름'], ['kind', '종류'], ['ref_count', '쓰는 곳']];
export const GROUPS = [['none', '묶지 않기'], ['kind', '종류'], ['used', '쓰는 곳'], ['month', '달'], ['size', '크기']];

const MB = 1048576;
const SIZES = [['100 MB 이상', 100 * MB], ['10 ~ 100 MB', 10 * MB], ['1 ~ 10 MB', MB], ['1 MB 아래', 0]];
const USES = ['쓰는 파일', '마크업 원본', '안 쓰는 파일'];

export const size = fmtSize;
export const plainText = (s) => s.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').trim();
/** 보여 줄 이름: 글에 적힌 이름, 없으면 저장 이름 */
export const titleOf = (f) => plainText(f.refs?.[0]?.content || '') || f.name;

/** 찾기: 빈칸으로 나눈 말이 이름 · 저장 이름 · 종류 · 쓰는 항목 글에 모두 있어야 해요 */
export function search(files, query) {
  const words = String(query ?? '').toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return files;
  return files.filter((f) => {
    const hay = [f.name, KIND[f.kind], ...(f.refs || []).map((r) => r.content)].join('\n').toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

const VALUE = { name: titleOf, kind: (f) => Object.keys(KIND).indexOf(f.kind) };
export function sorted(files, key, desc) {
  const value = VALUE[key] || ((f) => f[key]);
  const order = (a, b) => { const x = value(a), y = value(b); return typeof x === 'string' ? x.localeCompare(y, 'ko') : x - y; };
  return [...files].sort((a, b) => order(a, b) * (desc ? -1 : 1));
}

const month = (f) => { const d = new Date(f.mtime * 1000); return ymd(d).slice(0, 7); };
const useOf = (f) => (f.ref_count ? USES[0] : f.ink_base ? USES[1] : USES[2]);
/** 묶는 법마다: 파일 → 묶음 이름 · 묶음 차례 */
const BY = {
  kind: { of: (f) => KIND[f.kind] ?? f.kind, order: (names) => Object.values(KIND).filter((k) => names.includes(k)).concat(names.filter((n) => !Object.values(KIND).includes(n))) },
  used: { of: useOf, order: (names) => USES.filter((u) => names.includes(u)) },
  month: { of: month, order: (names) => [...names].sort().reverse() },
  size: { of: (f) => SIZES.find(([, min]) => f.size >= min)[0], order: (names) => SIZES.map(([n]) => n).filter((n) => names.includes(n)) },
};
/** 정렬한 파일들 → [{ name, files, bytes }] (name이 ''이면 묶지 않은 것) */
export function grouped(files, by) {
  const way = BY[by];
  if (!way) return files.length ? [{ name: '', files, bytes: 0 }] : [];
  const map = new Map();
  for (const f of files) { const n = way.of(f); if (!map.has(n)) map.set(n, []); map.get(n).push(f); }
  return way.order([...map.keys()]).map((name) => ({ name, files: map.get(name), bytes: map.get(name).reduce((t, f) => t + f.size, 0) }));
}
