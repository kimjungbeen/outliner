// 플러그인 API — 앱과 플러그인이 만나는 단 하나의 다리예요.
// 플러그인(plugins/*.js)은 이 api 객체만 받아 써요: 앱 안쪽 파일(/app.js · /dialog.js · /lib.js …)을 가져오거나 서버 주소(/api/…)를 직접 부르지 않아요.
// (바깥 서비스 — Dropbox API 같은 — 는 플러그인이 직접 fetch해도 돼요. 앱 서버만 api로)
// 플러그인은 사용자가 부를 때만 실행돼요 — 단축키 · ⌘/ 명령 목록 · 선택 막대 · 글자 메뉴. 앱이 그리거나 고칠 때 끼어드는 길은 없어요.
//
//   api.commands  명령 등록 · 실행 · 목록 · 단축키 · 선택 막대 · 글자 메뉴 설정
//   api.actions   사람이 하는 일 지켜보기 · 명령을 사람처럼 부르기 (actions.js — 매크로가 써요)
//   api.doc       항목 다루기 (쉬운 길): get · find · search로 읽고 change(tx => …) 하나로 바꿔요 — ⌘Z 한 번에
//   api.nodes     항목 읽기 · 바꾸기 (낮은 길): apply(ops) · query · pick · search …
//   api.view      화면: 지금 화면 · 커서 · 선택 · 들어가기 · 펼쳐 보이기 · 강조 · 다시 그리기
//   api.text      글자 칸: 감싸기 · 제목 단계 · 형광펜 (서식 명령)
//   api.files     첨부: 올리기 · 넣기 · 고르기 · 내려받기 · 목록 · 지우기 · 파일 보기(PDF · 북마크 · 재생)
//   api.export    내보내기: 형식별 받기 · 인쇄용 문서 · 인쇄 · 서버 PDF
//   api.backup    바깥 저장소와 맞추기: DB 사본 · 받은 사본으로 바꾸기 · 3-way 합치기 (저장소 접속은 플러그인이)
//   api.net       브라우저에서 바로 부를 수 없는 이 기기의 서비스를 앱 서버를 거쳐 부르기
//   api.ui        플러그인 UI 부품 (플러그인에 HTML · CSS 없이): sheet + VStack · Text · Button …(view.js — 코드로 화면 짜기) · form(칸 · 미리 보기) · choose · ask · confirmDelete · prompt · toast · 입력 기록
//   api.md        글 읽기 규칙: 마크다운 조각 · 검색어 · 강조 조각
//   api.mobile    모바일 보조 키 배치
//   api.storage   이 플러그인의 저장 칸 (DB) · api.store(이름): 여러 플러그인이 같이 쓰는 칸 ('core'는 앱 것이라 안 돼요)
//   api.secrets   이 플러그인의 비밀 칸 (API 키 · 토큰 — DB 밖 이 기기에만, 백업 · 맞추기에 실리지 않아요)
//   api.ready     모든 플러그인을 읽었을 때 끝나는 Promise (다른 명령의 이름 · 값을 봐야 하는 플러그인이 기다려요)
//   api.vendor(경로)  앱이 같이 싣고 있는 외부 라이브러리 (src/static/vendor/…)
//   api.icon(이름)    앱 아이콘 (svg 글 — icons.js) · api.icons() 이름 목록 · 단추에는 api.ui.IconButton(api.icon('copy'), …)
import { core } from './app.js';
import { selectOffsets, selOffsets } from './format.js';
import { uploadFile } from './attachfile.js';
import * as actions from './actions.js';
import { copyText, readClip } from './clip.js';
import { copySelected, deleteSelected } from './rangedrag.js';
import { http, postForm, settle, state, toast } from './base.js';
import { modalCount } from './dialog.js';
import * as uiKit from './ui.js';
import { pdfPreview } from './pdfpreview.js';
import { assignShortcut, myShortcuts, saveShortcuts, myPlaces, savePlaces, copyNodeUrl, nodeEmbed, fmtCombo, inMenuBar, inSelBar, inTagMenu, inTextBar, keyOfCommand, fmtKeys, oneUndo, openHit, openInPlace, pal, paletteCommands, restoreFocusAfterPalette, runCommandNow, setHighlight, setSelBar, setTagMenu, setTextBar } from './commands.js';
import { CORE_KEYS } from './cmdlist.js';
import { attachEl, pickAttachFiles, placeTokens } from './attach.js';
import { paintText } from './paint.js';
import { fileText } from './filetext.js';
import { sleep } from './kit/async.js';
import { pickFile } from './kit/dom.js';
import { downloadAttachments, markHref, listMarks } from './marks.js';
import { addMark, MARKS } from './markup.js';
import { openMediaAt, playUnder } from './media.js';
import { notePdf, pdfText } from './pdfdoc.js';
import { blankSheet, openSheet, sheetText } from './sheet.js';
import { blankDoc, docText, openDoc } from './doc.js';
import { hwpText } from './hwp.js';
import { pptxText } from './pptx.js';
import { zipText } from './zip.js';
import { heicToJpeg } from './heic.js';
import { rawToJpeg } from './raw.js';
import { paintMenuBar } from './select.js';
import { mobileCfg } from './mobile.js';
import { fileTokens, fmtTime, parseQuery, splitHighlight, splitHighlightRegex } from './lib.js';
import { hlDark, mdSegments } from './markdown.js';
import { buildPdfHtml, PDF_DEFAULTS } from './pdfexport.js';
import { decodeCaptions, mp4Subtitles, parseCaptions } from './captions.js';
import { txt } from './text.js';
import { icon, iconNames } from './icons.js';
import { cardOnScreen } from './viewcard.js';

const cursorId = () => pal.prevId ?? state.focusId; // 명령을 실행하기 직전에 커서가 있던 항목
const q = (o) => Object.entries(o).filter(([, v]) => v !== null && v !== undefined && v !== false).map(([k, v]) => `${k}=${encodeURIComponent(v === true ? 1 : v)}`).join('&');

