// 항목 고르기 (pick) — 글(정규식도) · 순서 · 단계로 지금 화면 아래 항목들을 골라(선택) 둬요. 그다음 할 일은 키로 직접 (매크로에서는 key 명령):
//   Tab · Shift+Tab(들여쓰기 · 내어쓰기) · ⌘↑ · ⌘↓(접기 · 펼치기) · ⌘⇧↑↓(옮기기) · Delete(지우기) · ⌘C · ⌘X, 선택 막대의 명령(합치기 · 옮기기 …)
//   접기 · 펼치기(예전 fold)도 고르고 ⌘↑ · ⌘↓로: 2+ → ⌘↑ = 2단계까지만 보이게 · kids > 0 → ⌘↑ 모두 접기 · ⌘↓ 모두 펼치기 · h <= 1 && kids > 0 → ⌘↑ 말단에서 한 단계 접기
//   순서는 화면 아래 모든 항목을 문서 차례로 1부터 세요 (접힌 것도). 고른 항목이 접힌 곳 안에 있으면 그 길을 펼쳐 보여요.
//   예: # A · ## B · 본문1 · # C · 본문2 → 본문(^[^#]) 고르고 Tab → ## 제목(^##) 고르고 Tab → A › B › 본문1, C › 본문2 (깊은 것부터 한 번씩)
//   고르기는 서버에서 (api.nodes.pick → backend/pick.py — 백만 개도), 창 칸은 _picker.js(each와 같이)
import { command } from './_kit.js';
import { PICK_FIELDS, act, ask, byOf, pickSaved, pickText, pickValues, viewOf } from './_picker.js';

function make(api, ui) {
  /** 서버에서 고르고, 고른 항목까지 가는 접힌 길을 펼친 뒤 화면에서 골라요 → { ok, message } */
  async function choose(v) {
    await api.view.flush?.();
    const r = await ask(api, v, { ids: true, preview: 0 });
    if (!r) return { ok: false, message: 're(정규식) · nth(순서) · level(단계) 중 하나를 주세요' };
    if (r.error) return { ok: false, message: r.error };
    if (!r.picked) return { ok: false, message: '고른 항목이 없어요' };
    const shown = await act(api, v, 'show'); // 고른 항목까지 가는 접힌 길을 펼쳐요 (화면을 다시 그려요 · ⌘Z로 다시 접어요)
    if (shown?.error) return { ok: false, message: shown.error };
    if (shown?.changed) await api.view.idle(); // 펼쳐진 하위를 받아 올 때까지
    api.view.select(r.ids);
    let k = api.view.selection().length;
    if (k < r.picked) { await api.nodes.loadSubtree(api.view.zoomId()); api.view.select(r.ids); k = api.view.selection().length; } // '더 보기' 뒤라 아직 안 불러온 항목 (많으면 앞 20만 개까지)
    return { ok: true, message: `${k}개를 골랐어요${k < r.picked ? ` (고른 ${r.picked}개 중 화면에 그린 것만 — 많으면 each로 바로 하세요)` : ''}` };
  }

  async function pick() {
    const last = (await api.storage.get('last').catch(() => null)) || {};
    let cur = null;
    const f = await ui.form({
      title: '항목 고르기', submit: '고르기', focus: { nth: 'nth', depth: 'level' }[last.by] || 're',
      values: pickValues(last, 're'),
      fields: PICK_FIELDS,
      history: { key: 'pick', show: pickText, pick: pickSaved, save: pickSaved },
      previewLabel: '고를 항목',
      preview: async (v) => { const r = await ask(api, v); cur = r?.picked ? r : null; const pv = viewOf(r); return { ...pv, submit: cur ? `${cur.picked}개 고르기` : '고르기' }; }, // 서버에서 계산
    });
    if (!f || !cur) return;
    api.storage.set('last', pickSaved(f)).catch(() => {});
    const r = await choose(f);
    ui.toast(r.message, r.ok ? 2 : 4, !r.ok);
  }

  /** 창 없이 값으로 */
  async function pickWith({ re = '', nth = '', level = '' }) {
    const by = byOf({ re, nth, level });
    if (!by) return { ok: false, message: 're(정규식) · nth(순서) · level(단계) 중 하나를 주세요' };
    const r = await choose({ by, re, nth, level: String(level) });
    return r.ok ? r.message : r;
  }

  return { pick, pickWith };
}

export default (api) => command(api, {
  name: 'pick', category: '편집',
  label: '여러 항목 고르기',
  risk: 'change', // 접힌 곳을 펼칠 수 있어요
  params: {
    re: { type: 'text', desc: "정규식으로 고르기 (예: '^[^#]' — #로 시작하지 않는 항목, '/^todo/i'처럼 플래그도). 빈 글자만 맞는 것은 맞지 않은 걸로 봐요" },
    level: { type: 'text', desc: "단계로 고르기 (1 = 화면 바로 아래): 2 · 2+(2단계부터 아래) · 1-2 · last · -1(가장 깊은 단계) · leaf(하위 없음) · 1,3 · 식(d, h(아래로 몇 단계 더 — 말단 0), last, kids, text, n — 예: d == 2 && kids > 0 · h <= 1 && kids > 0)" },
    nth: { type: 'text', desc: "순서로 고르기 (화면 아래 모든 항목을 문서 차례로 1부터): first · last · 3 · -1(끝에서 첫 번째) · 2-4 · even · odd · 3n · 2n+1 · 1,3,5 · 식(n, last, text, depth — 예: n % 2 == 0)" },
  },
  need: (v) => (byOf({ re: '', nth: '', level: '', ...v }) ? null : '정규식(re) · 단계(level) · 순서(nth) 중 하나를 채워 주세요'),
  examples: [{ say: '#로 시작하지 않는 줄을 골라 줘', args: { re: '^[^#]' } }, { say: '짝수 번째 항목을 골라', args: { nth: 'even' } }, { say: '마지막 항목을 골라', args: { nth: 'last' } }, { say: '2단계 항목들을 골라', args: { level: '2' } }],
  perform: (a, u, t, v) => make(a, u).pickWith(v),
  preload: false, // 서버에서 계산해요 — 화면 아래를 불러오지 않아요
  make,
});
