// 매크로의 줄 (서버 · 화면은 몰라요) — 한 줄 = 명령 하나. 읽기(parseLine) · 쓰기(lineFor) · 쉬운 말로(sayStep)
//   "이름 키=값 …" · "이름 {JSON}" · 값이 하나뿐인 명령은 "key Tab" · "이름 ?"(실행할 때 그 명령의 창에서 직접 골라요) · "이름 ? [JSON]"(보여줄 때 그 창에서 고른 것 — api.actions가 적어 줘요) · '//'로 시작하면 설명
// 값에 빈칸이 있으면 "따옴표"로 ("\n" · "\"" 같은 이스케이프는 JSON 글처럼 — \s · \d처럼 JSON에 없는 것은 그대로 남아 정규식에 써요) · '작은따옴표'는 글자 그대로. 값의 꼴은 그 명령의 params를 보고 맞춰요 (true · 숫자)
import { KEY_NAMES, txt } from './_macrotext.js';

export const ASK = '?';
const COMMENT = /^\s*\/\//; // '//'로 시작하는 줄은 설명 — 건너뛰어요
/** params 글 하나를 { desc }로 (_kit.js와 같은 규칙) */
export const paramOf = (p) => (typeof p === 'string' ? { desc: p } : p);

/** 줄의 나머지 → [[키, 글]] · 틀리면 오류 글 */
function pairs(rest) {
  const out = [], rx = /\s*([\w-]+)=("(?:[^"\\]|\\.)*"|'[^']*'|\S+)\s*/y;
  let m, at = 0;
  while (at < rest.length && (rx.lastIndex = at, m = rx.exec(rest))) {
    at = rx.lastIndex;
    let v = m[2];
    if (v.startsWith('"')) { try { v = unquote(v); } catch { return txt('bad_quote', { v }); } }
    else if (v.startsWith("'")) v = v.slice(1, -1);
    out.push([m[1], v]);
  }
  if (rest.slice(at).trim()) return txt('bad_rest', { v: rest.slice(at).trim() });
  return out;
}
const unquote = (v) => JSON.parse(v.replace(/\\\\|\\(?!["\\/bfnrtu])/g, (x) => (x === '\\' ? '\\\\' : x))); // \s · \d처럼 JSON에 없는 이스케이프는 글자 그대로 (정규식)

/** 글 값 → params가 바라는 꼴 (boolean · number), 모르는 키면 오류 */
function typed(params, key, v) {
  if (!params || !(key in params)) return { error: params && Object.keys(params).length ? txt('no_value_of', { key, keys: Object.keys(params).join(', ') }) : txt('no_value', { key }) };
  const p = paramOf(params[key]);
  if (typeof v !== 'string') return { v };
  const word = v.toLowerCase();
  if (p.type === 'boolean') return ['true', '1', 'yes', 'on', txt('yes')].includes(word) ? { v: true } : ['false', '0', 'no', 'off', txt('no')].includes(word) ? { v: false } : { error: txt('need_bool', { key, v }) };
  if (p.type === 'number') return Number.isFinite(+v) && v.trim() !== '' ? { v: +v } : { error: txt('need_number', { key, v }) };
  return { v };
}

/** 줄 하나 → { name, args, ask? } | { error } | null(빈 줄 · 설명). find(name): 그 이름의 명령 ({ params }) — 없으면 null */
export function parseLine(line, find) {
  const s = String(line ?? '').replace(/^\s*(?:[-*+]\s+|\d+[.)]\s+)/, '').trim(); // 목록 기호는 떼요
  if (!s || COMMENT.test(s)) return null;
  const [, name, rest = ''] = s.match(/^(\S+)\s*([\s\S]*)$/);
  const cmd = find(name);
  if (!cmd) return { name, error: txt('no_command', { name }) };
  if (rest.trim() === ASK) return { name, args: {}, ask: true };
  if (/^\?\s*\[/.test(rest)) {
    try { return { name, args: {}, ask: true, answers: JSON.parse(rest.slice(rest.indexOf('['))) }; } catch (e) { return { name, error: txt('bad_json', { message: e.message }) }; }
  }
  let raw;
  if (rest.trim().startsWith('{') && rest.trim().endsWith('}') && !rest.trim().startsWith(txt('sel'))) {
    try { raw = Object.entries(JSON.parse(rest)); } catch (e) { return { name, error: txt('bad_json', { message: e.message }) }; }
  } else {
    raw = pairs(rest);
    const keys = Object.keys(cmd.params || {});
    if (typeof raw === 'string' && keys.length === 1 && !rest.includes('=')) raw = [[keys[0], rest.trim()]]; // 값이 하나뿐인 명령은 키= 없이 (key Tab)
    if (typeof raw === 'string') return { name, error: raw };
  }
  const args = {};
  for (const [k, v] of raw) {
    const t = typed(cmd.params, k, v);
    if (t.error) return { name, error: t.error };
    args[k] = t.v;
  }
  return { name, args };
}

/** 명령(c)과 값 → 줄. 값이 하나뿐인 명령은 키= 없이: key Tab · ask면 "이름 ?" (answers: 창에서 고른 것) */
export function lineFor(c, args = {}, ask = false, answers = null) {
  if (ask) return `${c.name} ${ASK}${answers?.length ? ` ${JSON.stringify(answers)}` : ''}`;
  const keys = Object.keys(c.params || {}), given = Object.entries(args), one = given[0]?.[1];
  if (keys.length === 1 && given.length === 1 && typeof one === 'string' && one && one === one.trim() && one !== ASK && !/["'=\n]|^\{/.test(one)) return `${c.name} ${one}`;
  const v = (x) => (typeof x === 'string' && (/[\s"'=]/.test(x) || !x || x === ASK) ? JSON.stringify(x) : String(x));
  return [c.name, ...given.map(([k, x]) => `${k}=${v(x)}`)].join(' ');
}

/** desc 'fold(접기) · unfold(펼치기)'에서 값마다 쉬운 이름 → [[값, 이름]] */
export const optionsOf = (p) => p.one.map((v) => { const m = String(p.desc || '').match(new RegExp(`(?:^|[\\s·:])${v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\(([^)]*)\\)`)); return [v, m ? m[1].split(/[,—]/)[0].trim() : v]; });
/** 값 이름을 쉬운 말로: desc의 앞토막 (없거나 길면 키 그대로) */
export function nameOf(key, p) {
  const s = String(p.desc || '').replace(/^\w+:\s*/, '').replace(new RegExp(txt('bool_tail')), '').split(/[(—:=,.]|\s-\s/)[0].trim();
  if (p.one?.includes(s)) return txt('which'); // desc가 'fold(접기) · …'로 바로 시작해요
  return s && s.length <= 14 ? s : key;
}

const MODS = { ctrl: 'mod', cmd: 'mod', meta: 'mod', command: 'mod', control: 'mod', opt: 'alt', option: 'alt' };
const KEYS = { arrowup: 'up', arrowdown: 'down', arrowleft: 'left', arrowright: 'right', '↑': 'up', '↓': 'down', '←': 'left', '→': 'right', esc: 'escape', del: 'delete' };
/** 키 하나를 쉬운 말로 ('Mod+Up' → '접기') — 이름이 없으면 키 그대로 */
export function sayKey(combo) {
  const parts = combo.toLowerCase().split('+').map((x) => x.trim()).filter(Boolean), k = parts.pop() ?? '';
  const id = [...parts.map((p) => MODS[p] ?? p).sort(), KEYS[k] ?? k].join('_').replace('.', 'dot').replace(',', 'comma');
  return KEY_NAMES[id] ?? combo;
}
/** 여러 키: 같은 것이 이어지면 ×n */
function sayKeys(s) {
  const out = [];
  for (const k of String(s).trim().split(/\s+/)) { const w = sayKey(k), last = out.at(-1); if (last?.w === w) last.n++; else out.push({ w, n: 1 }); }
  return out.map(({ w, n }) => (n > 1 ? `${w} ×${n}` : w)).join(' · ');
}

/** 보여줄 때 창에서 고른 것들을 쉬운 말로 */
const sayAnswers = (list) => list.map((a) => a.say).filter(Boolean).join(' · ');

/** 읽은 줄({ name, args, ask })을 쉬운 말로 → { title, note } — c: 그 명령 ({ label, params }) */
export function sayStep({ name, args = {}, ask, answers }, c) {
  const label = c?.label || name;
  if (ask) return { title: label, note: answers?.length ? sayAnswers(answers) || txt('answer_note') : txt('ask_note') };
  if (name === 'key') return { title: sayKeys(args.keys), note: '' };
  if (name === 'type') return { title: `${label}: ${args.text}`, note: '' };
  if (c?.say) return { title: c.say(args), note: '' };
  const note = Object.entries(args).map(([k, v]) => {
    const p = paramOf(c?.params?.[k] ?? '');
    if (p.one) return optionsOf(p).find(([x]) => x === v)?.[1] ?? v;
    return v === true ? nameOf(k, p) : `${nameOf(k, p)} ${v}`;
  }).join(' · ');
  return { title: label, note };
}
