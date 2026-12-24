// 키 누르기 (key) — 키를 사람이 누른 것처럼. 매크로에서 명령 사이에 키를 넣을 때 써요:
//   매크로: 제목 정리
//     - pick re=^[^#]
//     - key Tab
//     - pick re=^##
//     - key Tab
// 여러 키는 빈칸으로 (Tab Tab · Down Down Enter). Mod = 맥은 ⌘, 그 밖은 Ctrl (Mod+Shift+Up = 위로 옮기기).
// 고른 항목이 있으면 그 항목들에, 없으면 명령을 부르기 전 커서 항목에 눌러요. 키 하나마다 앱이 한 일이 끝날 때까지 기다려요 (api.view.press)
import { command } from './_kit.js';

const COMBO = /^(?:(?:mod|cmd|meta|command|ctrl|control|alt|opt|option|shift)\+)*[^\s+]+$/i;
/** 'Tab Shift+Tab' → ['Tab', 'Shift+Tab'] · 틀리면 오류 글 */
export function combosOf(s) {
  const list = String(s ?? '').trim().split(/\s+/).filter(Boolean);
  if (!list.length) return '누를 키를 주세요 (예: Tab · Shift+Tab · Mod+Shift+Up)';
  const bad = list.find((k) => !COMBO.test(k));
  return bad ? `읽지 못한 키: ${bad} (예: Tab · Shift+Tab · Mod+Shift+Up)` : list;
}

async function press(api, keys) {
  const list = combosOf(keys);
  if (typeof list === 'string') return { ok: false, message: list };
  for (const k of list) await api.view.press(k);
  return `${list.join(' ')} 눌렀어요`;
}

export default (api) => command(api, {
  name: 'key', category: '도구',
  label: '키 누르기',
  params: { keys: { type: 'text', input: 'keys', required: true, check: (v) => { const r = combosOf(v); return typeof r === 'string' ? r : null; }, desc: "누를 키, 여럿이면 빈칸으로 — Tab · Shift+Tab · Enter · Up · Down · Mod+Shift+Up(위로 옮기기) · Mod+Up(접기) · Mod+Down(펼치기) · Delete · Mod+C(복사) · Mod+V(붙여넣기). Mod = 맥은 ⌘, 그 밖은 Ctrl. 매크로에서는 'key Tab'처럼 써요" } },
  examples: [{ say: '고른 항목을 들여써', args: { keys: 'Tab' } }, { say: '고른 항목을 두 번 내어써', args: { keys: 'Shift+Tab Shift+Tab' } }],
  perform: (a, u, t, v) => press(a, v.keys),
  preload: false,
  make: (api, ui) => ({
    async key() {
      const v = await ui.form({ title: '키 누르기', submit: '누르기', focus: 'keys', values: { keys: '' }, fields: [{ key: 'keys', type: 'keys', label: '누를 키' }] });
      if (!v?.keys) return;
      const r = await press(api, v.keys);
      if (r?.ok === false) ui.toast(r.message, 3, true);
    },
  }),
});
