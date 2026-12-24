// 항목 나누기 (split, join의 반대) — 줄 · 문단 · 문장 · 정규식으로 잘라 여러 항목으로. 본체는 _shape.js
import make from './_shape.js';
import { command } from './_kit.js';

export default (api) => command(api, { name: 'split', category: '구조', params: { by: { one: ['line', 'blank', 'sentence', 'custom'], desc: '나누는 기준: line(기본) · blank · sentence · custom' }, custom: { type: 'text', desc: 'by가 custom일 때 자를 자리 (정규식)' }, kids: { type: 'boolean', desc: '하위로 넣으면 true' } }, perform: (a, u, t, v) => make(a, u, t).splitWith(v), label: '항목 나누기', preload: false, make });
