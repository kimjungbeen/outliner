// 도구 상자(src/static/kit/)의 순수 함수 — Node로 바로. 사용: node tests/kit.test.mjs
import assert from 'node:assert/strict';
import { cached, debounce, lazy, sleep, until } from '../src/static/kit/async.js';
import { WEEKDAYS, addMonths, dayLabel, monthDays, weekDays } from '../src/static/kit/dates.js';
import { addDays, dayStart, fmtSize, fmtTime, hms, pad2, parseTime, ymd } from '../src/static/kit/format.js';
import { clamp, nearPolyline, simplifyPts, svgPathD } from '../src/static/kit/geom.js';
import { readJson, readLocal, writeJson } from '../src/static/kit/local.js';
import { escapeHtml, escapeRe, findRe, safeName } from '../src/static/kit/text.js';

// 글
assert.ok(new RegExp(`^${escapeRe('a.b*(c)/[d]')}$`).test('a.b*(c)/[d]'));
assert.equal(escapeHtml('<a href="x">&</a>'), '&lt;a href=&quot;x&quot;&gt;&amp;&lt;/a&gt;');
assert.equal(escapeHtml(null), '');
assert.deepEqual('가  나\n다 가 나'.match(findRe('가 나')), ['가  나', '가 나']); // 빈칸은 몇 칸이든
assert.equal('a.b axb'.match(findRe('a.b')).length, 1);
assert.equal('a.b axb'.match(findRe('a.b', { regex: true })).length, 2);
assert.throws(() => findRe('(', { regex: true }));
assert.equal(safeName('a/b:c?.txt'), 'a_b_c_.txt');
assert.equal(safeName('  ', '이름'), '이름');

// 날짜 · 시간 · 크기
const d = new Date(2026, 0, 31, 9, 5, 3);
assert.equal(pad2(7), '07');
assert.equal(ymd(d), '2026-01-31');
assert.equal(hms(d), '09:05:03');
assert.equal(ymd(addDays(d, 1)), '2026-02-01');
assert.equal(hms(dayStart(d)), '00:00:00');
assert.equal(ymd(addMonths(d, 1)), '2026-02-28'); // 그 달 끝을 넘지 않게
assert.equal(ymd(addMonths(d, -1)), '2025-12-31');
assert.deepEqual(weekDays(new Date(2026, 11, 22)).map(ymd).filter((_, i) => i % 6 === 0), ['2026-12-20', '2026-12-26']);
const dec = monthDays(new Date(2026, 11, 22));
assert.deepEqual([dec.length, ymd(dec[0]), ymd(dec.at(-1))], [35, '2026-11-29', '2027-01-02']);
assert.equal(WEEKDAYS[dec[0].getDay()], '일');
assert.equal(dayLabel(new Date(2026, 11, 5), { now: d }), '12월 5일 (토)');
assert.equal(dayLabel(new Date(2027, 0, 1), { now: d }), '2027년 1월 1일 (금)');
assert.equal(dayLabel(new Date(2026, 11, 5), { now: d, year: true }), '2026년 12월 5일 (토)');
assert.deepEqual([10, 2048, 3 * 1024 ** 2, 2.5 * 1024 ** 3].map((b) => fmtSize(b)), ['1 KB', '2 KB', '3.0 MB', '2.5 GB']);
assert.equal(fmtSize(512, { bytes: true }), '512 B');
for (const t of [0, 83, 3723]) assert.equal(parseTime(fmtTime(t)), t);
assert.equal(parseTime('1분 30초'), 90);
assert.equal(parseTime('아무 글'), null);

// 점 · 선
assert.deepEqual([-1, 5, 11].map((v) => clamp(v, 0, 10)), [0, 5, 10]);
assert.deepEqual(simplifyPts([[0, 0], [1, 0.01], [2, 0], [2, 5]], 0.1), [[0, 0], [2, 0], [2, 5]]);
assert.ok(nearPolyline([[0, 0], [10, 0]], 5, 2, 3) && !nearPolyline([[0, 0], [10, 0]], 5, 4, 3));
assert.ok(svgPathD([[0, 0], [1, 1], [2, 0]]).startsWith('M0.0 0.0 Q'));

// 저장이 막힌 곳(여기는 localStorage가 없어요)에서도 기본값으로
writeJson('k', 1);
assert.equal(readLocal('k', 'x'), 'x');
assert.deepEqual(readJson('k', { a: 1 }), { a: 1 });

// 기다리기 · 한 번만
let n = 0;
const once = lazy(async () => { n++; if (n === 1) throw new Error('첫 번은 실패'); return n; });
await assert.rejects(once());
assert.equal(await once(), 2); // 실패하면 다시 해 봐요
assert.equal(await once(), 2);
const made = [], memo = cached(async (k) => { made.push(k); if (k === 'bad') throw new Error(k); return k; }, { max: 2 });
await memo.get('a'); await memo.get('a'); await memo.get('b'); await memo.get('c'); // 셋째에서 a가 밀려나요
assert.deepEqual([made, memo.has('a'), memo.has('c')], [['a', 'b', 'c'], false, true]);
await assert.rejects(memo.get('bad'));
await sleep();
assert.ok(!memo.has('bad'));
let calls = [];
const later = debounce((x) => calls.push(x), 5);
later(1); later(2); await sleep(20);
later(3); later.cancel(); await sleep(20);
assert.deepEqual(calls, [2]);
let k = 0;
assert.equal(await until(() => ++k > 2 && 'ok', { every: 1 }), 'ok');
assert.ok(!(await until(() => null, { tries: 2, every: 1 })));
console.log('kit ok');
