// 명령 목록 (⌘/ · Ctrl+/) — 앱이 기본으로 주는 단 하나의 명령 창. 명령은 모두 plugins/ 폴더의 파일이에요.
// 틀은 치고 고르는 목록(view/pick.js — prompt · jump · find와 같은 것), 여기는 줄 모양 · 설정 · 키만.
// 줄을 누르면(또는 ↑↓ · Enter) 실행 · ⇧Enter는 ★ · ⌘Enter는 단축키 바꾸기 · ⌥Enter는 설정 펼치기.
// 줄 = 이름 · 하는 일 · 설정 단추(켜진 것만 작게 — 없으면 ⋯). 설정 단추를 누르면 줄 아래에 한꺼번에 펼쳐져요 (마우스를 올리지 않아도 — 터치 화면에서도):
//   ★ 고정(맨 위 · 모바일 막대) · 막대(항목을 고를 때 뜨는 선택 막대에 띄우기) · 글자(글자를 고를 때 뜨는 글자 메뉴에 띄우기) · 태그(글 속 태그를 누르면 부르기) · 메뉴(화면 위 메뉴바에 단추로) · 단축키(누르면 그 자리에서 바꾸기)
// 찾기 칸이 비었으면 ★ 고정 → 갈래(명령이 정한 category — 서식 · 편집 · 구조 …)마다 제목을 달아 묶어 보여요. 찾을 때는 맞는 순서로 한 줄로.
// 명령 아래 '앱'은 앱 자체의 동작(APP_ACTIONS — 플러그인 폴더 경로 복사), 맨 아래 '편집 · 이동'은 앱 자체의 키(CORE_KEYS)예요 — 찾기 칸으로 모두 걸러요.
import { captureLiveFocus } from './caret.js';
import { selOffsets, selectOffsets } from './format.js';
import { http, isMac, mk } from './base.js';
import { toast } from './dialog.js';
import { sheet, Button, PickList, PickRow, HStack, VStack, Text, Element } from './ui.js';
import { assignShortcut, cmdPrefs, fmtCombo, inMenuBar, inSelBar, inTagMenu, inTextBar, keyOfCommand, paletteCommands, restoreFocusAfterPalette, runCommandNow, selectedText, setMenuBar, setSelBar, setTagMenu, setTextBar, toggleCmdFav } from './commands.js';
import { txt } from './text.js';

// 갈래를 보여주는 순서 (앱은 플러그인 이름을 몰라요 — 갈래 이름만). 여기 없는 갈래는 그 뒤에 가나다순, 갈래가 없으면 '기타'
const CATEGORY_ORDER = [txt('category.format'), txt('category.edit'), txt('category.structure'), txt('category.view'), txt('category.find'), txt('category.file'), txt('category.tool')];
const catRank = (c) => { const i = CATEGORY_ORDER.indexOf(c); return i < 0 ? CATEGORY_ORDER.length : i; };

// 앱 자체의 편집 · 이동 키 (명령이 아니라 바꿀 수 없어요): [하는 일, Windows · Linux, Mac]
export const CORE_KEYS = [
  [txt('app.cmdlist.key_palette'), 'Ctrl+/', '⌘/'],
  [txt('app.cmdlist.key_zoom'), 'Ctrl+. · Ctrl+,', '⌘. · ⌘,'],
  [txt('app.cmdlist.key_sibling'), 'Ctrl+Shift+. · ,', '⌘⇧. · ⌘⇧,'],
  [txt('app.cmdlist.key_fold_step'), 'Ctrl+↓ · Ctrl+↑', '⌘↓ · ⌘↑'],
  [txt('app.cmdlist.key_move'), 'Ctrl+Shift+↑ · ↓', '⌘⇧↑ · ↓'],
  [txt('app.cmdlist.key_merge_up'), 'Backspace', '⌫'],
  [txt('app.cmdlist.key_delete'), 'Ctrl+Shift+Backspace', '⌘⇧⌫'],
  [txt('app.cmdlist.key_tag'), 'Enter · Tab', '↵ · ⇥'],
];

// 앱 자체의 동작 (명령이 아니라 바꿀 수 없어요): 줄을 누르거나 Enter로 실행
const APP_ACTIONS = [
  { text: txt('app.cmdlist.copy_plugin_dir'), async run() {
    const { dir } = await http('/api/plugins');
    try { await navigator.clipboard.writeText(dir); toast(txt('app.cmdlist.copied_dir', { dir }), 4000); } catch { toast(txt('app.cmdlist.plugin_dir', { dir }), 8000); }
  } },
];

/** 명령들 → [{ name, label, keys, fav, bar, text, tag, menu }] (★ 다음 알파벳 순) */
export function commandRows() {
  const favAt = (n) => { const i = cmdPrefs.favs.indexOf(n); return i < 0 ? 1e9 : i; };
  return [...paletteCommands.values()].sort((a, b) => favAt(a.name) - favAt(b.name) || a.name.localeCompare(b.name)).map((c) => {
    const k = keyOfCommand(c.name);
    return { name: c.name, title: c.title || '', label: c.label || '', category: c.category || txt('category.other'), keys: k ? fmtCombo(k) : '', fav: cmdPrefs.favs.includes(c.name), bar: inSelBar(c), text: inTextBar(c), tag: inTagMenu(c), menu: inMenuBar(c) };
  });
}

