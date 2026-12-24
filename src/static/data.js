// 데이터: 불러온 항목 · 저장 줄 · 새 항목 번호 · 되돌리기 기록. 화면을 그리지 않아요 — 뷰어와 앱이 함께 써요
// 그리기는 위층(app.js)의 일이라 hooks로 불러요: app.js가 시작할 때 setHooks로 넣어요
import { CLIENT_ID, emit, http, state, timers } from './base.js';
import { chInsert as chIns, chRemove as chRem } from './lib.js';

/** 위층이 넣어 주는 일 — 아래층이 위층을 가져오지 않으려고 (순환 의존을 만들지 않아요) */
const hooks = {};
const setHooks = (h) => Object.assign(hooks, h);
const refresh = () => hooks.reload(); // 서버에서 지금 화면을 다시 받아 그려요

const PAGE = 300;
const ck = (id) => (id === null ? 'root' : id);
/** 서버에서 읽기 — 항목을 읽는 길은 이것 하나 (/api/read · backend/read.py의 what) */
const read = (what, args = {}) => http('/api/read', 'POST', { what, ...args });
/** 서버에서 바꾸기 — 항목을 바꾸는 길은 이것 하나 (/api/apply · backend/apply.py의 ops).
 *  record: 되돌리기 기록을 남길까요 (남기면 → r.undo 표를 history.undoApply(r)로 쌓아요). 틀리면 { error } */
const write = (ops, { record = true } = {}) => http('/api/apply', 'POST', { ops, record });
const create = async (parent_id, position, content = '') => (await write([{ create: { parent_id, position, content } }], { record: false })).made?.[0];
const patch = (id, body) => write([{ id, ...body }], { record: false }); // 글 입력 · 접기 저장 (글 되돌리기는 앱이 따로)

// 화면은 서버 응답을 기다리지 않고 먼저 바뀌어요(새 항목 · 삭제 · 접기). 서버에 보내는 일은 이 줄(wq)에 순서대로 서요.
// 다른 요청은 flushAll()로 이 줄이 비기를 기다린 뒤에 나가서, "만들기 → 수정 → 삭제" 순서가 뒤집히지 않아요.
let wq = Promise.resolve();
let leaving = false; // 페이지를 떠나는 중에 끊긴 요청은 오류가 아니에요
addEventListener('pagehide', () => { leaving = true; });
addEventListener('pageshow', () => { leaving = false; });
const logErr = (e) => { if (!leaving) console.error(e); };
addEventListener('unhandledrejection', (e) => { if (leaving || /Failed to fetch|Load failed|NetworkError/i.test(String(e.reason?.message ?? e.reason))) e.preventDefault(); }); // 떠나는 중 · 서버가 잠깐 끊긴 요청은 조용히
const later = (fn) => { wq = wq.then(fn).catch(logErr); };

// 새 항목 id를 서버에서 미리 받아 둬요 → Enter를 누르는 순간 바로 진짜 id로 만들 수 있어요.
const idPool = [];
let refilling = null;
function refillIds() {
  if (refilling) return refilling;
  refilling = write([{ reserve: 100 }], { record: false }).then((r) => { const m = r.made[0]; for (let i = 0; i < m.count; i++) idPool.push(m.first + i); })
    .catch(logErr).finally(() => { refilling = null; });
  return refilling;
}
async function newId() {
  if (idPool.length < 30) refillIds();
  while (!idPool.length) await refillIds();
  return idPool.shift();
}
function newIdNow() { // 풀에 있으면 기다리지 않고 바로 (없을 때만 null)
  if (idPool.length < 30) refillIds();
  return idPool.length ? idPool.shift() : null;
}
/** 화면에 먼저 새 항목을 만들었어요 → 서버에는 순서대로 저장 (before: 같이 보낼 바꾸기 — Enter로 나눈 앞 글처럼).
 *  undo: 되돌리기 칸 { k: 'apply', token: null } — 저장이 끝나면 서버의 표를 채워요 (⌘Z는 flushAll로 그때까지 기다려요) */
function saveNew(node, parent, index, { before = [], undo: entry = null } = {}) {
  later(async () => {
    if (timers.has(node.id)) { clearTimeout(timers.get(node.id)); timers.delete(node.id); } // 아래 content에 이미 담겨요
    const r = await write([...before, { create: { id: node.id, parent_id: parent, position: index, content: node.content } }], { record: !!entry });
    if (entry) entry.token = r.undo ?? null;
  });
}

