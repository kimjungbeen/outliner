// 앱의 글자 — 화면에 나오는 글자는 모두 texts/ko.json 한 파일에 모아요 (플러그인 글자는 플러그인 파일에 그대로). 코드에는 키만 써요: txt('app.cmdlist.title')
// 키는 점으로 나눈 길 ('app.add' → { "app": { "add": "…" } }). 값 속 {이름}은 vars의 값으로 바꿔요: txt('app.attach.attached_n', { n })
// 없는 키는 키 그대로 보여요 (콘솔에 한 번 알려요). 나중에 다른 언어를 붙이려면 texts/<언어>.json을 같은 키로 두고 여기서 고르면 돼요
const load = typeof document !== 'undefined'
  ? fetch('/texts/ko.json').then((r) => r.json())
  : import('node:fs').then((fs) => JSON.parse(fs.readFileSync(new URL('./texts/ko.json', import.meta.url), 'utf8'))); // node 테스트
export const texts = await load.catch((e) => { console.error('texts/ko.json을 읽지 못했어요', e); return {}; });

const warned = new Set();
/** 키 → 글자 (없으면 undefined) */
export function lookup(key) {
  let v = texts;
  for (const part of String(key).split('.')) { v = v?.[part]; if (v === undefined) return undefined; }
  return typeof v === 'string' ? v : undefined;
}

/** 키 → 글자, {이름} 자리는 vars로 */
export function t(key, vars) {
  const s = lookup(key);
  if (s === undefined) { if (!warned.has(key)) { warned.add(key); console.warn(`글자 파일에 없는 키: ${key}`); } return key; }
  return vars ? s.replace(/\{(\w+)\}/g, (m, k) => (vars[k] ?? m)) : s;
}

/** HTML 속 글자 채우기 — data-t="키" → 글자, data-t-attr="aria-label:키;title:키" → 속성 */
export function applyTexts(root = document) {
  for (const el of root.querySelectorAll('[data-t]')) el.textContent = t(el.dataset.t);
  for (const el of root.querySelectorAll('[data-t-attr]')) {
    for (const pair of el.dataset.tAttr.split(';')) {
      const [attr, key] = pair.split(':').map((x) => x.trim());
      if (attr && key) el.setAttribute(attr, t(key));
    }
  }
}

if (typeof document !== 'undefined') applyTexts();

/** t와 같아요 — 코드 속 t(시간 · 글 같은 변수)와 헷갈리지 않게 이 이름으로 써요 */
export const txt = t;
