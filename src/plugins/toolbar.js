// 보조 키 (toolbar, 예전 mobile-keys) — 터치 화면 아래쪽 보조 키를 눌러서 고쳐요
//   놓인 키를 누르면 고르고 ← → 옮기기 · 빼기, 아래의 키를 누르면 고른 키 뒤(없으면 마지막 줄 끝)에 더해요. '더 보기'에 배치 글(Termux extra-keys 형식 —
//   줄마다 [ ] 하나 · 키 이름 또는 글자 하나 · {"key": "-", "popup": "|"} popup = 키를 위로 밀었을 때)
import { command } from './_kit.js';

const nameOf = (k) => (typeof k === 'string' ? k : k.key);
const write = (rows) => JSON.stringify(rows).replace(/\],\[/g, '],\n[');

/** 배치 고치는 창 → 새 배치 | 'reset' | null */
function edit(api, now) {
  const ui = api.ui, { VStack, HStack, Text, TextField, Button, IconButton, Disclosure, Spacer } = ui;
  const names = api.mobile.keyNames();
  return ui.sheet({
    title: '모바일 보조 키',
    state: { rows: now.map((r) => [...r]), at: null, char: '', text: null, bad: '' }, // at: 고른 키 [줄, 칸] · text: 글로 고치는 중이면 그 글
    body: (s, set, close) => {
      const { rows, at } = s;
      const put = (next, to = null) => set({ rows: next, at: to, text: null, bad: '' });
      const add = (k) => { const [r, c] = at ?? [rows.length - 1, rows.at(-1).length - 1]; put(rows.map((x, i) => (i === r ? x.toSpliced(c + 1, 0, k) : x)), [r, c + 1]); };
      const addChar = () => { const k = [...s.char.trim()][0]; if (k) { add(k); set({ char: '' }); } };
      const shift = (d) => { const [r, c] = at, row = [...rows[r]]; if (c + d < 0 || c + d >= row.length) return; [row[c], row[c + d]] = [row[c + d], row[c]]; put(rows.map((x, i) => (i === r ? row : x)), [r, c + d]); };
      const drop = () => { const next = rows.map((x, i) => (i === at[0] ? x.toSpliced(at[1], 1) : x)).filter((x) => x.length); put(next.length ? next : [[]]); };
      const save = () => {
        if (s.text === null) return rows.flat().length ? close(rows) : set({ bad: '키가 하나는 있어야 해요' });
        try { close(JSON.parse(s.text)); } catch { set({ bad: '글의 형식이 맞지 않아요' }); }
      };
      const used = new Set(rows.flat().map((k) => String(nameOf(k)).toUpperCase()));
      const rest = names.filter((k) => !used.has(k) && !(k === 'OPT' && used.has('ALT')));
      return VStack({ gap: 12 },
        VStack({ gap: 6 }, rows.map((row, r) => HStack({ gap: 4, wrap: true }, row.map((k, c) => {
          const on = at?.[0] === r && at[1] === c;
          const b = Button(nameOf(k), () => set({ at: on ? null : [r, c] })).style('pill').size('sm').attr('data-f', 'key').attr('data-k', nameOf(k)).key(`${r}:${c}`);
          return on ? b.tint('link') : b;
        })).key(`r${r}`))).attr('data-f', 'rows'),
        HStack({ gap: 4 },
          IconButton('prev', () => shift(-1), '앞으로').disabled(!at).attr('data-f', 'left'), IconButton('next', () => shift(1), '뒤로').disabled(!at).attr('data-f', 'right'),
          IconButton(ui.icon('del'), drop, '빼기').disabled(!at).attr('data-f', 'drop'), Spacer(),
          Button('새 줄', () => put([...rows, ['ESC']], [rows.length, 0])).style('plain').size('sm').attr('data-f', 'line')),
        VStack({ gap: 6 }, Text('더할 키').font('caption').color('mute'),
          HStack({ gap: 4, wrap: true }, rest.map((k) => Button(`+ ${k}`, () => add(k)).style('pill').attr('data-f', 'add').attr('data-k', k).key(k)),
            TextField(s.char, (v) => set({ char: v }), { placeholder: '글자 하나', onSubmit: addChar }).css({ width: '6.5rem' }).attr('data-f', 'char'),
            Button('넣기', addChar).style('pill').disabled(!s.char.trim()).attr('data-f', 'addchar'))),
        Disclosure('글로 고치기', TextField(s.text ?? write(rows), (v) => set({ text: v, bad: '' }), { multiline: true, mono: true, rows: 4 }).attr('data-f', 'json')).attr('data-f', 'more'),
        s.bad && Text(s.bad).font('caption').color('danger').attr('data-f', 'bad'),
        VStack({ gap: 6 }, Button('저장', save).style('primary').cls('v-wide').attr('data-f', 'save'),
          HStack({ gap: 8, justify: 'center' }, Button('처음 배치로', () => close('reset')).style('plain').size('sm').attr('data-f', 'reset'), Button('취소', () => close(null)).style('plain').size('sm'))),
      );
    },
  });
}

export default (api) => command(api, {
  name: 'toolbar', category: '도구', params: { layout: { type: 'text', required: true, desc: "배치 JSON (Termux extra-keys 형식) · 'reset'은 기본값으로" } },
  perform(a, u, t, { layout }) {
    if (!a.mobile.layout()) return { ok: false, message: '터치 화면에서만 보조 키가 있어요' };
    const next = layout === 'reset' ? null : JSON.parse(layout), err = a.mobile.setLayout(next);
    return err ? { ok: false, message: err } : next === null ? '기본 배치로 돌렸어요' : '보조 키 배치를 저장했어요';
  },
  label: '모바일 보조 키 바꾸기', preload: false,
  make: (api) => ({
    async toolbar() {
      const now = api.mobile.layout();
      if (!now) return api.ui.toast('휴대폰 · 태블릿에서 쓰는 기능이에요');
      const next = await edit(api, now);
      if (!next) return;
      const err = api.mobile.setLayout(next === 'reset' ? null : next);
      if (err) return api.ui.toast(err, 5, true);
      api.ui.toast(next === 'reset' ? '처음 배치로 돌렸어요' : '저장했어요');
    },
  }),
});
