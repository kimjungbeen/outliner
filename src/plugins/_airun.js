// AI가 적은 명령 실행 (ai가 써요): 아웃라이너 도구 · ⌘/ 명령 하나를 값 다듬기 · 검사 → 위험도대로 묻기 → 수행. 결과는 글로 돌려줘요
// 모델이 지어낸 번호로 다루지 못하게 찾기 결과나 화면에 나온 항목(known)만 다뤄요. 대화 · 접속 · 패널은 몰라요
import { checkValues, paramOf } from './_kit.js';
import { brief, short } from './_agenttools.js';
import { paramNames } from './_aireply.js';
import { sleep } from '/kit/async.js';

/** tools: outlineTools(…)가 준 것 · commands(): 부를 수 있는 ⌘/ 명령 · here(): 커서 항목 */
const DRY = Symbol('dry'); // 미리 보기: 검사만 하고 할 일(plan)을 돌려줘요

export function runner(api, { outline, known, label, toId, unfound, resolve, commands, here: hereOf }) {
  /** 명령은 화면에 보이는 항목을 다뤄요: 대상을 고르고, 보이지 않으면 보이게 해요 */
  const showTargets = async (ids) => {
    api.view.select(ids);
    if (api.view.selection().length === ids.length) return true;
    for (const id of ids) {
      const k = known.get(id);
      if (k.path) await api.view.reveal({ id, parent_id: k.parent_id, path: k.path });
      else await api.view.zoomTo(k.parent_id);
    }
    for (let i = 0; i < 40; i++) { // 다른 화면으로 옮겨 가면 그 화면을 받는 동안 기다려요
      api.view.select(ids);
      if (api.view.selection().length === ids.length) return true;
      await sleep(100);
    }
    return false;
  };

  /** 일이 끝난 뒤 쓰던 자리로 — 쓰던 글 칸이나 AI 입력 칸, 고른 항목을 되돌려요 */
  const keepPlace = () => {
    const before = api.view.selection(), active = document.activeElement;
    const back = active?.isContentEditable ? api.view.keepCursor() : () => active?.focus?.();
    return () => { api.view.select(before); back(); };
  };
  const refused = { ok: false, message: '실행하지 않았어요: 사용자가 허용하지 않았어요.' };
  /** 위험도대로 물어봐요: read는 바로 · change는 '계속 허용'이 있으면 바로 · destroy는 매번.
   *  confirm이 DRY면 묻지도 하지도 않고 { dry: { risk, plan, key } }만 돌려줘요 — 한 답의 명령들을 한 번에 묻기 위해 */
  const allow = (risk, plan, key, confirm) => (confirm === DRY ? { dry: { risk, plan, key: risk === 'destroy' ? null : key } } : risk === 'read' ? true : confirm(plan, risk === 'destroy' ? null : key));

  /** 아웃라이너 도구 하나: 값 다듬기 · 검사 → 묻기 → 수행 */
  async function runTool(t, args, confirm) {
    const { values, error } = await resolve(t.params, args);
    if (error) return { ok: false, message: error };
    const bad = checkValues(t.params, values) || t.check?.(values);
    if (bad) return { ok: false, message: bad };
    const plan = t.plan ? t.plan(values) : `${t.name} — ${t.desc}`;
    const ok = await allow(t.risk, plan, t.name, confirm);
    if (ok?.dry) return ok;
    if (!ok) return refused;
    return t.perform(values);
  }
  /** ⌘/의 명령 하나: 대상을 고르고, 값이 있으면 창 없이 수행 · 없으면 창을 띄워 사용자가 골라요 */
  async function runCommand({ name, ids: many = null, id = null, text = '', args = null, ...rest }, confirm) {
    const here = hereOf();
    const cmd = commands().find((c) => c.name === name);
    if (!cmd) return { ok: false, message: `${name} 명령은 없어요. 있는 명령: ${commands().map((c) => c.name).join(', ')}` };
    const raw = many ?? id;
    // 지금 들어와 있는 항목을 대상으로 말하면 '이 화면'이에요 (보이게 한다고 위 화면으로 나가면 엉뚱한 곳을 다뤄요)
    const ids = (raw == null ? [] : await Promise.all((Array.isArray(raw) ? raw : [raw]).map(toId))).filter((i) => i !== api.view.zoomId());
    const bad = ids.length ? unfound(ids) : null;
    if (bad) return { ok: false, message: bad };
    if (typeof text !== 'string') return { ok: false, message: 'text는 글자여야 해요.' };
    const values = { ...(args && typeof args === 'object' ? args : {}), ...rest };
    if (text && cmd.params?.part) values.part ??= text; // 모델은 고칠 부분을 text로 주기도 해요
    const shown = Object.entries(values).map(([k, v]) => `${k}: ${short(v, 300)}`).join(' · '); // 식 · 틀은 끝까지 봐야 허용할 수 있어요
    const plan = `${name} — ${short(cmd.label, 80)}${ids.length ? `\n대상: ${ids.map(label).join(', ')}` : ''}${text ? `\n글자: ${short(text, 80)}` : ''}${shown ? `\n${shown}` : ''}`;
    const wrong = Object.keys(values).length ? checkValues(cmd.params, values) : null; // 틀린 값은 묻기 전에 모델에게 돌려줘요
    if (wrong) return { ok: false, message: wrong };
    const ok = await allow(cmd.riskOf(values), plan, `run:${name}`, confirm);
    if (ok?.dry) return ok;
    if (!ok) return refused;
    await api.view.flush();
    const restore = keepPlace();
    if (ids.length && !(await showTargets(ids))) { restore(); return { ok: false, message: '대상 항목을 화면에 보이지 못했어요. open으로 그 항목이 있는 곳에 먼저 가 주세요.' }; }
    const direct = cmd.perform && (Object.keys(values).length || !paramNames(cmd.params).some((k) => paramOf(cmd.params[k]).required)); // 필요한 값을 안 주면 창에서 사용자가 골라요
    if (ids.length === 1 || (!direct && here != null)) api.view.focus(ids[0] ?? here); // 커서 항목을 쓰는 명령이 이 항목을 다뤄요
    try {
      if (direct) {
        const r = await api.commands.perform(name, values);
        return { ...r, summary: r.ok ? `${name}: ${short(r.message, 120)}` : undefined };
      }
      await api.commands.run(name, ...(text ? [text] : []));
    } finally { restore(); }
    const state = ids.map((i) => { const n = api.nodes.get(i); return n ? { id: i, content: brief(n.content), collapsed: !!n.collapsed } : { id: i, 없어짐: true }; });
    return { ok: true, message: JSON.stringify({ 불렀어요: name, 항목: state }), summary: `명령 ${name} 불렀어요${ids.length ? `: ${ids.map(label).join(', ')}` : ''}` };
  }
  /** 호출 하나 → { ok, message, summary } */
  function execute(name, args, confirm) {
    const t = outline.find((x) => x.name === name);
    return t ? runTool(t, args, confirm) : runCommand(args, confirm);
  }
  const toolNames = () => [...outline.map((t) => t.name), 'run'];

  /** 명령 하나 → { ok, result, read, refused }. 모델은 run 없이 명령 이름을 바로 부르기도 해요 → 같은 뜻으로 받아요 (항목 번호로 지우기는 remove) */
  async function runCall(call, done, confirm) {
    let { name, args } = call;
    if (name === 'delete') name = 'remove';
    if (name && !toolNames().includes(name) && commands().some((c) => c.name === name)) { args = { ...args, name }; name = 'run'; }
    const read = name === 'run' ? commands().find((c) => c.name === args.name)?.riskOf({ ...args.args, ...args }) === 'read' : outline.find((t) => t.name === name)?.risk === 'read';
    const key = `${name} ${JSON.stringify(args)}`;
    if (!name) return { result: '명령 형식이 틀렸어요. {"name": "search", "arguments": {...}} 형식의 올바른 JSON으로 다시 써 주세요.' };
    if (!toolNames().includes(name)) return { result: `${name} 기능은 없어요. 있는 기능: ${toolNames().join(', ')}, 그리고 위 명령들` };
    if (done.has(key)) return { result: `같은 명령을 이미 했어요. 다시 부르지 말고 이 결과로 답하세요.\n${done.get(key)}`, read };
    try {
      const r = await execute(name, args, confirm);
      if (r.dry) return { dry: r.dry, read };
      const { ok, message: result, summary = null } = r;
      done.set(key, result);
      return { ok, result, summary, read, refused: result === refused.message };
    } catch (e) {
      if (e.name === 'AbortError') throw e;
      return { result: `실패했어요: ${e.message}` };
    }
  }
  return { runCall, refused, DRY };
}
