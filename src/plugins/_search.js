// 검색 창 본체 — jump(전역 검색) · find(하위 검색)가 같이 써요. 범위만 달라요 (mode: 'global' | 'sub')
//   jump → 전체에서, 고르면 그 항목 안으로 (⌘+클릭 · ⌘Enter: 그 항목이 있는 화면으로)
//   find → 지금 화면 아래에서만, 고르면 이동 없이 그 항목까지 펼쳐요 (⌘+클릭: 그 항목 안으로)
// 검색어: 공백 = AND · "구절" · -제외 · #태그는 그 태그만. .* 단추로 정규식(대소문자 무시). ↑↓ · Enter · Esc 닫기
// 빈 칸이면 검색 기록: ★ 고정한 검색어 → 최근 검색어 (↑↓ · Enter로 다시 찾기, ☆ · ⇧Enter로 고정). 고른 줄에서 ⌘C(또는 🔗) = 그 항목 주소 복사
// 부를 때 고른 글자(태그를 눌렀으면 그 태그)가 있으면 검색어로 바로 찾아요
// find(하위 검색)는 맞는 항목 모두를 한꺼번에: ⌥Enter 모두 펼쳐 보기 · ⇧⌥Enter 맞는 것만 보이게 (입력칸 아래 단추로도 — _reveal.js)
// scopes(jump): 범위 단추(Tab · ⇧Tab) — 항목 · 파일 북마크(이름 · 파일 이름, 고르면 그 자리로 · ⌘C 링크) · 파일 내용(_filesearch.js — 그 범위를 고를 때만 파일을 읽어요)
import { command } from './_kit.js';
import { hitRow, hitText, searchPalette } from './_palette.js';
import { fileSearch } from './_filesearch.js';
import { ACTS, reveal } from './_reveal.js';

const isMac = /Mac|iPhone|iPad/.test(navigator.platform);

const MODE_NAME = { global: '전체에서 찾기', sub: '이 화면에서 찾기' };
const MODE_HOLD = { global: '찾기', sub: '이 화면에서 찾기' };
const THEN = ['go', 'copy', 'list']; // 창 없이 부를 때 찾은 다음 할 일 (then=)
const SCOPES = [['nodes', '항목'], ['marks', '파일 북마크'], ['files', '파일 내용']];
const SCOPE_HOLD = { marks: '북마크 이름 · 파일 이름으로 찾기', files: 'PDF · 문서 · 한글 · 슬라이드 · 표 · 압축 · 자막에서 찾기' };
const LOOKUP = 20; // 창 없이 찾을 때 돌려주는 줄 수
const MAX_MARKS = 300; // 파일 북마크는 이만큼만 보여요
const MAX_HITS = 5000; // 이보다 많이 쌓으면 화면이 무거워져서 여기서 멈추고 검색어를 좁히도록 안내해요
const stop = (e) => e.preventDefault(); // 단추를 눌러도 입력칸 커서를 빼앗지 않게

/** 검색 명령 하나 등록: { mode: 'global' | 'sub', name, label, hist(기록 칸), bookmarks(북마크 쓰기), keys, tag … }
 *  bookmarks: 결과 줄의 책갈피로 항목을 북마크 (이 명령의 저장 칸 'bookmarks') — 빈 칸으로 열면 북마크 → 검색 기록 순으로 */
