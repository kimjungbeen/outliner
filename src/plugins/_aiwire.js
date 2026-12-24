// AI 접속 (ai가 써요): 접속 목록 · 키 보관과, AI 서비스와 주고받기 (Baruk · OpenAI 형식 · Claude). 화면 · 대화 내용은 몰라요
// 목록은 저장 칸(다른 기기와 맞춰요), 키는 비밀 칸(api.secrets — 이 기기에만). 앱 서버를 거쳐 불러요 (api.net)

export const KINDS = { // 종류 → 이름 · 기본 주소 (주소 뒤에 붙는 길은 종류마다 달라요)
  baruk: { name: 'Baruk (이 기기)', url: '127.0.0.1:4310' },
  openai: { name: 'OpenAI 형식 (GPT · Ollama · LM Studio …)', url: 'https://api.openai.com/v1' },
  anthropic: { name: 'Claude (Anthropic)', url: 'https://api.anthropic.com/v1' },
};
const FIRST = [{ id: 'baruk', name: 'Baruk', kind: 'baruk', url: '', model: '', max_tokens: null }]; // 처음에는 이 기기의 Baruk 하나
const ANTHROPIC_VERSION = '2026-10-21';
export const CLAUDE_MAX_TOKENS = 16000; // Claude는 답 최대 길이를 꼭 받아요
const LOCAL = ['127.0.0.1', 'localhost', '[::1]'];
/** 서비스의 도구 호출 기능을 쓰는지 — Baruk은 자기 기능(<tool_call>)이 따로라 글 속 <outliner> 명령으로 주고받아요 */
export const usesTools = (c) => c.kind !== 'baruk';

/** 스트리밍 응답을 줄 단위로: 끝([DONE])까지 data를 하나씩 내줘요. 끝 표시 없이 끊기면 알려요 */
async function* events(res) {
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let rest = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) throw new Error('답이 끝나기 전에 연결이 끊겼어요.');
    const rows = (rest + value).split('\n');
    rest = rows.pop();
    for (const row of rows) {
      if (!row.startsWith('data:')) continue; // 빈 줄과 '기다리는 중' 표시
      const data = row.slice(5).trim();
      if (data === '[DONE]') return;
      const event = JSON.parse(data);
      if (event.error) throw new Error(event.error.message);
      yield event;
    }
  }
}

/** Claude의 스트리밍 이벤트 → OpenAI 형식의 조각 ({ choices: [{ delta: { content } }] }) */
async function* claudeEvents(res) {
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let rest = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) throw new Error('답이 끝나기 전에 연결이 끊겼어요.');
    const rows = (rest + value).split('\n');
    rest = rows.pop();
    for (const row of rows) {
      if (!row.startsWith('data:')) continue; // event: 줄과 빈 줄
      const event = JSON.parse(row.slice(5));
      if (event.type === 'content_block_delta' && event.delta?.type === 'text_delta') yield { choices: [{ delta: { content: event.delta.text } }] };
      else if (event.type === 'content_block_start' && event.content_block?.type === 'tool_use') yield { choices: [{ delta: { tool_calls: [{ index: event.index, id: event.content_block.id, function: { name: event.content_block.name, arguments: '' } }] } }] };
      else if (event.type === 'content_block_delta' && event.delta?.type === 'input_json_delta') yield { choices: [{ delta: { tool_calls: [{ index: event.index, function: { arguments: event.delta.partial_json } }] } }] };
      else if (event.type === 'message_stop') return;
      else if (event.type === 'error') throw new Error(event.error?.message || 'Claude 오류');
    }
  }
}

/** OpenAI 형식의 대화 → Claude의 messages (글 · 이미지 · 도구 호출 · 도구 결과 조각). 빈 메시지는 Claude가 받지 않아 빼요.
 *  도구 결과(role tool)는 사용자 차례의 tool_result로, 같은 차례가 이어지면 한 메시지로 합쳐요 (도구 결과가 앞) */
