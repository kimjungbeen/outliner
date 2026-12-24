// 하위 검색 (find) — 지금 화면 아래에서만 찾아, 고르면 이동 없이 그 항목까지 펼쳐 보여요 (⌘+클릭: 그 항목 안으로). 본체는 _search.js
// 맞는 항목 모두를 한꺼번에: ⌥Enter 모두 펼쳐 보기 · ⇧⌥Enter 맞는 것만 보이게 (예전 tree의 '찾아 펼치기' — _reveal.js)
// 글 속 태그를 누르면 그 태그로 바로 찾아요 (tag 트리거 — ⌘/의 '태그'로 끄고 켜요)
import makeSearch from './_search.js';

export default (api) => makeSearch(api, { mode: 'sub', name: 'find', keys: 'Ctrl+F', category: '찾기', hist: 'find', tag: true, label: '이 화면에서 찾기' });
