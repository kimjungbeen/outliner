// 간격 반복 복습: FSRS-5 — review 하나로 (예전 rv · dt)
//   무엇을 복습하나: ① 고른 항목이 있으면 그 항목들 ② 없으면 줌인한 항목과 하위에서(홈이면 전체에서) 밀린 카드를 오래 밀린 순으로
//   (홈에서는 묻지 않고 바로 전체 복습 — 밀린 카드가 하나도 없을 때만 커서 항목을 복습할지 물어요)
//   ③ 줌인한 화면에 밀린 카드가 없으면 그 항목 자신 (처음 카드로 만들 때도). 카드가 이어서 떠요 — 질문 → 답 보기(Space) → 1~4 → 다음 카드, Esc는 그만
//   메모장: 카드마다 떠올린 답을 적는 칸 (M · ⌘Enter 답 보기 · Esc 나오기) — 답을 보면 내 답 | 답 나란히 놓고 채점. 저장은 안 해요
// 복습 정보는 항목 아래 ".fsrs" 자식 항목에 "difficulty: 5.1" 같은 줄로 저장돼요.
// 시각은 초까지 ("last_review: 2026-10-15 14:03:27") — 지난 시간을 초 단위로 재서 기억 확률을 계산해요. 예전의 날짜만 있는 기록도 읽어요(그날 0시로).
import { command } from './_kit.js';
import { hms, ymd } from '/kit/format.js';
const W = [0.4072, 1.1829, 3.1262, 15.4722, 7.2102, 0.5316, 1.0651, 0.0234, 1.616,
  0.1544, 1.0824, 1.9813, 0.0953, 0.2975, 2.2042, 0.2407, 2.9466, 0.5034, 0.6567];
const DECAY = -0.5;
const FACTOR = 19 / 81;
const DEFAULT_RETENTION = 0.9;

const GRADE = ['danger', 'warn', 'link', 'ok']; // 다시 · 어려움 · 좋음 · 쉬움의 색

const clamp = (x, lo, hi) => Math.min(Math.max(x, lo), hi);
const initStability = (g) => Math.max(W[g - 1], 0.1);
const initDifficulty = (g) => clamp(W[4] - Math.exp(W[5] * (g - 1)) + 1, 1, 10);
const meanReversion = (init, cur) => W[7] * init + (1 - W[7]) * cur;
function nextDifficulty(d, g) {
  const damped = (-W[6] * (g - 3) * (10 - d)) / 9;
  return clamp(meanReversion(initDifficulty(4), d + damped), 1, 10);
}
const forgettingCurve = (t, s) => Math.pow(1 + (FACTOR * t) / s, DECAY);
function nextRecallStability(d, s, r, g) {
  const hardPenalty = g === 2 ? W[15] : 1;
  const easyBonus = g === 4 ? W[16] : 1;
  return s * (1 + Math.exp(W[8]) * (11 - d) * Math.pow(s, -W[9]) * (Math.exp((1 - r) * W[10]) - 1) * hardPenalty * easyBonus);
}
const nextForgetStability = (d, s, r) => W[11] * Math.pow(d, -W[12]) * (Math.pow(s + 1, W[13]) - 1) * Math.exp((1 - r) * W[14]);
// 간격은 반올림하지 않아요 (일 단위 소수, 예: 0.41일 ≈ 9.8시간) — 하루보다 짧은 Again도 FSRS가 계산한 그대로. 최소 1분
const nextIntervalDays = (s, retention) => Math.max(1 / 1440, (s / FACTOR) * (Math.pow(retention, 1 / DECAY) - 1));
/** 간격(일, 소수) → "35분" · "9.8시간" · "3일" · "2개월" · "1.2년" */
function fmtInterval(days) {
  const min = days * 1440;
  if (min < 60) return `${Math.max(1, Math.round(min))}분`;
  if (days < 1) { const h = min / 60; return `${h < 10 ? h.toFixed(1).replace(/\.0$/, '') : Math.round(h)}시간`; }
  if (days < 31) return `${days < 10 ? days.toFixed(1).replace(/\.0$/, '') : Math.round(days)}일`;
  if (days < 365) return `${Math.round(days / 30)}개월`;
  return `${(days / 365).toFixed(1)}년`;
}
// FSRS-5: 하루가 안 지나 다시 복습하면(같은 날 복습) 기억 확률 대신 이 식으로 안정도를 바꿔요
const nextShortTermStability = (s, g) => s * Math.exp(W[17] * (g - 3 + W[18]));

