// 매크로 보여주기 — 켜 두고 평소처럼 하면 누른 키 · 쓴 글 · 부른 명령이 순서대로 줄이 돼요 (_macroline.js의 줄). 떠 있는 막대에서 마지막에 한 일을 보고 끝내요
//   키: 앱이 쓰는 키(Tab · Enter · ↑↓ · ⌘↑ …) → 'key …' (같은 키가 이어지면 한 줄에) · 글 → 'type …' · 명령(단축키 · ⌘/ · 막대 · 메뉴) → 그 이름. 지켜보는 일은 앱이 해요 (api.actions.watch)
//   명령의 창에서 고른 것도 함께 적어요 — 적을 수 없는 창(그리기 · 파일 고르기 …)이면 '이름 ?'로, 실행할 때 창에서 다시 골라요. 고르지 않고 닫았으면 그 명령은 빼요
//   마우스로 누른 항목 → 'click by=2 …': 그때 자리에서 몇 줄 떨어졌는지로 — 어디서 돌려도 같은 자리로 가요. 고치기에서 '늘 이 항목'으로 바꿀 수 있어요
//   점 · 화살표 · 링크를 누른 것은 적지 않아요 — 막대가 알려요
import { lineFor, sayStep } from './_macroline.js';
import { txt } from './_macrotext.js';

let on = false; // 보여주는 중

/** 보여주기 시작 → 끝내면 줄 글 · 취소하면 null */
export function record(api) {
  if (on) return Promise.resolve(null);
  on = true;
  const { ui } = api, { Button, Dot, HStack, IconButton, Text } = ui, find = api.commands.get;
  return new Promise((done) => {
    let steps = []; // [{ name, args, ask?, answers? }]
    const bar = ui.floating({ id: 'macro', state: { warn: '', n: 0 }, body: (s) => HStack({ gap: 10 },
      Dot('danger', { pulse: true }),
      Text(s.warn || said()).color(s.warn ? 'danger' : '').lines(1).css({ whiteSpace: 'normal', maxWidth: 'min(26rem, 42vw)' }).attr('data-f', 'say').attr('role', 'status'),
      HStack({ gap: 4 },
        steps.length ? IconButton(ui.icon('undo'), () => { steps.pop(); paint(); }, txt('rec_back')).attr('data-f', 'back') : null,
        Button('취소', () => stop(false)).style('plain').size('sm').attr('data-f', 'cancel'),
        Button(txt('rec_done'), () => stop(true)).style('primary').size('sm').disabled(!steps.length).attr('data-f', 'done')),
    ).attr('data-f', 'macrobar') });
    const paint = (warn = '') => bar.set({ warn, n: bar.state.n + 1 });
    /** 마지막에 한 일을 쉬운 말로 */
    function said() {
      const last = steps.at(-1);
      if (!last) return txt('rec_hint');
      const s = sayStep(last, find(last.name));
      return `${steps.length}. ${[s.title, last.answers && s.note].filter(Boolean).join(' — ')}`;
    }
    const add = (s) => { steps.push(s); paint(); };
    function key(k) {
      const last = steps.at(-1);
      if (k === 'Backspace' && last?.name === 'type') { // 방금 쓴 글을 고치는 중이면 그 글에서 지워요
        last.args.text = [...last.args.text].slice(0, -1).join('');
        if (!last.args.text) steps.pop();
        return paint();
      }
      if (last?.name === 'key' && last.args.keys.split(' ').at(-1) === k) { last.args.keys += ` ${k}`; return paint(); }
      add({ name: 'key', args: { keys: k } });
    }
    function text(t) {
      const last = steps.at(-1);
      if (last?.name === 'type') { last.args.text += t; return paint(); }
      add({ name: 'type', args: { text: t } });
    }
    function click({ by, id, title, pick, at }) {
      const last = steps.at(-1), args = title ? { title } : { by, item: id };
      if (pick) args.pick = pick; else if (at !== 'end') args.at = at;
      if (last?.name === 'click' && !last.args.pick && !last.args.title && !pick && !title) { // 커서만 두고 또 누르면 (두 번 누르기도) 마지막 것만
        steps.pop(); args.by += last.args.by;
      }
      add({ name: 'click', args });
    }
    /** 명령 (부르기 직전): 끝나면 창에서 고른 것까지. 창이 떴는데 적은 것이 없거나 꼭 필요한 값이 있으면 '이름 ?' */
    function command(name) {
      if (name === 'macro') return null; // 매크로 창은 적지 않아요
      const c = find(name), step = { name, args: {}, ask: !!c?.perform && !!c.check({}) };
      add(step);
      return {
        whole: name.startsWith('macro:'), // 다른 매크로가 하는 일은 그 이름 하나로
        done({ answers, opened, cancelled, looked }) {
          if (answers) Object.assign(step, { ask: true, answers });
          else if (cancelled && !(looked && c?.risk === 'read')) steps = steps.filter((s) => s !== step); // 고르지 않고 닫았어요 = 하지 않은 일
          else if (opened) step.ask = true;
          if (on) paint();
        },
      };
    }
    const unwatch = api.actions.watch({ key, text, click, command, skip: () => paint(txt('rec_no_mouse')) });
    function stop(keep) {
      unwatch(); // 아직 조합 중이던 글자까지 받아요
      on = false; bar.close();
      done(keep && steps.length ? steps.map((s) => lineFor(find(s.name) ?? { name: s.name }, s.args, s.ask, s.answers)).join('\n') : null);
    }
  });
}
