// 매크로 내보내기 · 불러오기 — .json({ macros: [{ name, lines, category? }] }) · .txt(파일 이름 = 매크로 이름, 글 = 줄). 단축키는 빼요 (다른 곳의 키와 부딪칠 수 있어요)
import { pickFile, saveFile } from '/kit/dom.js';
import { safeName } from '/kit/text.js';
import { txt } from './_macrotext.js';

const fileSafe = (s) => safeName(s, txt('file'));

/** 파일에서 온 것 → 쓸 수 있는 매크로만 [{ name, lines, category? }]. plain: 적지 않아도 되는 기본 갈래 · withKeys: 매크로에 딸린 기본 단축키도 */
export function cleanMacros(raw, plain = '', withKeys = false) {
  const seen = new Set(), word = (v) => (typeof v === 'string' ? v.trim() : '');
  return (Array.isArray(raw) ? raw : []).filter((m) => m && word(m.name) && typeof (m.lines ?? '') === 'string')
    .map((m) => ({ name: word(m.name), lines: String(m.lines ?? '').replace(/\r\n?/g, '\n'), ...(word(m.category) && word(m.category) !== plain ? { category: word(m.category) } : {}), ...(withKeys && word(m.keys) ? { keys: word(m.keys) } : {}) }))
    .filter((m) => !seen.has(m.name) && seen.add(m.name)); // 파일 안에 같은 이름이 또 있으면 처음 것만
}
/** 있는 것(own)에 없는 것만: { fresh: 똑같은 것을 뺀 것, clash: 그중 이름이 겹치는 것 } */
export function compareMacros(own, got) {
  const fresh = got.filter((m) => !own.some((o) => o.name === m.name && o.lines === m.lines && (o.category || '') === (m.category || '')));
  return { fresh, clash: fresh.filter((m) => own.some((o) => o.name === m.name)) };
}
/** 합치기 → { next: 새 목록, added: [넣은 이름] }. how(이름이 겹치면): 'over' 덮어쓰기 · 'both' 둘 다 두기 · 'skip' 건너뛰기 */
export function mergeMacros(own, fresh, how) {
  const taken = new Set(own.map((m) => m.name)), added = [];
  let next = [...own];
  for (const m of fresh) {
    let { name, keys } = m;
    if (taken.has(name)) {
      if (how === 'skip') continue;
      if (how === 'both') { let i = 2; while (taken.has(`${m.name} ${i}`)) i++; name = `${m.name} ${i}`; keys = undefined; }
      else { keys ??= next.find((o) => o.name === name)?.keys; next = next.filter((o) => o.name !== name); } // 덮어써도 단축키는 그대로
    }
    taken.add(name); added.push(name);
    next.push({ name, lines: m.lines, ...(m.category ? { category: m.category } : {}), ...(keys ? { keys } : {}) });
  }
  return { next, added };
}

/** 파일 글 → [{ name, lines, category? }] | 오류 글. .json: { macros: [...] } · [...] · { name, lines } */
function readMacros(fname, text, plain) {
  text = String(text).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  let raw;
  if (/\.json$/i.test(fname) || (!/\.txt$/i.test(fname) && /^\s*[[{]/.test(text))) {
    try { raw = JSON.parse(text); } catch (e) { return txt('imp_bad_json', { message: e.message }); }
    raw = Array.isArray(raw) ? raw : Array.isArray(raw?.macros) ? raw.macros : [raw];
  } else raw = [{ name: fname.replace(/\.[^.]*$/, ''), lines: text }];
  const list = cleanMacros(raw, plain);
  return list.length ? list : txt('imp_none');
}

/** 고른 매크로(cur) 하나 또는 모두 → .json 파일 → 알릴 글 */
export async function exportMacros(book, cur) {
  const own = book.list();
  if (!own.length) return txt('none');
  let one = false;
  if (cur) {
    const v = await book.api.ui.choose(txt('export_title'), txt('export_text'), [{ label: txt('export_one', { name: cur }), value: 'one', primary: true }, { label: txt('export_all', { n: own.length }), value: 'all' }, { label: '취소', value: null, cls: 'ghost' }]);
    if (v == null) return '';
    one = v === 'one';
  }
  const list = (one ? own.filter((m) => m.name === cur) : own).map(({ name, lines, category }) => ({ name, lines, ...(category ? { category } : {}) }));
  saveFile(JSON.stringify({ outliner: 'macros', version: 1, macros: list }, null, 2), `${one ? fileSafe(cur) : txt('file')}.json`, 'application/json');
  return txt('exported', { n: list.length });
}

/** 파일 고르기 → 넣기. 같은 이름이 있으면 물어요 → { msg, cur? } | null(취소) */
export async function importMacros(book) {
  const f = await pickFile('.json,.txt,application/json,text/plain');
  if (!f) return null;
  const got = readMacros(f.name, await f.text(), book.category), own = book.list();
  if (typeof got === 'string') return { msg: got };
  const { fresh, clash } = compareMacros(own, got);
  let how = 'both';
  if (clash.length) {
    how = await book.api.ui.choose(txt('imp_clash'), clash.map((m) => `· ${m.name}`).join('\n'), [{ label: txt('imp_over'), value: 'over' }, { label: txt('imp_both'), value: 'both', primary: true }, { label: txt('imp_skip'), value: 'skip' }]);
    if (how == null) return { msg: '' };
  }
  const { next, added } = mergeMacros(own, fresh, how);
  if (!added.length) return { msg: fresh.length < got.length ? txt('imp_same') : txt('imp_nothing') };
  await book.store(next);
  const bad = added.filter((n) => book.plan(book.list().find((m) => m.name === n).lines).errors.length);
  return { cur: added[0], msg: bad.length ? txt('imported_bad', { n: added.length, list: bad.join(', ') }) : txt('imported', { n: added.length }) };
}
