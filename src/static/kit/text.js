// 글 다루기 (순수 함수 — 화면 · 앱을 몰라요)

/** 정규식 안에 글자 그대로 넣기 ('/'까지 막아서 `/${…}/` 꼴에도 써요) */
export const escapeRe = (s) => String(s).replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');

const HTML = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
/** HTML 안에 글자 그대로 넣기 (글 · 속성 값 모두) */
export const escapeHtml = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => HTML[c]);

/** 찾기 칸의 글 → 정규식. regex가 아니면 글자 그대로, 빈칸은 몇 칸이든 · 줄바꿈이어도 맞아요. 틀린 정규식은 예외 */
export const findRe = (raw, { regex = false, flags = 'gi' } = {}) => new RegExp(regex ? raw : escapeRe(raw).replace(/\s+/g, '\\s+'), flags);

/** 파일 이름으로 쓸 수 있는 글 (못 쓰는 글자는 _로, 120자까지). 남는 것이 없으면 fallback */
export const safeName = (s, fallback = 'file') => String(s).replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').trim().slice(0, 120) || fallback;
