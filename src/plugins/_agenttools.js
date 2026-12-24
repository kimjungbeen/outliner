// LLM이 쓰는 아웃라이너 도구 (baruk) — 명령의 params · perform과 같은 모양으로 적어요. 대화 고리는 baruk.js에 있어요
// 도구 하나: { name, desc, params, risk, examples, check(값) → 오류 글, plan(값) → 물어볼 글, perform(값) → { ok, message, summary } }
//   params: { 이름: { type, required, desc, alias, cursor, nullable } } — type: item · items(이름 · 번호 · '이거'를 항목으로 찾아 줘요) · text · boolean · any
//   risk: read(바로) · change(물어봐요, 계속 허용 가능) · destroy(매번 물어봐요)
// 모델은 항목을 이름으로 말하고, 번호 찾기 · 값 검사 · 확인 · 실행은 여기와 baruk.js가 맡아요
const SEARCH_LIMIT = 20;
const CHILD_LIMIT = 100;
const IMAGE = /^image\/(png|jpeg|webp|gif)$/;

export const short = (s, n = 200) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim() || '(빈 항목)'; return t.length > n ? `${t.slice(0, n)}…` : t; };
/** 모델에게 보여 줄 항목 글: 마크다운 링크는 글자만, 그림은 [그림: 이름]으로 — 긴 주소가 글자 수를 다 먹어 정작 글이 잘리지 않게 */
export const readable = (s) => String(s ?? '').replace(/!\[([^\]]*)\]\([^)\s]*\)/g, (_, a) => `[그림${a.trim() ? `: ${a.trim()}` : ''}]`).replace(/\[([^\]]*)\]\([^)\s]*\)/g, '$1');
export const brief = (s, n) => short(readable(s), n);
export const safeName = (t) => String(t).replace(/[[\]()\s]+/g, ' ').trim();
export { IMAGE };
const num = (v) => (typeof v === 'string' && /^\d+$/.test(v.trim()) ? Number(v) : v); // 모델은 번호를 글자로 주기도 해요

