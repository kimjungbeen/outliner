// 항목 합치기 (join) — 선택한 항목들을 한 문단으로 (띄어쓰기 · 줄바꿈 · 빈 줄 · 직접). 본체는 _shape.js
import make from './_shape.js';
import { command } from './_kit.js';

export default (api) => command(api, { name: 'join', category: '구조', params: { how: { one: ['space', 'line', 'blank', 'custom'], desc: '이어 붙이는 방법: space(기본) · line · blank · custom' }, custom: { type: 'text', desc: 'how가 custom일 때 사이에 넣을 글' }, kids: { type: 'boolean', desc: '하위 글도 합치면 true' }, trim: { type: 'boolean', desc: '앞뒤 빈칸 정리 (기본 true)' } }, perform: (a, u, t, v) => make(a, u, t).joinWith(v), label: '항목 합치기', keys: 'Alt+J', selection: '합치기', selectionMin: 2, make }); // 둘 이상 고르면 선택 막대에 '합치기' // 고른 항목의 하위를 옮기니까 불러와요
