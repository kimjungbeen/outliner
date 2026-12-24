// 날짜 있는 할 일 (due) — 맨 앞에 [ ](체크박스)가 있고 글에 날짜(YYYY-MM-DD)가 있는 항목을 D-day로 모아 보며 그 자리에서 체크해요.
//   세 묶음: 지난 일(D+3 · 오래된 것부터) · 오늘(D-Day) · 다가오는 일(D-2 · 가까운 것부터). 날짜가 없는 할 일은 빼요.
//   체크하면 바로 저장되고 창에는 그은 줄로 남아요 (다시 누르면 되돌려요). 글을 누르면 그 항목으로 가요.
// 값으로 바로: api.commands.perform('due', { upcoming }) → 목록 (읽기만)
import { command } from './_kit.js';
import { dayLabel } from '/kit/dates.js';
import { dayStart } from '/kit/format.js';

const TASK = /^\s*([-*+]\s+)?\[( |x|X)\](?=\s|$)\s?/; // 맨 앞의 체크박스 (화면의 체크박스와 같은 모양 — markdown.js TASK_RE)
const OPEN = '(?s)^\\s*([-*+]\\s+)?\\[ \\](?=\\s|$).*\\d{4}-\\d{2}-\\d{2}'; // 서버 검색용: 맨 앞이 [ ]이고 날짜가 있는 글
const DATE = /\b(\d{4})-(\d{2})-(\d{2})\b/;
const PAGE = 500, MAX = 3000;
const DAY = 86400000;
const GROUPS = [['past', '지난 일'], ['today', '오늘'], ['soon', '다가오는 일']];

const dateIn = (s) => { const m = DATE.exec(String(s ?? '')); return m ? `${m[1]}-${m[2]}-${m[3]}` : null; };
/** 'YYYY-MM-DD' → 오늘에서 며칠 (지났으면 양수) */
const daysAgo = (key, today) => { const [y, m, d] = key.split('-').map(Number); return Math.round((dayStart(today) - new Date(y, m - 1, d)) / DAY); };
/** 'D+3' · 'D-Day' · 'D-2' */
const dday = (ago) => (ago > 0 ? `D+${ago}` : ago < 0 ? `D${ago}` : 'D-Day');
/** 'YYYY-MM-DD' → '11월 5일 (목)' (올해가 아니면 연도도) */
const dateLabel = (key, now) => { const [y, m, d] = key.split('-').map(Number); return dayLabel(new Date(y, m - 1, d), { now }); };
/** 보여 줄 글: 체크 표시와 날짜를 떼요 */
const bodyOf = (s) => String(s).replace(TASK, '').replace(DATE, '').replace(/\s+/g, ' ').trim() || '(빈 할 일)';

/** 날짜 있는 할 일 → { groups: { past, today, soon: [{ key, ago, items }] }, cut } */
async function load(api) {
  const today = new Date(), hits = [];
  for (let after = null; hits.length < MAX;) {
    const r = await api.nodes.search(OPEN, { regex: true, limit: PAGE, after });
    if (r.error) throw new Error(r.error);
    hits.push(...(r.results || []));
    if (!r.more || !r.results?.length) break;
    after = r.results.at(-1).id;
  }
  const byDay = new Map();
  for (const h of hits) {
    const key = dateIn(h.content);
    if (!key) continue;
    if (!byDay.has(key)) byDay.set(key, []);
    byDay.get(key).push(h);
  }
  const days = [...byDay].sort(([a], [b]) => a.localeCompare(b)).map(([key, items]) => ({ key, ago: daysAgo(key, today), items }));
  return {
    groups: { past: days.filter((d) => d.ago > 0), today: days.filter((d) => !d.ago), soon: days.filter((d) => d.ago < 0) },
    cut: hits.length >= MAX,
  };
}

