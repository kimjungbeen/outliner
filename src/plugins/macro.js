// 매크로 (macro) — 여러 일을 순서대로 한 번에. 보여주기(_macrorec.js)로 만들거나 창(_macrowin.js)에서 명령을 골라 만들어요. 여기는 저장 · 실행 · 명령 등록
//   매크로 하나 = { name, lines, category?, keys? } — lines는 한 줄에 명령 하나 (_macroline.js). api.storage 'macros'에 저장해요
//   매크로 하나하나가 ⌘/ 명령('macro:이름')이 돼요 — 다른 명령처럼 단축키 · ★ · 막대에 둘 수 있어요. 처음 쓸 때 '접기' 하나를 넣어 둬요 (Alt+C)
// 명령은 실행할 때의 자리(커서 항목 · 고른 항목 · 지금 화면)를 다뤄요. 줄마다 api.commands.perform으로: 값을 받는 명령은 창 없이, 창으로만 쓰는 명령 · '이름 ?' 줄은 창을 띄우고 닫히기를 기다려요.
// 실행 전에 모든 줄을 검사하고(틀리면 하나도 하지 않아요), 지우는 명령(destroy)이 있으면 한 번 물어요. 한 줄이 실패하면 거기서 멈춰요.
import { parseLine, sayStep } from './_macroline.js';
import { sleep } from '/kit/async.js';
import { openMacros } from './_macrowin.js';
import { txt } from './_macrotext.js';

const MAX_DEPTH = 5; // 매크로 안에서 매크로를 부를 때 (스스로 부르기 막기)
const PREFIX = 'macro:';
const SEL = txt('sel'); // 줄의 값에 쓰면 실행할 때 하이라이트한 글자로 바꿔 넣어요
const CATEGORY = txt('title'); // 갈래를 비우면 이것
const STARTER = [{ name: txt('starter'), keys: 'Alt+C', lines: 'pick level=2+\nkey Mod+Up\n' }];
const bullets = (rows) => `\n${rows.map((r) => `· ${r}`).join('\n')}`;

