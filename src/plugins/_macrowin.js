// 매크로 창 — ① 고르는 목록(실행 · 새로 만들기 · 고치기) ② 순서 목록 창(이름 · 쉬운 말로 된 순서 · 단축키 — 순서는 보여주기나 할 일 넣기로). 저장 · 실행은 macro.js의 book이 해요
import { lineFor, parseLine, sayKey, sayStep } from './_macroline.js';
import { askLine } from './_macroform.js';
import { exportMacros, importMacros } from './_macrofile.js';
import { record } from './_macrorec.js';
import { txt } from './_macrotext.js';

const KEYS = ['Enter', 'Tab', 'Shift+Tab', 'Up', 'Down', 'Mod+Up', 'Mod+Down', 'Mod+Shift+Up', 'Mod+Shift+Down', 'Shift+Up', 'Shift+Down', 'Mod+.', 'Mod+,']; // 할 일 목록의 맨 앞 — 자주 쓰는 키를 하는 일 이름으로
const FIRST = ['type', 'key', 'pick', 'each']; // 그다음 — 나머지는 이름 순
const keyCap = (api, k) => api.commands.fmtKeys(k);
const NEW = '\0new', EDIT = '\0edit';
const keysOf = (book, name) => book.api.commands.get(book.prefix + name)?.keys || '';

/** macro 명령의 창: 골라 실행 · 새로 만들기 · 고치기 */
export async function openMacros(book) {
  const { view, ui } = book.api;
  const at = { here: view.cursorId(), sel: view.selection() }; // 창이 닫히면 커서가 풀려요 — 실행 · 보여주기 할 자리를 먼저 잡아 둬요
  const back = () => { if (at.sel.length) view.select(at.sel); else if (at.here != null) view.focus(at.here); };
  const own = await book.load();
  const rows = own.map((m) => ({ v: m.name, label: m.name, sub: [keysOf(book, m.name), book.say(m.lines)].filter(Boolean).join(' · ') }));
  const make = [{ v: NEW, label: `＋ ${txt('pick_new')}`, sub: txt('pick_new_sub') }, ...(own.length ? [{ v: EDIT, label: `✎ ${txt('pick_edit')}`, sub: txt('pick_edit_sub') }] : [])];
  const has = (q) => (x) => `${x.label} ${x.sub}`.toLowerCase().includes(q.trim().toLowerCase());
  const got = await ui.prompt(txt('pick'), [], { pick: true, numbers: true, source: (q) => [...rows, ...make].filter(has(q)) });
  if (got == null) return;
  let run = null;
  if (got === NEW) run = await edit(book, {}, back);
  else if (got === EDIT) {
    const name = own.length === 1 ? own[0].name : await ui.prompt(txt('which_edit'), [], { pick: true, numbers: true, source: (q) => rows.filter(has(q)) });
    if (name == null) return;
    run = await edit(book, own.find((m) => m.name === name), back);
  } else run = got;
  back();
  if (run) await book.run(run, '');
}

/** 순서 목록 창 → 실행할 이름 | null. '이어서 보여주기'는 창을 닫고 보여준 뒤 이어서 다시 열어요 */
async function edit(book, from, back) {
  const names = () => new Set(book.list().map((m) => m.name));
  const free = (base) => { const had = names(); let n = base; for (let i = 2; had.has(n); i++) n = `${base} ${i}`; return n; };
  let s = { cur: from.name ?? null, name: from.name ?? free(txt('new_name')), lines: from.lines ?? '', category: from.category ?? '', msg: '' };
  for (;;) {
    const r = await editor(book, s);
    if (!r) return null;
    if (r.run) return r.run;
    back();
    const more = await record(book.api);
    s = { ...r.again, lines: join(r.again.lines, more ?? '') };
  }
}
const join = (a, b) => [a.replace(/\n+$/, ''), b].filter(Boolean).join('\n');