/** 명령 하나를 밖에 보일 꼴로 */
const describe = (c) => { const k = keyOfCommand(c.name); return { name: c.name, title: c.title || '', label: c.label || '', category: c.category || '', params: c.params || null, check: (v = {}) => c.check?.(v) || null, say: c.say ? (v = {}) => c.say(v) : null, risk: c.risk || 'change', riskOf: (v = {}) => c.riskOf?.(v) || c.risk || 'change', examples: c.examples || [], perform: !!c.perform, manual: !c.perform, keys: k ? fmtCombo(k) : '', bar: inSelBar(c), text: inTextBar(c), tag: inTagMenu(c), menu: inMenuBar(c) }; };
const commands = {
  /** 명령 등록: [{ name, label, category?(⌘/ 목록에서 묶어 보여줄 갈래 — 서식 · 편집 · 구조 · 보기 · 찾기 · 파일 · 도구 …), keys?, selection?, selectionMin?, text?, tag?, menu?, title?(목록 · 단추에 보일 이름 — 없으면 name), run(...args) }] — ⌘/ 명령 목록에 나타나요
   *  tag = true면 글 속 태그를 누를 때 불러요 (여럿이면 명령 이름으로 고르는 메뉴) — 누른 태그가 run의 첫 인자
   *  keys = 기본 단축키 ('Alt+C' — Mac ⌃C) · selection = 항목을 고르면 선택 막대에 뜰 단추 글 (selectionMin개 이상, 기본 1) · menu = 화면 위 메뉴바에 뜰 단추 글
   *  text = 글자를 고르면 뜨는 글자 메뉴의 단추 { label, title, style, group, order, active(ctx), hidden(ctx), render(ctx), marks } (app.js fmtBar) */
  add(list) { for (const c of list) paletteCommands.set(c.name, { label: '', ...c }); },
  remove(names) { for (const n of names) paletteCommands.delete(n); },                     // 등록한 명령 빼기 (매크로처럼 사용자가 만들고 지우는 명령)
  run: (name, ...args) => { const c = paletteCommands.get(name); if (c) return runCommandNow(c, ...args); }, // 다른 명령 실행 (args는 그 명령에게)
  /** 창 없이 값으로 바로 수행 → { ok, message } (값이 틀리면 ok: false) — list()의 params · risk · examples.
   *  perform이 없는 명령(값을 받지 않는 명령 — 창은 사람이 채워요)은 run으로 대신 불러 끝나기를 기다려요 → { ok, message, manual: true }
   *  ctx: 부르는 쪽 ({ via: 'macro' } 등) — 명령의 perform이 둘째 인자로 받아요 (예: 매크로에서 부른 검색은 직접 고를 때처럼 그 항목으로 가요)
   *  결과에 shown: true가 있으면 결과가 이미 화면에 보여요 — 부른 쪽이 글로 다시 알리지 않아도 돼요 */
  async perform(name, args = {}, ctx = {}) {
    const c = paletteCommands.get(name);
    if (!c) return { ok: false, message: txt('app.api.no_command', { name }) };
    await core.flushAll();
    if (c.perform) return oneUndo(() => c.perform(args, ctx)); // 여러 번 바꿔도 ⌘Z 한 번에
    if (Object.keys(args).length) return { ok: false, message: txt('app.api.takes_no_values', { name }) };
    await runCommandNow(c);
    return { ok: true, message: txt('app.api.called', { name }), manual: true };
  },
  /** 모든 명령과 지금 단축키: { core: 앱 자체 키 [{ text, keys }], commands: [{ name, title, label, params, check(값) → 오류 글 | null, risk, perform(값으로 바로), manual(값 없이 창으로만), keys, bar, text }] } */
  list: () => ({
    core: CORE_KEYS.map(([text, win, mac]) => ({ text, keys: core.isMac ? mac : win })),
    commands: [...paletteCommands.values()].sort((a, b) => a.name.localeCompare(b.name)).map(describe),
  }),
  get: (name) => { const c = paletteCommands.get(name); return c ? describe(c) : null; }, // 명령 하나 (list()의 commands와 같은 꼴) | null
  fmtKeys: (combo) => fmtKeys(combo),                                                    // 매크로 줄의 키 'Mod+Up' → '⌘↑' (맥) · 'Ctrl+↑'
  openList: () => core.openCmds(),                                                       // ⌘/ 명령 목록
  assignShortcut: (name) => { const c = paletteCommands.get(name); return c ? assignShortcut(c) : Promise.resolve(); }, // 단축키 지정 창 (닫히면 끝나요)
  shortcuts: () => myShortcuts(),                                // 사용자가 바꾼 단축키 { map: { 조합: 이름 }, off: [기본 단축키를 뺀 이름] }
  setShortcuts: (v) => saveShortcuts(v),                         // 통째로 바꾸기 (같은 꼴)
  places: () => myPlaces(),                                      // 사용자가 정한 명령 자리 { favs: [★ 이름], bar(선택 막대) · text(글자 메뉴) · tag(태그): { 이름: 켬 }, menu(메뉴바): [[이름, 켬]] }
  setPlaces: async (v) => { await savePlaces(v); core.paintSel(); core.fmtBar.update(); paintMenuBar(); }, // 통째로 바꾸기 (같은 꼴) — 화면에도 바로
  setSelectionBar: async (name, on) => { await setSelBar(name, on); core.paintSel(); },  // 선택 막대에 띄울지
  setTextMenu: async (name, on) => { await setTextBar(name, on); core.fmtBar.update(); }, // 글자 메뉴에 띄울지
  setTagMenu: (name, on) => setTagMenu(name, on),                // 태그를 누르면 부를지
};

/** 바꾸기 하나로 — 플러그인이 항목을 바꾸는 길은 모두 여기로 와요 (backend/apply.py). ops를 차례대로 하고 ⌘Z 한 번에 통째로 되돌려요.
 *  { id, content?, collapsed? } · { id, delete: true }(하위까지) · { ids | id, move: { parent_id, before_id? | after_id? } }(없으면 맨 끝)
 *  · { id, parent_id, position }(자리 숫자로 바로 — 형제 자리를 모두 계산해서 보낼 때)
 *  · { where: { by: 're' | 'find'(바꾸기의 찾을 글) | 'nth' | 'depth', value, root? }, do: 'fold' | 'unfold' | 'indent' | 'outdent' | 'delete' | 'show' }(서버에서 고르고 고른 항목마다 — 백만 개도 브라우저로 불러오지 않아요)
 *  opts: { dry(세기만), refresh(기본 true — 끝나면 화면을 한 번 다시 그려요), root(where의 기본 — 지금 화면) }
 *  → { ok, count, changed, undo, picked?, total? } · 틀리면 { error }(하나도 안 바꿔요). 아주 큰 바꾸기(60만 항목 넘게)는 되돌리기 기록이 없어요 */
async function apply(ops, { dry = false, refresh = true, root = state.zoom } = {}) {
  if (!dry) await core.flushAll();
  const r = await http('/api/apply', 'POST', { ops, root, dry });
  if (!r || r.error || dry) return r;
  if (r.undo) core.undoPush({ k: 'apply', token: r.undo });
  else if (r.changed) core.undoClear(); // 되돌릴 수 없는 큰 바꾸기 — 그 앞 기록과 어긋나요
  if (refresh && r.changed) await core.refresh();
  return r;
}