function make(api, ui) {
  const TONE = (ago) => (ago > 0 ? 'danger' : 'link'); // 지난 일만 빨갛게
  const { VStack, HStack, Text, Button, Checkbox, Toggle, Spacer, Spinner, Badge } = ui;

  /** 체크하기 · 풀기: 화면에 없는 항목도 서버에서 바로 고쳐요 */
  async function setDone(item, on) {
    await api.view.flush();
    const next = item.content.replace(TASK, (all) => all.replace(/\[( |x|X)\]/, on ? '[x]' : '[ ]'));
    const r = await api.nodes.apply([{ id: item.id, content: next }]);
    if (r?.error) throw new Error(r.error);
    item.content = next;
  }

  /** 할 일 한 줄: 체크 · 글(누르면 그 항목으로) · 날짜와 있는 곳 · D-day */
  const row = (d, item, s, set, close, today) => {
    const done = s.done.includes(item.id);
    const toggle = async (on) => {
      set({ done: on ? [...s.done, item.id] : s.done.filter((x) => x !== item.id) });
      try { await setDone(item, on); } catch (e) { ui.toast(`저장하지 못했어요: ${e.message}`, 4, true); set({ done: s.done }); }
    };
    const where = (item.path || []).slice(-2).map((p) => String(p.content).replace(/^\s*#{1,6}\s+/, '').replace(/\s+/g, ' ').trim() || '(빈 항목)').join(' › ');
    return HStack({ gap: 12 },
      Checkbox(done, toggle, done ? '되돌리기' : '했어요'),
      VStack({ gap: 1 },
        Text(bodyOf(item.content)).css(done ? { textDecoration: 'line-through', color: 'var(--v-mute)' } : {}),
        Text([dateLabel(d.key, today), where].filter(Boolean).join(' · ')).font('caption').lines(1).attr('data-f', 'day'),
      ).grow().css({ cursor: 'pointer' }).tooltip('그 항목으로 가기').attr('data-f', 'go').onTap(() => close({ go: item })),
      Badge(dday(d.ago)).weight('semibold').css({ fontVariantNumeric: 'tabular-nums' }).color(done ? 'mute' : TONE(d.ago)).tint(TONE(d.ago)).opacity(done ? 0.5 : 1).attr('data-f', 'dday'),
    ).padding({ x: 2, y: 7 }).attr('data-f', 'todo-row').key(`t${item.id}`);
  };

  async function due() {
    const upcoming = (await api.storage.get('upcoming').catch(() => null)) ?? true;
    const today = new Date();
    const picked = await ui.sheet({
      title: '날짜 있는 할 일',
      state: { loading: true, error: '', groups: null, cut: false, done: [], upcoming },
      task: async (s, set) => {
        try { const r = await load(api); set({ loading: false, groups: r.groups, cut: r.cut }); } catch (e) { set({ loading: false, error: e.message }); }
      },
      body: (s, set, close) => {
        const shown = s.groups ? GROUPS.filter(([k]) => k !== 'soon' || s.upcoming).map(([k, label]) => [k, label, s.groups[k]]).filter(([, , days]) => days.length) : [];
        const items = shown.flatMap(([, , days]) => days.flatMap((d) => d.items));
        const left = items.filter((i) => !s.done.includes(i.id)).length;
        return VStack({ gap: 10 },
          HStack({ gap: 8 },
            Text(s.loading ? '찾는 중…' : s.error ? '' : items.length ? `남은 일 ${left}개${s.cut ? ' (너무 많아 일부만)' : ''}` : '').font('caption').attr('data-f', 'count'),
            Spacer(),
            Toggle('다가오는 일', s.upcoming, (v) => { set({ upcoming: v }); api.storage.set('upcoming', v).catch(() => {}); }).attr('data-f', 'upcoming'),
          ),
          s.loading ? HStack({ justify: 'center' }, Spinner()).padding(24)
            : s.error ? Text(`찾지 못했어요: ${s.error}`).color('danger')
              : !items.length ? Text(s.upcoming ? '날짜 있는 할 일이 없어요' : '지난 할 일이 없어요').color('mute').align('center').padding(32).attr('data-f', 'empty')
                : VStack({ gap: 18 }, shown.map(([k, label, days]) => VStack({ gap: 2 },
                  Text(label).font('headline').attr('data-f', `group-${k}`),
                  days.flatMap((d) => d.items.map((item) => row(d, item, s, set, close, today))),
                ).key(k))).scroll('60vh'),
          Button('닫기', () => close(null)).cls('v-wide'),
        );
      },
    });
    if (picked?.go) { await api.view.goTo(picked.go); setTimeout(() => api.view.highlight([picked.go.id]), 600); }
  }

  return { due };
}

export default (api) => command(api, {
  name: 'due', category: '보기', preload: false,
  label: '날짜 있는 할 일',
  params: { upcoming: { type: 'boolean', desc: '다가오는 일도 넣으면 true (기본 true)' } },
  risk: 'read',
  examples: [{ say: '밀린 할 일 보여 줘', args: { upcoming: false } }, { say: '다가오는 할 일 알려 줘', args: {} }],
  async perform(api, ui, t, { upcoming = true }) {
    const { groups, cut } = await load(api);
    const lines = GROUPS.filter(([k]) => k !== 'soon' || upcoming)
      .flatMap(([k, label]) => (groups[k].length ? [`${label}:`, ...groups[k].map((d) => `${dday(d.ago)} ${d.key}: ${d.items.map((i) => bodyOf(i.content)).join(' · ')}`)] : []));
    return lines.length ? `${lines.join('\n')}${cut ? '\n(너무 많아 일부만)' : ''}` : '날짜 있는 할 일이 없어요';
  },
  make,
});