const DAY_MS = 86400000;
const fmtDateTime = (d) => `${ymd(d)} ${hms(d)}`;
/** "2026-10-15 14:03:27" · "2026-10-15T14:03" · "2026-10-15"(그날 0시) → 이 컴퓨터 시간대의 Date. 형식이 아니면 null */
function parseTime(str) {
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?/.exec(String(str ?? '').trim());
  return m ? new Date(+m[1], m[2] - 1, +m[3], +(m[4] ?? 0), +(m[5] ?? 0), +(m[6] ?? 0)) : null;
}
/** 지난 시간(일, 초 단위까지의 소수) → 다음 복습 상태 { d, st }. s가 없으면 첫 복습 */
function schedule(s, rating, elapsedDays) {
  if (!s) return { d: initDifficulty(rating), st: initStability(rating) };
  const d = nextDifficulty(s.difficulty, rating);
  if (elapsedDays < 1) return { d, st: nextShortTermStability(s.stability, rating) };
  const r = forgettingCurve(elapsedDays, s.stability);
  return { d, st: rating === 1 ? nextForgetStability(d, s.stability, r) : nextRecallStability(d, s.stability, r, rating) };
}

export { W, initDifficulty, initStability, nextDifficulty, nextRecallStability, nextForgetStability, nextShortTermStability, nextIntervalDays, fmtInterval, forgettingCurve, parseTime, fmtDateTime, schedule };

