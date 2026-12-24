// 매크로의 한 순서를 칸으로 채우는 창 (_macrowin.js가 써요) — 명령의 params의 one(단추) · boolean(체크) · when(보일 때)으로 칸을 만들어요
import { ASK, lineFor, nameOf, optionsOf, paramOf } from './_macroline.js';
import { txt } from './_macrotext.js';

/** 그 칸을 보일지: params의 when { 다른 키: 값 | [값] } (예: each의 find는 do가 replace일 때만) */
const shownBy = (p) => (p.when ? (v) => Object.entries(p.when).every(([k, want]) => [].concat(want).includes(v[k])) : () => true);

/** 명령의 값을 칸으로 채우는 창 → 줄 글 | null(취소)
 *  ui: api.ui · say(줄): 그 줄을 쉬운 말로 (미리 보기) · from: 고칠 줄의 { args, ask } (없으면 명령의 예시 값) — 문법을 몰라도 줄이 만들어져요 */
export async function askLine(ui, c, say, from = null) {
  const values = from && !from.ask ? from.args : null;
  const params = c.params || {};
  const ex = (c.examples || []).find((e) => e && typeof e === 'object' && e.args)?.args || {};
  const start = values ?? Object.fromEntries(Object.entries(ex).filter(([k]) => k in params && paramOf(params[k]).required)); // 처음엔 꼭 넣을 값만 (나머지는 칸의 예로 보여요)
  const fields = [], told = [], kept = {}, init = { [ASK]: !!from?.ask };
  // 순서: 칸마다, 그 칸에 따라 보이는 칸(when)을 바로 뒤에 (each: do → find · to → re · level · nth)
  const keys = Object.keys(params), dep = (k) => Object.keys(paramOf(params[k]).when || {});
  const order = keys.filter((k) => !dep(k).length).flatMap((k) => [k, ...keys.filter((x) => dep(x).includes(k))]);
  for (const k of [...order, ...keys.filter((x) => !order.includes(x))]) {
    const p = paramOf(params[k]);
    if (p.hidden) { if (start[k] != null) kept[k] = start[k]; continue; } // 사람이 고칠 것이 아닌 값 (보여주기가 적은 항목 번호) — 그대로 둬요
    const when = shownBy(p), show = (v) => !v[ASK] && when(v);
    const desc = String(p.desc || '').replace(/^\w+:\s*/, '').replace(new RegExp(txt('bool_tail')), ''); // 'replace: 찾을 글' → '찾을 글' (보일 때만 보이니까)
    const label = p.type === 'boolean' ? desc || k : `${nameOf(k, p)}${p.required ? ' *' : ''}`;
    if (desc && desc !== nameOf(k, p)) told.push(`**${nameOf(k, p)}** — ${desc}`); // 긴 설명은 접은 도움말에
    if (p.one) {
      fields.push({ key: k, type: 'seg', label, options: [...(p.required ? [] : [['', txt('default')]]), ...optionsOf(p)], show });
      init[k] = start[k] ?? (p.required ? p.one[0] : '');
    } else if (p.type === 'boolean') {
      fields.push({ key: k, type: 'check', label, show });
      init[k] = start[k] === true;
    } else if (p.input === 'keys') {
      fields.push({ key: k, type: 'keys', label, show });
      init[k] = String(from ? start[k] ?? '' : ''); // 처음에는 비워 두고 누르게 (예시 값 없이)
    } else {
      fields.push({ key: k, type: p.type === 'number' ? 'number' : 'text', mono: true, label, show, placeholder: ex[k] != null && typeof ex[k] !== 'object' ? txt('example', { v: ex[k] }) : '' });
      init[k] = start[k] == null ? '' : String(start[k]);
    }
  }
  const out = (v) => Object.fromEntries([...Object.entries(kept), ...fields.filter((f) => f.show(v)).map((f) => [f.key, v[f.key]])
    .filter(([, x]) => x !== '' && x !== false && x != null).map(([k, x]) => [k, paramOf(params[k]).type === 'number' ? +x : x])]);
  const missing = (v) => (v[ASK] ? [] : fields.filter((f) => paramOf(params[f.key]).required && f.show(v) && (v[f.key] === '' || v[f.key] == null)));
  const v = await ui.form({
    title: c.label || c.name, submit: txt('put'), values: init,
    fields: [...fields, { key: ASK, type: 'check', label: txt('ask_when_run') }, { type: 'help', label: txt('help'), text: [...told, txt('sel_help_text')].join('\n') }],
    preview: (v) => { const miss = missing(v), bad = !v[ASK] && !miss.length && c.check?.(out(v)); return bad ? { ok: false, rows: [{ err: true, text: bad }] } : miss.length ? { ok: false, rows: miss.map((f) => ({ err: true, text: txt('need_field', { name: nameOf(f.key, paramOf(params[f.key])) }) })) } : { ok: true, text: say(lineFor(c, out(v), v[ASK])) }; },
    previewLabel: txt('will_do'),
  });
  return v ? lineFor(c, out(v), v[ASK]) : null;
}