export function claudeMessages(list) {
  const out = [];
  for (const { role, content, tool_calls: calls, tool_call_id: callId } of list) {
    const parts = content == null ? [] : typeof content === 'string' ? [{ type: 'text', text: content }] : content;
    const blocks = role === 'tool' ? [{ type: 'tool_result', tool_use_id: callId, content: String(content ?? '') }] : parts.flatMap((p) => {
      if (p.type === 'text') return String(p.text || '').trim() ? [{ type: 'text', text: p.text }] : [];
      const m = /^data:([\w/+.-]+);base64,(.*)$/s.exec(p.image_url?.url || '');
      return m ? [{ type: 'image', source: { type: 'base64', media_type: m[1], data: m[2] } }] : [];
    });
    for (const c of calls || []) blocks.push({ type: 'tool_use', id: c.id, name: c.function.name, input: parseArgs(c.function.arguments) });
    const as = role === 'tool' ? 'user' : role;
    if (!blocks.length) continue;
    const last = out.at(-1);
    if (last?.role === as) last.content.push(...blocks); else out.push({ role: as, content: blocks });
  }
  return out;
}
/** 도구 호출의 값 글(JSON) → 객체 (깨졌으면 {}) */
export const parseArgs = (s) => { try { const v = JSON.parse(s || '{}'); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch { return {}; } };

/** 접속 목록 · 키 · 요청. changed(): 목록 · 오류가 바뀌면 (패널을 다시 그려요) */
export function connections(api, changed) {
  const conn = { list: [], current: '', keys: {}, key: '', error: '' }; // keys: 접속 → 키가 있는지 · key: 접속 칸에 쓰는 중인 새 키
  let saving = Promise.resolve(), edits = 0; // edits: 고친 횟수 — 받는 동안 고쳤으면 받은 것으로 덮지 않아요
  const chosen = () => conn.list.find((c) => c.id === conn.current) || conn.list[0] || FIRST[0];
  const addressOf = (c) => (c.url || KINDS[c.kind].url).trim().replace(/\/+$/, '');
  const server = (c = chosen()) => { const u = addressOf(c); return u.includes('://') ? u : `${location.protocol}//${u}`; };
  const hostOf = (c) => { try { return new URL(server(c)).hostname; } catch { return ''; } };
  const isLocal = (c) => LOCAL.includes(hostOf(c));
  const keyOf = (c) => api.secrets.get(`key.${c.id}`).catch(() => null);
  async function load() {
    const at = edits;
    try {
      const got = await api.storage.get('connections').catch(() => null);
      const list = Array.isArray(got) && got.length ? got.filter((c) => c && KINDS[c.kind]) : FIRST.map((c) => ({ ...c }));
      const current = (await api.storage.get('current').catch(() => null)) || list[0].id;
      const keys = Object.fromEntries(await Promise.all(list.map(async (c) => [c.id, !!(await keyOf(c))])));
      if (at === edits) Object.assign(conn, { list, current, keys, error: '' });
    } catch (e) { conn.error = `접속 목록을 받지 못했어요: ${e.message}`; }
    changed();
  }
  /** 고친 목록을 차례로 저장해요 (쓰는 동안 칸의 글은 그대로 두고, 보내기는 저장이 끝나기를 기다려요) */
  const keep = () => {
    edits++;
    const list = conn.list.map(({ id, name, kind, url, model, max_tokens }) => ({ id, name: String(name).trim() || '이름 없음', kind, url: String(url).trim(), model: String(model).trim(), max_tokens })), current = conn.current;
    saving = saving.then(() => Promise.all([api.storage.set('connections', list), api.storage.set('current', current)])).then(() => { conn.error = ''; }, (e) => { conn.error = `저장하지 못했어요: ${e.message}`; }).then(changed);
    changed();
  };
  const edit = (name, value) => { chosen()[name] = value; keep(); };
  const pick = (id) => { conn.current = id; conn.key = ''; keep(); };
  const add = () => {
    const id = `c${Date.now().toString(36)}`;
    conn.list = [...conn.list, { id, name: '새 AI', kind: 'openai', url: '', model: '', max_tokens: null }];
    pick(id);
  };
  const remove = () => {
    if (conn.list.length < 2) return;
    const gone = chosen();
    conn.list = conn.list.filter((c) => c !== gone);
    api.secrets.set(`key.${gone.id}`, null).catch(() => {}); // 이 기기의 키도 지워요
    pick(conn.list[0].id);
  };
  const saveKey = async (value) => {
    const c = chosen();
    try { await api.secrets.set(`key.${c.id}`, value.trim() || null); conn.keys[c.id] = !!value.trim(); conn.key = ''; conn.error = ''; }
    catch (e) { conn.error = `키를 저장하지 못했어요: ${e.message}`; }
    changed();
  };
  /** AI에 요청 하나 → 응답. 키는 종류마다 다른 헤더로 보내요. 오류는 글로 알려요 */
  async function request(c, path, body, signal) {
    const key = await keyOf(c), url = server(c);
    const auth = !key ? {} : c.kind === 'anthropic' ? { 'x-api-key': key } : { Authorization: `Bearer ${key}` };
    const res = await api.net.fetch(`${url}/${path}`, { method: 'POST', signal, headers: { 'Content-Type': 'application/json', ...(c.kind === 'anthropic' ? { 'anthropic-version': ANTHROPIC_VERSION } : {}), ...auth }, body: JSON.stringify(body) });
    if (res.ok) return res;
    if (res.status === 502) throw new Error(`${c.name}(${url})에 연결할 수 없어요. 주소와 서버가 켜져 있는지 확인해 주세요.`);
    const failed = await res.json().catch(() => null);
    throw new Error(failed?.error?.message || failed?.error || `${c.name} 오류 (${res.status})`);
  }
  /** 대화 하나 보내기 → 조각들 (OpenAI 형식 { choices: [{ delta: { content, tool_calls } }] }, Baruk이면 baruk_* 이벤트도)
   *  tools: [{ name, description, parameters }] — 서비스의 도구 호출 기능으로 보내요 (Baruk은 자기 도구가 따로라 보내지 않아요 — usesTools) */
  async function stream(c, system, talk, signal, tools = []) {
    if (c.kind === 'anthropic') {
      if (!c.model) throw new Error(`${c.name}: 접속 칸에 모델 이름을 적어 주세요 (예: claude-opus-5-5).`);
      const t = tools.length ? { tools: tools.map(({ name, description, parameters }) => ({ name, description, input_schema: parameters })) } : {};
      return claudeEvents(await request(c, 'messages', { model: c.model, max_tokens: c.max_tokens || CLAUDE_MAX_TOKENS, system, messages: claudeMessages(talk), stream: true, ...t }, signal));
    }
    // Baruk · OpenAI 형식
    const extra = { ...(c.model ? { model: c.model } : {}), ...(c.max_tokens ? { max_tokens: c.max_tokens } : {}) };
    const t = tools.length ? { tools: tools.map((f) => ({ type: 'function', function: f })) } : {};
    return events(await request(c, c.kind === 'baruk' ? 'v1/chat/completions' : 'chat/completions', { ...extra, messages: [{ role: 'system', content: system }, ...talk], stream: true, ...t }, signal));
  }
  return { conn, saved: () => saving, chosen, server, hostOf, isLocal, load, edit, pick, add, remove, saveKey, request, stream };
}
