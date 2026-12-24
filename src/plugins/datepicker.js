// 날짜 고르기 (datepicker, 예전 now · date · time) — 작은 달력에서 날짜를 골라 쓰던 자리에 바로 · 아니면 커서 항목 끝에
//   열면 오늘이 골라져 있어요: Enter = 오늘 날짜 그대로. ← → 하루 · ↑ ↓ 한 주 · PageUp/PageDown 한 달 · T 오늘 · Esc 그만
//   날짜를 누르면 바로 넣어요. '시각도'를 켜면 지금 시각(HH:MM:SS)을 붙여요 (켜고 끈 것은 기억해요)
import { command } from './_kit.js';
import { pager, weekdayRow } from './_date.js';
import { WEEKDAYS, addMonths, monthDays } from '/kit/dates.js';
import { addDays, dayStart, hms, ymd } from '/kit/format.js';

/** 넣을 글: 'YYYY-MM-DD' · 시각도면 'YYYY-MM-DD HH:MM:SS' (시각은 넣는 그때) */
const stampOf = (d, withTime) => (withTime ? `${ymd(d)} ${hms()}` : ymd(d));

/** 쓰던 자리에, 아니면 커서 항목 끝에 → 넣었으면 true */
async function put(api, caret, text) {
  if (caret?.insert(text)) return true; // 쓰던 자리에 바로 (되돌리기도 돼요)
  const id = api.view.cursorId(), node = id != null ? api.nodes.get(id) : null;
  if (!node) return false;
  await api.nodes.update(node.id, { content: `${node.content} ${text}`.trim() });
  api.view.focus(node.id, 'end');
  return true;
}

function make(api, ui) {
  const { VStack, HStack, Grid, Text, Button, Toggle, Spacer } = ui;
  const TIME_KEY = 'withTime';

  function body(s, set, close) {
    const m = s.cur.getMonth(), today = ymd(new Date()), pick = ymd(s.cur);
    const cell = (d) => { // 고른 날은 파란 동그라미 · 오늘은 파란 글자
      const k = ymd(d), dow = d.getDay(), on = k === pick;
      return Button(String(d.getDate()), () => close(d)).style(on ? 'action' : 'plain').tooltip(`${k} (${WEEKDAYS[dow]}) 넣기`)
        .color(on ? '#fff' : d.getMonth() !== m ? 'mute' : k === today ? 'link' : dow === 0 ? 'danger' : 'ink')
        .weight(on || k === today ? 'bold' : 'medium').opacity(d.getMonth() !== m ? 0.45 : 1)
        .frame({ width: '2.4rem', height: '2.4rem' }).padding(0).css({ justifySelf: 'center' })
        .attr('data-f', 'day').attr('data-day', k).attr('data-today', k === today).attr('data-on', on);
    };
    return VStack({ gap: 12 },
      HStack(Text(`${s.cur.getFullYear()}년 ${m + 1}월`).font('headline').attr('data-f', 'title'), Spacer(),
        pager(ui, (n) => set({ cur: addMonths(s.cur, n) }), () => set({ cur: dayStart(new Date()) }), ['이전 달 (PageUp)', '오늘로 (T)', '다음 달 (PageDown)'])),
      Grid({ columns: 7, gap: 2 }, weekdayRow(ui), monthDays(s.cur).map(cell)).attr('data-f', 'grid'),
      Toggle('시각도', s.withTime, (v) => { set({ withTime: v }); api.storage.set(TIME_KEY, v).catch(() => {}); }).attr('data-f', 'time').css({ alignSelf: 'center' }),
      Button(HStack({ gap: 6 }, Text(stampOf(s.cur, s.withTime)).attr('data-f', 'preview'), Text('넣기')), () => close(s.cur)).style('primary').cls('v-wide').attr('data-f', 'ok'),
    );
  }

  async function datepicker() {
    const caret = api.text.caret(); // 창이 포커스를 가져가니 쓰던 자리를 기억해요
    const withTime = !!(await api.storage.get(TIME_KEY).catch(() => false));
    let timeNow = withTime;
    const d = await ui.sheet({
      title: '날짜 넣기', cls: 'narrow',
      state: { cur: dayStart(new Date()), withTime },
      body: (s, set, close) => { timeNow = s.withTime; return body(s, set, close); },
      onKey: (e, s, set, close) => {
        if (e.isComposing || e.metaKey || e.ctrlKey || e.altKey) return false;
        const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
        if (step) { e.preventDefault(); set({ cur: addDays(s.cur, step) }); return true; }
        if (e.key === 'PageUp' || e.key === 'PageDown') { e.preventDefault(); set({ cur: addMonths(s.cur, (e.key === 'PageUp' ? -1 : 1) * (e.shiftKey ? 12 : 1)) }); return true; }
        if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); set({ cur: e.key === 'Home' ? new Date(s.cur.getFullYear(), s.cur.getMonth(), 1) : new Date(s.cur.getFullYear(), s.cur.getMonth() + 1, 0) }); return true; }
        if ('tTㅅ'.includes(e.key) && e.key.length === 1) { e.preventDefault(); set({ cur: dayStart(new Date()) }); return true; }
        if (e.key === 'Enter') { e.preventDefault(); close(s.cur); return true; }
        return false;
      },
    });
    if (!d) return;
    if (!(await put(api, caret, stampOf(d, timeNow)))) ui.toast('먼저 항목에 커서를 두세요', 2, true);
  }
  return { datepicker };
}

export default (api) => command(api, {
  name: 'datepicker', category: '서식', label: '날짜 넣기', preload: false, make,
  params: {
    date: { type: 'text', desc: '넣을 날짜 YYYY-MM-DD (기본 오늘) · 또는 +3 · -1처럼 오늘에서 며칠' },
    format: { one: ['date', 'datetime'], desc: 'date(날짜, 기본) · datetime(날짜와 지금 시각)' },
  },
  async perform(a, u, t, { date = '', format = 'date' }) { // 창 없이 (매크로 · AI)
    const v = String(date).trim(), rel = /^[+-]\d+$/.exec(v), abs = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(v);
    if (v && !rel && !abs) return { ok: false, message: 'date는 YYYY-MM-DD 또는 +3 · -1처럼 써 주세요' };
    const d = abs ? new Date(+abs[1], abs[2] - 1, +abs[3]) : addDays(dayStart(new Date()), rel ? +v : 0);
    const text = stampOf(d, format === 'datetime');
    return (await put(a, a.text.caret(), text)) ? `넣었어요: ${text}` : t.NO_TARGET;
  },
});