const nodes = {
  // ---- 읽기 ----
  get: (id) => state.nodes.get(id),
  loaded: () => [...state.nodes.values()],                       // 지금까지 불러온 항목들만 (전체가 아니에요) — 전체 하위가 필요하면 query() 또는 loadSubtree()
  children: (id) => core.kidNodes(id),                           // 불러온 자식들을 순서대로. 안 불러왔으면 [] — 순서는 이 배열이에요 (node.position은 믿지 마세요)
  loadSubtree: (id = state.zoom) => core.loadSubtree(id),        // id 아래 모든 하위 항목을 화면 쪽으로 불러와요 → { count, truncated } (20만 개까지 — 더 크면 query)
  /** 서버에서 조금씩 읽기 — 화면 아래 항목을 문서 차례로 (백만 개여도 브라우저에 다 싣지 않아요)
   *  { by?, value?(고르기 — 없으면 전부), root?(기본 지금 화면), after?(앞 결과의 next), limit?(기본 1000 · 최대 1만) }
   *  → { total, picked, nodes: [{ id, parent_id, depth(화면 바로 아래 0), content, collapsed, kids }], next(이어 받을 after | null) } */
  query: (spec = {}) => http('/api/read', 'POST', { what: 'query', root: state.zoom, ...spec }),
  /** 서버에서 고르기 (바꾸지 않아요 — 바꾸기는 apply의 { where, do }) { by, value, act?(하면 몇 개가 바뀔지 count), preview?: 줄 수, ids?: true, root? }
   *  → { total, picked, count?, rows: [{ depth, text, hit }], ids? } · 틀리면 { error } */
  pick: (spec) => http('/api/read', 'POST', { what: 'pick', root: state.zoom, ...spec }),
  /** 검색 → { results: [{ id, parent_id, content, path }], more, error? } — 공백 = AND · "구절" · -제외 · #태그는 그 태그만
   *  scope: 그 항목 하위에서만 · regex: 정규식 하나로(대소문자 무시) · after: 이 id 다음부터 이어 받기 */
  search: (text, { scope = null, limit = 100, regex = false, after = null } = {}) => http('/api/read', 'POST', { what: 'search', q: text, limit, scope, regex, after }),
  // ---- 바꾸기 ----
  apply,
  remove: (ids, opts) => apply(ids.map((id) => ({ id, delete: true })), opts), // 하위까지 지우기 — ⌘Z로 되살려요
  // 아래는 apply 하나를 부르는 짧은 길이에요 — 모두 ⌘Z가 돼요. 한 명령 안에서 여러 번 부르면 ⌘Z 한 번에 모두 되돌려요
  async create(parent_id, position, content = '') {               // position은 '몇 번째'(null = 맨 끝) → 새 id. 만든 뒤 view.refresh()
    const r = await apply([{ create: { parent_id, position, content } }], { refresh: false });
    if (r?.error) throw new Error(r.error);
    return r.made[0];
  },
  async update(id, changes) {                                    // { content?, collapsed? } 하나 — 바로 저장하고 그 줄만 다시 그려요
    const c = { ...changes };
    if ('collapsed' in c) c.collapsed = c.collapsed ? 1 : 0;
    const r = await apply([{ id, ...c }], { refresh: false });
    if (r?.error) throw new Error(r.error);
    core.showChanged(id, c);
  },
  async move(ids, parent_id, pos = {}) {                         // pos: { before } | { after } | {} (맨 끝) → 옮겼나 (자기 하위로는 false)
    const r = await apply([{ ids, move: { parent_id, before_id: pos.before ?? null, after_id: pos.after ?? null } }]);
    return !!r && !r.error;
  },
  async duplicate(id) {                                          // 하위까지 복제해 바로 다음 형제로 → 새 id (커서는 새 항목에)
    const r = await apply([{ duplicate: id }], { refresh: false });
    if (r?.error) throw new Error(r.error);
    state.focusId = r.made[0]; state.focusPos = 'end';
    await core.refresh();
    return r.made[0];
  },
  async importItems(parent_id, position, items) {                // position null = 맨 끝 · items: [{ depth, text, collapsed? }] (첫 항목 depth 0) → { tops, last, count }. 뒤에 view.refresh()
    const r = await apply([{ import: { parent_id, position, items } }], { refresh: false });
    return r?.error ? r : r.made[0];
  },
};

/** 문서 (api.doc) — 항목을 다루는 쉬운 길. 읽기는 항목 손잡이(get · find · descendants), 바꾸기는 change 하나.
 *  안에서는 /api/read · /api/apply만 써요 (nodes와 같은 길). 실패는 늘 예외로, 화면은 change가 끝나면 알아서 다시 그려요.
 *
 *    const n = await api.doc.get(id);                      // 불러오지 않은 항목도 (없으면 null)
 *    for await (const k of n.descendants()) …              // 하위 전부 — 백만 개도 조금씩
 *    const [newId] = await api.doc.change((tx) => {        // 묶음 하나 = 서버 한 번 = ⌘Z 한 번
 *      tx.edit(n, { content: '고친 글' });
 *      tx.add(n, '새 항목', { at: 0 });                     // at: 몇 번째 (없으면 맨 끝)
 *      tx.where({ depth: '2+' }).fold();                   // 서버에서 고르고 고른 항목마다
 *    });                                                   // → 만든 것들 (add · duplicate · paste 차례로)
 */
const ref = (x) => (x && typeof x === 'object' ? x.id : x ?? null); // 손잡이 · 항목 · id 어느 것이든 id로
const WHERE = { re: 're', nth: 'nth', depth: 'depth', level: 'depth' };
function whereOf(spec) { // { re | nth | depth(level): 값, root? } → apply · read의 고르기
  const k = Object.keys(WHERE).find((x) => spec?.[x] != null && spec[x] !== '');
  if (!k) throw new Error(txt('app.api.bad_pick'));
  return { by: WHERE[k], value: String(spec[k]), ...(spec.root !== undefined ? { root: ref(spec.root) } : {}) };
}
const needOk = (r) => { if (!r || r.error) throw new Error(r?.error || txt('app.api.no_response')); return r; };
function handle(row) { // 항목 손잡이 — 데이터 + 그 항목에서 할 수 있는 읽기
  return Object.freeze({
    id: row.id, parentId: row.parent_id ?? null, content: row.content ?? '', collapsed: !!row.collapsed,
    hasKids: !!(row.hk ?? row.kids), depth: row.depth,
    parent: () => (row.parent_id == null ? Promise.resolve(null) : doc.get(row.parent_id)),
    /** 바로 아래 자식들 (차례대로, 많아도 모두) */
    async children() {
      const out = [];
      for (let offset = 0; ; offset += 5000) {
        const r = needOk(await http('/api/read', 'POST', { what: 'children', parent: row.id, offset, limit: 5000 }));
        out.push(...r.nodes.map(handle));
        if (out.length >= r.total || !r.nodes.length) return out;
      }
    },
    descendants: (spec) => doc.find({ ...spec, root: row.id }),
  });
}
const doc = {
  /** 항목 하나 → 손잡이 | null (화면에 불러온 것이면 바로, 아니면 서버에서) */
  async get(id) {
    const n = state.nodes.get(id);
    if (n) return handle(n);
    const r = await http('/api/read', 'POST', { what: 'view', parent: id, page: 1 });
    return r?.node ? handle(r.node) : null;
  },
  /** 지금 화면(들어와 있는 항목) — 홈이면 null */
  here: () => (state.zoom == null ? Promise.resolve(null) : doc.get(state.zoom)),
  /** 고른 항목 (화면 차례) */
  selection: () => Promise.all(view.selection().map((id) => doc.get(id))).then((xs) => xs.filter(Boolean)),
  /** 문서 차례로 하나씩 (for await) — { re | nth | depth: 값 }으로 고르기, root(기본 지금 화면). 1000개씩 서버에서 받아요 */
  async *find(spec = {}) {
    const w = Object.keys(WHERE).some((x) => spec[x] != null && spec[x] !== '') ? whereOf(spec) : {};
    let after = null;
    do {
      const r = needOk(await http('/api/read', 'POST', { what: 'query', root: spec.root !== undefined ? ref(spec.root) : state.zoom, ...w, after, limit: 1000 }));
      for (const x of r.nodes) yield handle(x);
      after = r.next;
    } while (after != null);
  },
  /** 몇 개를 고를지 (바꾸지 않아요) → { total, picked } */
  count: async (spec) => { const r = needOk(await http('/api/read', 'POST', { what: 'pick', root: state.zoom, ...whereOf(spec) })); return { total: r.total, picked: r.picked }; },
  /** 검색 → 손잡이들 (공백 = AND · "구절" · -제외 · #태그) */
  async search(text, { scope = null, limit = 100, regex = false } = {}) {
    const r = needOk(await http('/api/read', 'POST', { what: 'search', q: text, scope: ref(scope), limit, regex }));
    return r.results.map((x) => handle({ ...x, collapsed: 0 }));
  },
  /** 바꾸기 묶음 — fn(tx) 안에서 적은 일을 서버에 한 번에 보내요 (하나라도 틀리면 하나도 안 바뀌고 예외).
   *  ⌘Z 한 번에 통째로 되돌려요. → 만든 것들의 id (add · duplicate 차례로, paste는 { tops, last, count }) */
  async change(fn, { refresh = true } = {}) {
    const ops = [];
    const tx = Object.freeze({
      edit: (n, { content, collapsed } = {}) => { const o = { id: ref(n) }; if (content !== undefined) o.content = String(content); if (collapsed !== undefined) o.collapsed = collapsed ? 1 : 0; ops.push(o); return tx; },
      fold: (n, on = true) => tx.edit(n, { collapsed: on }),
      add: (parent, content = '', { at = null, collapsed = false } = {}) => { ops.push({ create: { parent_id: ref(parent), position: at, content: String(content), collapsed: collapsed ? 1 : 0 } }); return tx; },
      paste: (parent, items, { at = null } = {}) => { ops.push({ import: { parent_id: ref(parent), position: at, items } }); return tx; }, // items: [{ depth, text, collapsed? }]
      move: (ns, parent, { before, after } = {}) => { ops.push({ ids: [].concat(ns).map(ref), move: { parent_id: ref(parent), before_id: ref(before), after_id: ref(after) } }); return tx; },
      remove: (ns) => { for (const n of [].concat(ns)) ops.push({ id: ref(n), delete: true }); return tx; },
      duplicate: (n) => { ops.push({ duplicate: ref(n) }); return tx; },
      /** 서버에서 고르고 고른 항목마다: .fold() · .unfold() · .indent() · .outdent() · .remove() · .show()(접힌 길 펼치기) */
      where: (spec) => {
        const w = whereOf(spec), go = (what) => { ops.push({ where: w, do: what }); return tx; };
        return Object.freeze({ fold: () => go('fold'), unfold: () => go('unfold'), indent: () => go('indent'), outdent: () => go('outdent'), remove: () => go('delete'), show: () => go('show') });
      },
    });
    await fn(tx);
    if (!ops.length) return [];
    return needOk(await apply(ops, { refresh })).made;
  },
};