let opened = false;
/** after(): 막대 · 글자 · 메뉴 설정을 바꾼 뒤 앱이 다시 그릴 것 (선택 막대 · 글자 메뉴 · 메뉴바) */
export function openCommandList({ after = () => {} } = {}) {
  if (opened) return;
  opened = true;
  const picked = selectedText(); // 열기 전에 고른 글자 — 창이 뜨면 풀려서 미리 기억해요 (실행하는 명령에게 넘겨요)
  // 고른 글자 · 커서 자리도 기억해요: 창이 뜨면 풀려서, 명령이 줄 맨 앞에 쓰게 돼요 (단축키로 부를 때와 같게 되돌려 놔요)
  const textBox = document.activeElement?.matches?.('#tree .text, #title') ? document.activeElement : null, textSel = textBox && selOffsets(textBox);
  const backToText = () => { if (textSel && textBox.isConnected) { textBox.focus({ preventScroll: true }); selectOffsets(textBox, textSel.start, textSel.end); } };
  captureLiveFocus(); // 커서가 있던 항목을 기억해요 — 실행하는 명령이 '이 항목'으로 쓰고, 그냥 닫으면 그 자리로 돌려놔요
  let ran = false;
  const core = CORE_KEYS.map(([text, win, mac]) => ({ text, keys: isMac ? mac : win }));
  const hit = (q, ...xs) => !q || xs.some((x) => x.toLowerCase().includes(q));

  /** 보일 줄들: 명령(맞는 순서 · 빈 칸이면 ★ 다음 갈래 순) → 앱 동작 */
  function itemsOf(q) {
    // 이름이 똑같은 것 → 이름이 그렇게 시작하는 것 → 이름에 든 것 → 설명 · 키에 든 것 (같으면 ★ · 알파벳 순 그대로) — 이름을 치고 Enter면 그 명령
    const score = (k) => { const n = (k.title || k.name).toLowerCase(); return !q ? 0 : n === q ? 0 : n.startsWith(q) ? 1 : n.includes(q) || k.name.toLowerCase().includes(q) ? 2 : hit(q, k.label, k.keys) ? 3 : 9; };
    const m = commandRows().map((k, i) => [score(k), i, k]).filter(([sc, , k]) => sc < 9).sort((x, y) => x[0] - y[0] || x[1] - y[1]).map(([, , k]) => ({ kind: 'cmd', ...k }));
    if (!q) m.sort((x, y) => (y.fav - x.fav) || (x.fav ? 0 : catRank(x.category) - catRank(y.category) || x.category.localeCompare(y.category)) || 0); // 빈 칸: ★ 다음 갈래 순 (안에서는 그대로)
    const acts = APP_ACTIONS.filter((x) => hit(q, x.text, txt('app.cmdlist.plugin_dir_search'))).map((x) => ({ kind: 'act', ...x }));
    return [...m, ...acts];
  }

  return sheet({
    title: txt('app.cmdlist.title'), cls: 'cmdl-dlg',
    state: { q: '', at: 0, open: null, n: 0 }, // open: 설정을 펼친 명령 이름 · n: 설정을 바꾸면 다시 그려요
    onKey: (e, s, set) => { if (e.key === 'Escape' && s.q && !e.isComposing) { e.preventDefault(); e.stopPropagation(); set({ q: '', at: 0 }); return true; } return false; }, // Esc: 찾는 글 먼저 지우기
    body: (s, set, close) => {
      const q = s.q.trim().toLowerCase(), items = itemsOf(q), at = Math.min(s.at, Math.max(0, items.length - 1));
      const redraw = () => set({ n: s.n + 1 });
      const run = (it) => {
        ran = true; close(null, { instant: true });
        if (it.kind === 'act') { setTimeout(() => it.run()); return; }
        setTimeout(() => { backToText(); const c = paletteCommands.get(it.name); if (c) (picked ? runCommandNow(c, picked) : runCommandNow(c)); });
      };
      const star = (k) => toggleCmdFav(k.name).then(redraw);
      const keyOf = (k) => assignShortcut(paletteCommands.get(k.name)).then(redraw);
      const fold = (k) => set({ open: s.open === k.name ? null : k.name });
      /** 줄 안의 단추: 눌러도 줄을 실행하지 않고, 찾기 칸의 커서를 빼앗지 않아요 */
      const btn = (label, title, fn, cls = '', on = null) => Element('button', label).attr('type', 'button').cls(cls).tooltip(title).attr('aria-pressed', on == null ? null : String(on))
        .event('mousedown', (e) => e.preventDefault()).event('click', (e) => { e.stopPropagation(); fn(); });
      const set1 = (fn) => async () => { await fn(); after(); redraw(); };
      const cmdRow = (k, active, i) => {
        const opened1 = s.open === k.name;
        const on = [k.fav && '★', k.bar && txt('app.cmdlist.opt_bar'), k.text && txt('app.cmdlist.opt_text'), k.tag && txt('app.cmdlist.opt_tag'), k.menu && txt('app.cmdlist.opt_menu')].filter(Boolean);
        // 설정 단추: 켜진 것만 작게 (★ · 막대 · 글자 · 태그 · 메뉴 · 단축키) — 누르면 아래에 펼쳐요
        const opt = btn([...on.map((t) => Text(t).cls('cmdl-chip')), k.keys && Element('kbd', k.keys).cls('cmdl-chip key'), !on.length && !k.keys && '⋯'],
          opened1 ? txt('app.cmdlist.settings_close') : txt('app.cmdlist.settings_open'), () => fold(k), `cmdl-opt${opened1 ? ' open' : ''}`).attr('aria-expanded', String(opened1));
        const t = (cls, v, label, title, fn) => btn(label, title, fn, `cmdl-t ${cls}${v ? ' on' : ''}`, !!v);
        const panel = opened1 && HStack(
          t('cmdl-star', k.fav, k.fav ? txt('app.cmdlist.pinned') : txt('app.cmdlist.pin'), k.fav ? txt('app.cmdlist.unpin') : txt('app.cmdlist.pin_title'), () => star(k)),
          t('', k.bar, txt('app.cmdlist.opt_bar'), k.bar ? txt('app.cmdlist.bar_off') : txt('app.cmdlist.bar_on'), set1(() => setSelBar(k.name, !k.bar))),
          t('', k.text, txt('app.cmdlist.opt_text'), k.text ? txt('app.cmdlist.text_off') : txt('app.cmdlist.text_on'), set1(() => setTextBar(k.name, !k.text))),
          t('', k.tag, txt('app.cmdlist.opt_tag'), k.tag ? txt('app.cmdlist.tag_off') : txt('app.cmdlist.tag_on'), set1(() => setTagMenu(k.name, !k.tag))),
          t('', k.menu, txt('app.cmdlist.opt_menu'), k.menu ? txt('app.cmdlist.menu_off') : txt('app.cmdlist.menu_on'), set1(() => setMenuBar(k.name, !k.menu))),
          btn(k.keys || txt('app.cmdlist.shortcut'), txt('app.cmdlist.shortcut_title'), () => keyOf(k), `cmdl-kbd${k.keys ? '' : ' none'}`), // 앞의 '단축키' 글자는 CSS로 (글은 키만)
        ).cls('cmdl-panel').event('click', (e) => e.stopPropagation()); // 설정을 누르다 실행되지 않게
        return PickRow({ active, onTap: () => run(k), onPoint: () => set({ at: i }), key: k.name },
          Text(k.title || k.name).cls(k.title ? 'cmdl-name own' : 'cmdl-name'), Text(k.label).cls('cmdl-text'), opt, panel).cls('cmdl-row').attr('data-name', k.name).tooltip(txt('app.cmdlist.run_name', { name: k.title || k.name }));
      };
      const cs = core.filter((k) => hit(q, k.text, k.keys));
      return VStack({ gap: 0 }, PickList({
        q: s.q, font: 'body', placeholder: txt('app.cmdlist.placeholder'), items, at,
        onType: (v) => set({ q: v, at: 0 }), onAt: (i) => set({ at: i }), onPick: run,
        onKey: (e, it) => {
          if (e.key !== 'Enter' || it?.kind !== 'cmd') return false;
          if (e.ctrlKey || e.metaKey) { keyOf(it); return true; } // ⌘Enter: 단축키 바꾸기
          if (e.altKey) { fold(it); return true; } // ⌥Enter: 설정 펼치기 · 접기
          if (e.shiftKey) { star(it); return true; } // ⇧Enter: ★ (실행은 안 해요)
          return false;
        },
        group: (it) => (it.kind === 'act' ? txt('app.cmdlist.group_app') : q ? null : it.fav ? txt('app.cmdlist.group_pinned') : it.category), // 빈 칸일 때만 갈래 제목
        row: (it, i, active) => (it.kind === 'cmd' ? cmdRow(it, active, i)
          : PickRow({ active, onTap: () => run(it), onPoint: () => set({ at: i }), key: `act:${i}` }, Text(it.text).cls('cmdl-text')).cls('cmdl-act').tooltip(it.text)),
        empty: cs.length ? '' : txt('app.cmdlist.no_match'),
        after: cs.length > 0 && [Text(txt('app.cmdlist.app_keys')).cls('v-pick-head'), ...cs.map((k) => HStack({ gap: 8 }, Text(k.text).cls('cmdl-text'), Element('kbd', k.keys).cls('cmdl-kbd')).cls('cmdl-core'))],
      }).attr('data-f', 'cmdl')).css({ display: 'contents' }); // 목록이 창 높이를 그대로 쓰게
    },
  }).finally(() => { opened = false; if (!ran) { restoreFocusAfterPalette(); backToText(); } });
}
