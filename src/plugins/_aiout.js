// AI 답을 아웃라이너로 (ai가 써요): 답 하나를 항목으로 넣기 · 대화 전체를 항목으로 남기기. 대화 · 접속은 몰라요
// 넣는 자리: 커서 항목(here) 바로 뒤 — 없으면 지금 화면 맨 아래. 글의 목록(- · * · 1.)과 들여쓰기는 하위 항목으로
import { hms, ymd } from '/kit/format.js';

/** 글 → [{ text, depth }]: 빈 줄은 빼고, 목록 기호는 떼고, 들여쓰기(2칸 · 탭)는 단계로 */
export function outlineOf(text) {
  const rows = [];
  for (const raw of String(text).replace(/\r/g, '').split('\n')) {
    if (!raw.trim()) continue;
    const indent = raw.match(/^[ \t]*/)[0].replace(/\t/g, '  ').length;
    const body = raw.trim().replace(/^(?:[-*+•]|\d+[.)])\s+/, '');
    const listed = body !== raw.trim();
    rows.push({ text: body, indent, listed });
  }
  // 들여쓰기 칸 수 → 단계 (앞 줄보다 깊으면 한 단계씩만 내려가요)
  const out = [], stack = [];
  for (const r of rows) {
    while (stack.length && stack.at(-1) >= r.indent) stack.pop();
    out.push({ text: r.text, depth: stack.length });
    stack.push(r.indent);
  }
  return out;
}

/** 넣을 자리: 커서 항목 바로 뒤 (없으면 지금 화면 맨 아래) → { parent, position } */
function placeAfter(api, here) {
  const n = here != null ? api.nodes.get(here) : null;
  if (n) {
    const sibs = api.nodes.children(n.parent_id) || [];
    const i = sibs.findIndex((x) => x.id === n.id);
    return { parent: n.parent_id, position: i < 0 ? sibs.length : i + 1 };
  }
  const zoom = api.view.zoomId();
  return { parent: zoom, position: (api.nodes.children(zoom) || []).length };
}

/** rows([{ text, depth }])를 그 자리부터 차례로 → 맨 위 항목 번호들 */
async function place(api, rows, at) {
  await api.view.flush();
  const parents = [at.parent], counts = new Map(), tops = [];
  let pos = at.position;
  for (const r of rows) {
    const depth = Math.min(r.depth, parents.length - 1);
    parents.length = depth + 1;
    const parent = parents[depth];
    const position = depth === 0 ? pos++ : (counts.get(parent) ?? 0);
    const id = await api.nodes.create(parent, position, r.text);
    if (depth > 0) counts.set(parent, position + 1); else tops.push(id);
    parents.push(id);
  }
  await api.view.refresh();
  return tops;
}

/** 답 하나를 항목으로 → 넣은 항목 수 */
export async function insertAnswer(api, text, here) {
  const rows = outlineOf(text);
  if (!rows.length) return 0;
  await place(api, rows, placeAfter(api, here));
  return rows.length;
}

/** 대화 전체를 항목으로 남겨요: "AI 대화 · 날짜" 아래에 말과 답을 차례로 (답의 목록은 그 답 아래 하위로) → 만든 항목 번호 */
export async function saveConversation(api, lines, here, name = 'AI') {
  const said = lines.filter((l) => l.kind === 'user' || l.kind === 'answer');
  if (!said.length) return null;
  const d = new Date();
  const rows = [{ text: `${name} 대화 · ${ymd(d)} ${hms(d).slice(0, 5)}`, depth: 0 }];
  for (const l of said) {
    const parts = outlineOf(l.text);
    if (!parts.length) continue;
    const who = l.kind === 'user' ? '나' : name;
    rows.push({ text: `**${who}**: ${parts[0].text}`, depth: 1 });
    for (const r of parts.slice(1)) rows.push({ text: r.text, depth: 2 + r.depth });
  }
  const [top] = await place(api, rows, placeAfter(api, here));
  return top;
}
