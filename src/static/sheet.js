// 엑셀(.xlsx) 보기 · 편집 — 첨부 카드: 이름 · 찾기 · 북마크 · 칸 고치기 · 내려받기 · 화면 가득 · 접기, 시트 탭, 수식 줄, 표
// 읽고 쓰는 건 ExcelJS(vendor/exceljs — 처음 표 카드가 화면에 보일 때 한 번 불러요). 저장하면 서식은 그대로 두고 고친 칸의 값만 바꿔요
//
// 보여 주는 것: 여러 시트(숨긴 시트는 빼요) · 글꼴(굵게 · 기울임 · 밑줄 · 취소선 · 크기 · 색) · 채우기(테마 색 · 밝기 포함) · 테두리 · 맞춤 · 줄 바꿈 · 들여쓰기
//   병합 · 열 너비 · 행 높이 · 숨긴 행 · 열 · 틀 고정 · 숫자 서식(천 단위 · 소수 · % · 날짜 · 시간) · 수식(엑셀이 마지막에 계산한 값 — 수식은 수식 줄에)
//   하이퍼링크 · 메모(칸 귀퉁이 빨간 표시 · 마우스를 올리면) · 서식 있는 글(칸 안의 굵게 · 색)
//   그리지 않는 것: 차트 · 그림 · 조건부 서식 · 피벗 (파일에는 그대로 남아요). 앱은 수식을 다시 계산하지 않아요 — 고쳐 저장하면 엑셀이 열 때 다시 계산해요
// 칸 고르기: 누르기 · 끌기 · Shift+누르기(범위) · ⌘+누르기 · 끌기(떨어진 칸들 — 다시 누르면 빼요) · 행 · 열 머리글(그 줄 전체) · 모서리(전체) · 화살표 · ⌘C(고른 범위를 표로 복사 — 붙여넣으면 표)
// 찾기: 모든 시트에서 (보이는 글자 · 수식도), 고르면 그 시트 · 그 칸으로
// 합계: 두 칸 이상 고르면 수식 줄 오른쪽에 합계 · 평균 · 개수 (숨긴 · 걸러 낸 행은 빼요)
// 정렬 · 필터: 머리 단추로 켜면 고른 칸의 행(파일에 자동 필터가 있으면 그 행)이 머리 행, 열 머리글의 ▾ — 값으로 걸러 보기(화면에서만) · 오름 · 내림차순(행째로 — 보기 중이면 편집을 켜요)
// 북마크: 고른 범위에 이름 → 링크 (…/?sheet=파일&s=시트&c=B3:D9&n=항목) — PDF · 문서 북마크와 같은 목록 · 찾기(bookmarks)
// 편집: 켜면 열어 둔 통합 문서를 바로 고쳐요 (저장하면 그걸 새 첨부로, 취소하면 원래 파일로 다시)
//   칸: 두 번 누르기 · Enter · F2 · 글자를 치면 입력 — Enter 아래 · Tab 오른쪽 · ⌥Enter 칸 안 줄바꿈 · Esc 취소 · Delete 지우기. '='로 시작하면 수식, 숫자는 숫자로
//   서식(고른 범위): 굵게 ⌘B · 기울임 ⌘I · 밑줄 ⌘U · 맞춤 · 채우기 색 · 행 · 열 넣기 · 빼기 · 시트 더하기 · 이름 바꾸기(탭을 두 번)
//   되돌리기 ⌘Z · 다시 ⌘⇧Z(⌘Y) · 막대의 단추: 칸을 바꾸는 일은 그 칸들의 전 모습, 행 · 열 · 시트를 바꾸는 일은 통합 문서째 (편집을 끝내면 비워요)
//   빈 표에서도 쓸 수 있게 쓰인 범위보다 넉넉히 그려요. 행 · 열을 넣거나 빼도 다른 칸의 수식 주소는 바뀌지 않아요(ExcelJS) — 그런 수식은 엑셀에서 확인

import { cardOnScreen, saveButtons, viewCard } from './viewcard.js';
import { fetchFile, nodeOfCard, swapFile, uploadFile, withExt } from './attachfile.js';
import { mk, state, toast } from './base.js';
import { askChoice, askText, modal } from './dialog.js';
import { flushAll } from './data.js';
import { fileText } from './filetext.js';
import { findHits } from './findbar.js';
import { lazy } from './kit/async.js';
import { loadScript, whenNear } from './kit/dom.js';
import { dragPointer } from './kit/drag.js';
import { escapeHtml, escapeRe } from './kit/text.js';
import { markHref, markList, newMark } from './marks.js';
import { zoomView, copyMarks, markSide } from './markup.js';
import { colName, addr, parseRange, rangeStr, color, cellCss, shown, plainF, fileF, rawOf } from './sheetfmt.js';
import { FUNCS, FN, FN_INFO, evalFormula, shiftRefs, textDate, moveRel, fillSeries, parseTSV } from './sheetcalc.js';
import { txt } from './text.js';
import { CARET, ICONS, iconBtn } from './icons.js';
import { anchor as placeBox } from './popover.js';

const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const excelLib = lazy(async () => {
  try { await loadScript('/vendor/exceljs/exceljs.min.js'); } catch { throw new Error(txt('app.sheet.reader_failed')); }
  return window.ExcelJS;
});


let xlClip = null; // { text, r1, c1, cells: [[{ v, f, style }]], cut: { card, sheet, g } | null }
const ROW_CHUNK = 400; // 행을 이만큼씩 그려요 (아래로 스크롤하면 더)