/** session: { known: 번호 → { content, parent_id, path }, attached: 첨부 번호 → { name, file, url, markdown }, here(): 커서 항목 } */
export function outlineTools(api, session) {
  const { known, attached, here } = session;
  const note = (n) => { if (n?.id != null) known.set(n.id, { content: n.content, parent_id: n.parent_id, path: n.path ?? known.get(n.id)?.path }); };
  const label = (id) => (id === null ? '맨 위 단계' : `"${brief(known.get(id)?.content, 40)}"`);

  /** 모델이 말한 항목 → 번호. 번호 · 이름 · "이거"를 받아요. 이름이 여럿에 맞으면 그대로 돌려줘서 다시 묻게 해요 */
  async function toId(v) {
    if (Array.isArray(v) && v.length === 1) return toId(v[0]); // 모델은 하나를 목록으로 주기도 해요
    const n = num(v);
    if (typeof n !== 'string') return n;
    const t = n.trim().replace(/…$/, ''); // 화면에서 줄인 이름
    if (/^(이거|이것|이 항목|여기|커서|커서 항목|cursor)$/.test(t) && here() != null) return here();
    const among = (list, f) => { const m = list.filter(f); return m.length === 1 ? m[0] : null; };
    // 모델은 화면에서 본 글(링크를 글자로 바꾼 것)로 말해요 → 원래 글과 바꾼 글 둘 다 맞춰 봐요
    const seen = [...known].map(([id, k]) => ({ id, content: String(k.content ?? '').trim(), text: short(readable(k.content), 1e9) }));
    const hit = among(seen, (x) => x.content === t || x.text === t) || among(seen, (x) => x.content.includes(t) || x.text.includes(t));
    if (hit) return hit.id;
    const found = await api.nodes.search(t, { limit: 5 }).catch(() => null);
    (found?.results || []).forEach(note);
    const rows = (found?.results || []).map((r) => ({ id: r.id, content: String(r.content ?? '').trim(), text: short(readable(r.content), 1e9) }));
    return (among(rows, (x) => x.content === t || x.text === t) || among(rows, () => true))?.id ?? v;
  }
  /** 정하지 못한 항목을 알려요 → 글 | null. 이름이 여럿에 맞거나 없으면 글자 그대로 남아 있어요 */
  const unfound = (vals) => {
    const bad = vals.filter((v) => !known.has(v));
    if (!bad.length) return null;
    const names = bad.filter((v) => typeof v === 'string'), rest = bad.filter((v) => typeof v !== 'string');
    return [names.length && `"${names.join('", "')}" 항목을 하나로 정하지 못했어요 (없거나 여럿이에요). search로 찾아 정확한 이름을 써 주세요.`,
      rest.length && `아직 나오지 않은 번호예요: ${JSON.stringify(rest)}. search로 먼저 찾아 주세요.`].filter(Boolean).join(' ');
  };
  /** 도구의 params대로 값을 다듬어요: 별칭 · 커서 항목 · 항목 찾기 → { values } | { error } */
  async function resolve(params, args) {
    const values = {};
    for (const [key, p] of Object.entries(params)) {
      let v = args[key] ?? (p.alias ? args[p.alias] : undefined);
      if (args[key] === null && p.nullable) v = null;
      if (v === undefined && p.cursor && here() != null) v = here();
      if (v === undefined) continue;
      if (p.type === 'items') {
        const ids = await Promise.all((Array.isArray(v) ? v : [v]).map(toId));
        const bad = unfound(ids);
        if (bad) return { error: bad };
        values[key] = ids;
      } else if (p.type === 'item') {
        const id = await toId(v);
        if (id !== null || !p.nullable) { const bad = unfound([id]); if (bad) return { error: bad }; }
        values[key] = id;
      } else values[key] = v;
    }
    return { values };
  }
  /** 앱은 불러온 항목만 다룰 수 있어요. 화면 밖 항목은 먼저 불러와요 */
  const load = async (ids) => {
    for (const id of ids) if (!api.nodes.get(id)) await api.nodes.loadSubtree(known.get(id).parent_id);
    return ids.every((id) => api.nodes.get(id));
  };
  const attachedOf = (v) => attached.get(/f\d+/.exec(String(v))?.[0]); // 모델은 '첨부 f1'처럼 적기도 해요
  const noFile = (v) => `${v} 첨부는 없어요. 있는 첨부: ${[...attached.keys()].join(', ') || '없음'}`;
  /** 첨부를 앱에 올려요 (항목에 넣을 때 · 글을 꺼낼 때만) */
  const uploaded = async (f) => {
    if (!f.url) Object.assign(f, await api.files.upload(f.file, f.name));
    return f;
  };
  /** 새 항목 자리: parent 아래 끝 · after 바로 뒤 · 없으면 커서 항목 뒤 (커서가 없으면 지금 화면 끝) */
  // 자리를 말하지 않고 여러 번 넣으면 커서 항목 뒤에 차례대로 이어 쌓아요 (앞에 넣은 항목 뒤로) — 커서가 옮겨 가면 새로
  const chain = { from: null, last: null };
  const nextToCursor = () => (chain.last != null && chain.from === here() && api.nodes.get(chain.last) ? chain.last : here());
  const chained = (id) => { chain.from = here(); chain.last = id; };
  const placeOf = async (parent, after) => {
    const anchor = after ?? (parent === undefined ? nextToCursor() : null);
    if (anchor == null) return { parent: parent === undefined ? api.view.zoomId() : parent, position: null };
    if (!api.nodes.get(anchor)) await api.nodes.loadSubtree(known.get(anchor)?.parent_id ?? null);
    const pid = api.nodes.get(anchor)?.parent_id ?? null;
    const i = (api.nodes.children(pid) || []).findIndex((n) => n.id === anchor);
    return { parent: pid, position: i < 0 ? null : i + 1 };
  };
  /** Baruk이 말한 영역을 그대로 쓰고, 이미지 밖으로 나간 만큼만 잘라요. 없거나 틀리면 이미지 전체 */
  const region = (r) => {
    const v = Array.isArray(r) ? r.map(Number) : [];
    if (v.length !== 4 || !v.every((n) => n >= 0 && n <= 1) || v[0] >= 1 || v[1] >= 1 || v[2] <= 0 || v[3] <= 0) return [0, 0, 1, 1];
    return [v[0], v[1], Math.min(v[2], 1 - v[0]), Math.min(v[3], 1 - v[1])];
  };
  const bookmarkRows = (items) => (Array.isArray(items) ? items : []).map((x) => ({ name: safeName(x?.name ?? ''), r: region(x?.r) })).filter((x) => x.name);
  const movePlan = ({ ids, parent = null, before = null, after = null }) => `${ids.map(label).join(', ')}\n→ ${before !== null ? `${label(before)} 앞` : after !== null ? `${label(after)} 뒤` : `${label(parent)} 아래`}`;
  const addWhat = ({ text = '', file = null }) => [short(text, 80), file != null && attachedOf(file) && `파일 ${attachedOf(file).name}`].filter((v) => v && v !== '(빈 항목)').join(' · ');

  const tools = [
    {
      name: 'search', desc: '아웃라이너 전체에서 항목을 찾아요', risk: 'read',
      examples: [{ say: '예산 얘기 어떻게 됐었지?', args: { query: '예산' } }],
      params: { query: { type: 'text', required: true, desc: '찾을 글자' } },
      async perform({ query }) {
        const found = await api.nodes.search(query, { limit: SEARCH_LIMIT });
        if (found.error) return { ok: false, message: found.error };
        const rows = (found.results || []).map((r) => {
          note(r);
          return { id: r.id, content: brief(r.content), 위치: (r.path || []).map((p) => brief(p.content, 40)).join(' › ') || '맨 위 단계' };
        }).map((r, _, all) => { // 번호는 같은 이름이 여럿일 때만
          if (all.filter((x) => x.content === r.content).length > 1) return r;
          const { id, ...rest } = r;
          return rest;
        });
        return { ok: true, message: JSON.stringify({ results: rows, more: !!found.more }), summary: `찾기 “${short(query, 30)}”: ${rows.length}개${found.more ? ' 이상' : ''}${rows.length ? ` — ${rows.slice(0, 3).map((r) => short(r.content, 24)).join(', ')}${rows.length > 3 ? ' …' : ''}` : ''}` };
      },
    },
    {
      name: 'children', desc: '접힌 항목의 하위를 봐요', risk: 'read',
      params: { id: { type: 'item', nullable: true, desc: '볼 항목' } },
      async perform({ id = null }) {
        if (id !== null) await api.nodes.loadSubtree(id);
        const kids = api.nodes.children(id) || [];
        kids.forEach(note);
        return { ok: true, message: JSON.stringify({ nodes: kids.slice(0, CHILD_LIMIT).map((n) => brief(n.content)), total: kids.length }), summary: `${label(id)} 아래 보기: ${kids.length}개` };
      },
    },
    {
      name: 'fold', desc: '접기(true) · 펼치기(false)', risk: 'read',
      params: { ids: { type: 'items', alias: 'id', cursor: true, required: true }, collapsed: { type: 'boolean', required: true } },
      examples: [{ say: '이거 접어 줘', args: { ids: ['이거'], collapsed: true } }],
      async perform({ ids, collapsed }) {
        if (!(await load(ids))) return { ok: false, message: '항목을 불러오지 못했어요.' };
        await api.view.flush();
        for (const i of ids) await api.nodes.update(i, { collapsed: collapsed ? 1 : 0 });
        const wrong = ids.filter((i) => !!api.nodes.get(i)?.collapsed !== collapsed);
        if (wrong.length) return { ok: false, message: `바뀌지 않았어요: ${wrong.map(label).join(', ')}` };
        return { ok: true, message: `${collapsed ? '접었어요' : '펼쳤어요'}: ${ids.map(label).join(', ')}` };
      },
    },
    {
      name: 'move', desc: '다른 항목 아래(parent, 맨 위는 null)나 앞뒤로 옮겨요', risk: 'change',
      params: { ids: { type: 'items', alias: 'id', cursor: true, required: true }, parent: { type: 'item', nullable: true }, before: { type: 'item', nullable: true }, after: { type: 'item', nullable: true } },
      examples: [{ say: '장보기를 할 일 밑으로 옮겨 줘', args: { ids: ['장보기'], parent: '할 일' } }],
      check: ({ before = null, after = null }) => (before !== null && after !== null ? 'before와 after는 함께 쓸 수 없어요.' : null),
      plan: movePlan,
      async perform(v) {
        const { ids, parent = null, before = null, after = null } = v;
        if (!(await load(ids))) return { ok: false, message: '항목을 불러오지 못했어요.' };
        await api.view.flush();
        const pos = before !== null ? { before } : after !== null ? { after } : {};
        if ((await api.nodes.move(ids, parent, pos)) === false) return { ok: false, message: '옮기지 못했어요. 자기 자신이나 자기 하위로는 옮길 수 없어요.' };
        await api.view.refresh();
        return { ok: true, message: `옮겼어요: ${movePlan(v).replace('\n', ' ')}` };
      },
    },
    {
      name: 'edit', desc: '항목의 글을 text로 고쳐요', risk: 'change',
      params: { id: { type: 'item', alias: 'ids', cursor: true, required: true }, text: { type: 'text', required: true } },
      examples: [{ say: "이거 '회의'로 고쳐 줘", args: { id: '이거', text: '회의' } }],
      check: ({ id, text }) => (known.get(id)?.content === text ? `글이 이미 "${short(text, 40)}"라서 바뀌지 않았어요. 고친 글을 주거나, 모양을 바꾸는 일이면 run으로 명령을 부르세요.` : null),
      plan: ({ id, text }) => `${label(id)}\n→ "${short(text, 80)}"`,
      async perform({ id, text }) {
        if (!(await load([id]))) return { ok: false, message: '항목을 불러오지 못했어요.' };
        const from = api.nodes.get(id).content;
        await api.view.flush();
        await api.nodes.update(id, { content: text });
        note(api.nodes.get(id));
        return { ok: api.nodes.get(id)?.content === text, message: `고쳤어요: "${short(from, 40)}" → "${short(text, 40)}"` };
      },
    },
    {
      name: 'remove', desc: '항목을 하위까지 지워요', risk: 'destroy',
      params: { ids: { type: 'items', alias: 'id', cursor: true, required: true } },
      plan: ({ ids }) => `지우기 (하위까지 · ⌘Z로 되살려요)\n${ids.map(label).join(', ')}`,
      async perform({ ids }) {
        await api.view.flush();
        const r = await api.nodes.remove(ids);
        if (r?.error) return { ok: false, message: r.error };
        const names = ids.map(label).join(', ');
        ids.forEach((i) => known.delete(i));
        return { ok: true, message: `지웠어요: ${names}` };
      },
    },
    {
      name: 'add', desc: '새 항목을 넣어요 (parent 아래 끝 · after 바로 뒤 · 없으면 커서 항목 뒤)', risk: 'change',
      params: { text: { type: 'text' }, parent: { type: 'item' }, after: { type: 'item' }, file: { type: 'any' } },
      check({ text = '', file = null }) {
        if (file != null && !attachedOf(file)) return noFile(file);
        return typeof text !== 'string' || (!text.trim() && file == null) ? 'text에 넣을 글을 적거나 file에 첨부 번호를 주세요.' : null;
      },
      plan: (v) => `항목 넣기: ${addWhat(v)}`,
      async perform(v) {
        const { text = '', file = null, parent, after } = v;
        const f = file == null ? null : attachedOf(file);
        await api.view.flush();
        const at = await placeOf(parent, after);
        const content = [text.trim(), f && (await uploaded(f)).markdown].filter(Boolean).join(' ');
        const id = await api.nodes.create(at.parent, at.position, content);
        if (parent === undefined && after == null) chained(id);
        await api.view.refresh();
        known.set(id, { content, parent_id: at.parent });
        return { ok: true, message: JSON.stringify({ 넣었어요: id, content: brief(content) }), summary: `항목을 넣었어요: ${addWhat(v)}` };
      },
    },
    {
      name: 'help', desc: '명령이 받는 값의 뜻을 봐요', risk: 'read',
      params: { command: { type: 'text', required: true, desc: '명령 이름' } },
      perform({ command }) {
        const c = api.commands.list().commands.find((x) => x.name === command);
        if (!c) return { ok: false, message: `${command} 명령은 없어요.` };
        const rows = Object.entries(c.params || {}).map(([k, p]) => (typeof p === 'string' ? `- ${k}: ${p}` : `- ${k}${p.required ? ' (필수)' : ''}: ${p.desc || ''}${p.one ? ` [${p.one.join(' · ')}]` : ''}`));
        return { ok: true, message: `${command}: ${c.label}\n${rows.join('\n') || '값이 없어요.'}`, summary: `${command} 명령의 값을 봤어요` };
      },
    },
    {
      name: 'open', desc: '화면을 그 항목 안으로 옮겨요 ("들어가 줘"일 때만)', risk: 'change',
      params: { id: { type: 'item', nullable: true } },
      plan: ({ id = null }) => `화면을 옮겨요 → ${label(id)}`,
      async perform({ id = null }) {
        await api.view.flush();
        await api.view.zoomTo(id);
        return { ok: true, message: `열었어요: ${label(id)}` };
      },
    },
    {
      name: 'bookmark', desc: '첨부 이미지를 항목으로 넣고 북마크를 달아요. name은 이미지의 글자 그대로, r은 이미지 전체를 1로 본 0~1 소수', risk: 'change',
      params: { file: { type: 'any', required: true }, items: { type: 'any', required: true, desc: '[{name, r: [x, y, 너비, 높이]}]' } },
      check({ file, items }) {
        const f = attachedOf(file);
        if (!f) return noFile(file);
        if (!IMAGE.test(f.file.type)) return `${f.name}은 이미지가 아니에요. bookmark는 이미지에만 쓸 수 있어요.`;
        return bookmarkRows(items).length ? null : 'items에 [{"name": "글자", "r": [x, y, 너비, 높이]}]를 하나 이상 주세요.';
      },
      plan: ({ file, items }) => `${attachedOf(file).name}을 항목으로 넣고 그 아래에 달아요\n${bookmarkRows(items).map((x) => `· ${short(x.name, 60)}`).join('\n')}`,
      async perform({ file, items }) {
        const f = attachedOf(file), rows = bookmarkRows(items);
        await api.view.flush();
        const at = await placeOf(undefined, undefined), up = await uploaded(f);
        const id = await api.nodes.create(at.parent, at.position, up.markdown);
        chained(id);
        // 진짜 북마크로 (파일 보기의 목록 · jump의 파일 북마크에 나와요). 좌표는 Baruk이 말한 그대로예요
        const made = rows.map((x) => ({ name: x.name, href: api.files.addMark('img', up.url, x, { node: id, at: at.parent }).href }));
        await api.nodes.importItems(id, null, made.map((x) => ({ depth: 0, text: `[${x.name}](${x.href})` })));
        await api.view.refresh();
        known.set(id, { content: up.markdown, parent_id: at.parent });
        return { ok: true, message: JSON.stringify({ 넣었어요: id, 북마크: rows.length }), summary: `${f.name}을 넣고 북마크 ${rows.length}개를 만들었어요` };
      },
    },
  ];
  return { tools, note, label, toId, unfound, resolve, uploaded };
}