export default function macro(api) {
  const { ui } = api, find = api.commands.get;
  const running = []; // 지금 실행 중인 매크로 이름들 (바깥 → 안)
  let own = []; // 저장된 매크로들
  let shown = []; // 지금 명령으로 올린 이름들

  let loaded = false; // 한 번이라도 읽었는지 — 못 읽은 것을 '비어 있음'으로 보고 덮어쓰면 만들어 둔 매크로가 사라져요

  /** 저장된 것 → 목록 | null (아직 저장한 적 없음). 못 읽으면(새로고침으로 끊김 · 서버 오류) 예외 */
  async function read() {
    const v = await api.storage.get('macros');
    if (v === undefined) throw new Error(txt('read_failed'));
    return v;
  }
  /** 저장된 것 읽기 — 처음이면 '접기' 하나. 못 읽으면 잠깐 뒤 다시, 그래도 안 되면 지금 것 그대로. 예전 줄 'replace find=…'은 'each do=replace find=…'로 한 번 옮겨요 */
  async function load() {
    let v;
    for (let tries = 0; ; tries++) {
      try { v = await read(); break; } catch { if (tries >= 2) return own; await sleep(200 * (tries + 1)); }
    }
    loaded = true;
    if (v === null) { await api.storage.set('macros', STARTER).catch(() => {}); own = STARTER; return own; }
    const old = /^(\s*)replace(?=\s|$)/gm, list = Array.isArray(v) ? v.filter((m) => m && m.name) : [];
    own = list.map((m) => ({ ...m, lines: String(m.lines ?? '').replace(old, '$1each do=replace') }));
    if (own.some((m, i) => m.lines !== String(list[i].lines ?? ''))) await api.storage.set('macros', own).catch(() => {});
    return own;
  }
  async function store(list) {
    if (!loaded) { // 아직 못 읽었으면 읽어서 합쳐요 (또 못 읽으면 예외 — 저장하지 않아요)
      const saved = await read() ?? STARTER;
      list = [...saved.filter((m) => !list.some((x) => x.name === m.name)), ...list]; loaded = true;
    }
    own = [...list].sort((a, b) => a.name.localeCompare(b.name)); await api.storage.set('macros', own); publish();
  }

  /** 줄들 → { steps: [{ no, line, name, args, ask, risk, info }], errors: [글], checks: [{ no, line, skip? · error? · title · note · risk }] } */
  function plan(lines) {
    const steps = [], errors = [], checks = [];
    String(lines ?? '').split('\n').forEach((text, i) => {
      const no = i + 1, line = text.trim(), p = parseLine(text, find);
      if (!p) return checks.push({ no, line, skip: true });
      const c = find(p.name);
      const bad = p.error || (p.ask ? null : !c.perform && Object.keys(p.args).length ? txt('takes_no_values', { name: p.name }) : c.check?.(p.args));
      if (bad) { errors.push(txt('line_error', { no: steps.length + 1, line, message: bad })); checks.push({ no, line, name: c && p.name, error: bad, ...sayStep(p.error ? { name: line } : p, c) }); return; }
      const risk = p.ask ? (p.answers?.some((a) => a.sure) ? 'destroy' : 'change') : c.riskOf?.(p.args) || c.risk || 'change'; // 값에 따라 (each fold는 묻지 않고 · each delete는 물어요). 창에서 고르는 것은 그 창이 물어요 — 보여줄 때 지우기를 눌렀으면 여기서
      steps.push({ ...p, no, line, risk, info: c.risk === 'read' });
      checks.push({ no, line, name: p.name, args: p.args, ask: p.ask, answers: p.answers, risk, ...sayStep(p, c) });
    });
    return { steps, errors, checks };
  }
  /** 쉬운 말 한 줄로: '항목 고르기 → 접기' */
  const sayLines = (lines) => plan(lines).checks.filter((x) => !x.skip).map((x) => [x.title, x.note].filter(Boolean).join(' — ')).join(' → ') || txt('empty');

  /** 줄 값의 {선택} → 글자 (안쪽 매크로에도 넘겨요) */
  const withSel = (s, sel) => {
    const args = Object.fromEntries(Object.entries(s.args).map(([k, v]) => [k, typeof v === 'string' ? v.split(SEL).join(sel) : v]));
    if ((s.name === 'macro' || s.name.startsWith(PREFIX)) && args.text == null && sel) args.text = sel;
    return args;
  };
  /** 창에서 직접 고르는 줄: 사람이 부른 것처럼 열고, 창이 닫히고 앱이 잠잠해질 때까지 기다려요. answers: 보여줄 때 고른 것 — 대신 골라 줘요 */
  async function runAsk(name, answers) {
    const r = await api.actions.run(name, answers);
    await api.view.idle(2000);
    return r;
  }
  /** 줄들을 차례로 → { ok, message, results: [{ step, message }] } (실패하면 그 줄에서 멈춰요) */
  async function runSteps(name, steps, sel = '') {
    if (!sel && steps.some((s) => Object.values(s.args).some((v) => typeof v === 'string' && v.includes(SEL)))) return { ok: false, results: [], message: txt('need_sel', { name, sel: SEL }) };
    const chain = [...running, name].map((x) => `'${x}'`).join(' → ');
    if (running.includes(name)) return { ok: false, message: txt('loop', { chain }) };
    if (running.length >= MAX_DEPTH) return { ok: false, message: txt('too_deep', { max: MAX_DEPTH, chain }) };
    running.push(name);
    const results = [];
    try {
      for (const s of steps) {
        api.view.followCursor(); // 앞줄이 커서를 옮겼으면(Enter · ↓ …) 다음 명령은 그 항목에
        let r;
        try { r = s.ask ? await runAsk(s.name, s.answers) : await api.commands.perform(s.name, withSel(s, sel), { via: 'macro' }); } catch (e) { r = { ok: false, message: e.message || String(e) }; }
        if (!r?.ok && s.name === 'macro') return { ok: false, results, message: r.message }; // 안쪽 매크로가 어디서 멈췄는지 이미 말해요
        if (!r?.ok) return { ok: false, results, message: txt('stopped', { name, no: results.length + 1, step: s.answers ? s.name : s.line, message: r?.message || '' }) };
        results.push({ step: s, message: String(r.message ?? ''), shown: !!r.shown }); // shown: 결과가 이미 화면에 (예: 검색이 그 항목으로 갔어요)
      }
    } finally { running.pop(); }
    return { ok: true, results, message: [txt('done', { name, n: results.length }), ...results.map((x) => `${x.step.no}. ${x.step.name} — ${x.message}`)].join('\n') };
  }

  /** 사람이 부른 실행: 지우는 명령이 있으면 묻고, 결과를 알려요. sel: 하이라이트한 글자 */
  async function run(name, sel = api.text.picked()) {
    const m = (await load()).find((x) => x.name === name);
    if (!m) return;
    const { steps, errors } = plan(m.lines);
    if (errors.length) return ui.choose(txt('bad_macro', { name }), txt('bad_macro_text', { list: bullets(errors) }), [{ label: txt('close'), primary: true }]);
    if (!steps.length) return ui.toast(txt('nothing', { name }), 4);
    if (steps.some((s) => s.risk === 'destroy')) {
      const rows = steps.map((s) => `${s.risk === 'destroy' ? '⚠ ' : ''}${sayLines(s.line)}`);
      if (!(await ui.confirmDelete(txt('run_name', { name }), txt('confirm_text', { list: bullets(rows) }), txt('run')))) return;
    }
    const r = await runSteps(name, steps, sel || '');
    if (!r.ok) return ui.toast(r.message, 6, true);
    // 알려 주는 명령(read — 세기 · 찾기 …)의 결과는 창으로, 나머지만이면 짧게
    if (r.results.some((x) => x.step.info && x.message && !x.shown)) return ui.choose(name, bullets(r.results.filter((x) => x.message).map((x) => `${x.step.name} — ${x.message}`)), [{ label: txt('close'), primary: true }]);
    ui.toast(txt('done', { name, n: r.results.length }), 2);
  }
  /** 값으로 바로 (AI · 다른 매크로가 불러요): 묻지 않아요 — 부른 쪽이 위험도(destroy)를 보고 물어요 */
  async function perform({ name, text } = {}) {
    await load();
    const k = String(name ?? '').trim(), hit = own.filter((m) => m.name === k), near = hit.length ? hit : own.filter((m) => k && m.name.toLowerCase().includes(k.toLowerCase()));
    if (near.length !== 1) return { ok: false, message: near.length ? txt('many', { name: k, list: near.map((m) => m.name).join(', ') }) : txt('not_found', { name: k, list: own.map((m) => m.name).join(', ') }) };
    const m = near[0], { steps, errors } = plan(m.lines);
    if (errors.length) return { ok: false, message: `${txt('bad_macro', { name: m.name })}\n${errors.join('\n')}` };
    const { ok, message } = await runSteps(m.name, steps, typeof text === 'string' ? text : api.text.picked());
    return { ok, message };
  }

  /** 매크로마다 ⌘/ 명령으로 — 지운 것은 빼요 */
  function publish() {
    api.commands.remove(shown.filter((n) => !own.some((m) => m.name === n)).map((n) => PREFIX + n));
    api.commands.add(own.map((m) => ({
      name: PREFIX + m.name, title: m.name, category: m.category?.trim() || CATEGORY, keys: m.keys || undefined, risk: 'destroy',
      label: sayLines(m.lines).slice(0, 80),
      params: { text: { type: 'text', desc: txt('text_param', { sel: SEL }) } },
      perform: (args = {}) => perform({ name: m.name, text: args.text }),
      run: (sel) => run(m.name, typeof sel === 'string' ? sel : undefined),
    })));
    shown = own.map((m) => m.name);
  }

  const book = { list: () => own, load, store, plan, say: sayLines, run, prefix: PREFIX, category: CATEGORY, api }; // 창(_macrowin.js)이 써요
  api.commands.add([{
    name: 'macro', category: CATEGORY, label: txt('title'), risk: 'destroy', // 안에 무엇이든 들어 있을 수 있어요
    params: { name: { type: 'text', required: true, desc: txt('name_param') }, text: { type: 'text', desc: txt('text_param', { sel: SEL }) } },
    check: (v) => (v.name ? null : txt('name_first')),
    perform, run: () => openMacros(book),
  }]);
  api.storage.onChange('macros', () => load().then(publish)); // 다른 창 · 기기에서 바꿨으면
  Promise.all([load(), api.ready]).then(publish).catch((e) => console.error(e)); // 순서를 쉬운 말로 적으려면 다른 명령들도 있어야 해요
}
