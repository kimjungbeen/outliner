// 굵게와 링크가 섞인 글 (CommonMark처럼). 사용: node tests/markdown.test.mjs
import assert from 'node:assert/strict';
import { linkParts, mdImages, mdLinks, mdSegments } from '../src/static/markdown.js';

const segs = (s) => mdSegments(s)?.segs.map((x) => `${x.k || '·'}:${x.t}`);
const T = '**[**[**에베소서 5:33**](https://a.com/x?b=1&c=2) **낭독]** ([「결」 34-35면](https://b.com))';
// 링크 글자 안의 [ ]는 짝이 맞을 때만 — 앞의 [는 그냥 글자
assert.deepEqual(mdLinks(T).map((l) => l.label), ['**에베소서 5:33**', '「결」 34-35면']);
assert.deepEqual(mdLinks('[a [b] c](https://a.com)').map((l) => l.label), ['a [b] c']);
// 굵은 [ · 굵은 링크 글자 · 굵은 '낭독]' · 뒤의 보통 링크
assert.deepEqual(segs(T), ['mk:**', 'b:[', 'mk:**', 'lsrc:[', 'mk:**', 'ltext b:에베소서 5:33', 'mk:**', 'lsrc:](https://a.com/x?b=1&c=2)', '·: ', 'mk:**', 'b:낭독]', 'mk:**', '·: ([「결」 34-35면](https://b.com))']);
// 링크를 통째로 감싼 굵게
assert.deepEqual(segs('**[글자](https://a.com)** 끝'), ['mk:**', 'b:[글자](https://a.com)', 'mk:**', '·: 끝']);
assert.deepEqual(segs('**#태그** 끝'), ['mk:**', 'b:#태그', 'mk:**', '·: 끝']);
// 링크 경계를 가로지르는 굵게는 그대로 글자
assert.equal(mdSegments('**a [x](https://a.com/**) b'), null);
// 서식 없는 링크 · 글은 예전 그대로
assert.deepEqual(segs('[보통](https://a.com) **굵게**'), ['·:[보통](https://a.com) ', 'mk:**', 'b:굵게', 'mk:**']);
for (const s of [T, '**[글자](https://a.com)**', '==[**a**](https://a.com)==']) assert.equal(mdSegments(s).segs.map((x) => x.t).join(''), s); // 글자를 바꾸지 않아요
// 바깥 이미지 ![설명](주소): 링크가 아니라 이미지 · 설명은 비워도 돼요 · 주소 속 _ 는 서식이 아니에요
const I = '보기 ![](https://a.com/x_y_z.png) 와 ![고양이](https://b.com/c.jpg) [링크](https://c.com)';
assert.deepEqual(mdImages(I).map((m) => [m.alt, m.url]), [['', 'https://a.com/x_y_z.png'], ['고양이', 'https://b.com/c.jpg']]);
assert.deepEqual(mdLinks(I).map((l) => l.url), ['https://c.com']);
assert.deepEqual(linkParts('a ![고양이](https://b.com/c.jpg)').map((p) => `${p.k || '·'}:${p.t}`), ['·:a ', 'lsrc:![', 'lfile:고양이', 'lsrc:](https://b.com/c.jpg)']);
assert.deepEqual(linkParts('![](https://b.com/c.jpg)').map((p) => `${p.k}:${p.t}`), ['lsrc:![', 'lsrc:](https://b.com/c.jpg)']);
assert.equal(mdSegments('![](https://a.com/x_y_z.png)'), null);
assert.deepEqual(mdImages('![x](/files/abc.png) ![x](javascript:alert(1))'), []); // 첨부는 attach.js가 따로 · http(s)만
console.log('PASS markdown.test.mjs');