function editor(book, start) {
  const { ui, commands } = book.api, { Actions, Button, Disclosure, HStack, IconButton, Rich, Spacer, Text, TextField, VStack } = ui, find = commands.get;
  let now = start; // 지금 창 값 (위에 뜬 창이 닫힌 뒤에 써요)
  /** 저장 → 오류 글 | null */
  const save = async () => {
    const name = now.name.trim(), own = book.list();
    if (!name) return txt('name_first');
    if (own.some((m) => m.name === name && m.name !== now.cur)) return txt('exists', { name });
    const keys = own.find((m) => m.name === now.cur)?.keys, category = now.category.trim(); // 기본 단축키('접기')는 이름을 바꿔도 따라가요
    await book.store([...own.filter((m) => m.name !== now.cur), { name, lines: now.lines, ...(category && category !== book.category ? { category } : {}), ...(keys ? { keys } : {}) }]);
    return null;
  };
  return ui.sheet({
    title: txt('title'), cls: 'macro-dlg', state: start,
    body: (s, set, close) => {
      now = s;
      const rows = s.lines.split('\n'), steps = book.plan(s.lines).checks.filter((x) => !x.skip), bad = steps.some((x) => x.error);
      const put = (lines) => set({ lines: lines.join('\n'), msg: '' });
      const swap = (i, j) => { const out = [...rows], a = steps[i].no - 1, b = steps[j].no - 1; [out[a], out[b]] = [out[b], out[a]]; put(out); };
      const change = async (x) => {
        const p = parseLine(x.line, find), c = p && find(p.name), line = c && (p.answers ? await changeAnswers(book, c, p) : await askLine(ui, c, book.say, p.error ? null : p));
        if (line) put(now.lines.split('\n').map((l, i) => (i === x.no - 1 ? line : l)));
      };
      const add = async () => {
        const line = await pickStep(book);
        if (line) set({ lines: join(now.lines, line), msg: '' });
      };
      const show = () => close({ again: { ...now, msg: '' } }); // 보여주기: 창을 닫고 → edit이 다시 열어요
      /** 아직 순서가 없을 때: 만드는 방법 하나 (이름 · 설명) */
      const way = (f, label, sub, fn) => HStack({ gap: 10 }, VStack({ gap: 2 }, Text(label).bold(), Text(sub).font('caption').color('mute')).grow()).cls('v-row').onTap(fn).attr('data-f', f).attr('role', 'button').attr('tabindex', '0').event('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fn(); } }).css({ padding: '.7rem .8rem', background: 'var(--fill)', borderRadius: 'var(--r-md)', cursor: 'pointer' }).key(f);
      const saved = async (then) => { const e = await save(); if (e) return set({ msg: e }); const name = now.name.trim(); set({ cur: name, name, msg: txt('saved', { name }) }); await then?.(name); };
      const small = (name, label, fn, o = {}) => IconButton(ui.icon(name), fn, label).disabled(!!o.off).attr('data-f', o.f);
      const row = (x, i) => HStack({ gap: 10 },
        Text(String(i + 1)).cls('v-pick-num'),
        VStack({ gap: 0 }, Text(x.title).wrap(), (x.error || x.note) && Text(x.error || x.note).font('caption').wrap().color(x.error ? 'danger' : 'mute')).grow(),
        HStack({ gap: 0 },
          small('chevUp', txt('up'), () => swap(i, i - 1), { off: !i, f: 'up' }), small('chevDown', txt('down'), () => swap(i, i + 1), { off: i === steps.length - 1, f: 'down' }),
          x.answers || Object.keys(find(x.name)?.params || {}).length ? small('edit', txt('edit'), () => change(x), { f: 'edit' }) : null,
          small('close', txt('del_step'), () => put(rows.filter((_, k) => k !== x.no - 1)), { f: 'drop' })),
      ).attr('data-f', 'step').css({ padding: '.4rem .3rem .4rem .1rem', borderTop: i ? '1px solid var(--fill)' : '' }).key(`s${i}`);
      return VStack({ gap: 12 },
        TextField(s.name, (v) => set({ name: v, msg: '' }), { placeholder: txt('new_name') }).label(txt('name')).attr('data-f', 'name'),
        VStack({ gap: 4 }, steps.length ? steps.map(row) : [way('rec', `● ${txt('rec')}`, txt('rec_sub'), show), way('add', `＋ ${txt('add')}`, txt('add_sub'), add)]).attr('data-f', 'steps').css({ maxHeight: '42vh', overflowY: 'auto' }).key('steps'),
        steps.length > 0 && HStack({ gap: 8, wrap: true }, Button(`● ${txt('rec_more')}`, show).attr('data-f', 'rec'), Button(`＋ ${txt('add')}`, add).attr('data-f', 'add')),
        Disclosure(txt('more'),
          VStack({ gap: 10 },
            TextField(s.category, (v) => set({ category: v, msg: '' }), { placeholder: book.category }).label(txt('category')).attr('data-f', 'category'),
            TextField(s.lines, (v) => set({ lines: v, msg: '' }), { multiline: true, rows: 5, mono: true }).label(txt('as_text')).attr('data-f', 'lines'),
            Rich(txt('as_text_help')).css({ fontSize: 'var(--fs-sm)' }),
            HStack({ gap: 4 },
              small('folder', txt('import'), async () => { const r = await importMacros(book); if (r) set({ ...(r.cur ? { ...pickOf(book, r.cur) } : {}), msg: r.msg }); }, { f: 'import' }),
              small('export', txt('export'), async () => { const msg = await exportMacros(book, s.cur); if (msg) set({ msg }); }, { f: 'export' }),
              Spacer(),
              s.cur && Button(txt('delete'), async () => { if (!(await ui.confirmDelete(txt('delete_ask', { name: s.cur }), ''))) return; await book.store(book.list().filter((m) => m.name !== s.cur)); close(null); }).style('danger').attr('data-f', 'del'))),
        ).attr('data-f', 'more'),
        Text(s.msg || (bad ? txt('bad_steps') : '')).font('caption').attr('data-f', 'msg'),
        Actions(
          Button(s.cur && keysOf(book, s.cur) ? txt('shortcut_is', { keys: keysOf(book, s.cur) }) : txt('shortcut'), () => saved(async (name) => { await commands.assignShortcut(book.prefix + name); set({ msg: '' }); })).disabled(!steps.length).attr('data-f', 'keys'),
          Spacer(),
          Button(txt('save'), () => saved(() => { ui.toast(txt('saved', { name: now.name.trim() }), 3); close(null); })).attr('data-f', 'save'),
          Button(txt('save_run'), () => saved((name) => close({ run: name }))).style('primary').disabled(bad || !steps.length).attr('data-f', 'run')),
      );
    },
  });
}
const pickOf = (book, name) => { const m = book.list().find((x) => x.name === name); return { cur: m.name, name: m.name, lines: m.lines, category: m.category || '' }; };

/** 보여줄 때 창에서 고른 것이 든 순서 고치기: 그대로 · 실행할 때마다 고르기 · 값으로 정하기 → 줄 | null */
async function changeAnswers(book, c, p) {
  const how = await book.api.ui.choose(c.label || c.name, sayStep(p, c).note, [
    ...(Object.keys(c.params || {}).length && c.perform ? [{ label: txt('set_values'), value: 'set' }] : []),
    { label: txt('ask_when_run'), value: 'ask' }, { label: txt('keep'), value: null, primary: true },
  ]);
  return how === 'ask' ? lineFor(c, {}, true) : how === 'set' ? askLine(book.api.ui, c, book.say) : null;
}

/** 할 일 하나 고르기 → (값이 있으면 칸 채우기) → 줄 | null */
async function pickStep(book) {
  const { ui, commands } = book.api;
  const rank = (c) => { const i = FIRST.indexOf(c.name); return i < 0 ? FIRST.length : i; };
  const all = commands.list().commands.filter((c) => c.name !== 'macro').sort((a, b) => rank(a) - rank(b) || (a.label || a.name).localeCompare(b.label || b.name));
  const rows = [...KEYS.map((k) => ({ v: `\0${k}`, label: sayKey(k), sub: keyCap(book.api, k) })), ...all.map((c) => ({ v: c.name, label: c.name === 'key' ? txt('often_key') : c.name.startsWith(book.prefix) ? `${txt('title')}: ${c.name.slice(book.prefix.length)}` : c.label || c.name, sub: c.name }))];
  const got = await ui.prompt(txt('add_pick'), [], { pick: true, source: (q) => rows.filter((x) => `${x.label} ${x.sub}`.toLowerCase().includes(q.trim().toLowerCase())) });
  if (got?.startsWith('\0')) return lineFor(commands.get('key'), { keys: got.slice(1) });
  const c = got && commands.get(got);
  if (!c) return null;
  if (!c.perform || !Object.keys(c.params || {}).length || c.name.startsWith(book.prefix)) return lineFor(c);
  return askLine(ui, c, book.say);
}
