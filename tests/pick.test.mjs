import assert from 'node:assert/strict';
import { regexOf, hits, orderOf, pickOf } from '../src/plugins/_pick.js';

const rows = (texts, depth = 0) => texts.map((text) => ({ text, depth }));
// 정규식으로 고르기
assert.deepEqual(pickOf(rows(['# H1', '## H2', 'Plain1', 'Plain2']), regexOf('/^[^\\#]*')), [false, false, true, true]); // 닫는 / 없이 · 빈 매치는 안 쳐요
assert.deepEqual(pickOf(rows(['# A', '## B', 'x']), regexOf('^##')), [false, true, false]);
// 빈 글자만 맞는 건 맞지 않은 걸로 · 플래그
assert.equal(hits(regexOf('^[^#]*'), '# 제목'), false);
assert.equal(hits(regexOf('/^todo/i'), 'TODO 할 일'), true);
assert.throws(() => regexOf('('));
assert.equal(regexOf('  '), null);
// 순서로 고르기 (1부터, 문서 차례)
const six = rows(['a', 'b', 'c', 'd', 'e', 'f']);
const pick = (q) => pickOf(six, orderOf(q)).map((x) => (x ? 1 : 0)).join('');
assert.equal(pick('first'), '100000');
assert.equal(pick('last'), '000001');
assert.equal(pick('3'), '001000');
assert.equal(pick('-2'), '000010');
assert.equal(pick('2-4'), '011100');
assert.equal(pick('even'), '010101');
assert.equal(pick('odd'), '101010');
assert.equal(pick('3n'), '001001');
assert.equal(pick('2n+1'), '101010');
assert.equal(pick('-n+3'), '111000');
assert.equal(pick('1,3,5'), '101010');
assert.equal(pick('n%2=0'), '010101'); // = 하나도 같다로
assert.equal(pick('n > 3 && n < last'), '000110');
assert.equal(pick('text == "c"'), '001000');
assert.throws(() => orderOf('n %% 2'));
assert.throws(() => orderOf('nope > 1'));
assert.equal(orderOf(' '), null);
console.log('pick ok');