function sheetCard(f) {
  // Esc는 칸 · 찾기 칸에 글을 넣는 중이 아닐 때만 원래 자리로 돌아와요
  const { card, head, name, frame, fill: fillHead } = viewCard(f, { cls: 'att-sheet', title: txt('app.sheet.title_of', { name: f.name }), download: txt('app.sheet.download'), kind: 'sheet', viewOf: () => view, refit: () => { if (view.querySelector('table')) freeze(); }, escOk: (e) => !fmenu && !e.target.closest?.('.xl-input, .att-pdffindq') });
  const findB = iconBtn('find', txt('app.sheet.find_title'));
  const markB = iconBtn('mark', txt('app.sheet.bookmark'));
  const filtB = iconBtn('filter', txt('app.sheet.filter'));
  const editB = iconBtn('text', txt('app.sheet.edit'));
  for (const b of [markB, filtB, editB]) b.setAttribute('aria-pressed', 'false');
  fillHead(findB, markB, filtB, editB);
  // 찾기: 모든 시트에서. 정규식이 아니면 글자 그대로 (수식의 기호가 많아서)
  const finder = findHits(card, {
    button: findB, label: txt('app.sheet.find'), hint: txt('app.sheet.find_all_sheets'), ready: () => draw(),
    re: (q, regex) => (regex ? new RegExp(q, 'i') : null), search: (re, q) => searchCells(re, q),
    paint: (hits, at) => paintHits(hits, at), show: (h) => showHit(h), first: (hits) => Math.max(0, hits.findIndex((h) => h.s === cur)),
  });
  // 북마크 칸
  const markPanel = mk('div', 'att-pdfmarks'); markPanel.hidden = true;
  const markAddB = mk('button', 'att-btn att-markadd'); markAddB.type = 'button';
  // 편집 막대
  const bar = mk('div', 'att-docbar'); bar.hidden = true;
  const { info, cancelB, saveB, saving } = saveButtons();
  // 서식 · 행 · 열 · 시트 도구 (편집 중에만)
  const tool = (label, title, fn, cls = '') => { const b = mk('button', `att-btn xl-tool ${cls}`); b.type = 'button'; b.textContent = label; b.title = title; b.setAttribute('aria-label', title); b.onmousedown = (e) => e.preventDefault(); b.onclick = fn; return b; };
  const tools = mk('div', 'xl-tools');
  const FILLS = [[null, txt('app.sheet.fill_none')], ['FFF2CC', txt('app.sheet.fill_yellow')], ['E2EFDA', txt('app.sheet.fill_green')], ['DDEBF7', txt('app.sheet.fill_blue')], ['FCE4D6', txt('app.sheet.fill_orange')], ['F2F2F2', txt('app.sheet.fill_gray')]];
  const undoB = iconBtn('undo', txt('app.sheet.undo')), redoB = iconBtn('redo', txt('app.sheet.redo'));
  for (const b of [undoB, redoB]) b.onmousedown = (e) => e.preventDefault(); // 칸 입력 상자가 커서를 그대로 가져요
  undoB.onclick = () => step(true); redoB.onclick = () => step(false);
  tools.append(
    undoB, redoB,
    mk('span', 'att-sep'),
    tool('fx', txt('app.sheet.insert_fn_title'), () => pickFunc(), 'fx'),
    mk('span', 'att-sep'),
    tool('B', txt('app.sheet.bold'), () => fmt('bold'), 'b'), tool('I', txt('app.sheet.italic'), () => fmt('italic'), 'i'), tool('U', txt('app.sheet.underline'), () => fmt('underline'), 'u'),
    mk('span', 'att-sep'),
    tool('⇤', txt('app.sheet.align_left'), () => align('left')), tool('↔', txt('app.sheet.align_center'), () => align('center')), tool('⇥', txt('app.sheet.align_right'), () => align('right')),
    mk('span', 'att-sep'),
    ...FILLS.map(([hex, label]) => { const b = mk('button', 'att-swatch xl-fill'); b.type = 'button'; b.title = txt('app.sheet.fill_of', { label }); b.setAttribute('aria-label', b.title); b.style.setProperty('--c', hex ? `#${hex}` : '#fff'); if (!hex) b.classList.add('none'); b.onmousedown = (e) => e.preventDefault(); b.onclick = () => fill(hex); return b; }),
    mk('span', 'att-sep'),
    tool(txt('app.sheet.row_add'), txt('app.sheet.row_add_title'), () => rowsOp(true)), tool(txt('app.sheet.row_del'), txt('app.sheet.row_del_title'), () => rowsOp(false)),
    tool(txt('app.sheet.col_add'), txt('app.sheet.col_add_title'), () => colsOp(true)), tool(txt('app.sheet.col_del'), txt('app.sheet.col_del_title'), () => colsOp(false)),
    tool(txt('app.sheet.sheet_add'), txt('app.sheet.sheet_add_title'), () => addSheet()), tool(txt('app.sheet.sheet_del'), txt('app.sheet.sheet_del_title'), () => delSheet()),
  );
  bar.append(tools, info, cancelB, saveB);
  // 시트 탭 · 수식 줄 · 표
  const tabs = mk('div', 'xl-tabs');
  // 수식 줄: 고른 칸의 주소 · 내용 — 편집 중에는 여기서도 고쳐요 (칸 안 입력과 같이 바뀌어요)
  const fbar = mk('div', 'xl-fbar'); const fAddr = mk('span', 'xl-addr'), fVal = mk('input', 'xl-val'), fNote = mk('span', 'xl-unknown'), fStat = mk('span', 'xl-stat');
  fVal.type = 'text'; fVal.spellcheck = false; fVal.readOnly = true; fVal.setAttribute('aria-label', txt('app.sheet.formula_bar'));
  fbar.append(fAddr, fVal, fNote, fStat);
  const view = mk('div', 'att-sheetview'); view.tabIndex = 0;
  const zoomUi = zoomView(view, {
    get: () => zoom, min: 0.5, max: 3,
    set: (z) => {
      zoom = z; zoomUi.show(z);
      if (!table) return;
      table.style.zoom = z;
      if (edit && anchor) { const td = tdAt(anchor.r, anchor.c); if (td) placeInp(td); if (!help.hidden) placeHelp(); placeHandle(); }
      view.dispatchEvent(new Event('scroll')); // 줄이면 칸이 남아요 — 아직 안 그린 줄을 더 그려요
    },
  });
  name.after(zoomUi.out, zoomUi.txt, zoomUi.inn);
  card.append(head, finder.bar, bar, tabs, fbar, markSide(markPanel, view));

  let zoom = 1; // 확대 · 축소 (표를 CSS zoom으로 — 칸 입력 · 손잡이는 표 밖이라 따로 맞춰요)
  let blob = null, wb = null, sheets = [], cur = 0, shownRows = 0, sel = null, anchor = null;
  let extras = []; // ⌘+누르기로 더 고른 범위들 (sel은 지금 범위)
  const allSel = () => (sel ? [...extras, sel] : []);
  let edit = null; // { n: 고친 횟수, touched: Set('시트!A1') — 고친 칸 표시 } — 켜져 있으면 열어 둔 통합 문서를 바로 고쳐요
  const ws = () => sheets[cur];
  // 수식 값: 엑셀이 계산해 둔 값을 쓰고, 없거나(다른 프로그램이 만든 파일) 칸을 고치는 중이면 직접 계산해요 (고친 값으로)
  let memo = new Map();
  const sheetBy = (name) => wb?.getWorksheet(name);
  const usedRows = (name) => sheetBy(name)?.rowCount || 0;
  const formulaOf = (cell) => { const v = cell.value; return v && typeof v === 'object' ? v.formula || (v.sharedFormula ? cell.formula : null) : null; };
  function valueAt(sname, r, c, depth = 0) {
    const key = `${sname}!${addr(r, c)}`;
    if (memo.has(key)) return memo.get(key);
    let out;
    {
      const cell = sheetBy(sname)?.getCell(r, c), v = cell?.value;
      const f = cell && formulaOf(cell);
      if (f) {
        const need = edit || v.result === undefined || v.result === null; // 고치는 중이면 늘 다시
        const got = need && depth < 50 ? evalFormula(f, sname, (s2, r2, c2) => valueAt(s2, r2, c2, depth + 1), usedRows) : null;
        out = got ?? (v.result && typeof v.result === 'object' && !(v.result instanceof Date) ? v.result : v.result ?? '');
      } else if (v == null) out = '';
      else if (v instanceof Date) out = v.getTime() / 864e5 + 25569; // 엑셀 날짜 일련번호
      else if (typeof v === 'object') out = v.richText ? v.richText.map((x) => x.text).join('') : v.error ? v : typeof v.text === 'string' ? v.text : '';
      else out = v;
    }
    memo.set(key, out);
    return out;
  }
  const calcOf = (sname, r, c) => () => { const v = valueAt(sname, r, c); return v === '' ? undefined : v; };

  // ---- 그리기 ----
  async function load(data) {
    view.textContent = txt('app.sheet.loading'); view.classList.remove('err');
    try {
      const [X, b] = await Promise.all([excelLib(), data || fetchFile(f.url).then((r) => r.blob())]);
      blob = b; wb = new X.Workbook();
      await wb.xlsx.load(await b.arrayBuffer());
      memo = new Map();
      sheets = wb.worksheets.filter((s) => s.state !== 'hidden' && s.state !== 'veryHidden');
      if (!sheets.length) throw new Error(txt('app.sheet.no_visible_sheet'));
      cur = Math.max(0, Math.min(cur, sheets.length - 1));
      paintTabs(); paintSheet();
    } catch (e) { view.textContent = txt('app.sheet.open_failed', { v1: e.message || e }); view.classList.add('err'); wb = null; }
  }
  let ready = null; // 다 읽고 그렸을 때 (링크로 열 때 · 찾기 · 편집이 기다려요)
  const draw = () => (view.hidden ? Promise.resolve() : (ready ??= load()));
  function paintTabs() {
    tabs.replaceChildren(...sheets.map((s, i) => {
      const b = mk('button', 'xl-tab'); b.type = 'button'; b.textContent = s.name; b.setAttribute('aria-pressed', String(i === cur));
      const tc = color(s.properties?.tabColor); if (tc) b.style.boxShadow = `inset 0 -3px 0 ${tc}`;
      b.onclick = () => { if (i !== cur) { closeMenu(); cur = i; sel = anchor = null; paintTabs(); paintSheet(); paintHits(); } };
      b.ondblclick = () => renameSheet(i); // 편집 중: 탭을 두 번 누르면 이름 바꾸기
      return b;
    }));
    tabs.hidden = sheets.length < 2 && !edit; // 고칠 때는 시트가 하나여도 (이름 바꾸기)
  }
  const colW = (s, c) => { const col = s.getColumn(c); return col.hidden ? 0 : Math.round(((col.width ?? s.properties.defaultColWidth ?? 8.43) * 7) + 5); };
  const rowH = (s, r) => { const row = s.getRow(r); return row.hidden ? 0 : Math.round(((row.height ?? s.properties.defaultRowHeight ?? 15) * 4) / 3); };
  let merges = new Map(), covered = new Set(), table = null, tbody = null, cols = 0, rows = 0;
  function paintSheet() {
    const s = ws(); extras = [];
    rows = Math.max(s.rowCount + (edit ? 50 : 0), edit ? 200 : 1); cols = Math.max(s.columnCount + (edit ? 5 : 0), edit ? 26 : 1); // 고칠 때는 빈 칸도 넉넉히
    merges = new Map(); covered = new Set();
    for (const m of s.model.merges || []) {
      const g = parseRange(m); if (!g) continue;
      merges.set(`${g.r1},${g.c1}`, g);
      for (let r = g.r1; r <= g.r2; r++) for (let c = g.c1; c <= g.c2; c++) if (r !== g.r1 || c !== g.c1) covered.add(`${r},${c}`);
    }
    table = mk('table', 'xl'); table.style.zoom = zoom;
    const cg = mk('colgroup'); cg.append(Object.assign(mk('col'), { className: 'xl-rh' }));
    for (let c = 1; c <= cols; c++) { const col = mk('col'); const w = colW(s, c); col.style.width = `${w}px`; if (!w) col.style.visibility = 'collapse'; cg.append(col); }
    const thead = mk('thead'), hr = mk('tr');
    hr.append(mk('th', 'xl-corner'));
    const f = filtOf(); filtB.setAttribute('aria-pressed', String(!!f));
    if (f) { if (f.hr > lastRow(s)) f.hr = Math.max(1, lastRow(s)); countFilter(); }
    for (let c = 1; c <= cols; c++) {
      const th = mk('th', 'xl-ch'); th.textContent = colName(c); th.dataset.c = c; if (!colW(s, c)) th.hidden = true;
      if (f && c <= Math.max(lastCol(s), 1)) { // 정렬 · 필터 메뉴 (걸러 낸 열은 색으로)
        const b = mk('button', 'xl-fbtn'); b.type = 'button'; b.innerHTML = CARET; b.title = txt('app.sheet.filter_of', { col: colName(c) }); b.setAttribute('aria-label', b.title);
        if (f.on.has(c)) { th.classList.add('xl-fon'); b.classList.add('on'); }
        th.append(b);
      }
      hr.append(th);
    }
    thead.append(hr);
    tbody = mk('tbody');
    table.append(cg, thead, tbody);
    view.replaceChildren(table);
    shownRows = 0; moreRows();
    freeze();
    paintSel();
  }
  /** 행을 더 그려요 (처음 · 아래로 스크롤할 때) */
  function moreRows(upTo = shownRows + ROW_CHUNK) {
    const s = ws(), end = Math.min(rows, upTo);
    const frag = document.createDocumentFragment();
    for (let r = shownRows + 1; r <= end; r++) {
      const tr = mk('tr'); tr.dataset.r = r;
      const h = rowH(s, r); if (!h || filtered(r)) { tr.hidden = true; } else tr.style.height = `${h}px`;
      if (r === filtOf()?.hr) tr.classList.add('xl-fhr'); // 필터의 머리 행
      const th = mk('th', 'xl-rhd'); th.textContent = r; tr.append(th);
      for (let c = 1; c <= cols; c++) {
        if (covered.has(`${r},${c}`)) continue;
        const td = mk('td'); td.dataset.r = r; td.dataset.c = c;
        if (!colW(s, c)) td.hidden = true;
        const m = merges.get(`${r},${c}`);
        if (m) { td.rowSpan = m.r2 - m.r1 + 1; td.colSpan = m.c2 - m.c1 + 1; }
        fillCell(td, s.getCell(r, c), s.name);
        tr.append(td);
      }
      frag.append(tr);
    }
    tbody.append(frag);
    shownRows = end;
  }
  function fillCell(td, cell, sheetName) {
    const key = `${sheetName}!${addr(+td.dataset.r, +td.dataset.c)}`;
    td.removeAttribute('style'); td.className = ''; td.replaceChildren(); td.title = '';
    Object.assign(td.style, cellCss(cell));
    if (edit?.touched.has(key)) td.classList.add('xl-edited');
    const d = shown(cell, calcOf(sheetName, +td.dataset.r, +td.dataset.c));
    if (d.num && !cell.alignment?.horizontal) td.classList.add('xl-num');
    if (d.rich) for (const r of d.rich) { const sp = mk('span'); Object.assign(sp.style, r.st); sp.textContent = r.t; td.append(sp); }
    else if (d.link) { const a = mk('a'); a.href = d.link; a.target = '_blank'; a.rel = 'noopener'; a.textContent = d.text; td.append(a); }
    else td.textContent = d.text;
    if (cell.note) { td.classList.add('xl-note'); td.title = typeof cell.note === 'string' ? cell.note : (cell.note.texts || []).map((t) => t.text).join(''); }
    if (cell.value && typeof cell.value === 'object' && ('formula' in cell.value || 'sharedFormula' in cell.value)) td.classList.add('xl-formula');
  }
  view.addEventListener('scroll', () => { if (tbody && shownRows < rows && view.scrollTop + view.clientHeight > view.scrollHeight - 600) { moreRows(); freeze(); paintHits(); paintSel(); } });
  /** 틀 고정: 고정한 행 · 열을 위 · 왼쪽에 붙여요 (머리글 아래 · 옆) */
  function freeze() {
    const v = (ws().views || [])[0], ys = v?.state === 'frozen' ? v.ySplit || 0 : 0, xs = v?.state === 'frozen' ? v.xSplit || 0 : 0;
    if (!table) return;
    const headH = table.tHead.offsetHeight, rhW = table.querySelector('.xl-rhd')?.offsetWidth || 40;
    let top = headH;
    for (let r = 1; r <= ys; r++) {
      const tr = tbody.querySelector(`tr[data-r="${r}"]`); if (!tr) break;
      for (const cell of tr.children) { cell.style.position = 'sticky'; cell.style.top = `${top}px`; cell.classList.add('xl-frozen'); }
      top += tr.offsetHeight;
    }
    if (xs) {
      const lefts = [rhW]; for (let c = 1; c < xs; c++) lefts.push(lefts.at(-1) + colW(ws(), c));
      for (const td of tbody.querySelectorAll('td')) { const c = +td.dataset.c; if (c <= xs) { td.style.position = 'sticky'; td.style.left = `${lefts[c - 1]}px`; td.classList.add('xl-frozen'); } }
      for (const th of table.tHead.querySelectorAll('th.xl-ch')) { const c = +th.dataset.c; if (c <= xs) { th.style.left = `${lefts[c - 1]}px`; th.classList.add('xl-frozen-h'); } }
    }
  }

  // ---- 칸 고르기 · 수식 줄 · 복사 ----
  const tdAt = (r, c) => { if (r > shownRows) moreRows(r + 50); return tbody?.querySelector(`td[data-r="${r}"][data-c="${c}"]`) || null; };
  function paintSel() {
    if (!tbody) return;
    for (const td of tbody.querySelectorAll('td.xl-sel, td.xl-cur')) td.classList.remove('xl-sel', 'xl-cur');
    for (const th of table?.querySelectorAll('th.xl-hsel') || []) th.classList.remove('xl-hsel');
    fVal.readOnly = !edit;
    stat();
    if (!sel) { fAddr.textContent = ''; fVal.value = ''; fNote.textContent = ''; placeHandle(); return; }
    const gs = allSel(); // 행마다 한 번에 (전체 행 · 열을 골라도 빠르게)
    for (const tr of tbody.rows) {
      const r = +tr.dataset.r, on = gs.filter((g) => r >= g.r1 && r <= g.r2);
      if (!on.length) continue;
      for (const cell of tr.cells) { if (!cell.dataset.c) { cell.classList.add('xl-hsel'); continue; } const c = +cell.dataset.c; if (on.some((g) => c >= g.c1 && c <= g.c2)) cell.classList.add('xl-sel'); }
    }
    for (const th of table.tHead.rows[0].cells) if (th.dataset.c && gs.some((g) => +th.dataset.c >= g.c1 && +th.dataset.c <= g.c2)) th.classList.add('xl-hsel');
    const a = anchor || { r: sel.r1, c: sel.c1 };
    tdAt(a.r, a.c)?.classList.add('xl-cur');
    fAddr.textContent = `${ws().name}!${allSel().map(rangeStr).join(', ')}`; fAddr.title = fAddr.textContent;
    const raw = rawOf(ws().getCell(a.r, a.c));
    if (!typing) fVal.value = raw;
    const unknown = raw.startsWith('=') ? [...new Set([...raw.matchAll(/([A-Za-z_][\w.]*)\s*\(/g)].map((m) => m[1].toUpperCase()).filter((n) => !FN[n]))] : [];
    fNote.textContent = unknown.length ? txt('app.sheet.not_calculated', { join: unknown.join(' · ') }) : '';
    placeHandle();
  }
  const select = (r, c, extend = false, add = false) => {
    r = Math.max(1, Math.min(rows, r)); c = Math.max(1, Math.min(cols, c));
    if (add && sel) extras.push(sel); else if (!extend) extras = [];
    if (extend && anchor) sel = { r1: Math.min(anchor.r, r), c1: Math.min(anchor.c, c), r2: Math.max(anchor.r, r), c2: Math.max(anchor.c, c) };
    else { anchor = { r, c }; const m = merges.get(`${r},${c}`); sel = m ? { ...m } : { r1: r, c1: c, r2: r, c2: c }; }
    paintSel();
    tdAt(extend ? r : anchor.r, extend ? c : anchor.c)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    if (edit) arm();
  };
  /** 머리글로 고르기: 열 · 행 전체(끌면 여러 줄) · 모서리는 표 전체 */
  const headKey = (th) => (th.classList.contains('xl-corner') ? { all: true } : th.dataset.c ? { c: +th.dataset.c } : th.classList.contains('xl-rhd') ? { r: +th.parentElement.dataset.r } : null);
  function headDown(e, th) {
    const k0 = headKey(th); if (!k0) return;
    e.preventDefault();
    if (edit && typing) commit(0, 0);
    if (!edit) view.focus({ preventScroll: true });
    const add = e.metaKey || e.ctrlKey;
    if (add && sel) extras.push(sel); else extras = [];
    const put = (k) => {
      sel = k0.all ? { r1: 1, c1: 1, r2: rows, c2: cols } : k0.c ? { r1: 1, r2: rows, c1: Math.min(k0.c, k.c), c2: Math.max(k0.c, k.c) } : { c1: 1, c2: cols, r1: Math.min(k0.r, k.r), r2: Math.max(k0.r, k.r) };
      anchor = { r: k0.r || 1, c: k0.c || 1 };
      paintSel(); if (edit) arm();
    };
    put(k0);
    const mv = (ev) => { const t = document.elementFromPoint(ev.clientX, ev.clientY)?.closest?.('th'); const k = t && view.contains(t) && headKey(t); if (k && ((k0.c && k.c) || (k0.r && k.r))) put(k); };
    dragPointer({ move: mv });
  }
  view.addEventListener('pointerdown', (e) => {
    const fb = e.target.closest?.('.xl-fbtn');
    if (fb && !e.button) { // 열 머리글의 ▾: 정렬 · 필터 메뉴 (다시 누르면 닫혀요)
      e.preventDefault(); e.stopPropagation();
      if (edit && typing) commit(0, 0);
      const c = +fb.closest('th').dataset.c;
      if (fmenu?.c === c) closeMenu(); else openMenu(c, fb);
      return;
    }
    const th = e.target.closest?.('th');
    if (th && !e.button && view.contains(th)) return headDown(e, th);
    const td = e.target.closest?.('td[data-r]');
    if (!td || e.button || e.target.closest('a') || e.target.closest('.xl-input')) return;
    if (edit) e.preventDefault(); else view.focus({ preventScroll: true }); // 편집 중: 누른 칸 위의 입력 상자가 커서를 받아요 (표가 가져가지 않게)
    if (edit && typing) { // 수식을 쓰는 중
      if (pointAt(td, e)) return; // 인자 자리면 그 칸 주소를 넣어요 (끌면 범위)
      commit(0, 0); // 아니면 쓰던 걸 마치고 그 칸으로
    }
    const add = (e.metaKey || e.ctrlKey) && !e.shiftKey;
    if (add && sel) { // ⌘+누르기: 이미 고른 한 칸이면 빼고, 아니면 더해요
      const r0 = +td.dataset.r, c0 = +td.dataset.c, all = allSel(), i = all.findIndex((g) => g.r1 === r0 && g.r2 === r0 && g.c1 === c0 && g.c2 === c0);
      if (i >= 0 && all.length > 1) { all.splice(i, 1); sel = all.pop(); extras = all; anchor = { r: sel.r1, c: sel.c1 }; paintSel(); if (edit) arm(); return; }
    }
    select(+td.dataset.r, +td.dataset.c, e.shiftKey, add);
    const mv = (ev) => { const t = document.elementFromPoint(ev.clientX, ev.clientY)?.closest?.('td[data-r]'); if (t && view.contains(t)) select(+t.dataset.r, +t.dataset.c, true); };
    dragPointer({ move: mv });
  });
  view.addEventListener('dblclick', (e) => { const td = e.target.closest?.('td[data-r]'); if (td && edit) { select(+td.dataset.r, +td.dataset.c); begin(); } });
  /** 칸 사이 이동 · 복사 · (편집 중) 서식 · 지우기 — 보기에서는 표가, 편집 중에는 칸 위의 입력 상자가 받아요. 처리했으면 true */
  function navKey(e) {
    if (!sel) return false;
    const a = anchor || { r: sel.r1, c: sel.c1 };
    const mv = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key] || (edit && e.key === 'Tab' ? [0, e.shiftKey ? -1 : 1] : null);
    if (mv) { const ext = e.shiftKey && e.key !== 'Tab', at = ext ? { r: sel.r1 === a.r ? sel.r2 : sel.r1, c: sel.c1 === a.c ? sel.c2 : sel.c1 } : a; select(at.r + mv[0], at.c + mv[1], ext); return true; }
    if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 'c') { copySel(); return true; }
    if (edit && (e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 'x') { copySel(true); return true; } // 잘라내기: 붙여넣으면 원래 자리는 비워요
    if (e.key === 'Escape' && copiedOn()) { clearCopied(); return true; }
    if (!edit) return false;
    if ((e.metaKey || e.ctrlKey) && !e.altKey && (e.code === 'KeyZ' || (e.code === 'KeyY' && !e.shiftKey))) { step(e.code === 'KeyZ' && !e.shiftKey); return true; } // ⌘Z 되돌리기 · ⌘⇧Z · ⌘Y 다시
    if ((e.metaKey || e.ctrlKey) && !e.altKey && ['b', 'i', 'u'].includes(e.key.toLowerCase())) { fmt({ b: 'bold', i: 'italic', u: 'underline' }[e.key.toLowerCase()]); return true; }
    if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'd' && sel.r2 > sel.r1 && !extras.length) { fillRange({ ...sel, r2: sel.r1 }, { ...sel }, 'down', true); return true; } // ⌘D: 맨 위 행을 아래로 복사
    if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'r' && sel.c2 > sel.c1 && !extras.length) { fillRange({ ...sel, c2: sel.c1 }, { ...sel }, 'right', true); return true; } // ⌘R: 맨 왼쪽 열을 오른쪽으로 복사
    if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey) { if (e.shiftKey) select(a.r - 1, a.c); else begin(); return true; } // Enter: 그 칸 고치기 (⇧Enter: 위로)
    if (e.key === 'F2') { begin(); return true; }
    if (e.key === 'Delete' || e.key === 'Backspace') { const l = []; eachSel((cell, r, c) => { if (rawOf(cell) !== '') l.push([ws().name, r, c]); }); rec(l); eachSel((cell, r, c) => { if (rawOf(cell) !== '') { cell.value = null; touch(r, c); } }); recalc(); showInfo(); return true; }
    return false;
  }
  view.addEventListener('keydown', (e) => { // 보기 (편집이 아닐 때)
    if (edit || e.target.closest?.('.xl-input') || e.isComposing) return;
    if (navKey(e)) { e.preventDefault(); e.stopPropagation(); }
  });
  /** 복사할 칸들 [[r, c]…]: 한 범위 · 또는 줄이 맞는 여러 범위(엑셀처럼 — 위아래로 같은 열들 · 나란히 같은 행들). 안 맞으면 null */
  function copyGrid() {
    const gs = allSel(), rowsOf = (g) => Array.from({ length: g.r2 - g.r1 + 1 }, (_, i) => g.r1 + i), colsOf = (g) => Array.from({ length: g.c2 - g.c1 + 1 }, (_, i) => g.c1 + i);
    const uniq = (a) => [...new Set(a)].sort((x, y) => x - y);
    let R, C;
    if (gs.every((g) => g.c1 === gs[0].c1 && g.c2 === gs[0].c2)) { R = uniq(gs.flatMap(rowsOf)); C = colsOf(gs[0]); }
    else if (gs.every((g) => g.r1 === gs[0].r1 && g.r2 === gs[0].r2)) { R = rowsOf(gs[0]); C = uniq(gs.flatMap(colsOf)); }
    else return null;
    return R.map((r) => C.map((c) => [r, c]));
  }
  async function copySel(cut = false) {
    const grid = copyGrid();
    if (!grid) return toast(txt('app.sheet.multi_copy_shape'), 3000);
    if (cut && extras.length) return toast(txt('app.sheet.multi_no_cut'), 3000);
    const lines = [], html = ['<table>'];
    for (const line of grid) {
      const row = [];
      for (const [r, c] of line) row.push(tdAt(r, c)?.textContent ?? shown(ws().getCell(r, c), calcOf(ws().name, r, c)).text); // 보이는 그대로 (계산한 값 · 고친 값)
      lines.push(row.join('\t')); html.push(`<tr>${row.map((t) => `<td>${escapeHtml(t)}</td>`).join('')}</tr>`);
    }
    html.push('</table>');
    // 이 앱 안에서 붙일 때 쓸 것: 값 · 수식 · 서식 그대로
    const cells = [];
    for (const line of grid) {
      const row = [];
      for (const [r, c] of line) {
        const cell = ws().getCell(r, c), v = cell.value, f = v && typeof v === 'object' ? v.formula || (v.sharedFormula ? cell.formula : null) : null;
        row.push({ r, c, v: f ? null : v && typeof v === 'object' && !(v instanceof Date) ? JSON.parse(JSON.stringify(v)) : v, f, style: cell.style && Object.keys(cell.style).length ? JSON.parse(JSON.stringify(cell.style)) : null });
      }
      cells.push(row);
    }
    xlClip = { text: lines.join('\n'), r1: sel.r1, c1: sel.c1, cells, cut: cut ? { card, sheet: ws().name, g: { ...sel } } : null };
    markCopied();
    try { await navigator.clipboard.write([new ClipboardItem({ 'text/plain': new Blob([lines.join('\n')], { type: 'text/plain' }), 'text/html': new Blob([html.join('')], { type: 'text/html' }) })]); }
    catch { try { await navigator.clipboard.writeText(lines.join('\n')); } catch { return toast(txt('app.sheet.copy_failed'), 3000); } }
    toast(`${allSel().map(rangeStr).join(', ')} ${cut ? txt('app.sheet.cut_done') : txt('app.sheet.copied')}`, 2000);
  }

  // 복사한 범위 표시 (점선이 움직여요) — Esc · 붙여넣기(잘라내기) · 다른 걸 복사하면 지워요
  const clearCopied = () => { for (const td of document.querySelectorAll('td.xl-copied')) td.classList.remove('xl-copied'); };
  const copiedOn = () => !!tbody?.querySelector('td.xl-copied');
  function markCopied() { clearCopied(); for (const g of allSel()) for (let r = g.r1; r <= Math.min(g.r2, shownRows); r++) for (let c = g.c1; c <= g.c2; c++) tdAt(r, c)?.classList.add('xl-copied'); }
  /** 붙여넣기 (편집 중 · 고른 칸이 왼쪽 위): 이 앱에서 복사한 거면 값 · 수식(주소를 옮겨서) · 서식, 아니면 표 글을 칸마다 */
  function pasteText(text) {
    if (!edit || !anchor) return;
    const mine = xlClip && xlClip.text === String(text).replace(/\r\n?/g, '\n').replace(/\n$/, '') ? xlClip : null;
    const grid = mine ? mine.cells : parseTSV(text).map((row) => row.map((t) => ({ text: t })));
    const h = grid.length, w = grid.reduce((m, r) => Math.max(m, r.length), 0);
    if (!h || !w) return;
    if (extras.length) { // 여러 범위: 한 칸을 복사했을 때만 모두에
      if (h > 1 || w > 1) return toast(txt('app.sheet.multi_paste_one'), 3000);
      const one = grid[0][0];
      recSel();
      eachSel((cell, r, c) => { if (mine) { cell.value = one.f ? { formula: moveRel(one.f, r - one.r, c - one.c) } : one.v && typeof one.v === 'object' && !(one.v instanceof Date) ? JSON.parse(JSON.stringify(one.v)) : one.v; if (one.style) cell.style = JSON.parse(JSON.stringify(one.style)); } else putText(cell, one.text); touch(r, c); });
      clearCopied(); recalc(); showInfo(); arm(); return;
    }
    // 고른 범위가 복사한 크기의 배수면 그만큼 되풀이 (한 칸 → 여러 칸)
    const sh = sel.r2 - sel.r1 + 1, sw = sel.c2 - sel.c1 + 1, tile = (sh > h || sw > w) && sh % h === 0 && sw % w === 0;
    const r1 = sel.r1, c1 = sel.c1, R = tile ? sh : h, C = tile ? sw : w;
    const s0 = ws();
    { // 되돌리기: 붙일 자리 · 잘라낸 원래 자리
      const l = []; for (let i = 0; i < R; i++) for (let j = 0; j < C; j++) l.push([s0.name, r1 + i, c1 + j]);
      if (mine?.cut?.card === card) { const { sheet, g } = mine.cut; for (let r = g.r1; r <= g.r2; r++) for (let c = g.c1; c <= g.c2; c++) l.push([sheet, r, c]); }
      rec(l);
    }
    // 잘라낸 원래 자리: 먼저 비워요 (붙일 자리와 겹치는 칸은 붙이면서 덮어요)
    if (mine?.cut) {
      const { card: from, sheet, g } = mine.cut;
      if (from === card) { const src = wb.getWorksheet(sheet); for (let r = g.r1; r <= g.r2; r++) for (let c = g.c1; c <= g.c2; c++) { const cell = src.getCell(r, c); cell.value = null; cell.style = {}; if (src === s0) touch(r, c); } }
      else toast(txt('app.sheet.cut_other_table'), 3000);
      xlClip = null;
    }
    for (let i = 0; i < R; i++) for (let j = 0; j < C; j++) {
      const src = grid[i % h][j % w]; if (!src) continue;
      const r = r1 + i, c = c1 + j, cell = s0.getCell(r, c);
      if (mine) {
        cell.value = src.f ? { formula: moveRel(src.f, r - src.r, c - src.c) } : src.v && typeof src.v === 'object' && !(src.v instanceof Date) ? JSON.parse(JSON.stringify(src.v)) : src.v;
        if (src.style) cell.style = JSON.parse(JSON.stringify(src.style));
      } else putText(cell, src.text);
      touch(r, c);
    }
    clearCopied();
    const g = { r1, c1, r2: r1 + R - 1, c2: c1 + C - 1 };
    if (g.r2 > rows || g.c2 > cols) { rows = Math.max(rows, g.r2 + 20); cols = Math.max(cols, g.c2 + 2); paintSheet(); } // 표 밖까지 붙이면 넓혀요
    sel = g; anchor = { r: r1, c: c1 };
    recalc(); showInfo(); paintSel(); arm();
    toast(txt('app.sheet.pasted', { rangeStr: rangeStr(g) }), 1500);
  }

  // ---- 칸 고치기 ----
  const showInfo = () => { const n = edit?.n || 0; info.textContent = n ? txt('app.sheet.changed', { n }) : txt('app.sheet.input_hint'); saveB.disabled = !n; };
  const parse = (text) => { const t = text.trim(); return !t ? null : t.startsWith('=') ? { formula: fileF(t.slice(1)) } : /^-?\d+(\.\d+)?(e-?\d+)?$/i.test(t) ? Number(t) : /^(true|false)$/i.test(t) ? /^true$/i.test(t) : text; };
  /** 칸에 글을 넣어요: 날짜처럼 쓰면(해까지) 진짜 날짜로 — 정렬 · 계산 · 채우기가 되게, 숫자 서식이 없으면 쓴 모양으로 */
  const putText = (cell, text) => {
    const td = textDate(text.trim());
    if (td?.numFmt) { cell.value = td.d; if (!cell.numFmt || /^general$/i.test(cell.numFmt)) cell.numFmt = td.numFmt; } else cell.value = parse(text);
  };
  const touch = (r, c) => { edit.touched.add(`${ws().name}!${addr(r, c)}`); edit.n++; };
  // ---- 되돌리기 · 다시 (편집 중 — ⌘Z · ⌘⇧Z · ⌘Y, 막대의 단추) ----
  // 칸만 바꾸는 일(입력 · 지우기 · 붙여넣기 · 채우기 · 서식 · 정렬)은 그 칸들의 전 모습(값 · 서식 · 메모)만, 행 · 열 · 시트를 바꾸는 일은 통합 문서 전체(xlsx)를 담아 둬요
  // 편집을 끝내면(저장 · 취소) 비워요. 칸 안에서 글을 쓰는 중의 ⌘Z는 그 글자만 (입력 상자의 되돌리기)
  const hist = { undo: [], redo: [] }, HIST_MAX = 100;
  const setNote = (cell, n) => { if (n) cell.note = structuredClone(n); else if (cell.note) cell._comment = undefined; }; // 메모 빼기: ExcelJS에 지우는 길이 없어요 (undefined를 넣으면 빈 메모가 생겨요)
  function stateOf(s, r, c) {
    const cell = wb.getWorksheet(s).getCell(r, c), v = cell.value, f = formulaOf(cell);
    return { s, r, c, v: f && v.sharedFormula ? { formula: f, result: v.result } : v == null ? null : structuredClone(v), st: structuredClone(cell.style || {}), note: cell.note ? structuredClone(cell.note) : null };
  }
  const here = () => ({ n: edit.n, cur: ws().name, sel: sel && { ...sel }, extras: extras.map((g) => ({ ...g })) });
  const undoBtns = () => { undoB.disabled = !hist.undo.length; redoB.disabled = !hist.redo.length; };
  function push(e) { hist.undo.push(e); if (hist.undo.length > HIST_MAX) hist.undo.shift(); hist.redo.length = 0; undoBtns(); }
  /** 칸을 바꾸기 전에: 그 칸들의 지금 모습 (list: [[시트 이름, r, c]…]) */
  function rec(list) {
    if (!edit) return;
    const seen = new Set(), cells = [];
    for (const [s, r, c] of list) { const k = `${s}!${r},${c}`; if (!seen.has(k)) { seen.add(k); cells.push(stateOf(s, r, c)); } }
    if (cells.length) push({ k: 'cells', cells, ...here() });
  }
  const recRange = (g, s = ws().name) => { const l = []; for (let r = g.r1; r <= g.r2; r++) for (let c = g.c1; c <= g.c2; c++) l.push([s, r, c]); rec(l); };
  const recSel = () => { const l = []; eachSel((cell, r, c) => l.push([ws().name, r, c])); rec(l); };
  /** 행 · 열 · 시트를 바꾸기 전에: 통합 문서 전체 */
  async function recBook() { const h = here(); push({ k: 'book', buf: await wb.xlsx.writeBuffer(), ...h }); }
  let stepping = false;
  async function step(back) {
    if (!edit || stepping) return;
    leave(); // 쓰던 글이 있으면 먼저 넣어요 (그것도 한 걸음)
    const from = back ? hist.undo : hist.redo, to = back ? hist.redo : hist.undo;
    const e = from.pop();
    if (!e) return toast(txt(back ? 'undo.nothing_to_undo' : 'undo.nothing_to_redo'), 1500);
    stepping = true;
    try {
      const now = here();
      if (e.k === 'cells') {
        to.push({ k: 'cells', cells: e.cells.map((x) => (wb.getWorksheet(x.s) ? stateOf(x.s, x.r, x.c) : x)), ...now });
        for (const x of e.cells) {
          const sh = wb.getWorksheet(x.s); if (!sh) continue;
          const cell = sh.getCell(x.r, x.c);
          cell.value = x.v == null ? null : structuredClone(x.v); cell.style = structuredClone(x.st); setNote(cell, x.note);
          edit.touched.add(`${x.s}!${addr(x.r, x.c)}`);
        }
      } else {
        to.push({ k: 'book', buf: await wb.xlsx.writeBuffer(), ...now });
        const X = await excelLib(), w = new X.Workbook();
        await w.xlsx.load(e.buf);
        wb = w; edit.touched.clear();
      }
      edit.n = e.n; memo = new Map();
      sheets = wb.worksheets.filter((x) => x.state !== 'hidden' && x.state !== 'veryHidden');
      const i = sheets.findIndex((x) => x.name === e.cur);
      cur = i >= 0 ? i : Math.max(0, Math.min(cur, sheets.length - 1));
      paintTabs(); paintSheet();
      sel = e.sel; extras = e.extras; anchor = sel && { r: sel.r1, c: sel.c1 };
      paintSel();
      if (anchor) tdAt(anchor.r, anchor.c)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      arm(); showInfo();
    } catch (err) { toast(txt('app.sheet.undo_failed', { message: err.message || err }), 4000); }
    finally { stepping = false; undoBtns(); }
  }
  function setCell(r, c, text) {
    const cell = ws().getCell(r, c);
    if (text === rawOf(cell)) return;
    rec([[ws().name, r, c]]);
    putText(cell, text); touch(r, c);
    recalc(); showInfo();
  }
  /** 고친 뒤: 값을 다시 계산해서 이 시트의 수식 칸 · 고친 칸을 다시 그려요 (합계 등이 바로 바뀌게) */
  function recalc() {
    memo = new Map();
    for (const td of tbody?.querySelectorAll('td[data-r]') || []) {
      const cell = ws().getCell(+td.dataset.r, +td.dataset.c);
      if (formulaOf(cell) || edit?.touched.has(`${ws().name}!${addr(+td.dataset.r, +td.dataset.c)}`)) fillCell(td, cell, ws().name);
    }
    paintHits(); paintSel();
  }
  /** 고른 범위의 칸마다 (병합 안쪽은 건너뛰고) */
  const eachSel = (fn) => { const seen = new Set(); for (const g of allSel()) for (let r = g.r1; r <= g.r2; r++) for (let c = g.c1; c <= g.c2; c++) { const k = `${r},${c}`; if (!covered.has(k) && !seen.has(k)) { seen.add(k); fn(ws().getCell(r, c), r, c); } } };
  /** ⌘Enter: 쓰던 내용을 고른 칸 모두에 (수식은 주소를 옮겨서) */
  function fillAll() {
    const text = ed.value, { r: r0, c: c0 } = anchor, t = text.trim();
    typing = false; ed = inp;
    recSel();
    eachSel((cell, r, c) => { if (t.startsWith('=')) cell.value = { formula: fileF(moveRel(plainF(t.slice(1)), r - r0, c - c0)) }; else putText(cell, text); touch(r, c); });
    recalc(); showInfo(); arm();
  }
  const refill = () => { eachSel((cell, r, c) => { const td = tdAt(r, c); if (td) fillCell(td, cell, ws().name); }); paintSel(); showInfo(); };
  function fmt(k) { // 굵게 · 기울임 · 밑줄: 고른 칸이 모두 켜져 있으면 끄고, 아니면 켜요
    if (!edit || !sel) return;
    let all = true; eachSel((cell) => { if (!cell.font?.[k]) all = false; });
    recSel();
    eachSel((cell, r, c) => { cell.font = { ...(cell.font || {}), [k]: !all }; touch(r, c); });
    refill();
  }
  function align(h) { if (!edit || !sel) return; recSel(); eachSel((cell, r, c) => { cell.alignment = { ...(cell.alignment || {}), horizontal: h }; touch(r, c); }); refill(); }
  function fill(hex) { if (!edit || !sel) return; recSel(); eachSel((cell, r, c) => { cell.fill = hex ? { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${hex}` } } : { type: 'pattern', pattern: 'none' }; touch(r, c); }); refill(); }
  /** 행 · 열 넣기 · 빼기 (고른 범위만큼) — 다시 그려요 */
  /** 모든 시트의 수식에서 이 시트를 가리키는 주소를 옮겨요 */
  function fixFormulas(axis, at, k) {
    const target = ws().name;
    for (const sh of wb.worksheets) sh.eachRow({ includeEmpty: false }, (row) => row.eachCell({ includeEmpty: false }, (cell) => {
      const v = cell.value;
      if (v && typeof v === 'object' && v.formula) { const nf = shiftRefs(v.formula, sh.name, target, axis, at, k); if (nf !== v.formula) cell.value = { formula: nf }; }
    }));
    memo = new Map();
  }
  async function rowsOp(add) {
    if (!edit || !sel) return;
    if (extras.length) return toast(txt('app.sheet.row_one_range'), 3000);
    await recBook();
    const k = sel.r2 - sel.r1 + 1;
    if (add) ws().spliceRows(sel.r1, 0, ...Array.from({ length: k }, () => [])); else ws().spliceRows(sel.r1, k);
    fixFormulas('r', sel.r1, add ? k : -k);
    edit.n++; edit.touched.clear(); const keep = { ...sel }; paintSheet(); sel = keep; anchor = { r: keep.r1, c: keep.c1 }; paintSel(); arm(); showInfo();
  }
  async function colsOp(add) {
    if (!edit || !sel) return;
    if (extras.length) return toast(txt('app.sheet.col_one_range'), 3000);
    await recBook();
    const k = sel.c2 - sel.c1 + 1;
    if (add) ws().spliceColumns(sel.c1, 0, ...Array.from({ length: k }, () => [])); else ws().spliceColumns(sel.c1, k);
    fixFormulas('c', sel.c1, add ? k : -k);
    edit.n++; edit.touched.clear(); const keep = { ...sel }; paintSheet(); sel = keep; anchor = { r: keep.r1, c: keep.c1 }; paintSel(); arm(); showInfo();
  }
  const okName = (n) => n.replace(/[\\/?*[\]:]/g, ' ').trim().slice(0, 31);
  async function addSheet() {
    if (!edit) return;
    const ans = await askText(txt('app.sheet.sheet_add_title'), txt('app.sheet.sheet_n', { v1: wb.worksheets.length + 1 }), [{ label: txt('common.cancel'), value: null }, { label: txt('app.sheet.add'), value: 'ok', primary: true }], '', { select: true });
    const name = ans && okName(ans.text);
    if (!name) return;
    if (wb.getWorksheet(name)) return toast(txt('app.sheet.sheet_exists'), 3000);
    await recBook();
    wb.addWorksheet(name); sheets = wb.worksheets.filter((x) => x.state !== 'hidden' && x.state !== 'veryHidden');
    cur = sheets.findIndex((x) => x.name === name); edit.n++; sel = anchor = null;
    paintTabs(); paintSheet(); select(1, 1); showInfo(); view.focus({ preventScroll: true });
  }
  async function delSheet() {
    if (!edit) return;
    if (sheets.length < 2) return toast(txt('app.sheet.last_sheet'), 3000);
    const s0 = ws(), name = s0.name;
    if (!(await askChoice(txt('app.sheet.delete_sheet_title'), txt('app.sheet.delete_sheet_confirm', { name }), [{ label: txt('common.cancel'), value: false }, { label: txt('app.sheet.delete'), value: true, primary: true, danger: true }]))) { arm(); return; }
    await recBook();
    // 다른 시트의 수식이 이 시트를 가리키면 #REF! (엑셀처럼)
    const q = escapeRe(name), re = new RegExp(`(?:'${q}'|(?<![\\w.'])${q})!\\$?[A-Z]{1,3}\\$?\\d+(?::\\$?[A-Z]{1,3}\\$?\\d+)?`, 'g');
    for (const sh of wb.worksheets) if (sh !== s0) sh.eachRow({ includeEmpty: false }, (row) => row.eachCell({ includeEmpty: false }, (cell) => {
      const v = cell.value;
      if (v && typeof v === 'object' && v.formula) { const nf = v.formula.split(/("(?:[^"]|"")*")/).map((p, i) => (i % 2 ? p : p.replace(re, '#REF!'))).join(''); if (nf !== v.formula) cell.value = { formula: nf }; }
    }));
    wb.removeWorksheet(s0.id);
    sheets = wb.worksheets.filter((x) => x.state !== 'hidden' && x.state !== 'veryHidden');
    cur = Math.max(0, Math.min(cur, sheets.length - 1)); edit.n++; edit.touched.clear(); memo = new Map(); sel = anchor = null;
    paintTabs(); paintSheet(); select(1, 1); showInfo();
    toast(txt('app.sheet.sheet_deleted', { name }), 3000);
  }
  async function renameSheet(i) {
    if (!edit) return;
    const s0 = sheets[i], ans = await askText(txt('app.sheet.rename_sheet'), s0.name, [{ label: txt('common.cancel'), value: null }, { label: txt('app.sheet.rename'), value: 'ok', primary: true }], '', { select: true });
    const name = ans && okName(ans.text);
    if (!name || name === s0.name) return;
    if (wb.getWorksheet(name)) return toast(txt('app.sheet.sheet_exists'), 3000);
    await recBook();
    s0.name = name; edit.n++; paintTabs(); paintSel(); showInfo();
  }
  // 칸 위의 입력 상자 하나: 편집 중에는 고른 칸 위에 보이지 않게 늘 있어요(armed) — 화살표는 이동, 글자를 치면(한글 조합도) 그대로 그 칸 고치기가 돼요
  const inp = mk('textarea', 'xl-input armed'); inp.rows = 1; inp.spellcheck = false; inp.setAttribute('aria-label', txt('app.sheet.cell_input'));
  let typing = false; // 칸을 고치는 중 (상자가 보여요)
  let ed = inp; // 지금 고치는 곳: 칸 위 입력 상자 · 수식 줄 — 다른 쪽은 같은 글로 따라가요
  const mirror = () => { (ed === inp ? fVal : inp).value = ed.value; };
  // 수식 도움: '='로 시작하면 함수 이름 자동 완성(↑↓ · Tab) · 괄호 안에서는 그 함수의 쓰는 법 (지금 쓰는 인자는 굵게)
  const help = mk('div', 'xl-help'); help.hidden = true;
  let sugg = [], suggAt = 0, tokenAt = -1;
  const inString = (t) => (t.match(/"/g) || []).length % 2 === 1;
  function placeHelp() { // 칸 아래 · 수식 줄에서 고칠 때는 표 맨 위
    if (ed === fVal) { help.style.left = `${view.scrollLeft + 44}px`; help.style.top = `${view.scrollTop + 2}px`; return; }
    help.style.left = inp.style.left; help.style.top = `${inp.offsetTop + inp.offsetHeight + 2}px`;
  }
  function showHelp() {
    if (typing) mirror(); // 고치는 중에만 (안 고칠 때 칸 입력 상자는 비어 있어서, 맞추면 수식 줄이 지워져요)
    const v = ed.value, pos = ed.selectionStart, before = v.slice(0, pos);
    sugg = []; tokenAt = -1;
    if (!typing || !v.startsWith('=') || inString(before)) { help.hidden = true; return; }
    const tk = /(?:^=|[=(,+\-*/^&<>:\s])([A-Za-z][A-Za-z0-9.]*)$/.exec(before);
    if (tk) { const q = tk[1].toUpperCase(); sugg = FUNCS.filter(([n]) => n.startsWith(q)).slice(0, 8); tokenAt = pos - tk[1].length; }
    if (sugg.length) {
      suggAt = Math.min(suggAt, sugg.length - 1);
      help.replaceChildren(...sugg.map(([n, cat, syn, desc], i) => {
        const row = mk('div', `xl-sugg${i === suggAt ? ' on' : ''}`); const b = mk('b'); b.textContent = n; const d = mk('span'); d.textContent = desc;
        row.append(b, d); row.title = syn; row.onmousedown = (e) => { e.preventDefault(); suggAt = i; acceptSugg(); };
        return row;
      }));
      help.hidden = false; placeHelp(); return;
    }
    // 괄호 안: 가장 안쪽의 열린 함수 · 몇 번째 인자인지
    let depth = 0, argN = 0, fn = null;
    for (let i = before.length - 1; i >= 0; i--) {
      const ch = before[i];
      if (ch === '"') { const q = before.lastIndexOf('"', i - 1); if (q < 0) break; i = q; continue; }
      if (ch === ')') depth++;
      else if (ch === '(') { if (depth === 0) { fn = /([A-Za-z_][\w.]*)\s*$/.exec(before.slice(0, i))?.[1]?.toUpperCase().replace(/^_XL(FN|WS)\./, ''); break; } depth--; }
      else if (ch === ',' && depth === 0) argN++;
    }
    const info = fn && FN_INFO[fn];
    if (!info) { help.hidden = true; return; }
    const m = /^([^(]*)\((.*)\)$/.exec(info.syn), parts = m ? m[2].split(', ') : [];
    const line = mk('div', 'xl-hint'), name = mk('b'); name.textContent = `${m ? m[1] : fn}(`; line.append(name);
    parts.forEach((p, i) => { const sp = mk('span'); sp.textContent = p; if (i === Math.min(argN, parts.length - 1) || (p.includes('…') && argN >= i)) sp.className = 'on'; line.append(sp, i < parts.length - 1 ? ', ' : ''); });
    line.append(')'); const d = mk('div', 'xl-hintd'); d.textContent = info.desc;
    help.replaceChildren(line, d); help.hidden = false; placeHelp();
  }
  // ---- 자동 채우기: 고른 범위의 오른쪽 아래 손잡이를 끌어요 (위 · 아래 · 왼쪽 · 오른쪽) · ⌘D 아래로 · ⌘R 오른쪽으로 ----
  const handle = mk('div', 'xl-handle'); handle.title = txt('app.sheet.fill_handle');
  function placeHandle() {
    if (!edit || !sel || typing || extras.length || sel.r2 > shownRows) { handle.remove(); return; } // 여러 범위는 끌어 채우지 않아요
    const td = tdAt(sel.r2, sel.c2), vb = view.getBoundingClientRect(); if (!td) { handle.remove(); return; }
    const b = td.getBoundingClientRect();
    Object.assign(handle.style, { left: `${b.right - vb.left + view.scrollLeft - 8}px`, top: `${b.bottom - vb.top + view.scrollTop - 8}px` }); // 칸 모서리 안쪽 (표 끝 칸에서도 잘리지 않게)
    if (handle.parentNode !== view) view.append(handle);
  }
  /** 채우기: from(원래 범위)의 값 · 서식으로 to(늘린 범위)를 채워요 — dir: 'down' · 'up' · 'right' · 'left' */
  function fillRange(from, to, dir, copy = false) { // copy: ⌘D · ⌘R — 이어 가지 않고 그대로 (수식 주소만 옮겨요)
    const s0 = ws(), vert = dir === 'down' || dir === 'up';
    recRange(to);
    const lines = vert ? [from.c1, from.c2] : [from.r1, from.r2];
    for (let ln = lines[0]; ln <= lines[1]; ln++) {
      const srcPos = []; // 원래 칸들 (채우는 방향 차례)
      if (vert) for (let r = from.r1; r <= from.r2; r++) srcPos.push([r, ln]); else for (let c = from.c1; c <= from.c2; c++) srcPos.push([ln, c]);
      if (dir === 'up' || dir === 'left') srcPos.reverse();
      const cells = srcPos.map(([r, c]) => s0.getCell(r, c)), plain = cells.map((cell) => cell.value);
      const next = copy ? (k) => plain[k % plain.length] : fillSeries(plain, dir === 'up' || dir === 'left'), n = cells.length;
      const targets = [];
      if (dir === 'down') for (let r = from.r2 + 1; r <= to.r2; r++) targets.push([r, ln]);
      if (dir === 'up') for (let r = from.r1 - 1; r >= to.r1; r--) targets.push([r, ln]);
      if (dir === 'right') for (let c = from.c2 + 1; c <= to.c2; c++) targets.push([ln, c]);
      if (dir === 'left') for (let c = from.c1 - 1; c >= to.c1; c--) targets.push([ln, c]);
      targets.forEach(([r, c], k) => {
        const src = cells[k % n], [sr, scol] = srcPos[k % n], dst = s0.getCell(r, c), v = src.value;
        const f = v && typeof v === 'object' ? v.formula || (v.sharedFormula ? src.formula : null) : null;
        dst.value = f ? { formula: moveRel(f, r - sr, c - scol) } : v && typeof v === 'object' && !(v instanceof Date) ? JSON.parse(JSON.stringify(v)) : next(k);
        if (src.style && Object.keys(src.style).length) dst.style = JSON.parse(JSON.stringify(src.style));
        touch(r, c);
      });
    }
    sel = to; anchor = { r: to.r1, c: to.c1 };
    recalc(); showInfo(); paintSel(); arm();
  }
  handle.addEventListener('pointerdown', (e) => {
    if (!edit || !sel || e.button) return;
    e.preventDefault(); e.stopPropagation();
    const from = { ...sel };
    let to = from, dir = null;
    const prev = () => { for (const t of tbody.querySelectorAll('td.xl-fillprev')) t.classList.remove('xl-fillprev'); for (let r = to.r1; r <= to.r2; r++) for (let c = to.c1; c <= to.c2; c++) tdAt(r, c)?.classList.add('xl-fillprev'); };
    const mv = (ev) => {
      const t = document.elementFromPoint(ev.clientX, ev.clientY)?.closest?.('td[data-r]'); if (!t || !view.contains(t)) return;
      const r = +t.dataset.r, c = +t.dataset.c;
      const dDown = r - from.r2, dUp = from.r1 - r, dRight = c - from.c2, dLeft = from.c1 - c, best = Math.max(dDown, dUp, dRight, dLeft);
      if (best <= 0) { to = from; dir = null; }
      else if (best === dDown) { to = { ...from, r2: r }; dir = 'down'; } else if (best === dUp) { to = { ...from, r1: r }; dir = 'up'; }
      else if (best === dRight) { to = { ...from, c2: c }; dir = 'right'; } else { to = { ...from, c1: c }; dir = 'left'; }
      prev();
    };
    const up = () => {
      for (const t of tbody.querySelectorAll('td.xl-fillprev')) t.classList.remove('xl-fillprev');
      if (dir) fillRange(from, to, dir); else arm();
    };
    dragPointer({ move: mv, up });
  });
  // ---- 가리키기: 수식을 쓰다가 칸을 누르면(끌면 범위) 그 주소를 커서 자리에 — 엑셀처럼 ----
  let point = null; // 방금 넣은 주소의 자리 { a, b } — 바로 다시 누르면 그걸 바꿔요
  const refSlot = (v, pos) => { const ch = v.slice(0, pos).replace(/\s+$/, '').slice(-1); return ch !== '' && '=(,+-*/^&<>:'.includes(ch); };
  function pointAt(td, e) {
    const v = ed.value, pos = ed.selectionStart;
    if (!v.trim().startsWith('=') || inString(v.slice(0, pos))) return false;
    const again = point && point.b === pos && ed.selectionEnd === pos;
    if (!again && !refSlot(v, pos)) return false;
    const a0 = again ? point.a : pos, b0 = again ? point.b : ed.selectionEnd;
    const from = e.shiftKey && again ? parseRange(v.slice(point.a, point.b)) : null; // Shift+누르기: 넣은 범위를 늘려요
    const start = from ? { r: from.r1, c: from.c1 } : { r: +td.dataset.r, c: +td.dataset.c };
    const put = (end) => {
      const addr = rangeStr({ r1: Math.min(start.r, end.r), c1: Math.min(start.c, end.c), r2: Math.max(start.r, end.r), c2: Math.max(start.c, end.c) });
      ed.value = v.slice(0, a0) + addr + v.slice(b0);
      point = { a: a0, b: a0 + addr.length };
      ed.setSelectionRange(point.b, point.b); sugg = []; showHelp(); paintRefs();
    };
    put({ r: +td.dataset.r, c: +td.dataset.c });
    const mv = (ev) => { const t = document.elementFromPoint(ev.clientX, ev.clientY)?.closest?.('td[data-r]'); if (t && view.contains(t)) put({ r: +t.dataset.r, c: +t.dataset.c }); };
    dragPointer({ move: mv, up: () => ed.focus({ preventScroll: true }) });
    return true;
  }
  /** 쓰는 수식이 가리키는 칸들에 점선 테두리 (이 시트 것만) */
  function paintRefs() {
    for (const el of tbody?.querySelectorAll('td.xl-ref') || []) el.classList.remove('xl-ref');
    const v = ed.value;
    if (!typing || !v.trim().startsWith('=')) return;
    let n = 0;
    v.split(/("(?:[^"]|"")*")/).forEach((part, i) => {
      if (i % 2) return;
      for (const m of part.matchAll(/((?:'[^']+'|[\p{L}_][\p{L}\p{N}_.]*)!)?\$?([A-Z]{1,3})\$?(\d+)(?::\$?([A-Z]{1,3})\$?(\d+))?(?![\w(])/gu)) {
        const sh = m[1] ? m[1].slice(0, -1).replace(/^'|'$/g, '') : ws().name;
        if (sh !== ws().name) continue;
        const g = parseRange(m[4] ? `${m[2]}${m[3]}:${m[4]}${m[5]}` : `${m[2]}${m[3]}`);
        if (!g) continue;
        for (let r = g.r1; r <= Math.min(g.r2, shownRows); r++) for (let c = g.c1; c <= g.c2 && n < 3000; c++, n++) tbody.querySelector(`td[data-r="${r}"][data-c="${c}"]`)?.classList.add('xl-ref');
      }
    });
  }
  function acceptSugg() {
    const [n] = sugg[suggAt] || []; if (!n) return;
    const v = ed.value, pos = ed.selectionStart, after = v.slice(pos);
    const add = after.startsWith('(') ? n : `${n}(`;
    ed.value = v.slice(0, tokenAt) + add + after;
    const at = tokenAt + add.length + (after.startsWith('(') ? 1 : 0);
    ed.setSelectionRange(at, at); suggAt = 0; showHelp();
  }
  /** 함수 넣기: 고치는 중이면 커서 자리에, 아니면 그 칸을 '=이름()'으로 — 커서는 괄호 안 */
  function insertFunc(n) {
    if (!edit || !anchor) return;
    if (!typing) { begin(`=${n}()`); const at = n.length + 2; ed.setSelectionRange(at, at); showHelp(); return; }
    const v = ed.value, a = ed.selectionStart, b = ed.selectionEnd;
    const pre = v.slice(0, a), ins = `${!v.startsWith('=') && a === 0 ? '=' : ''}${n}()`;
    ed.value = pre + ins + v.slice(b);
    const at = pre.length + ins.length - 1; ed.focus(); ed.setSelectionRange(at, at); showHelp();
  }
  let picking = false; // 함수 고르기 창이 떠 있는 동안 (입력 상자를 떠나도 고치던 건 그대로)
  async function pickFunc() {
    if (!edit) return;
    picking = true;
    const cats = [...new Set(FUNCS.map((f) => f[1]))];
    const name = await modal({
      title: txt('app.sheet.insert_fn'), cls: 'xl-fxdlg', plugin: true,
      body: (close) => {
        const w = mk('div'), q = mk('input', 'wfx-input'); q.type = 'search'; q.placeholder = txt('app.sheet.fn_find'); q.spellcheck = false;
        const tabsEl = mk('div', 'xl-fxcats'), list = mk('div', 'xl-fxlist');
        let cat = '', at = 0, shown = [];
        const paint = () => {
          const t = q.value.trim().toUpperCase();
          shown = FUNCS.filter(([n, c, syn, d]) => (!cat || c === cat) && (!t || n.includes(t) || d.toUpperCase().includes(t) || syn.toUpperCase().includes(t)));
          at = Math.min(at, Math.max(0, shown.length - 1));
          tabsEl.replaceChildren(...['', ...cats].map((c) => { const b = mk('button', 'xl-tab'); b.type = 'button'; b.textContent = c || '*'; if (!c) b.title = txt('app.sheet.all'); b.setAttribute('aria-pressed', String(c === cat)); b.onclick = () => { cat = c; at = 0; paint(); q.focus(); }; return b; }));
          list.replaceChildren(...(shown.length ? shown.map(([n, c, syn, d], i) => {
            const r = mk('div', `xl-fxrow${i === at ? ' on' : ''}`), a = mk('div', 'xl-fxsyn'), b = mk('div', 'xl-fxdesc');
            a.textContent = syn; b.textContent = `${d} · ${c}`; r.append(a, b);
            r.onclick = () => close(n); r.onmouseenter = () => { at = i; list.querySelectorAll('.xl-fxrow').forEach((x, k) => x.classList.toggle('on', k === at)); };
            return r;
          }) : [Object.assign(mk('div', 'xl-fxdesc'), { textContent: txt('app.sheet.no_fn') })]));
          list.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
        };
        q.addEventListener('input', () => { at = 0; paint(); });
        q.addEventListener('keydown', (e) => {
          if (e.isComposing) return;
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); at = Math.max(0, Math.min(shown.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1))); paint(); }
          else if (e.key === 'Enter') { e.preventDefault(); if (shown[at]) close(shown[at][0]); }
        });
        paint(); queueMicrotask(() => q.focus());
        w.append(q, tabsEl, list); return w;
      },
    });
    picking = false;
    if (name) insertFunc(name); else if (typing) ed.focus(); else arm();
  }
  function placeInp(td) {
    const box = td.getBoundingClientRect(), vb = view.getBoundingClientRect();
    Object.assign(inp.style, { left: `${box.left - vb.left + view.scrollLeft}px`, top: `${box.top - vb.top + view.scrollTop}px`, minWidth: `${Math.max(box.width, 80)}px`, minHeight: `${box.height}px`, width: `${Math.max(box.width, 80)}px` });
    inp.style.fontSize = `${13 * zoom}px`;
  }
  function arm() {
    if (!edit || !anchor) return;
    const td = tdAt(anchor.r, anchor.c); if (!td) return;
    placeInp(td);
    typing = false; ed = inp; inp.classList.add('armed'); inp.value = ''; fVal.value = rawOf(ws().getCell(anchor.r, anchor.c)); help.hidden = true; point = null; paintRefs();
    if (inp.parentNode !== view) view.append(inp, help);
    inp.focus({ preventScroll: true });
  }
  /** 그 칸 고치기 시작 — initial이 없으면 칸에 적힌 그대로 (Enter · F2 · 두 번 누르기) */
  function begin(initial = null) {
    if (!edit || !anchor) return;
    arm(); typing = true; fresh = false; inp.classList.remove('armed');
    inp.value = initial ?? rawOf(ws().getCell(anchor.r, anchor.c)); fVal.value = inp.value; paintRefs();
    inp.setSelectionRange(inp.value.length, inp.value.length);
  }
  let fresh = false; // 글자를 쳐서 새로 입력하는 중 (화살표 = 마치고 옆 칸으로) — F2 · 두 번 누르기 · 수식은 글자 커서를 옮겨요
  const startTyping = () => { if (!typing) { typing = true; fresh = true; inp.classList.remove('armed'); handle.remove(); } }; // 글자를 치면 새로 입력 (칸에 있던 건 바꿔요)
  inp.addEventListener('paste', (e) => { // 고치는 중이 아니면 붙여넣기는 칸으로 (고치는 중이면 글자로)
    if (typing || !edit) return;
    e.preventDefault(); e.stopPropagation();
    pasteText(e.clipboardData?.getData('text/plain') || '');
  });
  inp.addEventListener('compositionstart', startTyping);
  inp.addEventListener('input', () => { startTyping(); point = null; suggAt = 0; showHelp(); paintRefs(); });
  inp.addEventListener('click', () => { if (typing) showHelp(); });
  inp.addEventListener('keyup', (e) => { if (typing && ['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) { point = null; showHelp(); } });
  function commit(dr, dc) {
    const { r, c } = anchor; typing = false;
    setCell(r, c, ed.value); ed = inp;
    select(r + dr, c + dc);
  }
  inp.addEventListener('keydown', (e) => {
    e.stopPropagation(); // 앱 단축키로 새지 않게
    if (e.isComposing || e.keyCode === 229) return;
    if (!typing) { if (navKey(e)) e.preventDefault(); return; } // 아직 안 고치는 중: 이동 · 서식 · 지우기
    typingKey(e);
  });
  /** 고치는 중의 키 (칸 · 수식 줄 같이): 자동 완성 · Enter 아래 · Tab 오른쪽 · Esc 취소 */
  function typingKey(e) {
    if (sugg.length && !help.hidden) { // 함수 자동 완성: ↑↓ 고르기 · Tab 넣기 · Esc 닫기
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); suggAt = (suggAt + (e.key === 'ArrowDown' ? 1 : -1) + sugg.length) % sugg.length; showHelp(); return; }
      if (e.key === 'Tab') { e.preventDefault(); acceptSugg(); return; }
      if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); help.hidden = true; sugg = []; return; }
    }
    const go = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key];
    if (go && fresh && ed === inp && !ed.value.trim().startsWith('=')) { e.preventDefault(); commit(go[0], go[1]); return; }
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); fillAll(); return; } // ⌘Enter: 고른 칸 모두에
    if (e.key === 'Enter' && !e.altKey) { e.preventDefault(); commit(e.shiftKey ? -1 : 1, 0); } // ⌥Enter: 칸 안 줄바꿈
    else if (e.key === 'Tab') { e.preventDefault(); commit(0, e.shiftKey ? -1 : 1); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); arm(); }
  }
  /** 고치던 걸 그 자리에 넣고 끝내요 (다른 곳을 눌러 떠날 때) */
  const leave = () => { if (typing && edit) { typing = false; setCell(anchor.r, anchor.c, ed.value); ed = inp; inp.classList.add('armed'); } };
  inp.addEventListener('blur', (e) => { help.hidden = true; if (picking || e.relatedTarget === fVal) return; leave(); });
  // 수식 줄에서 고치기: 누르면 그 칸 내용(수식 그대로)을 여기서 — 칸 안 입력과 같이 바뀌고, 칸 가리키기 · 자동 완성 · 힌트도 같아요
  fVal.addEventListener('focus', () => {
    if (!edit || !anchor || fVal.readOnly) return;
    if (!typing) { typing = true; fresh = false; inp.classList.remove('armed'); handle.remove(); inp.value = fVal.value = rawOf(ws().getCell(anchor.r, anchor.c)); }
    ed = fVal; paintRefs(); showHelp();
  });
  fVal.addEventListener('input', () => { if (!edit) return; point = null; suggAt = 0; showHelp(); paintRefs(); });
  fVal.addEventListener('click', () => { if (edit) showHelp(); });
  fVal.addEventListener('keyup', (e) => { if (edit && ['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) { point = null; showHelp(); } });
  fVal.addEventListener('keydown', (e) => {
    if (!edit) return;
    e.stopPropagation();
    if (e.isComposing || e.keyCode === 229 || !typing) return;
    typingKey(e);
  });
  fVal.addEventListener('blur', (e) => { help.hidden = true; if (picking || e.relatedTarget === inp || ed !== fVal) return; leave(); });
  const stopEdit = () => { hist.undo.length = hist.redo.length = 0; typing = false; inp.remove(); help.remove(); handle.remove(); edit = null; memo = new Map(); bar.hidden = true; card.classList.remove('editing'); editB.setAttribute('aria-pressed', 'false'); if (sheets.length) paintTabs(); };
  editB.onclick = async () => {
    if (edit) return cancelB.onclick();
    if (!wb) { await draw(); }
    if (!wb) return;
    edit = { n: 0, touched: new Set() }; undoBtns(); bar.hidden = false; card.classList.add('editing'); editB.setAttribute('aria-pressed', 'true'); showInfo();
    const keep = sel && { ...sel }; paintTabs(); paintSheet(); // 빈 칸까지 넉넉히
    if (keep) { sel = keep; anchor = { r: keep.r1, c: keep.c1 }; paintSel(); arm(); } else select(1, 1);
  };
  cancelB.onclick = async () => {
    if (edit?.n && !(await askChoice(txt('app.sheet.cancel_edit'), txt('app.sheet.discard_confirm'), [{ label: txt('app.sheet.keep_editing'), value: false }, { label: txt('app.sheet.discard'), value: true, primary: true, danger: true }]))) return;
    const had = edit?.n; stopEdit();
    if (had) { ready = load(blob); await ready; } else paintSheet(); // 고친 게 있으면 원래 파일로 다시
  };
  saveB.onclick = () => {
    if (!edit?.n) return null;
    const n = nodeOfCard(card);
    if (!n) return toast(txt('app.sheet.no_item'), 4000);
    return saving(async () => {
      memo = new Map();
      for (const sh of wb.worksheets) sh.eachRow({ includeEmpty: false }, (row, r) => row.eachCell({ includeEmpty: false }, (cell, c) => { // 수식은 계산한 값도 같이 (다시 계산하지 않는 프로그램에서도 보이게 — 못 하는 건 그대로)
        const v = cell.value;
        if (!v || typeof v !== 'object' || !v.formula) return;
        const got = evalFormula(v.formula, sh.name, (s2, r2, c2) => valueAt(s2, r2, c2, 1), usedRows);
        if (got !== null && got !== '' && typeof got !== 'object') cell.value = { formula: v.formula, result: got };
      }));
      wb.calcProperties = { ...(wb.calcProperties || {}), fullCalcOnLoad: true }; // 엑셀이 열 때 수식을 다시 계산해요
      const buf = await wb.xlsx.writeBuffer();
      const r = await uploadFile(new Blob([buf], { type: XLSX_TYPE }), withExt(f.name, 'xlsx'));
      await flushAll();
      frame.set('inline'); // 이 카드는 고친 파일의 새 카드로 바뀌어요 — 화면 가득 · 팝업 · 분할에 남지 않게
      stopEdit();
      copyMarks('sheet', f.url, r.url);
      await swapFile(n, f.url, r.url);
      toast(txt('app.sheet.saved'));
    }, { busy: txt('app.sheet.saving'), failed: (e) => toast(txt('app.sheet.save_failed', { message: e.message }), 4000), done: showInfo });
  };

  // ---- 고른 칸의 합계 · 평균 · 개수 (수식 줄 오른쪽 — 두 칸 이상 고르면, 숨긴 · 걸러 낸 행은 빼요) ----
  const lastRow = (s = ws()) => (s?.actualRowCount ? s.dimensions?.bottom || 0 : 0); // rowCount는 그리느라 만든 빈 행까지 세요
  const lastCol = (s = ws()) => (s?.actualRowCount ? s.dimensions?.right || 0 : 0);
  const numText = (x) => x.toLocaleString('ko-KR', { maximumFractionDigits: 6 });
  let statF = 0;
  function stat() {
    cancelAnimationFrame(statF);
    statF = requestAnimationFrame(() => {
      const s = ws(), gs = allSel(), parts = [], f = filtOf();
      if (f?.on.size) parts.push(txt('app.sheet.filter_rows', { n: f.shown, total: f.total }));
      const one = gs.length === 1 && gs[0].r1 === gs[0].r2 && gs[0].c1 === gs[0].c2;
      if (s && gs.length && !one) {
        let n = 0, k = 0, sum = 0, budget = 300000; const seen = new Set();
        const R = lastRow(s), C = lastCol(s);
        out: for (const g of gs) for (let r = g.r1; r <= Math.min(g.r2, R); r++) {
          if (rowOff(r)) continue;
          for (let c = g.c1; c <= Math.min(g.c2, C); c++) {
            const key = `${r},${c}`; if (seen.has(key) || covered.has(key)) continue;
            if (--budget < 0) break out;
            seen.add(key);
            const v = valueAt(s.name, r, c); if (v === '' || v == null) continue;
            n++; if (typeof v === 'number' && Number.isFinite(v)) { k++; sum += v; }
          }
        }
        if (k) parts.push(txt('app.sheet.stat_sum', { v: numText(sum) }), txt('app.sheet.stat_avg', { v: numText(sum / k) }));
        if (n) parts.push(txt('app.sheet.stat_count', { v: numText(n) }) + (budget < 0 ? '+' : ''));
      }
      fStat.textContent = parts.join(' · '); fStat.title = fStat.textContent;
    });
  }

  // ---- 정렬 · 필터 (머리 단추로 켜면 열 머리글에 ▾) ----
  // 켜면 고른 칸의 행이 머리 행 (파일에 자동 필터가 있으면 그 행) — 그 아래 행들을 열마다 값으로 걸러 보거나 정렬해요
  // 거르기는 화면에서만 (파일은 그대로), 정렬은 칸을 옮기니 편집으로 (보기 중이면 편집을 켜요 — 저장 · 취소 · ⌘Z)
  const filts = new Map(); // 시트 이름 → { hr: 머리 행, on: Map(열 → Set(보일 글)), shown, total }
  const filtOf = () => (ws() ? filts.get(ws().name) || null : null);
  const textAt = (s, r, c) => shown(s.getCell(r, c), calcOf(s.name, r, c)).text.trim();
  function filtered(r, skip = 0) { // skip: 이 열의 거르기는 빼고 (그 열의 값 목록을 만들 때)
    const f = filtOf(); if (!f || r <= f.hr || r > lastRow()) return false;
    for (const [c, ok] of f.on) if (c !== skip && !ok.has(textAt(ws(), r, c))) return true;
    return false;
  }
  const rowOff = (r) => !!ws().findRow(r)?.hidden || filtered(r);
  const afRow = (af) => (typeof af === 'string' ? parseRange(af)?.r1 : typeof af?.from === 'string' ? parseRange(af.from)?.r1 : af?.from?.row) || 0;
  function countFilter() { const f = filtOf(); if (!f) return; const R = lastRow(); f.total = Math.max(0, R - f.hr); f.shown = 0; for (let r = f.hr + 1; r <= R; r++) if (!filtered(r)) f.shown++; }
  filtB.onclick = async () => {
    await draw(); if (!wb) return;
    const s = ws();
    if (filts.has(s.name)) filts.delete(s.name);
    else {
      const hr = afRow(s.autoFilter) || sel?.r1 || 1;
      filts.set(s.name, { hr, on: new Map(), shown: 0, total: 0 });
      toast(txt('app.sheet.filter_on', { r: hr }), 3500);
    }
    closeMenu(); paintSheet();
  };
  let fmenu = null; // { c, close }
  const closeMenu = () => fmenu?.close();
  function openMenu(c, btn) {
    const f = filtOf(); if (!f) return;
    const s = ws(), counts = new Map(), R = lastRow();
    for (let r = f.hr + 1; r <= R; r++) { if (filtered(r, c) || ws().findRow(r)?.hidden) continue; const t = textAt(s, r, c); counts.set(t, (counts.get(t) || 0) + 1); }
    const vals = [...counts.keys()].sort((a, b) => (a === '') - (b === '') || a.localeCompare(b, 'ko', { numeric: true }));
    const was = f.on.get(c), picked = new Set(was ? vals.filter((v) => was.has(v)) : vals);
    const box = mk('div', 'xl-fmenu'); box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', txt('app.sheet.filter_of', { col: colName(c) }));
    const btnOf = (label, fn, cls = 'att-btn') => { const b = mk('button', cls); b.type = 'button'; b.textContent = label; b.onclick = fn; return b; };
    const sorts = mk('div', 'xl-fsort');
    sorts.append(btnOf(txt('app.sheet.sort_asc'), () => { close(); sortBy(c, false); }), btnOf(txt('app.sheet.sort_desc'), () => { close(); sortBy(c, true); }));
    const q = mk('input', 'xl-fq'); q.type = 'search'; q.placeholder = txt('app.sheet.filter_find'); q.spellcheck = false; q.setAttribute('aria-label', txt('app.sheet.filter_find'));
    const allL = mk('label', 'xl-fitem xl-fall'), allIn = mk('input'), allT = mk('span'); allIn.type = 'checkbox'; allT.textContent = txt('app.sheet.filter_all'); allL.append(allIn, allT);
    const list = mk('div', 'xl-flist');
    const LIMIT = 500, hitVals = () => { const t = q.value.trim().toLowerCase(); return t ? vals.filter((v) => v.toLowerCase().includes(t)) : vals; };
    const syncAll = () => { const hv = hitVals(); allIn.checked = hv.length > 0 && hv.every((v) => picked.has(v)); allIn.indeterminate = !allIn.checked && hv.some((v) => picked.has(v)); ok.disabled = !picked.size; };
    function paintList() {
      const hv = hitVals();
      list.replaceChildren(...hv.slice(0, LIMIT).map((v) => {
        const l = mk('label', 'xl-fitem'), cb = mk('input'), t = mk('span'), n = mk('small');
        cb.type = 'checkbox'; cb.checked = picked.has(v); cb.onchange = () => { if (cb.checked) picked.add(v); else picked.delete(v); syncAll(); };
        t.textContent = v === '' ? txt('app.sheet.filter_blank') : v; if (v === '') t.classList.add('blank');
        n.textContent = counts.get(v); l.append(cb, t, n); return l;
      }));
      if (hv.length > LIMIT) { const m = mk('div', 'xl-fmore'); m.textContent = txt('app.sheet.filter_more', { n: hv.length - LIMIT }); list.append(m); }
      syncAll();
    }
    allIn.onchange = () => { for (const v of hitVals()) { if (allIn.checked) picked.add(v); else picked.delete(v); } paintList(); };
    const acts = mk('div', 'xl-facts');
    const clr = btnOf(txt('app.sheet.filter_clear'), () => { f.on.delete(c); close(); paintSheet(); });
    clr.disabled = !was;
    const ok = btnOf(txt('app.sheet.filter_ok'), () => { if (!picked.size) return; if (picked.size === vals.length) f.on.delete(c); else f.on.set(c, new Set(picked)); close(); paintSheet(); }, 'att-btn primary');
    acts.append(clr, ok);
    box.append(sorts, q, allL, list, acts);
    q.addEventListener('input', paintList);
    box.addEventListener('keydown', (e) => {
      e.stopPropagation(); // 앱 · 표 단축키로 새지 않게
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === 'Escape') { e.preventDefault(); close(); }
      else if (e.key === 'Enter' && e.target === q) { e.preventDefault(); ok.click(); }
    });
    paintList();
    closeMenu();
    document.body.append(box);
    placeBox(box, btn.getBoundingClientRect(), { side: 'below', align: 'start' });
    const outside = (e) => { if (!box.contains(e.target) && !btn.contains(e.target)) close(); };
    const esc = (e) => { if (e.key === 'Escape' && !box.contains(e.target)) { e.preventDefault(); e.stopPropagation(); close(); } };
    setTimeout(() => { addEventListener('pointerdown', outside, true); addEventListener('keydown', esc, true); });
    function close() {
      if (fmenu?.box !== box) return;
      fmenu = null; box.remove();
      removeEventListener('pointerdown', outside, true); removeEventListener('keydown', esc, true);
      if (edit) arm(); else view.focus({ preventScroll: true });
    }
    fmenu = { c, box, close };
    q.focus({ preventScroll: true });
  }
  /** 정렬: 머리 행 아래의 행들을 이 열의 값으로 (숫자 → 글 → 그 밖, 빈 칸은 늘 맨 아래). 행째로 옮겨요 — 값 · 수식(주소를 옮겨서) · 서식 · 메모 */
  async function sortBy(c, desc) {
    const f = filtOf(); if (!f) return;
    if (!edit) { await editB.onclick(); if (!edit) return; }
    const s = ws(), r1 = f.hr + 1, r2 = lastRow(s), c2 = Math.max(lastCol(s), c);
    if (r2 <= r1) return;
    if ((s.model.merges || []).some((m) => { const g = parseRange(m); return g && g.r2 >= r1 && g.r1 <= r2; })) return toast(txt('app.sheet.sort_merged'), 3500);
    const kind = (v) => (v === '' || v == null ? 3 : typeof v === 'number' ? 0 : typeof v === 'string' ? 1 : 2);
    const lines = [];
    for (let r = r1; r <= r2; r++) {
      const cells = [];
      for (let cc = 1; cc <= c2; cc++) { const cell = s.getCell(r, cc), v = cell.value, fm = formulaOf(cell); cells.push({ v: fm ? null : v == null ? null : structuredClone(v), f: fm, st: structuredClone(cell.style || {}), note: cell.note ? structuredClone(cell.note) : null }); }
      lines.push({ r, key: valueAt(s.name, r, c), cells });
    }
    const cmp = (a, b) => {
      const ka = kind(a.key), kb = kind(b.key);
      if (ka === 3 || kb === 3) return ka - kb;
      if (ka !== kb) return desc ? kb - ka : ka - kb;
      const d = ka === 0 ? a.key - b.key : String(a.key?.error ?? a.key).localeCompare(String(b.key?.error ?? b.key), 'ko', { numeric: true });
      return desc ? -d : d;
    };
    lines.sort(cmp);
    if (lines.every((ln, i) => ln.r === r1 + i)) return toast(txt('app.sheet.sort_same'), 2000);
    recRange({ r1, c1: 1, r2, c2 });
    lines.forEach((ln, i) => {
      const r = r1 + i;
      ln.cells.forEach((x, k) => { const cell = s.getCell(r, k + 1); cell.value = x.f ? { formula: moveRel(x.f, r - ln.r, 0) } : x.v; cell.style = x.st; setNote(cell, x.note); });
    });
    edit.n++; memo = new Map();
    paintSheet(); showInfo(); arm();
    toast(txt(desc ? 'app.sheet.sorted_desc' : 'app.sheet.sorted_asc', { col: colName(c) }), 2000);
  }

  // ---- 찾기 (모든 시트) ----
  function paintHits(hits = finder.hits(), at = finder.at()) {
    if (!tbody) return;
    for (const td of tbody.querySelectorAll('td.xl-hit, td.xl-hitcur')) td.classList.remove('xl-hit', 'xl-hitcur');
    hits.forEach((h, i) => { if (h.s === cur && h.r <= shownRows) tbody.querySelector(`td[data-r="${h.r}"][data-c="${h.c}"]`)?.classList.add(i === at ? 'xl-hitcur' : 'xl-hit'); });
  }
  function searchCells(re, text) {
    if (!wb) return null;
    const q = text.toLowerCase(), hits = [];
    sheets.forEach((s, si) => s.eachRow({ includeEmpty: false }, (row, r) => row.eachCell({ includeEmpty: false }, (cell, c) => {
      const t = `${shown(cell, calcOf(s.name, r, c)).text}\u0000${rawOf(cell)}`; // 보이는 글 · 수식 모두
      if (re ? re.test(t) : t.toLowerCase().includes(q)) hits.push({ s: si, r, c });
    })));
    return hits.sort((a, b) => a.s - b.s || a.r - b.r || a.c - b.c);
  }
  function showHit(h) {
    if (h.s !== cur) { cur = h.s; paintTabs(); paintSheet(); }
    select(h.r, h.c); paintHits(); // 시트를 바꾸거나 행을 더 그렸을 수 있어서 다시 칠해요
  }

  // ---- 북마크 (고른 범위) ----
  const nodeIdOf = () => { const nid = card.closest('.node')?.dataset.nid; return nid != null ? +nid : state.zoom; };
  const marksUi = markList({
    kind: 'sheet', url: () => f.url, tag: (m) => `${m.s}!${m.c}`, sort: (a, b) => a.s.localeCompare(b.s) || (parseRange(a.c)?.r1 ?? 0) - (parseRange(b.c)?.r1 ?? 0),
    go: (m) => goMark(m.s, m.c), link: (m) => markHref('sheet', f.url, m, { n: nodeIdOf() }),
  });
  markAddB.innerHTML = ICONS.markAdd; markAddB.append(txt('app.sheet.area_title'));
  markPanel.append(markAddB, marksUi.find, marksUi.list);
  markAddB.onclick = async () => {
    if (!sel) return toast(txt('app.sheet.pick_cells'), 3000);
    const c = rangeStr(sel), name0 = `${ws().name}!${c}`;
    await newMark('sheet', f.url, { s: ws().name, c }, name0, { n: nodeIdOf() });
  };
  markB.onclick = () => {
    markPanel.hidden = !markPanel.hidden; markB.setAttribute('aria-pressed', !markPanel.hidden);
    if (!markPanel.hidden) { draw(); marksUi.paint(); }
  };
  document.addEventListener('sheetmarks', () => marksUi.paint());
  function goMark(s, c) {
    const i = sheets.findIndex((x) => x.name === s);
    if (i < 0) return toast(txt('app.sheet.sheet_missing', { s }), 3000);
    if (i !== cur) { cur = i; paintTabs(); paintSheet(); }
    const g = parseRange(c); if (!g) return;
    anchor = { r: g.r1, c: g.c1 }; sel = g; paintSel();
    const td = tdAt(g.r1, g.c1); td?.scrollIntoView({ block: 'center', inline: 'center' });
    for (let r = g.r1; r <= g.r2; r++) for (let cc = g.c1; cc <= g.c2; cc++) { const t = tdAt(r, cc); if (t) { t.classList.remove('xl-flash'); void t.offsetWidth; t.classList.add('xl-flash'); } }
    setTimeout(() => { for (const t of tbody?.querySelectorAll('.xl-flash') || []) t.classList.remove('xl-flash'); }, 2600);
  }
  card._goMark = async (s, c) => {
    await draw();
    if (!sheets.length) return;
    card.scrollIntoView({ block: 'nearest' });
    goMark(s, c);
  };


  card._startEdit = async () => { // 새로 만든 표: 바로 칸 고치기 — 창(입력 칸)이 닫히며 커서를 항목으로 돌려놓은 뒤에 표로 가져와요
    card.scrollIntoView({ block: 'nearest' }); await draw(); if (!edit) await editB.onclick(); select(1, 1);
    for (const ms of [0, 150, 400]) setTimeout(() => { if (edit && !typing && !view.contains(document.activeElement)) arm(); }, ms);
  };
  whenNear(card, draw);
  return card;
}

/** 빈 엑셀 파일 → ArrayBuffer. sheets: 시트 이름들 (같은 이름 · 엑셀이 못 쓰는 글자는 고쳐요) */
async function blankSheet({ sheets = [txt('app.sheet.sheet1')] } = {}) {
  const X = await excelLib(), wb = new X.Workbook(), used = new Set();
  wb.creator = 'Outliner'; wb.created = new Date();
  for (let raw of sheets.length ? sheets : [txt('app.sheet.sheet1')]) {
    let n = String(raw).replace(/[\\/?*[\]:]/g, ' ').trim().slice(0, 31) || txt('app.sheet.sheet_n', { v1: used.size + 1 });
    for (let k = 2; used.has(n.toLowerCase()); k++) n = `${String(raw).slice(0, 28)} ${k}`;
    used.add(n.toLowerCase());
    wb.addWorksheet(n);
  }
  return wb.xlsx.writeBuffer();
}
/** 화면에 있는 그 표를 바로 칸 고치기로 (새로 만든 표) */
async function openSheet(url, { edit = false } = {}) {
  const card = await cardOnScreen('att-sheet', url);
  if (!card) return toast(txt('app.sheet.not_on_screen'));
  if (edit) await card._startEdit?.(); else card.scrollIntoView({ block: 'nearest' });
}

/** 표의 글이 있는 칸 → [{ s: 시트 이름, c: 'B3', t: 보이는 글 }] (숨긴 시트는 빼요). 화면에 그리지 않고 파일에서 바로 */
const sheetText = fileText(async (url) => {
  const X = await excelLib(), wb = new X.Workbook(), out = [];
  await wb.xlsx.load(await (await fetchFile(url)).arrayBuffer());
  for (const sh of wb.worksheets) {
    if (sh.state === 'hidden' || sh.state === 'veryHidden') continue;
    sh.eachRow({ includeEmpty: false }, (row, rn) => row.eachCell({ includeEmpty: false }, (cell, cn) => {
      const t = String(shown(cell).text ?? '').trim();
      if (t) out.push({ s: sh.name, c: addr(rn, cn), t });
    }));
  }
  return out;
}, { pack: ({ s, c, t }) => [s, c, t], unpack: ([s, c, t]) => ({ s, c, t }) });

export { sheetCard, excelLib, blankSheet, openSheet, sheetText };