// ---- 데이터 (부분 로딩) ----
function upsert(n) {
  const o = state.nodes.get(n.id);
  if (!o) { state.nodes.set(n.id, { ...n }); return; }
  const dirty = timers.has(n.id); // 아직 저장 안 된 내 입력은 서버 값으로 덮지 않아요
  const keep = o.content;
  Object.assign(o, n);
  if (dirty) o.content = keep;
}
function ingest(view) {
  for (const n of view.nodes) upsert(n);
  for (const [k, l] of Object.entries(view.lists)) {
    state.ch.set(k === 'root' ? null : +k, { ids: l.ids, total: l.total, show: Math.max(PAGE, l.ids.length) });
  }
}
const hasKids = (n) => (state.ch.has(n.id) ? state.ch.get(n.id).total > 0 : !!n.hk);
const isOpen = (n) => hasKids(n) && !n.collapsed;
const kidNodes = (pid) => (state.ch.get(pid)?.ids ?? []).map((id) => state.nodes.get(id)).filter(Boolean);

function chInsert(pid, id, idx) {
  const c = state.ch.get(pid);
  const inside = chIns(c, id, idx);
  if (inside && (idx ?? c.ids.length - 1) <= c.show) c.show++; // 보이던 항목은 그대로 보이고 새 항목도 보이게 ('더 보기' 경계에서 밀려나지 않게)
  const pn = state.nodes.get(pid);
  if (pn) pn.hk = 1;
  return inside;
}
function chRemove(pid, id) {
  const c = state.ch.get(pid);
  const had = chRem(c, id);
  const pn = state.nodes.get(pid);
  if (pn && c) pn.hk = c.total > 0 ? 1 : 0;
  return had;
}
function purge(id) {
  const c = state.ch.get(id);
  if (c) for (const cid of c.ids) purge(cid);
  state.ch.delete(id);
  state.nodes.delete(id);
  state.sel.delete(id);
}

async function saveNow(id) {
  if (!timers.has(id)) return;
  clearTimeout(timers.get(id));
  timers.delete(id);
  const n = state.nodes.get(id);
  if (!n) return;
  await wq; // 아직 서버에 안 만들어진 항목이면 만들어진 뒤에 저장해요
  await patch(id, { content: n.content });
  emit('node:update', n);
}
const flushAll = async () => { await wq; await Promise.all([...timers.keys()].map(saveNow)); };
addEventListener('pagehide', () => {
  for (const id of timers.keys()) {
    const n = state.nodes.get(id);
    if (n) fetch('/api/apply', { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json', 'X-Client-Id': CLIENT_ID }, body: JSON.stringify({ ops: [{ id, content: n.content }], record: false }) }).catch(() => {});
  }
});

/** 항목 하나를 바로 고쳐 저장하고 그 줄을 다시 그려요 (플러그인 api.nodes.update) */
async function updateNode(id, changes) {
  const n = state.nodes.get(id);
  if (!n) return;
  clearTimeout(timers.get(id));
  timers.delete(id);
  Object.assign(n, changes);
  await patch(id, changes);
  emit('node:update', n);
  hooks.redraw(id);
}
/** 서버에서 이미 바꾼 항목(api.nodes.update → apply)을 화면 쪽에도 맞추고 그 줄만 다시 그려요 */
function showChanged(id, changes) {
  const n = state.nodes.get(id);
  if (!n) return;
  Object.assign(n, changes);
  emit('node:update', n);
  hooks.redraw(id);
}

function toggle(n, force) {
  const want = force === undefined ? (n.collapsed ? 0 : 1) : force;
  if (!!want === !!n.collapsed) return;
  n.collapsed = want;
  later(() => patch(n.id, { collapsed: want }));
  hooks.redraw(n.id); // 서버 응답을 기다리지 않고 바로 고쳐요
}

// ---- 되돌리기 기록 (일은 app.js · 글자 묶기는 format.js) ----
const undo = { stack: [], redo: [], busy: false, max: 300 };

export { PAGE, ck, read, write, create, patch, later, logErr, refillIds, newId, newIdNow, saveNew, upsert, ingest, hasKids, isOpen, kidNodes, chInsert, chRemove, purge, saveNow, flushAll, updateNode, showChanged, toggle, undo, refresh, hooks, setHooks };
