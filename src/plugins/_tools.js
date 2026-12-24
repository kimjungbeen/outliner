// 여러 명령이 함께 쓰는 트리 도구. WorkFlowy의 getVisibleChildren/커서 순회 대신 재귀로 다뤄요.
import { escapeRe } from '/kit/text.js';
const TAG_RE = /(?:^|\s)([#@][\p{L}\p{N}][\p{L}\p{N}_:-]*)/gu;

/** 글에서 part(없으면 글 전체)를 mark(** * ` ~~)로 감싸거나 풀어요 → 새 글 | null (part가 없어요) */
export function toggleMark(s, mark, part = '') {
  const m = escapeRe(mark), c = escapeRe(mark[0]);
  if (!part) { const whole = new RegExp(`^\\s*${m}(?!${c})(.+?)(?<!${c})${m}\\s*$`, 's').exec(s); if (whole) return whole[1]; }
  const target = part || s.trim();
  if (!target) return null;
  const wrapped = new RegExp(`(?<!${c})${m}${escapeRe(target)}${m}(?!${c})`);
  if (wrapped.test(s)) return s.replace(wrapped, () => target);
  return s.includes(target) ? s.replace(target, () => `${mark}${target}${mark}`) : null;
}
/** part(없으면 글 전체)를 색 hex로 칠해요 (null이면 지우기) → 새 글 | null */
export function paintText(s, hex, part = '') {
  const open = hex ? `=={${hex}}` : '', close = hex ? '==' : '', COLOR = '(?:\\{[0-9a-zA-Z]+\\})?';
  if (!part) { const whole = new RegExp(`^\\s*==${COLOR}(.+?)==\\s*$`, 's').exec(s); if (whole) return `${open}${whole[1]}${close}`; }
  const target = part || s.trim();
  if (!target) return null;
  const painted = new RegExp(`==${COLOR}${escapeRe(target)}==`);
  if (painted.test(s)) return s.replace(painted, () => `${open}${target}${close}`);
  return hex && s.includes(target) ? s.replace(target, () => `${open}${target}${close}`) : null;
}

/** 텍스트 안의 #태그/@태그 목록 (끝의 콜론은 제거) */
export const tagsOf = (s) => [...s.matchAll(TAG_RE)].map((m) => m[1].replace(/:{1,2}$/, ''));

export default function makeTools(api) {
  // 불러온 자식들을 순서대로. 하위 전체가 필요한 명령은 실행 전에 api.nodes.loadSubtree()가 먼저 불러와요 (_kit.js의 preload)
  /** id의 자식들. null이면 최상위 */
  const kids = (id) => api.nodes.children(id);
  /** 지금 화면의 기준 항목 id (WorkFlowy의 currentItem). 최상위 화면이면 null */
  const root = () => api.view.zoomId();

  /** 기준 항목의 모든 하위 항목 (기준 항목 자신은 제외) */
  function* descendants(id = root()) {
    for (const c of kids(id)) {
      yield c;
      yield* descendants(c.id);
    }
  }
  /** 기준 항목 자신(있으면) + 모든 하위 항목 */
  function* scope() {
    const r = root();
    if (r !== null) yield api.nodes.get(r);
    yield* descendants();
  }

  /** 명령이 다룰 항목: 고른 항목이 있으면 그 항목들만(화면 순서), 없으면 지금 화면(기준 항목 + 하위 전부 — 먼저 불러와요)
   *  → { nodes, sel: 고른 항목인지, text: '선택한 항목 3개' · '지금 화면 아래 12개 항목' · '전체 …' } */
  async function picked() {
    const ids = api.view.selection();
    if (ids.length) {
      const nodes = ids.map((id) => api.nodes.get(id)).filter(Boolean);
      return { nodes, sel: true, text: `선택한 항목 ${nodes.length}개` };
    }
    await api.nodes.loadSubtree(root());
    const nodes = [...scope()].filter(Boolean);
    return { nodes, sel: false, text: root() === null ? `전체 ${nodes.length}개 항목` : `지금 화면 아래 ${nodes.length}개 항목` };
  }

  /** n의 조상 id 목록 (기준 항목 아래쪽까지만) */
  function ancestorsUpTo(n, stop = root()) {
    const out = [];
    let p = n.parent_id;
    while (p !== null && p !== stop) {
      out.push(p);
      p = api.nodes.get(p)?.parent_id ?? null;
    }
    return out;
  }

  const expandOps = (ids) => [...new Set(ids)].map((id) => ({ id, collapsed: 0 }));
  const label = () => (root() === null ? '홈' : api.nodes.get(root())?.content || '(빈 항목)');
  /** 값으로 수행하는 명령의 대상: 고른 항목, 없으면 커서 항목 */
  function targets() {
    const sel = api.view.selection(), c = api.view.cursorId();
    return (sel.length ? sel : c != null ? [c] : []).map((id) => api.nodes.get(id)).filter(Boolean);
  }
  const NO_TARGET = { ok: false, message: '대상이 없어요. 항목에 커서를 두거나 항목을 고르세요.' };
  /** 대상 항목들의 글을 change(글) → 새 글 | null 로 바꿔요 (⌘Z 돼요) → { ok, message } */
  async function editTargets(change) {
    const nodes = targets();
    if (!nodes.length) return NO_TARGET;
    await api.view.flush();
    let n = 0;
    for (const node of nodes) {
      const next = change(node.content);
      if (next == null || next === node.content) continue;
      await api.nodes.update(node.id, { content: next });
      n++;
    }
    return n ? { ok: true, message: `${n}개 항목을 바꿨어요` } : { ok: false, message: '바꿀 글을 찾지 못했어요 (바뀐 것 없음)' };
  }
  return { targets, editTargets, NO_TARGET, kids, root, descendants, scope, picked, ancestorsUpTo, expandOps, label, tagsOf };
}