function make(api, ui, t) {
  const { kids } = t;
  const fsrsOf = (id) => kids(id).find((c) => c.content.trim() === '.fsrs');
  const fsrsLoaded = async (id) => { // .fsrs는 보통 접혀 있어 안의 줄이 아직 안 불러와져 있어요 → 그 아래만 불러와요 (안 하면 기존 줄을 못 찾아 매번 새로 붙었어요)
    let f = fsrsOf(id);
    if (!f && api.nodes.get(id)?.hk) { await api.nodes.loadSubtree(id); f = fsrsOf(id); } // 자식이 아주 많아 첫 쪽에 없으면
    if (f) await api.nodes.loadSubtree(f.id);
    return f;
  };
  const fieldOf = (node, key) => {
    const c = kids(node.id).find((x) => x.content.trim().startsWith(key + ':'));
    return c ? c.content.trim().slice(key.length + 1).trim() : null;
  };
  const dueOf = (n) => {
    const f = fsrsOf(n.id);
    return f ? fieldOf(f, 'due') : null;
  };

  // 복습 카드: 질문(항목 글)만 보여주고, '답 보기'(Space)를 누르면 하위 항목(답)을 펼쳐요. 뒤 화면은 흐려서 답을 미리 못 봐요.
  // 답을 본 뒤 Again · Hard · Good · Easy (1 · 2 · 3 · 4) → 고른 번호(0부터) / 취소(Esc) → null
  async function askCard(cur, answer, grades, info = null) { // grades: [이름, 다음 복습까지] 네 개 · info: { idx, total, go } — 이어서 복습할 때 몇 번째인지
    const { VStack, HStack, Grid, Text, Button, Meter } = ui;
    const rows = []; // 답을 들여쓰기 그대로 (너무 길면 200줄까지)
    (function list(nodes, depth) {
      for (const n of nodes) {
        if (rows.length >= 200) return;
        rows.push({ depth, mark: '•', text: n.content });
        list(kids(n.id).filter((c) => c.content.trim() !== '.fsrs'), depth + 1);
      }
    })(answer, 0);
    const many = info?.total > 1;
    const title = many ? `복습 · ${info.idx} / ${info.total}` : '복습';
    const answerView = () => (rows.length ? VStack({ gap: 6 }, rows.map((r, k) => HStack({ gap: 8, align: 'top' }, Text('•').color('mute'), ui.Content(r.text).grow()).css({ paddingLeft: `${r.depth * 1.3}em` }).key(`a${k}`))) : Text('하위 항목(답)이 없어요').font('caption')).scroll('60vh').attr('data-f', 'a');
    const memo = (s, set) => ui.TextField(s.memo, (v) => set({ memo: v }), { multiline: true, rows: 2, placeholder: '떠올린 답 적어 보기' })
      .css({ fontFamily: 'inherit', fieldSizing: 'content', minHeight: '3.6em', maxHeight: '40vh', resize: 'none', fontSize: 'var(--v-fs-md)', padding: '.8rem 1rem' }).label('메모장').attr('data-f', 'memo').attr('autocomplete', 'off');
    const answerBox = () => VStack(answerView()).tint().radius('md').padding({ x: 16, y: 13 });
    const side = (label, v) => VStack({ gap: 6 }, Text(label).font('caption'), v).css({ flex: '1 1 14em', minWidth: 0 });
    const show = (s, set) => set({ shown: true, wrote: !!s.memo.trim() }); // wrote: 답을 볼 때 적어 둔 것이 있었는지 (본 뒤 지워도 칸은 그대로)
    return ui.sheet({
      title, blur: true, cls: 'ui-review', state: { shown: false, wrote: false, memo: '' }, // 뒤 화면은 흐려서 답을 미리 못 봐요
      onKey: (e, s, set, close) => {
        if (e.target?.closest?.('[data-f=memo]')) { // 메모장에 쓰는 중: 글자는 그대로 쓰여요 · ⌘Enter 답 보기 · Esc는 메모장에서 나오기만 (한 번 더 Esc = 그만)
          if (e.isComposing) return false;
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); e.target.blur(); if (!s.shown) show(s, set); return true; }
          if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); const b = e.target.closest('.ui-review')?.querySelector('[data-autofocus], button'); if (b) b.focus(); else e.target.blur(); return true; }
          return false;
        }
        if (e.isComposing || e.metaKey || e.ctrlKey || e.altKey) return false;
        if ('mMㅡ'.includes(e.key)) { const m = e.target?.closest?.('.ui-review')?.querySelector('[data-f=memo]'); if (m) { e.preventDefault(); m.focus(); return true; } }
        if ((e.key === ' ' || e.key === 'Enter') && !s.shown) { e.preventDefault(); show(s, set); return true; }
        if (/^[1-4]$/.test(e.key) && s.shown) { e.preventDefault(); close(+e.key - 1); return true; }
        if (info?.go && 'gGㅎ'.includes(e.key)) { e.preventDefault(); close('go'); return true; }
        return false;
      },
      body: (s, set, close) => VStack({ gap: 18 },
        many && Meter(info.idx / info.total).cls('v-action').frame({ height: 4 }).attr('data-f', 'progress'),
        ui.Content(cur.content || '(빈 항목)').css({ fontSize: '1.45rem', fontWeight: '700', lineHeight: '1.4', letterSpacing: '-.015em', wordBreak: 'keep-all' }).padding({ y: 8 }).attr('data-f', 'q'), // 마크다운 · 이미지 · 영상도 앱처럼
        // 메모장: 떠올린 답을 적어 두고, 답을 본 뒤 나란히 놓고 채점해요 (안 적었으면 답만). 카드마다 새로 · 저장은 안 해요
        !s.shown ? memo(s, set)
          : s.wrote ? HStack({ gap: 12, align: 'top', wrap: true }, side('내 답', memo(s, set)), side('답', answerBox())) // 좁은 화면에선 위아래로
            : answerBox(),
        s.shown
          ? VStack({ gap: 10 }, Text('얼마나 잘 떠올렸나요?').font('callout').color('mute').align('center').attr('data-f', 'guide'),
              Grid({ columns: 4, gap: 8 }, grades.map(([name, next], k) => Button(VStack({ gap: 1, align: 'center' }, Text(name).color(`color-mix(in srgb, var(--v-${GRADE[k]}) 75%, var(--v-ink))`), Text(next).font('caption').weight('regular')), () => close(k))
                .tint(GRADE[k]).radius('md').padding({ x: 4, y: 10 }).tooltip(`${name} (${k + 1})`).autofocus(k === 2))))
          : VStack({ gap: 6, align: 'center' }, Button('답 보기', () => show(s, set)).style('primary').cls('v-wide').tooltip('Space').autofocus(),
              info?.go && Button('항목으로 가기', () => close('go')).style('plain').size('sm').tooltip('복습을 멈추고 이 항목이 있는 곳으로 (G)')), // 하위: 화면은 그대로 두고 복습만, 원하면 그 항목으로
      ),
    });
  }

  // 항목 하나를 복습하고 다음 복습일을 기록 → 다음 복습 시각 (그만두면 null). info: 이어서 복습할 때 몇 번째인지
  async function review(card, info = null, given = null) { // given: 창 없이 매길 점수 (0 Again ~ 3 Easy) // card: 항목 id, 또는 안 불러온 카드 { id, content }
      const curId = typeof card === 'object' ? card.id : card;
      const cur = api.nodes.get(curId) ?? (typeof card === 'object' ? card : null);
      if (!cur) return null;
      if (!api.nodes.get(curId)) await api.nodes.loadSubtree(curId); // 안 불러온 카드 — 하위(.fsrs · 답)를 먼저
      await api.view.flush?.();
      const fsrs = await fsrsLoaded(curId);

      const s = { difficulty: null, stability: null, reps: 0, lapses: 0, last_review: null, retention: DEFAULT_RETENTION };
      if (fsrs) {
        const num = (k, parse) => { const v = fieldOf(fsrs, k); return v === null ? null : parse(v); };
        s.difficulty = num('difficulty', parseFloat);
        s.stability = num('stability', parseFloat);
        s.reps = num('reps', (v) => parseInt(v, 10)) ?? 0;
        s.lapses = num('lapses', (v) => parseInt(v, 10)) ?? 0;
        s.last_review = fieldOf(fsrs, 'last_review');
        const ret = num('retention', parseFloat);
        if (ret !== null && !isNaN(ret)) s.retention = ret;
      }

      const names = ['다시', '어려움', '좋음', '쉬움'];
      const now0 = new Date();
      const first0 = s.reps === 0 || s.stability === null || s.difficulty === null || isNaN(s.stability) || isNaN(s.difficulty);
      const gap = Math.max(0, (now0 - (parseTime(s.last_review) ?? now0)) / DAY_MS);
      const nextLabel = (g) => fmtInterval(nextIntervalDays(schedule(first0 ? null : s, g, gap).st, s.retention));
      await api.nodes.loadSubtree(curId); // 답 = 하위 항목들 (.fsrs 빼고)
      const pick = given ?? await askCard(cur, kids(curId).filter((c) => c.content.trim() !== '.fsrs'), names.map((nm, k) => [nm, nextLabel(k + 1)]), info);
      if (pick === null || pick === 'go') return pick;
      const rating = pick + 1;

      const now = new Date();
      const first = s.reps === 0 || s.stability === null || s.difficulty === null || isNaN(s.stability) || isNaN(s.difficulty);
      const last = parseTime(s.last_review) ?? now;
      const elapsedDays = Math.max(0, (now - last) / DAY_MS); // 초 단위까지 (예: 1.4237일)
      const { d, st } = schedule(first ? null : s, rating, elapsedDays);
      const reps = s.reps + 1;
      const lapses = s.lapses + (rating === 1 ? 1 : 0);
      const intervalDays = nextIntervalDays(st, s.retention);
      const due = new Date(now.getTime() + intervalDays * DAY_MS); // 복습한 시각에서 정확히 그만큼 뒤 (초 단위)

      const entries = [
        ['difficulty', d.toFixed(4)], ['stability', st.toFixed(4)], ['reps', reps], ['lapses', lapses],
        ['retention', s.retention], ['last_review', fmtDateTime(now)], ['due', fmtDateTime(due)], ['interval_days', intervalDays.toFixed(4)],
        ['elapsed_days', first ? 0 : elapsedDays.toFixed(4)],
      ];
      let nodeId = fsrs?.id;
      if (nodeId === undefined) nodeId = await api.nodes.create(curId, 0, '.fsrs');
      const existing = fsrs ? kids(nodeId) : [];
      const ops = [], fresh = [];
      for (const [k, v] of entries) {
        const same = existing.filter((x) => x.content.trim().startsWith(k + ':'));
        if (same.length) {
          ops.push({ id: same[0].id, content: `${k}: ${v}` });
          for (const dup of same.slice(1)) ops.push({ id: dup.id, delete: true }); // 예전 버그로 쌓인 같은 줄은 정리해요 (맨 위 = 가장 최근 값만 남김)
        } else fresh.push({ depth: 0, text: `${k}: ${v}` });
      }
      if (ops.length) await api.nodes.apply(ops, { refresh: false });
      if (fresh.length) await api.nodes.importItems(nodeId, existing.length, fresh);
      if (!info || info.total === 1) { await api.view.refresh(); ui.toast(`다음 복습은 ${fmtInterval(intervalDays)} 뒤예요`, 3); }
      return due;
  }

  const isCard = (n) => !!n && n.content.trim() !== '.fsrs' && api.nodes.get(n.parent_id)?.content.trim() !== '.fsrs'; // .fsrs와 그 안의 줄은 카드가 아니에요
  const when = (d) => fmtDateTime(d).slice(0, 16);

  // 밀린 카드 찾기 — 'due:' 줄을 서버의 색인으로 찾아요 (안 불러온 곳까지 · 정규식은 글을 모두 훑어 느려요). 경로 = [… 카드, .fsrs] → { card: { id, content }, d }
  async function dueCards(scope = null) {
    const out = [];
    for (let after = null; ;) {
      const r = await api.nodes.search('"due:"', { scope, limit: 500, after });
      for (const h of r.results || []) {
        const [card, f] = h.path.slice(-2), parent = h.path.at(-3);
        if (f?.content.trim() !== '.fsrs' || !card) continue;
        const line = h.content.trim(), d = line.startsWith('due:') ? parseTime(line.slice(4)) : null;
        if (d) out.push({ card: { ...card, parent_id: parent?.id ?? null }, d });
      }
      if (!r.more || !r.results?.length) break;
      after = r.results.at(-1).id;
    }
    return out;
  }

  const RATINGS = ['again', 'hard', 'good', 'easy'];
  return {
    /** 창 없이: due(밀린 카드 보기) · rate(고른 · 커서 항목에 점수) */
    async reviewWith({ action = 'due', rating }) {
      if (action === 'due') {
        const now = new Date(), list = (await dueCards(api.view.zoomId())).filter((x) => x.d <= now).sort((a, b) => a.d - b.d);
        return list.length ? `밀린 카드 ${list.length}개:\n${list.slice(0, 20).map((x) => `- ${String(x.card.content).slice(0, 80)} (${when(x.d)})`).join('\n')}` : '지금 복습할 카드가 없어요';
      }
      const k = RATINGS.indexOf(rating);
      if (k < 0) return { ok: false, message: `rating은 ${RATINGS.join(' · ')} 중 하나예요` };
      const cards = t.targets().filter(isCard);
      if (!cards.length) return t.NO_TARGET;
      const dues = [];
      for (const n of cards) dues.push(await review(n.id, { idx: 1, total: 2 }, k)); // total 2: 알림은 여기서 모아요
      await api.view.refresh();
      return `${cards.length}개 카드에 ${rating}을 매겼어요 · 다음 복습 ${when(dues[0])}`;
    },
    async review() {
      const here = api.view.zoomId(), now = new Date();
      const sel = api.view.selection().map((id) => api.nodes.get(id)).filter(isCard);
      const cur = api.view.cursorId(), curNode = cur != null && cur !== here ? api.nodes.get(cur) : null; // 제목의 커서 = 줌인한 항목
      let mine = sel.length ? sel : isCard(curNode) ? [curNode] : here !== null ? [api.nodes.get(here)].filter(isCard) : [];
      const due = (list) => list.filter((x) => x.d <= now).sort((a, b) => a.d - b.d);
      const under = await dueCards(here); // 줌인한 항목과 그 아래 · 홈(null)이면 전체
      const dueUnder = due(under);
      if (here === null && !sel.length && dueUnder.length) mine = []; // 홈: 바로 전체 복습
      const short = (n) => { const c = (n.content || '(빈 항목)').trim(); return c.length > 18 ? c.slice(0, 18) + '…' : c; };
      // 고를 것이 하나뿐이면 묻지 않고 바로. 카드는 있는데 밀린 것이 없으면 언제 다시인지 알려 주고 물어요
      const opts = [], later = under.filter((x) => x.d > now).sort((a, b) => a.d - b.d)[0];
      if (dueUnder.length) opts.push({ label: `밀린 카드 ${dueUnder.length}개`, value: 'sub' });
      if (mine.length) opts.push({ label: mine.length > 1 ? `고른 항목 ${mine.length}개` : `이 항목 · ${short(mine[0])}`, value: 'here' });
      if (!opts.length) return ui.toast(later ? `지금 복습할 카드가 없어요 · 다음 복습 ${when(later.d)}` : '복습할 항목에 커서를 두세요', 4);
      const def = mine.length && (sel.length || curNode || !dueUnder.length) ? 'here' : 'sub'; // Enter = 커서·고른 항목 > 줌인한 곳
      opts.forEach((o) => { if (o.value === def) o.primary = true; });
      const ask = opts.length > 1 || (later && !dueUnder.length && !sel.length);
      const pickScope = !ask ? opts[0].value : await ui.choose('복습', dueUnder.length ? '무엇을 복습할까요?' : `밀린 카드가 없어요 · 다음 복습 ${when(later.d)}`, [...opts, { label: '취소', value: null }]);
      if (!pickScope) return;
      let queue;
      if (pickScope === 'here') { queue = mine.map((n) => n.id); }
      else {
        queue = dueUnder.map((x) => x.card);
      }
      const move = pickScope !== 'here'; // 하위는 다른 곳의 카드 — 화면은 그대로, 원하면 '항목으로 가기'
      let done = 0, soonest = null;
      for (let k = 0; k < queue.length; k++) {
        const d = await review(queue[k], { idx: k + 1, total: queue.length, go: move });
        if (d === 'go') { const c = queue[k], n = api.nodes.get(c.id ?? c) ?? c; if (done) await api.view.refresh(); await api.view.goTo({ id: n.id, parent_id: n.parent_id }); return; } // 그 항목으로 가며 그만
        if (!d) break; // Esc · 바깥 = 그만
        done++; if (!soonest || d < soonest) soonest = d;
      }
      if (queue.length > 1) {
        await api.view.refresh();
        if (done) ui.toast(`${done}개 복습했어요${done < queue.length ? ` (남은 ${queue.length - done}개)` : ''} · 가장 가까운 다음 복습 ${when(soonest)}`, 3.5);
      }
    },
  };
}

export default (api) => command(api, { name: 'review', category: '도구', preload: false, params: { action: { one: ['due', 'rate'], desc: 'due(밀린 카드 보기, 기본) · rate(점수 매기기)' }, rating: { one: ['again', 'hard', 'good', 'easy'], desc: 'rate: 점수' } }, perform: (a, u, t, v) => make(a, u, t).reviewWith(v), label: '복습 카드', keys: 'Alt+R', make });
