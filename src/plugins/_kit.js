// 플러그인 명령 하나를 등록하는 틀 — plugins/<명령 이름>.js 마다 이걸로 한 줄씩 등록해요.
// 이름이 _로 시작하는 파일(_kit · _ui · _tools …)은 여러 명령이 같이 쓰는 도구예요 (앱은 명령으로 읽지 않아요).
//
//   export default (api) => command(api, { name: 'sort', label: '순서 바꾸기 (…)', keys: 'Alt+O', make });
//     make(api, ui, t) → { sort() { … } }   — 처음 실행할 때 한 번 만들어요 (ui = api.ui 플러그인 UI 부품, t = _tools.js 도구)
//     keys: 기본 단축키 — 'Alt+알파벳' 하나로 맞춰요 (Mac ⌃C · Windows Alt+C) — Mac 글 칸의 ⌃ 키(A B D E F H K L N O P T V W Y)와 Windows 브라우저가 가로채는 Alt+D · E · F는 빼고. 글자가 모자라 없는 명령도 있어요. ⌘/ 명령 목록에서 바꾸거나 지울 수 있어요
//     category: ⌘/ 명령 목록에서 묶어 보여줄 갈래 — 서식 · 편집 · 구조 · 보기 · 찾기 · 파일 · 도구 (없으면 '기타')
//     preload: 실행 전에 지금 화면 아래 항목을 모두 불러올까요 (앱은 보이는 것만 불러와요) — 화면 아래를 훑는 명령이면 true(기본)
//     selection: 항목을 고르면 아래 선택 막대에 뜰 단추 글 ('합치기') · selectionMin: 몇 개 이상 골랐을 때 (기본 1)
//     menu: 화면 위 메뉴바에 뜰 단추 글 (사용자가 ⌘/의 '메뉴'로 켜고 끄기도 해요)
//     takes: ['settings'] — { outliner: 'settings', … } 꼴의 .json을 고르거나 끌어다 놓으면 항목으로 넣지 않고 이 명령을 불러요. 읽은 내용이 첫 인자로 와요
//     tag: true면 글 속 태그를 누를 때 불러요 (여럿이면 명령 이름 메뉴). 누른 태그가 첫 인자로 와요
//     params · perform: 창 없이 값을 받아 바로 수행하기 (LLM의 도구로도 쓰여요 — baruk) — params: { 값 이름: { desc, type: 'text' · 'number' · 'boolean', required, one: [고를 값], check(값) → 오류 글 | null } } (글 하나면 desc만),
//       perform(api, ui, t, 값들, ctx) → 결과 글 또는 { ok, message }. ctx = 부르는 쪽 { via: 'macro' … } (api.commands.perform의 셋째 인자). 값은 여기서 검사해요. 묻지 않고 하니 물어볼 일은 부르는 쪽이 맡아요 (api.commands.perform)
//     say(값들) → 그 값으로 하는 일을 쉬운 말로 (매크로의 순서 목록에 보여요 · 없으면 이름과 값)
//     need(값들) → 오류 글 | null: 여러 값을 같이 봐야 하는 검사 (예: 셋 중 하나는 꼭 — pick)
//     risk: 'read'(읽기만 — 묻지 않아요) · 'change'(기본, 물어봐요) · 'destroy'(지우기 — 매번 물어봐요)
//     riskOf(값) → 그 값일 때의 risk (값에 따라 다르면 · 없으면 risk) — risk는 가장 큰 쪽으로 적어요
//     examples: [{ say: '이렇게 말하면', args: { 값 } }] — LLM이 이 명령을 고르게 돕는 예
//     text: 글자를 고르면 뜨는 글자 메뉴의 단추 { label, title, style, group, order, active(ctx), render(ctx), marks } — app.js fmtBar
import makeTools from './_tools.js';

/** params 글 하나를 { desc }로 */
export const paramOf = (p) => (typeof p === 'string' ? { desc: p } : p);
/** 값 검사 → 오류 글 | null */
export function checkValues(params, values) {
  for (const [key, raw] of Object.entries(params || {})) {
    const p = paramOf(raw), v = values[key];
    if (v == null || v === '') { if (p.required) return `${key} 값이 필요해요${p.desc ? ` (${p.desc})` : ''}.`; continue; }
    if (p.type === 'boolean' && typeof v !== 'boolean') return `${key}는 true 또는 false여야 해요. 받은 값: ${JSON.stringify(v)}`;
    if (p.type === 'number' && !Number.isFinite(+v)) return `${key}는 숫자여야 해요. 받은 값: ${JSON.stringify(v)}`;
    if (p.type === 'text' && typeof v !== 'string') return `${key}는 글자여야 해요. 받은 값: ${JSON.stringify(v)}`;
    if (p.one && !p.one.includes(v)) return `${key}는 ${p.one.join(' · ')} 중 하나예요. 받은 값: ${JSON.stringify(v)}`;
    const bad = p.check?.(v);
    if (bad) return bad;
  }
  return null;
}

export function command(api, { name, label = '', category = '', keys, preload = true, selection, selectionMin, text, tag, menu, takes, make, params, need, say, perform, risk, riskOf, examples }) {
  let impl = null;
  api.commands.add([{
    name, label, category, keys, selection, selectionMin, text, tag, menu, takes, params, say, risk, riskOf, examples,
    check: (values = {}) => checkValues(params, values) || need?.(values) || null, // 값이 맞는지만 → 오류 글 | null (매크로가 실행 전에 봐요)
    perform: perform && (async (args = {}, ctx = {}) => {
      const bad = checkValues(params, args) || need?.(args);
      if (bad) return { ok: false, message: bad };
      if (preload) await api.nodes.loadSubtree(api.view.zoomId());
      try {
        const r = await perform(api, api.ui, makeTools(api), args, ctx || {});
        return r && typeof r === 'object' ? r : { ok: true, message: String(r ?? '했어요') };
      } catch (e) { return { ok: false, message: e.message || String(e) }; }
    }),
    run: async (...args) => { // args: api.commands.run(name, …) 로 넘긴 것 (단축키 · 명령 목록에서는 없어요)
      if (preload) await api.nodes.loadSubtree(api.view.zoomId());
      impl ??= make(api, api.ui, makeTools(api));
      return impl[name](...args);
    },
  }]);
}
