// 달력 (calendar): 월간 · 주간 · 일간(하루) 보기. 날짜(YYYY-MM-DD)가 적힌 항목들을 그 날짜 칸에 보여주고, 항목을 누르면 그 항목 안으로 줌인해요.
// 좁은 화면(휴대폰): 월간은 점으로 — 날짜를 누르면 아래에 그날 항목 · 주간은 날마다 한 줄씩. 복습 카드(review)는 '복습 · 질문'으로 다음 복습 날에.
// 검색은 서버(전문 검색 인덱스)로 해서 항목이 수십만 개여도 그 달 것만 빠르게 가져와요. 칸을 넘치는 항목은 칸 안에서 스크롤해요.
import { command } from './_kit.js';
import { pager, weekdayRow } from './_date.js';
import { WEEKDAYS, dayLabel, monthDays, weekDays } from '/kit/dates.js';
import { addDays, dayStart, pad2, ymd } from '/kit/format.js';
import { readLocal, writeLocal } from '/kit/local.js';
const VIEWS = [['month', '월간'], ['week', '주간'], ['day', '일간']]; // 일간 = 하루 ('오늘' 버튼은 오늘 날짜로)
const VIEW_KEY = 'wfx.cal.view';

function make(api, ui, t) {
  const { VStack, HStack, Grid, Text, IconButton, Segmented, Chip, Dot, Spacer, Toggle } = ui;
  const narrow = () => innerWidth < 640;
  const isToday = (d) => ymd(d) === ymd(new Date());
  const savedView = () => readLocal(VIEW_KEY) || 'month'; // 마지막에 본 보기로 열어요

  /** 칸에 보여 줄 글: 체크박스는 화면처럼 상자로 · 제목 기호는 빼고 한 줄로 */
  const plain = (t) => String(t).replace(/^\s*(?:[-*+]\s+)?\[( |x)\](?=\s|$)/i, (_, x) => (x === ' ' ? '☐' : '☑')).replace(/^\s*#{1,6}\s+/, '').replace(/\s+/g, ' ').trim();
  async function loadMonth(y, m, inScope) { // 그 달 날짜가 적힌 항목들 → { 'YYYY-MM-DD': [{id, text}] }
    const q = `${y}-${pad2(m + 1)}-`;
    const r = await api.nodes.search(q, { limit: 500, scope: inScope ? api.view.zoomId() : null });
    const map = {}, re = /\b\d{4}-\d{2}-\d{2}\b/g;
    for (const h of r.results || []) {
      const [card, f] = (h.path || []).slice(-2);
      if (f?.content.trim() === '.fsrs') { // 복습 기록 줄: 다음 복습 날(due)만 그 카드로, 나머지(last_review …)는 빼요
        const d = /^\s*due:\s*(\d{4}-\d{2}-\d{2})/.exec(h.content)?.[1];
        if (d?.startsWith(q) && !/^\s*$/.test(card.content)) (map[d] ??= []).push({ id: card.id, text: `복습 · ${plain(card.content)}` });
        continue;
      }
      const dates = new Set(h.content.match(re) || []);
      const label = plain(h.content.replace(re, '')) || h.content, done = label.startsWith('☑');
      for (const d of dates) if (d.startsWith(q)) (map[d] ??= []).push({ id: h.id, text: label, done });
    }
    return { map, more: !!r.more };
  }
  /** 보이는 날짜들: 월간은 그 달(앞뒤 빈칸 포함, 주 단위) · 주간은 일요일부터 7일 · 일간은 하루 */
  const daysOf = (s) => (s.view === 'month' ? monthDays(s.cur) : s.view === 'week' ? weekDays(s.cur) : [dayStart(s.cur)]);
  function titleOf(s, small) { // 좁으면 올해의 연도는 빼요 (주간 · 일간)
    const y = s.cur.getFullYear();
    if (s.view === 'month') return `${y}년 ${s.cur.getMonth() + 1}월`;
    if (s.view === 'day') return dayLabel(s.cur, { year: small ? 'auto' : true });
    const [a, b] = [daysOf(s)[0], daysOf(s)[6]];
    return `${small && y === new Date().getFullYear() ? '' : `${a.getFullYear()}년 `}${a.getMonth() + 1}월 ${a.getDate()}–${b.getMonth() !== a.getMonth() ? `${b.getMonth() + 1}월 ` : ''}${b.getDate()}일`;
  }
  /** 여러 날짜에 걸친 항목들 (주간은 두 달에 걸칠 수 있어요) — 다 불러오면 set */
  let token = 0;
  async function load(s, set) {
    const my = ++token, days = s.view === 'month' ? [s.cur] : daysOf(s);
    const months = [...new Set(days.map((d) => `${d.getFullYear()}-${d.getMonth()}`))];
    const out = { map: {}, more: false };
    try {
      for (const r of await Promise.all(months.map((k) => { const [y, m] = k.split('-').map(Number); return loadMonth(y, m, s.inScope); }))) { Object.assign(out.map, r.map); out.more ||= r.more; }
    } catch { /* 불러오지 못해도 달력은 보여줘요 */ }
    for (const list of Object.values(out.map)) list.sort((a, b) => a.id - b.id); // 칸 안은 만든 순서대로
    if (my === token) set({ map: out.map, more: out.more });
  }
  const move = (s, set, d) => { set({ cur: s.view === 'month' ? new Date(s.cur.getFullYear(), s.cur.getMonth() + d, 1) : addDays(s.cur, d * (s.view === 'week' ? 7 : 1)) }); load(s, set); }; // ◀ ▶
  const setView = (s, set, v) => { writeLocal(VIEW_KEY, v); set({ view: v }); load(s, set); };
  const open = (close, id) => { close(); api.view.zoomTo(id); };
  async function today(s, set, close) { // 한 번: 오늘이 보이게 · 이미 오늘이면: 오늘 날짜(YYYY-MM-DD) 항목으로 (예전 today)
    const d = dayStart(new Date());
    if (+s.cur !== +d) { set({ cur: d }); return load(s, set); }
    const q = d.toLocaleDateString('sv-SE'), r = await api.nodes.search(q, { limit: 100 });
    const hit = r.results?.find((h) => h.content.trim() === q) ?? r.results?.find((h) => h.content.trim().startsWith(q)) ?? r.results?.[0];
    if (!hit) return ui.toast(`오늘 날짜(${q}) 항목이 없어요`, 2.5, true);
    open(close, hit.id);
  }

  /** 항목 하나 — 끝낸 할 일은 흐리게 */
  const chip = (close, it) => { const c = Chip(it.text, () => open(close, it.id)).tint().attr('data-f', 'item'); return it.done ? c.color('mute').opacity(0.8) : c; };
  /** 하루의 항목들을 글 전체로 */
  const dayList = (close, list) => (list.length ? list.map((it) => chip(close, it).cls('v-wrap').font('body').padding({ x: 14, y: 10 }).radius('md'))
    : [Text('이 날짜가 적힌 항목이 없어요').font('callout').color('mute').align('center').padding(32)]);
  /** 날짜 숫자 — 오늘은 파란 동그라미 · on: 고른 날(좁은 화면) */
  const dayNum = (d, on = false) => {
    const n = Text(String(d.getDate())).font('callout').bold().align('center').frame({ minWidth: '1.7rem' }).css({ lineHeight: '1.7rem', flex: 'none' }).radius('pill');
    if (isToday(d)) n.background('link').color('#fff'); else if (on) n.background('fill'); else if (d.getDay() === 0) n.color('danger');
    return n;
  };
  const LINE = '1px solid var(--v-line)'; // 주와 주 사이에만 줄
  /** 날짜 칸 하나: 숫자(누르면 그날 보기) · 개수 · 항목들(넘치면 칸 안에서 스크롤) */
  const cell = (s, set, close, d) => {
    const list = s.map[ymd(d)] || [];
    return VStack({ gap: 4 },
      HStack(dayNum(d).tooltip('이 날 보기').onTap(() => { set({ cur: d }); setView(s, set, 'day'); }).css({ cursor: 'pointer' }),
        Spacer(), list.length > 2 && Text(`${list.length}개`).font('caption').attr('data-f', 'cnt')), // 칸을 넘칠 만큼 많으면 개수
      VStack({ gap: 3 }, list.map((it) => { const c = chip(close, it); return s.view === 'week' ? c.cls('v-wrap') : c; })).scroll().fill(),
    ).padding({ x: 5, y: 5 }).css({ borderTop: LINE }).attr('data-f', 'cell').attr('data-today', isToday(d));
  };
  /** 좁은 화면의 월간 칸: 숫자와 점만 — 누르면 아래에 그날 항목 */
  const dotCell = (s, set, d) => {
    const list = s.map[ymd(d)] || [], on = ymd(d) === ymd(s.cur);
    return VStack({ gap: 3, align: 'center' }, dayNum(d, on),
      HStack({ gap: 3, justify: 'center' }, list.slice(0, 3).map(() => Dot('link').frame({ width: 5, height: 5 }))).frame({ height: 5 }),
    ).padding({ y: 6 }).css({ borderTop: LINE, cursor: 'pointer' }).onTap(() => set({ cur: d })).label(`${dayLabel(d)} ${list.length}개`)
      .attr('data-f', 'cell').attr('data-today', isToday(d)).attr('data-on', on);
  };

  function body(s, set, close) {
    const days = daysOf(s), m = s.cur.getMonth(), small = narrow(), of = (d) => s.map[ymd(d)] || [];
    const title = Text(titleOf(s, small)).weight('bold').css({ fontSize: small ? '1.15rem' : '1.4rem', letterSpacing: '-.015em' }).attr('data-f', 'title');
    const nav = pager(ui, (n) => move(s, set, n), () => today(s, set, close), ['이전 (← · PageUp)', '오늘로 · 이미 오늘이면 오늘 날짜 항목으로 가요', '다음 (→ · PageDown)']);
    const views = Segmented(VIEWS, s.view, (v) => setView(s, set, v)).css({ alignSelf: 'center' });
    const scope = api.view.zoomId() != null && Toggle('이 항목 안만', s.inScope, (v) => { set({ inScope: v }); load(s, set); }).attr('data-f', 'scope');
    const x = IconButton('close', () => close(), '닫기 (Esc)');
    const head = [
      small ? [HStack({ gap: 4 }, title, Spacer(), nav, x), HStack({ gap: 12 }, views, Spacer(), scope)]
        : HStack({ gap: 12 }, title, nav, Spacer(), scope, views, x),
      s.more && Text('항목이 너무 많아 일부만 보여요').font('caption'),
    ];
    const page = (...kids) => VStack({ gap: 12 }, head, ...kids).fill().attr('data-f', 'cal');
    const list = (...kids) => VStack({ gap: 6 }, ...kids).scroll().fill();
    if (s.view === 'day') return page(list(dayList(close, of(days[0]))));
    if (small && s.view === 'week') { // 좁으면 일곱 칸 대신 날마다 한 줄씩
      return page(list(days.map((d) => HStack({ gap: 10, align: 'top' },
        VStack({ gap: 0, align: 'center' }, Text(WEEKDAYS[d.getDay()]).font('caption'), dayNum(d)).css({ flex: 'none' }),
        VStack({ gap: 4 }, of(d).map((it) => chip(close, it).cls('v-wrap').padding({ x: 10, y: 7 }))).grow(),
      ).padding({ y: 8 }).css({ borderTop: LINE, minHeight: '3.6rem', flex: 'none' }).attr('data-f', 'cell').attr('data-today', isToday(d)))));
    }
    const grid = Grid({ columns: 7, gap: 0, rows: small ? null : `auto repeat(${days.length / 7}, minmax(0, 1fr))` }, weekdayRow(ui),
      days.map((d) => (s.view === 'month' && d.getMonth() !== m ? VStack().css({ borderTop: LINE }) : small ? dotCell(s, set, d) : cell(s, set, close, d)))).attr('data-f', 'grid');
    return small ? page(grid, Text(dayLabel(s.cur)).font('headline').padding({ top: 4 }).attr('data-f', 'picked'), list(dayList(close, of(s.cur)))) : page(grid.fill());
  }

  return {
    /** 창 없이: 그 달(YYYY-MM) · 그날(YYYY-MM-DD)의 항목들 */
    async listDate(date) {
      const m = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/.exec(String(date).trim());
      if (!m) return { ok: false, message: 'date는 YYYY-MM 또는 YYYY-MM-DD예요' };
      const { map } = await loadMonth(+m[1], +m[2] - 1, false);
      const days = Object.keys(map).filter((d) => !m[3] || d === date.trim()).sort();
      return days.length ? days.map((d) => `${d}: ${map[d].map((x) => x.text.slice(0, 60)).join(' · ')}`).join('\n') : '그 날짜의 항목이 없어요';
    },
    calendar() { // 예전 sc
      let redraw = null; // 화면을 돌리거나 너비를 바꾸면 그 너비의 모양으로
      const p = ui.sheet({
        size: 'full',
        state: { cur: dayStart(new Date()), view: savedView(), inScope: false, map: {}, more: false },
        task: (s, set) => { redraw = () => set({}); addEventListener('resize', redraw); return load(s, set); },
        body,
        onKey: (e, s, set) => {
          if (e.isComposing) return false;
          const typing = e.target.closest?.('input, textarea');
          if (e.key === 'PageUp' || (e.key === 'ArrowLeft' && !typing)) { e.preventDefault(); move(s, set, -1); return true; }
          if (e.key === 'PageDown' || (e.key === 'ArrowRight' && !typing)) { e.preventDefault(); move(s, set, 1); return true; }
          return false;
        },
      });
      return p.finally(() => removeEventListener('resize', redraw));
    },
  };
}

export default (api) => command(api, { name: 'calendar', category: '보기', risk: 'read', params: { date: { type: 'text', required: true, desc: 'YYYY-MM 또는 YYYY-MM-DD' } }, perform: (a, u, t, { date }) => make(a, u, t).listDate(date), label: '달력', keys: 'Alt+S', make });