export default function makeSearch(api, { mode, name, label, hist, bookmarks = false, scopes = false, ...opts }) {
  const ui = api.ui, { VStack, HStack, Text, Button, IconButton, Segmented } = ui;
  const fs = scopes ? fileSearch(api) : null;
  let fileMarks = null; // 파일 북마크 (창을 열 때마다 새로)
  const HIST = hist; // 검색 기록 칸 (다른 명령의 입력 기록과 같은 모양 · 같은 ★ 고정)
  const { parseQuery, splitHighlight, splitHighlightRegex } = api.md; // 검색어 · 강조 규칙은 앱과 같게
  // 화면에 보이는 것은 창의 상태(s: q · regex · items · active · hist · info · more · loading), 나머지는 여기
  const pal = { token: 0, timer: null, seen: null, shownKey: null, inflight: null, opts: null, q: '', ms: 0, pendStep: 0, flushing: false };
  let view = null; // 열린 창 { s, set, close }
  const CLOSED = { q: '', scope: 'nodes', regex: false, items: [], active: 0, hist: false, more: false, loading: false }; // 닫힌 뒤 늦게 온 이벤트(사라지는 중인 줄의 mousemove 등)용
  const S = () => view?.s ?? CLOSED, set = (p) => view?.set(p);

  // ---- 북마크 (bookmarks: true인 명령만 — jump) ----
  let marks = null; // [{ id, parent_id, content, path }] (넣은 순)
  const loadMarks = async () => (marks ??= ((await api.storage.get('bookmarks').catch(() => null)) || []).filter((m) => m && m.id != null));
  const isMarked = (id) => !!marks?.some((m) => m.id === id);
  async function toggleMark(h) {
    await loadMarks();
    marks = isMarked(h.id) ? marks.filter((m) => m.id !== h.id) : [...marks, { id: h.id, parent_id: h.parent_id, content: h.content, path: h.path || [] }];
    await api.storage.set('bookmarks', marks).catch(() => {});
    ui.toast(isMarked(h.id) ? '북마크에 넣었어요' : '북마크에서 뺐어요', 1.2);
    set({}); // 책갈피 모양 다시
  }

  /** text: 처음 검색어 (부를 때 고른 글자 · 누른 태그) — 열려 있으면 검색어만 바꿔요 */
  function open(text = '') {
    if (view) { if (text) { set({ q: text }); refresh(); } return; }
    ui.sheet({
      size: 'palette',
      state: { q: text, scope: 'nodes', regex: false, items: [], active: 0, hist: false, info: '', more: false, loading: false },
      task: (s, st, close) => { view = { s, set: st, close }; refresh(); },
      onKey: (e) => onKey(e),
      body,
    }).then(() => { if (view) { forget(); api.view.restoreFocus(); } }); // 바깥을 눌러 닫았을 때
  }
  function forget() { view = null; pal.token++; pal.seen = null; pal.shownKey = null; pal.inflight = null; fileMarks = null; fs?.stop(); } // 다시 열면 그 사이 바뀐 내용으로 새로 찾아요
  /** 닫기만 — 커서를 되돌리지 않아요 (고른 파일의 보기가 포커스를 가져요) */
  function closeForFile() { const c = view?.close; forget(); c?.(null); }

  // ---- 범위 ----
  function setScope(scope) {
    if (scope === S().scope) return;
    set({ scope, items: [], active: 0, info: '', hist: false, more: false, loading: false });
    pal.seen = null; pal.shownKey = null; pal.inflight = null;
    fs?.stop();
    if (scope === 'files') fs.start(() => { if (view && S().scope === 'files') refreshScope(); });
    refresh();
  }
  const stepScope = (d) => { const i = SCOPES.findIndex(([v]) => v === S().scope); setScope(SCOPES[(i + d + SCOPES.length) % SCOPES.length][0]); };
  /** 파일 북마크 · 파일 내용에서 찾기 */
  async function refreshScope() {
    const s = S(), q = s.q, token = ++pal.token, key = [s.scope, s.regex ? 1 : 0, q].join('\u0000');
    let r;
    if (s.scope === 'marks') {
      fileMarks ??= await api.files.marks().catch(() => []);
      if (token !== pal.token) return;
      const t = q.trim().toLowerCase(), all = fileMarks.filter((m) => !t || m.name.toLowerCase().includes(t) || m.file.toLowerCase().includes(t));
      r = { items: all.slice(0, MAX_MARKS).map((m) => ({ ...m, fileMark: true })), info: !fileMarks.length ? '아직 북마크가 없어요 — PDF · 이미지 · 오디오 · 영상의 책갈피 단추로 만들어요' : all.length ? `북마크 ${all.length}개` : '결과 없음' };
    } else r = fs.search(q, s.regex);
    const same = key === pal.shownKey; // 파일을 더 읽어 결과가 늘어날 때는 고른 줄 · 스크롤을 그대로
    pal.seen = q; pal.shownKey = key;
    set({ items: r.items, info: r.info, hist: false, more: false, active: same ? Math.min(S().active, Math.max(0, r.items.length - 1)) : 0, list: same ? S().list : (S().list || 0) + 1 });
  }
  function close() {
    if (!view) return;
    const c = view.close;
    forget(); c(null);
    api.view.restoreFocus();
  }

  /** 검색 결과 새로 받기. 같은 조건(모드 · 정규식 · 범위 · 검색어)의 결과가 이미 화면에 있거나 받는 중이면 다시 받지 않아요 —
   *  한글 조합이 끝날 때 늦게 오는 input 이벤트 등으로 같은 검색을 또 하면, ↑↓로 고른 항목이 첫 항목으로 되돌아갔어요 */
  function refresh() {
    if (!view) return Promise.resolve();
    if (S().scope !== 'nodes') return refreshScope();
    const q = S().q;
    if (!q.trim()) { pal.shownKey = null; pal.inflight = null; return doRefresh(null); }
    const key = [mode, S().regex ? 1 : 0, mode === 'sub' ? api.view.zoomId() : '', q].join('\u0000');
    if (key === pal.shownKey && pal.seen === q) return Promise.resolve();
    if (pal.inflight?.key === key) return pal.inflight.p;
    const p = doRefresh(key);
    pal.inflight = { key, p };
    p.finally(() => { if (pal.inflight?.p === p) pal.inflight = null; });
    return p;
  }
  /** 강조 조각을 미리 만들어 둬요 (↑↓마다 다시 자르지 않게) */
  function withSegs(list, q, regex) {
    let segs;
    if (regex) { let re; try { re = new RegExp(q, 'i'); } catch { re = null; } segs = (t) => (re ? splitHighlightRegex(t, re) : [{ t, hit: false }]); }
    else { const { pos: terms, exact } = parseQuery(q); segs = (t) => splitHighlight(t, terms, exact); }
    return list.map((h) => ({ ...h, segs: segs(h.content || '(빈 항목)').map((x) => (x.hit ? { hit: x.t } : x.t)) }));
  }
  async function doRefresh(key) {
    const s = S(), q = s.q, regex = s.regex; // 이 요청이 답하는 입력 (늦게 도착했을 때 그 사이 더 친 글자와 헷갈리지 않게)
    const token = ++pal.token; // 이전 요청의 늦은 응답이 화면을 덮어쓰지 못하게
    set({ more: false, loading: false });
    if (!q.trim()) {
      pal.seen = null;
      set({ items: [], hist: false });
      const h = await ui.loadHistory(HIST).catch(() => ({ recent: [], favs: [] }));
      const bm = bookmarks ? (await loadMarks()).map((m) => ({ ...m, content: api.nodes.get(m.id)?.content ?? m.content, bm: true })) : []; // 북마크 먼저
      if (token !== pal.token) return;
      const k = (v) => JSON.stringify(v), pinned = new Set(h.favs.map(k));
      const items = [...h.favs.map((v) => ({ q: v.q, regex: !!v.regex, pin: true, v })), ...h.recent.filter((x) => !pinned.has(k(x.v))).map((x) => ({ q: x.v.q, regex: !!x.v.regex, t: x.t, v: x.v }))];
      if (items.length || bm.length) {
        pal.seen = q;
        return set({ hist: true, items: [...bm, ...items], active: 0, info: bm.length ? (items.length ? '북마크 · 검색 기록' : '북마크') : '검색 기록' });
      }
      return set({ info: '' });
    }
    const opts = { regex, scope: mode === 'sub' ? api.view.zoomId() : null };
    const t0 = performance.now();
    const r = await api.nodes.search(q, { ...opts, limit: 100 });
    if (token !== pal.token) return;
    pal.seen = q; pal.shownKey = key;
    if (r.error) return set({ items: [], hist: false, more: false, info: r.error });
    Object.assign(pal, { opts, q, ms: Math.round(performance.now() - t0) });
    set({ items: withSegs(r.results, q, regex), hist: false, active: 0, more: r.more, list: (S().list || 0) + 1 }); // 기록 → 결과는 한 번에 (줄 모양이 섞이지 않게) // list: 새 결과면 목록을 새로 (맨 위부터)
    updateInfo();
  }
  function updateInfo() {
    const s = S(), n = s.items.length;
    if (!n) return set({ info: '결과 없음' });
    const tail = s.more ? (n >= MAX_HITS ? ` · ${MAX_HITS}개까지만` : s.loading ? ' · 불러오는 중…' : '') : '';
    set({ info: `${n}${s.more ? '개 이상' : '개'}${tail}` });
  }
  /** 목록 끝에 가까워지면 다음 쪽을 이어 받아 붙여요 (id 순서 이어 받기라 몇 번째 쪽이든 첫 쪽과 같은 속도) */
  async function loadMore() {
    const s = S();
    if (!s.more || s.loading || s.items.length >= MAX_HITS) return;
    const token = pal.token, last = s.items.at(-1);
    set({ loading: true }); updateInfo();
    const t0 = performance.now();
    let r;
    try { r = await api.nodes.search(pal.q, { ...pal.opts, limit: 200, after: last.id }); } finally { if (view) set({ loading: false }); }
    if (!view || token !== pal.token || r.error) { if (view && token === pal.token) updateInfo(); return; }
    pal.ms += Math.round(performance.now() - t0);
    set({ items: S().items.concat(withSegs(r.results, pal.q, pal.opts.regex)), more: r.more });
    updateInfo();
  }
  const maybeMore = (l) => { if (S().more && !S().loading && l.scrollHeight - l.scrollTop - l.clientHeight < 240) loadMore(); }; // 끝에 가까우면 더 받아요

  // ---- 줄 ----
  const pathOf = (h) => ['홈', ...h.path.map((p) => p.content || '(빈 항목)')].slice(-4).join(' › ');
  const linkBtn = (h) => IconButton('link', (e) => { e.stopPropagation(); api.view.copyUrl(h.id, { embed: true, label: h.content }); }, `링크 복사 (${isMac ? '⌘' : 'Ctrl+'}C) — 글에 붙이면 이 항목 미리보기 · 주소는 다른 브라우저에서도 열려요`)
    .revealOnHover().event('mousedown', stop).attr('data-f', 'hit-link'); // 줄 오른쪽의 🔗 — 누르면 그 항목 주소를 복사 (창은 그대로)
  const markBtn = (h, onTap = () => toggleMark(h)) => { // 책갈피 — 누르면 북마크 넣기 · 빼기 (창은 그대로). 북마크한 것은 채운 모양으로 늘 보여요
    const on = isMarked(h.id) || !!h.bm;
    const b = IconButton('bookmark', (e) => { e.stopPropagation(); onTap(); }, h.bm ? '북마크에서 빼기' : on ? '북마크에서 빼기 (⇧Enter)' : '북마크 (⇧Enter)', { filled: on })
      .event('mousedown', stop).attr('data-f', 'hit-mark').attr('data-on', on);
    return on ? b.color('ink') : b.revealOnHover();
  };
  const row = (i, s, kind, ...kids) => hitRow(ui, { active: i === s.active, onTap: (e) => activate(i, e.ctrlKey || e.metaKey), onPoint: () => set({ active: i }), kind, key: `${kind}${i}` }, ...kids);
  function rowOf(h, i, s) {
    if (h.fileMark) return row(i, s, 'fm',
      VStack({ gap: 1 }, Text([h.kind, h.file, h.at].filter(Boolean).join(' · ')).font('caption').lines(1).attr('data-f', 'hit-path'), Text(h.name).wrap().attr('data-f', 'hit-text')).grow(),
      IconButton('link', (e) => { e.stopPropagation(); h.copy(); }, `링크 복사 (${isMac ? '⌘' : 'Ctrl+'}C)`).revealOnHover().event('mousedown', stop).attr('data-f', 'hit-link'));
    if (h.fileHit) return row(i, s, 'fh', hitText(ui, h.where, h.segs));
    if (s.hist && h.bm) return row(i, s, 'bm', markBtn(h, () => drop(i)), // 북마크한 항목: 고르면 그 항목 안으로 · 책갈피로 빼기
      VStack({ gap: 1 }, Text(h.content || '(빈 항목)').wrap().attr('data-f', 'hit-text'), Text(pathOf(h)).font('caption').lines(1).attr('data-f', 'hit-path')).grow(),
      linkBtn(h)); // 주소 복사도 결과 줄과 같게
    if (s.hist) return row(i, s, 'hist', // 검색 기록: ★ 고정 · 다시 찾기 · ✕ 지우기
      Button(h.pin ? '★' : '☆', (e) => { e.stopPropagation(); pin(i); }).style('plain').tooltip(h.pin ? '고정 풀기' : '고정 (맨 위에)').event('mousedown', stop).attr('data-f', 'star').attr('data-on', !!h.pin),
      VStack({ gap: 1 }, Text(h.regex ? `/${h.q}/` : h.q).wrap().attr('data-f', 'hit-text'), Text(h.pin ? '고정' : h.t ? ui.ago(h.t) : '').font('caption')).grow(),
      Button('✕', (e) => { e.stopPropagation(); drop(i); }).style('plain').revealOnHover().tooltip('기록에서 지우기 (⇧Delete · ⌘⌫)').label('기록에서 지우기').event('mousedown', stop).attr('data-f', 'del'));
    return row(i, s, 'hit', hitText(ui, pathOf(h), h.segs), bookmarks && markBtn(h), linkBtn(h));
  }
  function body(s, st) {
    return searchPalette(ui, {
      q: s.q, placeholder: SCOPE_HOLD[s.scope] || MODE_HOLD[mode], label: MODE_NAME[mode],
      under: scopes ? Segmented(SCOPES, s.scope, setScope).event('mousedown', stop).tooltip('Tab · ⇧Tab으로 바꿔요').attr('data-f', 'scope')
        : mode === 'sub' ? HStack({ gap: 6 }, Button(ACTS[0][1], () => revealAll('show')).style('plain').tooltip(`맞는 항목까지 모두 펼치고 강조 (${isMac ? '⌥' : 'Alt+'}Enter)`).event('mousedown', stop).attr('data-f', 'reveal-show'), Button(ACTS[1][1], () => revealAll('only')).style('plain').tooltip(`맞는 항목까지만 펼치고 나머지는 접기 (⇧${isMac ? '⌥' : 'Alt+'}Enter)`).event('mousedown', stop).attr('data-f', 'reveal-only')) : null,
      onType: (v) => { st({ q: v }); clearTimeout(pal.timer); pal.timer = setTimeout(refresh, 140); },
      regex: s.regex, onRegex: s.scope === 'marks' ? null : (v) => { st({ regex: v }); refresh(); },
      field: (f) => f.event('copy', (e) => { // ⌘C가 keydown 없이 '복사'로만 들어오는 환경용 — 글자를 고르지 않았으면 고른 결과의 주소를 복사
        const h = e.target.selectionStart === e.target.selectionEnd && pal.seen === S().q && S().items[S().active];
        if (!h || h.id == null) return;
        e.preventDefault(); e.clipboardData.setData('text/plain', api.view.embedText(h.id, h.content)); ui.toast('링크를 복사했어요');
      }),
      info: s.info, items: s.items, row: (h, i) => rowOf(h, i, s), listKey: `list${s.scope}${s.hist ? 'h' : s.list}`, onScroll: maybeMore,
    });
  }

  async function drop(i) { // 기록 한 줄 지우기 (api.ui.forget) · 북마크면 북마크에서 빼기
    const h = S().items[i]; if (!h) return;
    if (h.bm) await toggleMark(h); else await ui.forget(HIST, h.v);
    refresh();
  }
  async function pin(i) { const h = S().items[i]; if (!h || h.bm) return; await ui.toggleFavValue(HIST, h.v); refresh(); }
  /** 기록 고르기 → 그 검색어(정규식이면 정규식 켜고)로 다시 찾기 */
  function useHist(h) { set({ q: h.q, regex: !!h.regex }); refresh(); }
  async function activate(i, zoomIn = false) {
    const item = S().items[i];
    if (!item) return;
    if (item.fileMark) { closeForFile(); return item.open(); }
    if (item.fileHit) { const { q, regex } = S(); closeForFile(); return fs.open(item, q, regex); }
    if (item.bm && S().hist) { close(); return zoomIn ? api.view.goTo(item) : api.view.zoomTo(item.id, { focusFirst: true }); } // 북마크: 그 항목 안으로
    if (S().hist) return useHist(item); // 기록이면 그 검색어로 다시 찾아요
    if (pal.q.trim()) ui.remember(HIST, { q: pal.q, ...(pal.opts?.regex ? { regex: true } : {}) }); // 결과를 고른 검색어는 기록에
    close();
    if (mode === 'global') return zoomIn ? api.view.goTo(item) : api.view.zoomTo(item.id, { focusFirst: true }); // 전역: 찾은 항목 안으로 (첫 자식에 커서) · ⌘+클릭은 그 항목이 있는 화면으로
    return zoomIn ? api.view.zoomTo(item.id) : api.view.reveal(item); // 하위: 이동 없이 그 항목까지 펼쳐 보이기 · ⌘+클릭은 그 항목 안으로
  }
  /** ↑↓를 눌렀는데 화면의 결과가 아직 지금 입력 기준이 아니면, 결과를 먼저 받고 누른 만큼 옮겨요
   *  (그냥 옮기면 곧 도착한 결과가 첫 항목으로 되돌려 놓아서, 첫 ↓가 무시된 것처럼 보였어요) */
  function stepAfterRefresh(d) {
    pal.pendStep += d;
    if (pal.flushing) return;
    pal.flushing = true;
    clearTimeout(pal.timer);
    refresh().finally(() => {
      const k = pal.pendStep; pal.flushing = false; pal.pendStep = 0;
      if (view && pal.seen === S().q && S().items.length) set({ active: Math.max(0, Math.min(S().items.length - 1, S().active + k)) });
    });
  }
  /** 키 (창이 받아요) → 받았으면 true */
  function onKey(e) {
    if (!view || e.isComposing || e.keyCode === 229) return false; // 한글 조합 중 ↑↓는 조합을 끝내는 데 쓰이고, 끝난 뒤 보통 ↑↓가 한 번 더 들어와요 (그쪽에서 옮겨요)
    const s = S(), n = s.items.length, mod = e.ctrlKey || e.metaKey, input = e.target;
    const handled = () => { e.preventDefault(); e.stopPropagation(); return true; };
    if (e.key === 'Escape') { handled(); close(); return true; }
    if (e.code === 'KeyC' && mod && !e.shiftKey && !e.altKey && input.selectionStart === input.selectionEnd && s.items[s.active]?.fileMark) { handled(); s.items[s.active].copy(); return true; } // 파일 북마크: 그 자리로 열리는 링크
    if (e.code === 'KeyC' && mod && !e.shiftKey && !e.altKey && input.selectionStart === input.selectionEnd && s.items[s.active]?.id != null) { // 항목 줄(결과 · 북마크)에서만 — 글자를 고르지 않았으면 ⌘C = 고른 결과의 주소 복사
      handled();
      if (pal.seen === s.q) api.view.copyUrl(s.items[s.active].id, { embed: true, label: s.items[s.active].content });
      return true;
    }
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && pal.seen !== s.q && s.q.trim()) { handled(); stepAfterRefresh(e.key === 'ArrowDown' ? 1 : -1); return true; } // 방금 친 글자의 결과가 아직 안 왔어요
    if (e.key === 'ArrowDown' && n) {
      handled();
      if (s.active >= n - 1 && s.more) loadMore().then(() => { if (view && S().items.length > n) set({ active: n }); }); // 맨 끝에서 ↓ 를 누르면 다음 쪽을 받아 이어서 내려가요
      else set({ active: Math.min(n - 1, s.active + 1) });
      return true;
    }
    if (e.key === 'ArrowUp' && n) { handled(); set({ active: Math.max(0, s.active - 1) }); return true; }
    if (e.key === 'Enter' && e.shiftKey && s.hist) { handled(); pin(s.active); return true; } // ⇧Enter: 기록 고정 · 풀기
    if (e.key === 'Enter' && e.shiftKey && bookmarks && s.scope === 'nodes' && s.items[s.active]) { handled(); toggleMark(s.items[s.active]); return true; } // ⇧Enter: 결과를 북마크
    if (s.hist && n && ((e.key === 'Delete' && e.shiftKey) || (e.key === 'Backspace' && mod && !s.q))) { handled(); drop(s.active); return true; } // ⇧Delete · ⌘⌫: 기록 지우기
    if (e.key === 'Tab') { e.preventDefault(); if (scopes) stepScope(e.shiftKey ? -1 : 1); return true; } // 포커스가 입력칸을 벗어나지 않게 · 범위 바꾸기
    if (e.key === 'Enter' && e.altKey && mode === 'sub') { handled(); revealAll(e.shiftKey ? 'only' : 'show'); return true; } // ⌥Enter: 맞는 항목 모두 · ⇧⌥Enter: 맞는 것만 보이게
    if (e.key === 'Enter') {
      handled();
      clearTimeout(pal.timer);
      (async () => {
        if (pal.seen !== S().q) await refresh(); // 아직 이전 입력의 결과면 새로 찾은 뒤에 실행
        if (view) activate(S().active, mod);
      })();
      return true;
    }
    return false;
  }

  /** 창 없이: 찾은 것을 글로 돌려줘요 */
  /** 이 화면 아래에서 맞는 항목 번호 전부 (MAX_HITS까지) */
  async function allHits(query, regex) {
    const ids = [];
    let after = null;
    for (;;) {
      const r = await api.nodes.search(query, { limit: 500, regex, scope: api.view.zoomId(), after });
      if (r.error) throw new Error(r.error);
      for (const x of r.results || []) ids.push(x.id);
      if (!r.more || ids.length >= MAX_HITS || !r.results?.length) return ids;
      after = r.results.at(-1).id;
    }
  }
  /** 창에서: 지금 검색어에 맞는 항목 모두를 act대로 (창은 닫아요) */
  async function revealAll(act) {
    const { q, regex } = S();
    if (!q.trim()) return ui.toast('찾을 글을 넣어 주세요', 2);
    ui.remember(HIST, { q, ...(regex ? { regex: true } : {}) });
    close();
    try { ui.toast(await reveal(api, await allHits(q, regex), act), 2.5); } catch (e) { ui.toast(e.message, 4, true); }
  }

  /** 창 없이 찾은 첫 결과를: then = go(그리로 가기 — 창에서 Enter처럼) · copy(그 주소 복사 — 창에서 ⌘C처럼)
   *  → { ok, message, shown: true(결과가 이미 화면에 — 부른 쪽이 글로 다시 알리지 않아도 돼요) } */
  async function first(query, regex, where, then) {
    const none = { ok: false, message: `'${query}'을(를) 찾지 못했어요` }, done = (message) => ({ ok: true, shown: true, message });
    if (where === 'marks') {
      const t = query.trim().toLowerCase(), m = (await api.files.marks()).find((x) => x.name.toLowerCase().includes(t) || x.file.toLowerCase().includes(t));
      if (!m) return none;
      if (then === 'copy') { m.copy(); return done(`북마크 '${m.name}'의 링크를 복사했어요`); }
      m.open(); // 보기 창은 닫힐 때까지 기다리지 않아요 (매크로가 멈춰 있지 않게)
      return done(`북마크 '${m.name}'(으)로 갔어요`);
    }
    if (where === 'files') {
      if (then === 'copy') return { ok: false, message: '파일 내용 결과는 주소를 복사할 수 없어요 — then=go로 열거나, 파일 북마크(where=marks)를 써 주세요' };
      const finder = fileSearch(api);
      await finder.start(() => {});
      const h = finder.search(query, regex).items[0];
      finder.stop();
      if (!h) return none;
      finder.open(h, query, regex); // 보기 창은 닫힐 때까지 기다리지 않아요
      return done(`${h.where}(으)로 갔어요`);
    }
    const r = await api.nodes.search(query, { limit: 1, regex, scope: mode === 'sub' ? api.view.zoomId() : null });
    if (r.error) return { ok: false, message: r.error };
    const h = r.results?.[0];
    if (!h) return none;
    const what = `'${h.content.slice(0, 60)}'`, more = r.more ? ' (맞는 것 중 첫째)' : '';
    if (then === 'copy') { await api.view.copyUrl(h.id, { embed: true, label: h.content }); return done(`${what}의 링크를 복사했어요${more}`); }
    if (mode === 'global') await api.view.zoomTo(h.id, { focusFirst: true }); // 직접 고를 때처럼: 전역은 그 항목 안으로
    else await api.view.reveal(h); // 하위는 이동 없이 그 항목까지 펼치고 커서
    return done(`${what}(으)로 갔어요${more}`);
  }

  async function lookup({ query, regex = false, where = 'nodes', act = null, then }, ctx = {}) {
    if (act && mode === 'sub') return reveal(api, await allHits(query, regex), act);
    then ??= ctx.via === 'macro' ? 'go' : 'list'; // 매크로에서는 직접 실행할 때처럼 가요 · 그 밖(AI 등)은 찾은 목록을 글로
    if (then !== 'list') return first(query, regex, where, then);
    if (where === 'marks') {
      const t = query.trim().toLowerCase(), hits = (await api.files.marks()).filter((m) => m.name.toLowerCase().includes(t) || m.file.toLowerCase().includes(t));
      return hits.length ? `파일 북마크 ${hits.length}개:\n${hits.slice(0, LOOKUP).map((m) => `- ${m.name} (${m.file})`).join('\n')}` : '찾은 북마크가 없어요';
    }
    if (where === 'files') {
      const finder = fileSearch(api);
      await finder.start(() => {});
      const { items, info } = finder.search(query, regex);
      finder.stop();
      return items.length ? `${info}\n${items.slice(0, LOOKUP).map((h) => `- ${h.where}: ${h.segs.map((x) => x.hit ?? x).join('').slice(0, 120)}`).join('\n')}` : info;
    }
    const r = await api.nodes.search(query, { limit: LOOKUP, regex, scope: mode === 'sub' ? api.view.zoomId() : null });
    if (r.error) return { ok: false, message: r.error };
    const rows = r.results || [];
    return rows.length ? `${rows.length}개${r.more ? ' 이상' : ''}:\n${rows.map((x) => `- ${x.content.slice(0, 120)}${x.path?.length ? ` (${x.path.map((p) => p.content.slice(0, 24)).join(' › ')})` : ''}`).join('\n')}` : '찾지 못했어요';
  }

  command(api, {
    name, label, preload: false, ...opts, risk: 'read', perform: (a, u, t, v, ctx) => lookup(v, ctx),
    params: { query: { type: 'text', required: true, desc: '찾을 글' }, regex: { type: 'boolean', desc: '정규식이면 true' }, then: { one: THEN, desc: '찾은 다음: go(찾아서 이동하기 — 첫 결과로, 창에서 Enter처럼) · copy(주소 복사하기 — 첫 결과의 주소를 클립보드에) · list(목록만 보기 — 찾은 것을 글로). 매크로에서는 기본 go, 그 밖에는 list' }, ...(scopes ? { where: { one: SCOPES.map(([v]) => v), desc: 'nodes(항목, 기본) · marks(파일 북마크) · files(파일 내용)' } } : {}), ...(mode === 'sub' ? { act: { one: ACTS.map(([v]) => v), desc: '주면 찾은 항목 모두를 화면에서: show(펼쳐 보고 강조) · only(맞는 것만 보이게) · fold · unfold(맞는 항목 접기 · 펼치기). 없으면 찾은 목록을 글로' } } : {}) },
    make: () => ({ [name]: (text) => open(typeof text === 'string' ? text : '') }),
  });
}
