// 설정을 파일 하나로: 단축키 · 명령 자리(★ · 막대 · 글자 · 태그 · 메뉴) · 매크로 (export가 만들고 import가 넣어요)
//   { outliner: 'settings', version: 1, shortcuts: { map: { 조합: 명령 }, off: [기본 단축키를 뺀 명령] }, places: { favs: [명령], bar · text · tag: { 명령: 켬 }, menu: [[명령, 켬]] }, macros: [{ name, lines, category?, keys? }] }
// 매크로 창에서 내보낸 파일({ outliner: 'macros', macros })도 같이 읽어요. 넣을 때는 있던 것에 더해요 — 같은 명령 · 같은 조합만 파일 것으로. 없는 칸은 건너뛰어요
import { saveFile } from '/kit/dom.js';
import { cleanMacros, compareMacros, mergeMacros } from './_macrofile.js';

export const TAKES = ['settings', 'macros']; // import가 받는 파일 (파일의 outliner 칸)
const NAME = 'outliner-settings.json';

async function macrosOf(api) {
  const v = await api.store('macro').get('macros');
  if (v === undefined) throw new Error('매크로를 읽지 못했어요');
  return Array.isArray(v) ? v : [];
}

/** 파일로 내려받기 → 알릴 글 */
export async function exportSettings(api) {
  const shortcuts = api.commands.shortcuts(), places = api.commands.places(), macros = cleanMacros(await macrosOf(api), '', true);
  saveFile(JSON.stringify({ outliner: 'settings', version: 1, shortcuts, places, macros }, null, 2), NAME, 'application/json');
  return `바꾼 단축키 ${countOf(shortcuts)}개 · 명령 자리 ${placesOf(places)}개 · 매크로 ${macros.length}개를 내보냈어요`;
}
const countOf = (s) => Object.keys(s.map).length + s.off.length;

/** 파일에서 온 단축키 → 글자만 남긴 { map, off } */
function cleanShortcuts(raw) {
  const isWord = (x) => typeof x === 'string' && x.trim() !== '';
  return { map: Object.fromEntries(Object.entries(raw?.map ?? {}).filter(([k, v]) => isWord(k) && isWord(v))), off: (Array.isArray(raw?.off) ? raw.off : []).filter(isWord) };
}
/** 있던 단축키에 파일 것을 얹기: 같은 명령 · 같은 조합은 파일 것으로, 나머지는 그대로 */
function mergeShortcuts(now, add) {
  const names = new Set([...Object.values(add.map), ...add.off]);
  const map = Object.fromEntries(Object.entries(now.map).filter(([k, name]) => !names.has(name) && !(k in add.map)));
  return { map: { ...map, ...add.map }, off: [...new Set([...now.off.filter((n) => !names.has(n)), ...add.off])] };
}

const placesOf = (p) => p.favs.length + p.menu.length + [p.bar, p.text, p.tag].reduce((n, x) => n + Object.keys(x).length, 0);
/** 파일에서 온 명령 자리 → 꼴이 맞는 것만 */
function cleanPlaces(raw) {
  const isOn = ([name, on]) => typeof name === 'string' && name !== '' && typeof on === 'boolean', list = (x) => (Array.isArray(x) ? x : []);
  const pick = (x) => Object.fromEntries(Object.entries(x && typeof x === 'object' ? x : {}).filter(isOn));
  return { favs: [...new Set(list(raw?.favs).filter((n) => typeof n === 'string' && n))], bar: pick(raw?.bar), text: pick(raw?.text), tag: pick(raw?.tag), menu: list(raw?.menu).filter((x) => Array.isArray(x) && isOn(x)) };
}
/** 있던 자리에 파일 것을 얹기: ★은 뒤에 더하고, 켜고 끈 것은 같은 명령만 파일 것으로 */
const mergePlaces = (now, add) => ({
  favs: [...new Set([...now.favs, ...add.favs])],
  bar: { ...now.bar, ...add.bar }, text: { ...now.text, ...add.text }, tag: { ...now.tag, ...add.tag }, menu: [...new Map([...now.menu, ...add.menu])],
});

/** 읽은 파일(data) → 무엇을 넣을지 묻고 넣어요 */
export async function importSettings(api, data) {
  const { ui } = api, add = cleanShortcuts(data.shortcuts), n = countOf(add), spots = cleanPlaces(data.places), at = placesOf(spots), got = cleanMacros(data.macros, '', true), own = await macrosOf(api);
  const { fresh, clash } = compareMacros(own, got);
  if (!n && !at && !got.length) return ui.toast('파일에 가져올 설정이 없어요', 4);
  if (!n && !at && !fresh.length) return ui.toast('모두 이미 있는 매크로예요', 4);
  const v = await ui.form({
    title: '설정 가져오기', submit: '가져오기', focus: 'submit', values: { keys: n > 0, places: at > 0, macros: fresh.length > 0, how: 'both' },
    fields: [
      ...(n ? [{ key: 'keys', type: 'check', label: `단축키 ${n}개` }] : []),
      ...(at ? [{ key: 'places', type: 'check', label: `명령 자리 ${at}개 (고정 · 막대 · 글자 · 태그 · 메뉴)` }] : []),
      ...(fresh.length ? [{ key: 'macros', type: 'check', label: `매크로 ${fresh.length}개` }] : []),
      ...(clash.length ? [{ key: 'how', type: 'seg', label: `이름이 같은 매크로 ${clash.length}개`, options: [['both', '둘 다 두기'], ['over', '덮어쓰기'], ['skip', '건너뛰기']], show: (x) => x.macros }] : []),
    ],
  });
  if (!v || !(v.keys || v.places || v.macros)) return null;
  const said = [];
  if (v.macros) {
    const { next, added } = mergeMacros(own, fresh, v.how);
    if (added.length) await api.store('macro').set('macros', next.sort((a, b) => a.name.localeCompare(b.name)));
    said.push(`매크로 ${added.length}개`);
  }
  if (v.places) { await api.commands.setPlaces(mergePlaces(api.commands.places(), spots)); said.unshift(`명령 자리 ${at}개`); }
  if (v.keys) { await api.commands.setShortcuts(mergeShortcuts(api.commands.shortcuts(), add)); said.unshift(`단축키 ${n}개`); }
  return ui.toast(`${said.join(' · ')}를 가져왔어요`, 4);
}
