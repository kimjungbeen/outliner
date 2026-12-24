// 전역 검색 (jump, 예전 search) — 전체에서 찾아 고르면 그 항목 안으로 들어가요 (⌘+클릭 · ⌘Enter: 그 항목이 있는 화면으로). 본체는 _search.js
// 북마크는 jump만: 결과 줄의 책갈피(또는 ⇧Enter)로 넣고 빼요 — 빈 칸으로 열면 북마크가 먼저 (이 플러그인의 저장 칸)
// 범위(Tab으로 바꿔요): 항목 · 파일 북마크(모든 파일의 북마크를 이름으로) · 파일 내용(모든 PDF · 문서 · 표의 글 · 영상 자막)
import makeSearch from './_search.js';

export default (api) => makeSearch(api, { mode: 'global', name: 'jump', keys: 'Ctrl+K', menu: true, category: '찾기', hist: 'search', bookmarks: true, scopes: true, label: '전체에서 찾기' });