const KEY_NAMES = { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight', '↑': 'ArrowUp', '↓': 'ArrowDown', '←': 'ArrowLeft', '→': 'ArrowRight', esc: 'Escape', del: 'Delete', enter: 'Enter', tab: 'Tab', space: ' ', backspace: 'Backspace', delete: 'Delete', escape: 'Escape', home: 'Home', end: 'End' };
/** 가짜 키 입력으로는 브라우저가 커서를 옮기거나 글자를 지우지 않아요 — 앱이 안 쓴 키를 대신 해요 */
const NATIVE_MOVE = { ArrowUp: ['backward', 'line'], ArrowDown: ['forward', 'line'], ArrowLeft: ['backward', 'character'], ArrowRight: ['forward', 'character'], Home: ['backward', 'lineboundary'], End: ['forward', 'lineboundary'] };
function nativeKey({ key, shiftKey, metaKey, ctrlKey, altKey }) {
  const mv = NATIVE_MOVE[key], sel = getSelection(), by = metaKey ? 'lineboundary' : altKey || ctrlKey ? 'word' : null; // ⌥ · Ctrl은 낱말, ⌘는 줄 끝까지
  if (by && /^(ArrowUp|ArrowDown)$/.test(key)) return;
  if (mv) sel.modify(shiftKey ? 'extend' : 'move', mv[0], by && mv[1] === 'character' ? by : mv[1]);
  else if (by && (key === 'Backspace' || key === 'Delete')) { if (sel.isCollapsed) sel.modify('extend', key === 'Delete' ? 'forward' : 'backward', by); document.execCommand('delete'); }
  else if (key.length === 1 && !by) document.execCommand('insertText', false, key);
  else if (key === 'Backspace') document.execCommand('delete');
  else if (key === 'Delete') document.execCommand('forwardDelete');
}
/** 복사 · 잘라내기 · 붙여넣기: 브라우저가 가짜 키로는 해 주지 않아서 대신 해요. key: 'c' · 'x' · 'v' */
async function clipKey(el, key) {
  if (state.sel.size) {
    if (key === 'v') return;
    await copySelected();
    if (key === 'x') await deleteSelected(false);
    return;
  }
  if (!el.isContentEditable) return;
  const at = selOffsets(el), back = () => { el.focus({ preventScroll: true }); if (at) selectOffsets(el, at.start, at.end); };
  if (key === 'v') {
    const clipboardData = await readClip();
    back();
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
  } else if (at && at.start !== at.end) {
    await copyText(getSelection().toString());
    back();
    if (key === 'x') document.execCommand('delete');
  }
}
const view = {
  zoomId: () => state.zoom,                                      // 지금 들어와 있는 항목 (홈이면 null)
  cursorId,                                                      // 명령을 실행하기 직전에 커서가 있던 항목 ('이 항목')
  followCursor() { const el = document.activeElement?.closest?.('#tree .text'); if (el) pal.prevId = +el.dataset.id; }, // 명령이 커서를 옮긴 뒤 이어서 다른 명령을 부를 때: 지금 커서가 있는 항목을 '이 항목'으로
  selection: () => core.visibleIds().filter((id) => state.sel.has(id)), // 고른 항목 전부 (화면 순서)
  onScreen: () => [...document.querySelectorAll('#tree .text')].filter((el) => { const r = el.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight; }).map((el) => +el.dataset.id), // 지금 창에 실제로 보이는 항목 (화면 순서 — 스크롤해서 보이는 부분)
  select(ids) { core.showUpTo(ids); state.sel = new Set(ids); state.anchor = ids[0] ?? null; state.head = ids.at(-1) ?? null; core.leaveText(); core.paintSel(); },
  zoomTo: (id, { focusFirst = false } = {}) => { if (focusFirst) state.focusFirst = true; return core.zoomTo(id); }, // 그 항목 안으로
  goTo: (hit) => openHit(hit),                                   // 그 항목이 있는 화면으로 가서 커서 (hit = { id, parent_id })
  reveal: (hit) => openInPlace(hit),                             // 화면은 그대로, 그 항목까지 펼쳐 보이고 커서 (hit = { id, parent_id, path })
  focus(id, pos = 'end') { state.focusId = id; state.focusPos = pos; core.afterDraw(); },
  highlight: (ids, opts) => setHighlight(ids, opts),             // 찾은 항목 강조 + 첫 항목으로 (refresh() 뒤에) — 클릭 · 키 입력이면 저절로 꺼져요, highlight([])로 끄기
  refresh: () => core.refresh(),                                 // 서버에서 지금 화면을 다시 받아 그려요
  flush: () => core.flushAll(),                                  // 아직 저장 안 된 입력을 서버에 다 보낼 때까지
  /** 키를 눌러요 — 사람이 누른 것처럼 (combo: 'Tab' · 'Shift+Tab' · 'Mod+Shift+ArrowUp' · 'Enter' …, Mod = 맥은 ⌘ · 그 밖은 Ctrl).
   *  고른 항목이 있으면 그 항목들에, 없으면 명령을 부르기 전 커서 항목에. 앱이 그 키로 한 일(저장까지, 확인 창이 뜨면 답할 때까지)이 끝날 때까지 기다려요 → 앱이 처리했나 */
  /** 앱이 서버와 주고받는 일(저장 · 펼친 하위 받아 오기 …)이 잠잠해질 때까지 기다려요 (최대 ms) */
  idle: (max = 5000) => settle(60, max).then(() => new Promise((ok) => requestAnimationFrame(() => ok()))),
  async press(combo) {
    const parts = String(combo).split('+').map((x) => x.trim()).filter(Boolean), key = parts.pop() || '';
    const has = (...ns) => parts.some((p) => ns.includes(p.toLowerCase()));
    const mod = has('mod'), init = { key: KEY_NAMES[key.toLowerCase()] ?? (key.length === 1 ? key.toLowerCase() : key), bubbles: true, cancelable: true,
      shiftKey: has('shift'), altKey: has('alt', 'opt', 'option'), metaKey: has('cmd', 'meta', 'command') || (mod && core.isMac), ctrlKey: has('ctrl', 'control') || (mod && !core.isMac) };
    init.code = /^[a-z]$/.test(init.key) ? `Key${init.key.toUpperCase()}` : /^\d$/.test(init.key) ? `Digit${init.key}` : ''; // 명령 단축키도 알아듣게
    if (init.key.length === 1 && init.shiftKey) init.key = init.key.toUpperCase();
    let el = document.body;
    if (!state.sel.size) { const id = cursorId(); el = document.activeElement?.closest?.('#tree .text, #title') ?? (id != null ? core.textElOf(id) : null); if (el) el.focus({ preventScroll: true }); else el = document.body; }
    if ((core.isMac ? init.metaKey : init.ctrlKey) && !init.altKey && /^[cxv]$/i.test(init.key)) { await clipKey(el, init.key.toLowerCase()); await settle(); return true; }
    const before = modalCount(), done = !el.dispatchEvent(new KeyboardEvent('keydown', init));
    if (!done && el.isContentEditable) nativeKey(init); // 앱이 안 쓴 키는 브라우저 대신 커서 · 글자를
    await settle();
    if (modalCount() > before) { // 그 키가 확인 창을 열었으면(Delete → 지울까요?) 사람이 답할 때까지 — 매크로가 거기서 기다려요
      while (modalCount() > before) await sleep(50);
      await settle();
    }
    return done;
  },
  clearUndo: () => core.undoClear(),                             // 항목을 크게 바꾼 뒤(되돌리기 기록과 어긋날 때)
  restoreFocus: () => restoreFocusAfterPalette(),                // 플러그인이 띄운 창을 닫은 뒤 커서를 원래 자리로
  keepCursor() {                                                 // 지금 글 칸의 커서 · 고른 글자를 기억 → 돌려놓는 함수 (명령 밖에서 창을 띄울 때 — 뒤에서 돌던 일이 끝나서 묻는 창처럼)
    const cur = document.activeElement?.matches?.('#tree .text, #title') ? document.activeElement : null;
    if (!cur) return () => restoreFocusAfterPalette();
    const o = selOffsets(cur), id = cur.id === 'title' ? null : +cur.dataset.id;
    return () => {
      const el = id === null ? document.getElementById('title') : core.textElOf(id);
      if (!el?.isConnected) return;
      el.focus({ preventScroll: true });
      if (o) selectOffsets(el, o.start, o.end);
    };
  },
  copyUrl: (id, opts) => copyNodeUrl(id, opts),                  // 그 항목 주소를 클립보드에 (다른 브라우저에서 바로 열려요). { embed: true }: ![이름](주소) — 글에 붙이면 항목 카드
  embedText: (id, label) => nodeEmbed(id, label),                                     // ![항목 첫 줄](주소) 글
};

/** 다룰 글자 칸: 글자 메뉴가 떠 있는 칸 → 고른 글자 · 커서가 있는 칸 → 명령을 부를 때 커서가 있던 항목의 칸(제목 포함 — ⌘/처럼 창을 띄웠다 부르면 커서가 풀려요)
 *  edit: 고칠 거면 그 칸에 커서를 둬요 (글 바꾸기는 커서가 있어야 돼요) */
const textEl = (edit = false) => {
  let el = core.fmtBar.textEl();
  if (!el) { const id = cursorId(); el = id != null ? core.textElOf(id) : null; }
  if (el && edit && document.activeElement !== el) el.focus({ preventScroll: true });
  return el;
};
const text = { // 글자 메뉴가 떠 있는 칸, 아니면 글자를 고른 · 커서가 있는 칸 — 칸이 없으면 false · null. 바꾸기는 평소 입력처럼(⌘Z) 저장돼요
  picked: () => pal.picked,                                      // 명령을 부를 때 고른 글자 ('' 없음) — run의 첫 인자로도 와요
  current() { const el = textEl(); if (!el) return null; const o = core.selOffsets(el); return { id: el.id === 'title' ? state.zoom : +el.dataset.id, title: el.id === 'title', text: el.textContent, start: o?.start ?? null, end: o?.end ?? null }; },
  wrap(mk) { const el = textEl(true); if (!el) return false; core.applyMd(el, mk); core.fmtBar.update(); return true; },   // mk(** * ` ~~)로 감싸기 · 풀기
  wrapped(mk) { const el = textEl(), o = el && core.selOffsets(el); return !!o && core.mdWrapped(el.textContent, o.start, o.end, mk); },
  heading(n) { const el = textEl(true); if (!el) return false; core.applyHeading(el, n); core.fmtBar.update(); return true; }, // 제목(들어와 있는 항목) 칸도 같아요 · 같은 단계면 떼요
  level() { const el = textEl(); return el ? core.headingOf(el) : -1; },                                                  // -1: 글자 칸이 없어요
  highlight() { const el = textEl(), st = el && core.fmtBar.hlTarget(el); return st ? { color: st.color } : null; },   // color: 헥스 6자리 · null(안 칠함)
  /** 지금 쓰던 자리를 기억 → { insert(글) } | null (글 칸에서 쓰던 중이 아니면 null). 창을 띄웠다 닫은 뒤에도 그 자리에 넣어요 (⌘Z 돼요) */
  caret() {
    const el = document.activeElement, sel = getSelection();
    if (!el?.isContentEditable || !el.matches('#tree .text, #title') || !sel.rangeCount) return null;
    const range = sel.getRangeAt(0).cloneRange();
    return { insert(t, { space = true } = {}) {
      if (!el.isConnected) return false;
      el.focus({ preventScroll: true }); sel.removeAllRanges(); sel.addRange(range);
      const before = range.startContainer.textContent?.[range.startOffset - 1] ?? '';
      document.execCommand('insertText', false, (space && before && !/\s/.test(before) ? ' ' : '') + t); // 앞 글자와 붙지 않게 띄어 써요
      return true;
    } };
  },
  setHighlight(color) { const el = textEl(true), st = el && core.fmtBar.hlTarget(el); if (!st) return false; core.hlSet(el, st, color); core.fmtBar.clearTarget(); core.fmtBar.update(); return true; }, // null이면 지우기
};

/** 첨부 파일의 [start, end) 바이트 */
const fileRange = async (url, start, end) => {
  const r = await fetch(url, { headers: { Range: `bytes=${start}-${end - 1}` } });
  if (!r.ok) throw new Error(txt('app.attach.file_status', { status: r.status }));
  const b = new Uint8Array(await r.arrayBuffer());
  return r.status === 206 ? b : b.subarray(start, end); // 서버가 조각을 안 주면 전체에서 잘라요
};
const withLabels = (cues) => cues.map((c) => ({ ...c, at: fmtTime(c.t) }));
const captionText = fileText(async (url) => {
  const tracks = await files.subtitles(url), many = tracks.length > 1;
  return tracks.flatMap((x) => x.cues.map((c) => ({ label: many ? x.label : '', t: c.t, at: c.at, text: c.text })));
}, { pack: (x) => [x.label, x.t, x.text], unpack: ([label, t, text]) => ({ label, t, at: fmtTime(t), text }) });
const files = {
  tokens: (text) => fileTokens(text),                            // 글 속 첨부들 [{ name, url, kind: 'video' | 'audio' | 'pdf' | … }]
  /** 영상(MP4 · MOV) 안의 글자 자막 → [{ lang, label, cues: [{ t, end, text, at: '1:23' }] }] (없으면 []) */
  async subtitles(url) {
    if (!/\.(mp4|m4v|mov|m4a)$/i.test(url)) return [];
    return (await mp4Subtitles((a, b) => fileRange(url, a, b))).map((x) => {
      let label = x.lang;
      try { label = new Intl.DisplayNames(['ko'], { type: 'language' }).of(x.lang) || x.lang; } catch { /* 모르는 언어 코드 */ }
      return { ...x, label, cues: withLabels(x.cues) };
    });
  },
  /** 영상 · 오디오의 자막 줄 → [{ label: 자막 이름, t, at: '1:23', text }] (자막이 없으면 []) — 꺼낸 글은 PDF처럼 서버에 남겨요 */
  mediaText: (url) => captionText(url),
  showMedia: (url, { t = 0 } = {}) => openMediaAt(url, t),       // 그 시간부터 재생 (화면에 없으면 아래 재생 막대에서)
  mediaLink: (url, t, { node = null, at = null } = {}) => markHref('media', url, { t: Math.round(t * 1000) / 1000 }, { n: node, at }), // 그 시간부터 재생하는 북마크 링크 (at: 그 영상이 보이는 화면)
  /** 내 컴퓨터의 자막 파일(.srt · .vtt)을 고르는 창 → { name, cues } | null (취소). 버튼을 누른 흐름에서 불러 주세요 */
  async pickCaptions() {
    const f = await pickFile('.srt,.vtt');
    return f && { name: f.name, cues: withLabels(parseCaptions(decodeCaptions(new Uint8Array(await f.arrayBuffer())))) };
  },
  /** 파일 하나 올리기 → { name, url, markdown } (markdown = 글에 넣는 첨부 표시) */
  upload: (blob, name) => uploadFile(blob, name),
  insert: (tokens, target = cursorId(), o) => placeTokens(tokens, target, o), // 첨부 표시들을 그 항목(기본: 커서 항목) 아래에 새 항목으로 → 넣은 개수 · { keepFocus: true }면 커서는 그대로
  pick: (target = cursorId()) => pickAttachFiles(target),        // 파일 고르는 창 → 종류를 보고 첨부 · 항목 · 백업으로 (끌어놓기와 같아요)
  download: (names) => downloadAttachments(names),               // 저장 이름들 → 내려받기 (북마크는 파일 안에 담아서, 여럿이면 ZIP)
  list: () => http('/api/attachments'),                          // { files: [{ name, size, ref_count, ink_base, … }], total_size, missing, folder }
  refs: (name) => http(`/api/attachments/refs?${q({ name })}`),  // 그 파일을 쓰는 항목들 { refs: [...] }
  remove: (opts) => http('/api/attachments/delete', 'POST', opts), // { names, force } | { orphans: true }
  blob: (name) => fetch(`/files/${encodeURIComponent(name)}`).then((r) => { if (!r.ok) throw new Error(txt('app.api.attachment_status', { name, status: r.status })); return r.blob(); }), // 저장 이름 → 파일 내용
  restore: (name, blob) => fetch(`/api/attachments/raw/${encodeURIComponent(name)}`, { method: 'PUT', body: blob }).then((r) => r.json()), // 다른 기기에서 받은 첨부를 그 이름 그대로 → { added } | { error }
  async openPdf(url, { edit = false } = {}) {                    // 화면에 있는 그 PDF를 화면 가득으로 (edit: 바로 편집 · 펜)
    const card = await cardOnScreen('att-pdf', url);
    if (!card) return toast(txt('app.api.pdf_not_on_screen'));
    card.scrollIntoView({ block: 'nearest' });
    if (edit) await card._openEdit?.();
  },
  notePdf: (opts) => notePdf(opts),
  blankSheet: (opts) => blankSheet(opts),                        // 빈 엑셀 파일 바이트 ({ sheets: ['시트1', …] })
  openSheet: (url, opts) => openSheet(url, opts),                // 화면에 있는 그 표로 ({ edit: true }면 바로 칸 고치기)
  blankDoc: () => blankDoc(),                                    // 빈 Word 문서(.docx) Blob
  openDoc: (url, opts) => openDoc(url, opts),                    // 화면에 있는 그 문서로 ({ edit: true }면 바로 글 고치기)
  pdfText: (url) => pdfText(url),                                // PDF의 쪽마다 글 → Promise<['1쪽 글', …]> (한 번 읽은 파일은 기억해요 · 그림만 있는 쪽은 '')
  docText: (url) => docText(url),                                // Word 문서의 문단마다 글 → Promise<['문단', …]> (화면에 그리지 않고 · 꺼낸 글은 서버에 남겨요)
  heicToJpeg: (src) => heicToJpeg(src),                         // 아이폰 HEIC · HEIF 사진(주소 또는 Blob) → Promise<JPEG Blob> (투명한 곳이 있으면 PNG)
  rawToJpeg: (url, max) => rawToJpeg(url, max),                  // 카메라 RAW 첨부 주소 → Promise<JPEG Blob> — 앱에 저장한 보정 · 자르기대로, 긴 변 max(기본 2048)픽셀
  hwpText: (url) => hwpText(url),                                // 한글 문서(.hwp · .hwpx)의 쪽마다 글 → Promise<['1쪽 글', …]> (꺼낸 글은 서버에 남겨요)
  pptxText: (url) => pptxText(url),                              // 파워포인트(.pptx)의 슬라이드마다 글 → Promise<['1번 슬라이드 글', …]> (도형 · 표 칸 글, 꺼낸 글은 서버에 남겨요)
  sheetText: (url) => sheetText(url),                            // 표의 글이 있는 칸 → Promise<[{ s: 시트, c: 'B3', t: 글 }]> (같아요)
  zipText: (url) => zipText(url, { pdf: pdfText, doc: docText, hwp: hwpText, pptx: pptxText, sheet: sheetText }), // 압축(.zip) 안의 파일마다 → Promise<[{ path, kind, text }]> — kind: pdf · hwp · pptx(쪽마다 글) · doc(문단마다) · sheet(칸) · text(글 파일의 줄마다) · name(이름만). 꺼낸 글은 서버에 남겨요
  showDoc: (url, opts) => core.showDoc(url, opts),               // 그 문서로 가서 find를 찾아 칠해요 — { node, find, regex, nth: 몇 번째 결과로 }
  showHwp: (url, opts) => core.showHwp(url, opts),               // 그 한글 문서로 가서 page쪽부터 find를 찾아 칠해요 — { node, page, find, regex, nth }
  showPptx: (url, opts) => core.showPptx(url, opts),             // 그 파워포인트로 가서 page번째 슬라이드부터 find를 찾아 칠해요 — { node, page, find, regex, nth }
  showSheet: (url, opts) => core.showSheet(url, opts),
  showZip: (url, opts) => core.showZip(url, opts),                // 그 압축 파일의 안의 파일로 — { node, path: 안의 경로, find, regex } (글 파일이면 펼쳐 find를 칠해요)           // 그 표의 그 칸으로 — { node, s: 시트, c: 'B3' }
  showPdf: (url, opts) => core.showPdf(url, opts),               // 그 PDF가 든 항목(node) 안으로 가서 page쪽부터 find를 찾아 칠해요 — { node, page, find, regex, nth: 그 쪽에서 몇 번째 결과(0부터) }                              // 빈 노트 PDF 바이트 ({ paper, size, pages })
  /** 파일에 북마크 더하기: kind 'img' { r } · 'pdf' · 'doc' { page, r } · 'sheet' { s, c } · 'media' { t } + name → { mark, href } (href: 그 자리로 여는 링크. node: 그 파일이 든 항목, at: 링크를 열면 보일 화면) */
  addMark(kind, url, mark, { node = null, at = state.zoom } = {}) {
    const shaped = MARKS[kind]?.shape(mark);
    if (!shaped) throw new Error(txt('app.api.bad_mark', { kind }));
    const made = addMark(kind, url, { ...shaped, name: String(mark.name ?? '').trim() });
    return { mark: made, href: markHref(kind, url, made, { n: node, at }) };
  },
  marks: () => listMarks(),                                      // 모든 파일의 북마크 → [{ kind, name, file, at, open(), copy() }]
  playUnder: (shuffle = false) => playUnder(shuffle),            // 커서 항목(없으면 지금 화면) 아래 오디오 · 영상 이어 재생
};

const exporter = {
  /** 범위: 고른 항목 → 지금 화면 → 전체 { ids, selected(고른 항목인지), label } */
  scope() { const ids = state.sel.size ? core.topSelected() : state.zoom !== null ? [state.zoom] : []; return { ids, selected: !!state.sel.size, label: state.sel.size ? txt('app.api.selected_n', { n: ids.length }) : state.zoom !== null ? txt('app.api.screen_of', { get: state.nodes.get(state.zoom)?.content || txt('app.api.empty_item') }) : txt('app.api.all') }; },
  /** 내려받기: 'md' · 'txt' · 'json' (범위) · 'all' 전체 백업 ZIP · 'db' DB만 */
  async download(fmt) { await core.flushAll(); const a = document.createElement('a'); a.href = core.exportUrl(fmt); a.click(); },
  json: async () => { await core.flushAll(); return http(core.exportUrl('json')); }, // 범위의 항목들 (하위 · 접힘 · 북마크까지)
  pdfDefaults: { ...PDF_DEFAULTS },
  pdfHtml: (items, opts) => buildPdfHtml(items, opts),           // 인쇄용 문서 HTML (용지 · 여백 · 글꼴 · 제목 단계 …)
  print: (html) => core.printHtml(html),                         // 인쇄 창 (대상을 'PDF로 저장'으로)
  printPdf: (html, name) => http('/api/print-pdf', 'POST', { html, name }), // 서버(크롬)가 PDF를 만들어 첨부로 저장 → { markdown, url } | { error }
  preview: (o) => pdfPreview(o),                                 // PDF 미리 보기 뷰 (쪽 나눔대로 종이처럼) — { html: () => Promise<pdfHtml>, opts, onInfo(글) } → ui.sheet 안에 넣어요
};

/** 바깥 저장소와 맞추기 — 저장소(Dropbox …)는 플러그인이 맡고, 앱은 사본 · 변경분 · 다시 만들기 · 3-way 합치기 · 바꾸기만 해요. key: 저장소 이름 ('dropbox' …, 영문 소문자)
 *  주고받는 blob은 모두 gzip — 사본(snapshot)은 DB 파일, 변경분(changes)은 '마지막으로 맞춘 판 → 지금'의 바뀐 항목만 (몇 글자 고치면 몇 KB)
 *  status(key) → { synced: 마지막으로 맞춘 저장소 버전 | null, changed: 그 뒤 이 기기에서 바뀌었는지, base: 맞춘 판이 있는지 }
 *  올리기(저장소는 그대로): changes(key) → { token, count, blob } → 저장소에 올림 → commit(key, token, 새 버전)
 *  처음 · 덮어쓰기: snapshot(key) → { token, blob } → 올림 → commit(key, token, 새 버전) · snapshot(key, { of: 'base' }) — 맞춘 판 사본 (저장소 정리용, commit 없음)
 *  받기: build(key, { snapshot?, changes: [blob…] }) → { token, count, files(그 판의 글이 쓰는 첨부 이름들 — 받을 첨부를 고를 때) } (snapshot이 없으면 맞춘 판에서 시작) → commit(key, token, 버전, { apply: true })
 *  양쪽 다 바뀜: build(…) → merge(key, token) → { token, count, blob(저장소 판 → 합친 판 변경분), files, added, updated, deleted, moved, conflicts } → 올림 → commit(…, { apply: true })
 *  apply는 이 DB를 그 판으로 — 다른 곳만 고치고(아주 많으면 통째로, 먼저 <DB>-before-remote-*.db로 백업 · 최근 3개), 열린 화면은 새로고침돼요 (그래서 맨 끝에)
 *  backup: true면 고치기만 할 때도 먼저 백업 (이 기기의 맞추지 않은 글을 버리고 저장소 판으로 바꿀 때)
 *  저장소 판의 항목 번호를 모든 기기가 같이 써요 (합칠 때 저장소 판에 이 기기 변경을 얹어요) */
const remote = (key, path = '') => `/api/remote/${encodeURIComponent(key)}${path}`;
const blobOf = async (key, token) => { const r = await fetch(remote(key, `/pending/${token}`)); if (!r.ok) throw new Error(txt('app.api.snapshot_failed', { status: r.status })); return r.blob(); };
const must = (r) => { if (r.error) throw new Error(r.error); return r; };
const backup = {
  status: (key) => http(remote(key)),
  async snapshot(key, { of = 'live' } = {}) { if (of === 'live') await core.flushAll(); const r = must(await http(remote(key, '/snapshot'), 'POST', { of })); return { ...r, blob: await blobOf(key, r.token) }; },
  async changes(key) { await core.flushAll(); const r = must(await http(remote(key, '/changes'), 'POST', {})); return { ...r, blob: await blobOf(key, r.token) }; },
  async build(key, { snapshot = null, changes = [] } = {}) {
    const fd = new FormData();
    if (snapshot) fd.append('snapshot', snapshot, 'snapshot.db.gz');
    changes.forEach((b, i) => fd.append('changes', b, `${i}.jsonl.gz`));
    return must(await postForm(remote(key, '/build'), fd));
  },
  async merge(key, token) { await core.flushAll(); const r = must(await http(remote(key, '/merge'), 'POST', { token })); return { ...r, blob: await blobOf(key, r.token) }; },
  async commit(key, token, id, { apply = false, backup = false } = {}) { if (apply) await core.flushAll(); return must(await http(remote(key, '/commit'), 'POST', { token, id, apply, backup })); },
};

/** 보관함(vault) — 글 · 첨부 · 설정을 두는 폴더. 바꾸면 서버를 다시 켤 때부터 그 폴더를 써요 (move면 그때 지금 것을 옮겨 가요) */
const vault = {
  get: () => http('/api/vault'),                                 // { path, default, fixed, next, move, history: [{ path, t, what, exists, has_data }] }
  check: (path) => http('/api/vault/check', 'POST', { path }),   // { path, exists, has_data, current } | { error }
  /** 서버를 다시 켜서 바꿔 둔 보관함을 바로 쓰기 — 다시 켜질 때까지 기다려요 → { ok, db } | { error } | { timeout: true } (그때는 손으로 껐다 켜요) */
  async restart({ wait = 180000 } = {}) {
    const ping = async () => (await fetch('/api/ping', { cache: 'no-store' })).json();
    const before = await ping(); // 다시 켜지면 보관함(db)이 바뀌어요 (pid는 exec라 그대로)
    const r = await http('/api/vault/restart', 'POST');
    if (r.error) return r;
    for (const end = Date.now() + wait; Date.now() < end;) {
      await sleep(700);
      try { const p = await ping(); if (p.db && (p.db !== before.db || p.epoch !== before.epoch)) return { ok: true, db: p.db }; } catch { /* 아직 켜지는 중 */ }
    }
    return { timeout: true };
  },
  set: (path, { move = false } = {}) => http('/api/vault', 'POST', { path, move }), // { ok, path, move, same } | { error } — 기록에도 남아요
  browse: (path = '', { hidden = false } = {}) => http(`/api/vault/browse?${new URLSearchParams({ path, ...(hidden ? { hidden: 1 } : {}) })}`), // 폴더 찾아보기 → { path, parent, has_data, dirs: [{ name, path, has_data }], home, roots } | { error }
};

/** 항목 글을 앱과 똑같이 그려요: 마크다운 모양 · 할 일 상자 · 링크 · 첨부(이미지 · 영상 · 오디오 · PDF · 문서 · 표). 트리의 보기는 건드리지 않아요 */
const Content = (text) => uiKit.Embed(() => { const box = document.createElement('div'); box.className = 'v-content'; return box; }, (box) => {
  const t = String(text ?? '');
  if (box._t === t) return;
  box._t = t;
  const line = document.createElement('div'); line.className = 'text'; paintText(line, t);
  const files = attachEl(t, { fresh: true });
  box.replaceChildren(line, ...(files ? [files] : []));
});
const ui = { ...uiKit, Content }; // 플러그인 UI 부품 — 모든 플러그인이 같은 창 · 알림 · 입력 칸 모양을 써요 (ui.js · style.css '플러그인 UI 부품')

const md = {
  segments: (s) => mdSegments(s),                                // 글 → { block, segs: [{ t, k }] } | null (화면이 그릴 때와 같은 규칙)
  parseQuery: (s) => parseQuery(s),                              // 검색어 → { pos, neg, exact … }
  splitHighlight: (t, terms, exact) => splitHighlight(t, terms, exact), // 찾은 낱말 강조 조각 [{ t, hit }]
  splitHighlightRegex: (t, re) => splitHighlightRegex(t, re),
  dark: (hex) => hlDark(hex),                                    // 어두운 색인가 (형광펜 글자색)
};

const mobile = {
  layout: () => mobileCfg.get(),                                 // 지금 배치 (Termux extra-keys 형식)
  setLayout: (next) => mobileCfg.set(next),                      // 배치 바꾸기 (null = 기본값) → 맞지 않으면 오류 글
  keyNames: () => mobileCfg.keyNames(),
};

const storeOf = (ns) => {
  if (!ns || ns === 'core') throw new Error(txt('app.api.core_reserved'));
  const url = (k) => `/api/plugin-data/${encodeURIComponent(ns)}/${encodeURIComponent(k)}`;
  return { get: (k) => http(url(k)).then((r) => r.value), set: (k, v) => http(url(k), 'PUT', { value: v }),
    onChange: (k, fn) => document.addEventListener('plugindata', (e) => { if (e.detail === `${ns}/${k}`) fn(); }) }; // 다른 창 · 기기에서 바꿨을 때 (sync.js)
};

let allLoaded;
const ready = new Promise((ok) => { allLoaded = ok; });
/** 플러그인을 모두 읽었어요 (main.js) → api.ready */
export const pluginsLoaded = () => allLoaded();

const shared = Object.freeze({
  commands: Object.freeze(commands), nodes: Object.freeze(nodes), doc: Object.freeze(doc), view: Object.freeze(view), text: Object.freeze(text), files: Object.freeze(files),
  export: Object.freeze(exporter), backup: Object.freeze(backup), vault: Object.freeze(vault), ui: Object.freeze(ui), md: Object.freeze(md), mobile: Object.freeze(mobile),
  store: (ns) => { const s = storeOf(ns); return { ...s, set: async (k, v) => { const r = await s.set(k, v); document.dispatchEvent(new CustomEvent('plugindata', { detail: `${ns}/${k}` })); return r; } }; }, // 바꾸면 이 창에서 그 칸을 쓰는 쪽(onChange)도 알아요
  ready, actions: Object.freeze({ watch: actions.watch, click: actions.click, run: actions.run }),
  net: Object.freeze({ fetch: (url, init) => fetch(`/api/plugin-relay?${q({ url })}`, init) }), // fetch와 같아요 (응답을 흘려받을 수 있어요). 연결하지 못하면 502
  vendor: (path) => import(`/vendor/${path}`),                   // 예: api.vendor('lamejs/lamejs.js')
  icon: (name, size = 16) => icon(name, size),                   // 앱 아이콘 svg 글 (icons.js) — 예: api.icon('copy') · api.icon('media.play', 20)
  icons: () => iconNames(),                                      // 쓸 수 있는 아이콘 이름들
});

/** 플러그인 하나에 줄 api (storage만 플러그인마다 달라요) */
/** 비밀 칸 (API 키 · 토큰): DB 밖 이 기기의 서버 파일에만 둬요 — 백업 · 바깥 저장소 맞추기 · 다른 기기에 실리지 않아요 */
const secretsOf = (ns) => {
  if (!ns || ns === 'core') throw new Error(txt('app.api.core_reserved'));
  const url = (k) => `/api/plugin-secret/${encodeURIComponent(ns)}/${encodeURIComponent(k)}`;
  return { get: (k) => http(url(k)).then((r) => r.value), set: (k, v) => http(url(k), 'PUT', { value: v }) };
};

export function apiFor(pluginId) {
  return Object.freeze({ ...shared, storage: storeOf(pluginId), secrets: Object.freeze(secretsOf(pluginId)) });
}
