// 압축 파일(.zip) 보기 — 첨부 카드: 이름 · 찾기 · 모두 꺼내기 · 내려받기 · 자리(항목 안 · 팝업 · 분할 · 화면 가득), 아래에 안의 파일 목록(폴더째)
// 읽는 일은 JSZip(vendor/docx/jszip.min.js — 문서 보기와 같은 것)이 해요. 처음 카드가 화면에 보일 때 목록만 읽고, 파일 내용은 누를 때 풀어요
//   이름: UTF-8 표시가 없는 이름(윈도 한글판에서 만든 ZIP)은 UTF-8로 읽어 보고 안 되면 CP949(euc-kr)로
//   맥이 넣는 __MACOSX/ · .DS_Store는 숨겨요. 암호가 걸린 ZIP은 열지 못해요
// 안의 파일 누르기:
//   앱이 보여 줄 수 있는 파일(이미지 · 영상 · 오디오 · PDF · 문서 · 표 · 한글 · 압축 …) → 첨부로 올려 이 항목 아래에 새 항목으로 꺼내요 — 그 파일의 보기가 그대로 열려요
//     (첨부 이름이 내용 해시라 같은 파일을 또 꺼내도 파일은 하나 · 바로 아래 항목에 이미 있으면 그 항목으로 가요). ⌘Z로 되돌려요
//   글 파일(.txt · .md · .json · .py …) → 목록 안에서 바로 읽어요 (다시 누르면 닫혀요)
//   그 밖의 파일 → 내려받기
// 모두 꺼내기: 보여 줄 수 있는 파일을 모두 이 항목 아래로 (파일을 끌어다 놓아 넣던 'ZIP 풀기'와 같은 일 — 담아 둔 북마크 · 마크업도 되살려요)

import { opened, viewCard } from './viewcard.js';
import { fetchFile, uploadFile } from './attachfile.js';
import { mk, state, toast } from './base.js';
import { flushAll, refresh } from './data.js';
import { fileText } from './filetext.js';
import { findBar } from './findbar.js';
import { jszip } from './jszip.js';
import { cached } from './kit/async.js';
import { saveFile, whenNear } from './kit/dom.js';
import { fmtSize as sizeOf, ymd } from './kit/format.js';
import { findRe } from './kit/text.js';
import { txt } from './text.js';
import { icon, iconBtn } from './icons.js';

const utf8 = new TextDecoder('utf-8', { fatal: true });
const cp949 = new TextDecoder('euc-kr');
/** 바이트 → 글: UTF-8이 아니면 CP949로 (이름 · 글 파일 모두) */
const decode = (b) => { try { return utf8.decode(b); } catch { return cp949.decode(b); } };

/** 파일 주소 → JSZip (첨부 파일은 내용이 바뀌지 않아요) */
const zips = cached(async (url) => {
  const [Z, buf] = await Promise.all([jszip().catch(() => { throw new Error(txt('app.zip.load_failed')); }), fetchFile(url).then((r) => r.arrayBuffer())]);
  return Z.loadAsync(buf, { decodeFileName: (b) => decode(b instanceof Uint8Array ? b : Uint8Array.from(b)) });
});

const HIDE = /(^|\/)(__MACOSX\/|\.DS_Store$|Thumbs\.db$)/;
const TEXT_RE = /\.(txt|md|markdown|csv|tsv|json|xml|html?|css|js|mjs|cjs|ts|tsx|jsx|py|rb|java|kt|swift|c|h|cc|cpp|hpp|cs|go|rs|php|sh|bash|zsh|bat|ps1|ya?ml|toml|ini|cfg|conf|log|sql|srt|vtt|tex|gitignore|env)$/i;
const TEXT_MAX = 300 * 1024; // 글 파일은 앞 300KB까지 보여 줘요

/** 압축 안의 파일들 → 폴더 나무 { dirs: Map(이름 → 나무), files: [{ name, path, size, date, entry }] } */
function treeOf(z) {
  const root = { dirs: new Map(), files: [] };
  let count = 0, total = 0;
  z.forEach((path, e) => {
    if (HIDE.test(path)) return;
    const parts = path.split('/').filter(Boolean);
    if (!parts.length) return;
    let t = root;
    const leaf = e.dir ? null : parts.pop();
    for (const p of parts) { if (!t.dirs.has(p)) t.dirs.set(p, { dirs: new Map(), files: [] }); t = t.dirs.get(p); }
    if (leaf == null) return;
    const size = e._data?.uncompressedSize ?? 0;
    t.files.push({ name: leaf, path, size, date: e.date, entry: e });
    count++; total += size;
  });
  return { root, count, total };
}

/** 압축 안의 글 → [{ path, kind, text }] — jump의 '파일 내용'이 찾아요. kind는 안의 파일 종류:
 *  'pdf' · 'hwp' · 'pptx'(쪽 · 슬라이드마다 글) · 'doc'(문단마다) · 'sheet'([{ s, c, t }]) · 'text'(글 파일의 줄마다) · 'name'(글은 못 읽고 이름만)
 *  안의 문서는 그 보기의 글 꺼내기(read — api.js가 줘요: pdf · doc · hwp · pptx · sheet)로 읽어요. 압축 안의 압축은 이름만.
 *  꺼낸 글은 다른 첨부처럼 이 압축 파일 이름으로 서버에 남겨요 (다음부터 · 다른 기기도 바로) */
const INNER_RE = { pdf: /\.pdf$/i, doc: /\.docx$/i, hwp: /\.hwpx?$/i, pptx: /\.pptx$/i, sheet: /\.xlsx$/i };
const INNER_MAX = 200 * 1024 * 1024; // 안의 문서가 이보다 크면 이름만 (풀어 읽는 데 메모리를 너무 써요)
const TEXT_FIND_MAX = 4 * 1024 * 1024; // 글 파일은 앞 4MB까지 찾아요
const innerKind = (p) => (TEXT_RE.test(p) ? 'text' : Object.keys(INNER_RE).find((k) => INNER_RE[k].test(p)) || 'name');
const zipText = fileText(async (url, read) => {
  const had = zips.has(url), z = await zips.get(url), out = [];
  try {
    const items = [];
    z.forEach((path, e) => { if (!e.dir && !HIDE.test(path)) items.push([path, e]); });
    items.sort((a, b) => byName(a[0], b[0]));
    for (const [path, e] of items) { // 하나씩 (안의 문서를 한꺼번에 풀면 메모리를 너무 써요)
      let kind = innerKind(path), text = [];
      const size = e._data?.uncompressedSize ?? 0;
      try {
        if (kind === 'text') text = decode((await e.async('uint8array')).subarray(0, TEXT_FIND_MAX)).split(/\r?\n/).filter((l) => l.trim());
        else if (kind !== 'name' && size <= INNER_MAX) {
          const u = URL.createObjectURL(await e.async('blob'));
          try { text = await read[kind](u); } finally { URL.revokeObjectURL(u); }
        } else kind = 'name';
      } catch { text = []; } // 읽지 못한 파일(망가진 문서 · 암호)은 이름으로만 찾아요
      out.push({ path, kind, text });
    }
  } finally { if (!had) zips.delete(url); } // 카드가 연 압축이 아니면 붙들고 있지 않아요
  return out;
}, { pack: (x) => [x.path, x.kind, x.text], unpack: ([path, kind, text]) => ({ path, kind, text }) });

const fmtSize = (b) => sizeOf(b, { bytes: true });
const fmtDate = (d) => (d instanceof Date && !Number.isNaN(+d) ? ymd(d) : '');
const byName = (a, b) => a.localeCompare(b, 'ko', { numeric: true });

/** 압축 파일 카드. app: 첨부 넣기 쪽의 도구 — attach.js가 줘요 (이 파일이 attach.js를 가져오면 서로 물려서)
 *  { canAttach(이름) → 앱이 보여 줄 수 있는 파일인지, place(첨부 표시들, 항목 id) → 그 항목 아래에 새 항목으로, unzipAll(File, 항목 id) → 모두 꺼내기 } */
function zipCard(f, app) {
  const view = mk('div', 'att-docview zip-view');
  const { card, head, fill } = viewCard(f, { cls: 'att-doc att-zip', title: txt('app.zip.title', { name: f.name }), download: txt('app.zip.download'), kind: 'zip', viewOf: () => view });
  const info = mk('span', 'att-pdfinfo zip-info');
  const findB = iconBtn('find', txt('app.zip.find'));
  const allB = iconBtn('insert', txt('app.zip.extract_all'));
  fill(info, findB, allB);
  const finder = findBar(card, {
    button: findB, label: txt('app.zip.find'), delay: 150, steps: false, run: () => paint(), opened: () => paint(), closed: () => paint(),
    enter: () => { paint(); view.querySelector('.zip-file .zip-main')?.focus(); },
  });
  card.append(head, finder.bar, view);

  let Z = null, tree = null, drawn = false;
  const shut = new Set(); // 접은 폴더 (경로)
  /** 이 카드가 있는 항목 — 화면 제목 아래 첨부(들어와 있는 항목)면 null (그때는 화면 맨 아래에 넣어요) */
  const nodeId = () => { const nid = card.closest('#tree .node, .split-host')?.dataset.nid; return nid != null && +nid !== state.zoom ? +nid : null; };

  /** 안의 파일 하나 → File */
  const fileOf = async (it) => new File([await it.entry.async('blob')], it.name);

  async function extract(it, row) {
    row.classList.add('busy');
    try {
      await flushAll();
      const r = await uploadFile(await fileOf(it), it.name);
      // 바로 아래 항목에 이미 꺼내 둔 파일이면 그 항목으로
      const id = nodeId(), n = id != null ? state.nodes.get(id) : null;
      const sibs = n ? state.ch.get(n.parent_id)?.ids : state.ch.get(state.zoom)?.ids;
      const have = sibs?.map((k) => state.nodes.get(k)).find((m) => m && m.id !== id && m.content.includes(r.url));
      if (have) { state.focusId = have.id; state.focusPos = 'end'; await refresh(); toast(txt('app.zip.already', { name: it.name })); return; }
      await app.place([r.markdown], id);
      toast(txt('app.zip.extracted', { name: it.name }));
    } catch (e) { toast(txt('app.zip.extract_failed', { v1: e.message || e }), 5000, true); }
    finally { row.classList.remove('busy'); }
  }
  /** 글 파일 펼쳐 읽기 (다시 누르면 닫혀요). re: 이 글을 칠하고 첫 곳으로 (jump의 '파일 내용'에서 고를 때) */
  async function showText(it, row, re = null) {
    const open = row.nextElementSibling?.classList.contains('zip-text') ? row.nextElementSibling : null;
    if (open) { open.remove(); row.setAttribute('aria-expanded', 'false'); if (!re) return; }
    const pre = mk('pre', 'zip-text');
    try {
      const b = await it.entry.async('uint8array');
      const t = decode(b.subarray(0, TEXT_MAX)), cut = b.length > TEXT_MAX ? `\n${txt('app.zip.text_cut', { size: fmtSize(TEXT_MAX) })}` : '';
      let last = 0;
      if (re) for (const m of t.matchAll(re)) {
        if (!m[0]) continue;
        const mark = mk('mark', 'zip-hit'); mark.textContent = m[0];
        pre.append(t.slice(last, m.index), mark); last = m.index + m[0].length;
      }
      pre.append(t.slice(last) + cut);
    } catch (e) { pre.textContent = txt('app.zip.read_failed', { v1: e.message || e }); }
    pre.style.setProperty('--depth', row.style.getPropertyValue('--depth'));
    row.after(pre); row.setAttribute('aria-expanded', 'true');
    const first = pre.querySelector('mark');
    if (first) pre.scrollTop += first.getBoundingClientRect().top - pre.getBoundingClientRect().top - pre.clientHeight / 3;
  }
  /** 경로 → 안의 파일 */
  const itemAt = (path) => { const walk = (t) => t.files.find((x) => x.path === path) || [...t.dirs.values()].reduce((r, d) => r || walk(d), null); return tree && walk(tree.root); };
  async function download(it, row) {
    row.classList.add('busy');
    try { saveFile(await it.entry.async('blob'), it.name); } catch (e) { toast(txt('app.zip.read_failed', { v1: e.message || e }), 5000, true); }
    finally { row.classList.remove('busy'); }
  }

  /** 목록 그리기 — 찾는 말이 있으면 이름(경로)에 그 말이 든 파일만 (폴더는 펼쳐서) */
  function paint() {
    if (!tree) return;
    const q = finder.isOpen() ? finder.query().toLowerCase() : '';
    const list = mk('div', 'zip-list'); list.setAttribute('role', 'tree');
    let shown = 0;
    // 폴더 · 파일을 차례로 그려요 (폴더 먼저, 이름 차례)
    const rows = (t, base, depth) => {
      const out = [];
      for (const d of [...t.dirs.keys()].sort(byName)) {
        const path = `${base}${d}/`, inner = rows(t.dirs.get(d), path, depth + 1);
        if (q && !inner.length) continue;
        const r = mk('button', 'zip-row zip-dir'); r.type = 'button'; r.dataset.path = path;
        r.style.setProperty('--depth', depth);
        const isShut = !q && shut.has(path);
        r.setAttribute('aria-expanded', String(!isShut));
        r.innerHTML = `${icon('caret')}${icon('folder')}`;
        const nm = mk('span', 'zip-name'); nm.textContent = d; r.append(nm);
        r.onclick = () => { if (shut.has(path)) shut.delete(path); else shut.add(path); paint(); };
        out.push(r);
        if (!isShut) out.push(...inner);
      }
      for (const it of [...t.files].sort((a, b) => byName(a.name, b.name))) {
        if (q && !it.path.toLowerCase().includes(q)) continue;
        shown++;
        const how = app.canAttach(it.name) ? 'open' : TEXT_RE.test(it.name) ? 'text' : 'down';
        const r = mk('div', 'zip-row zip-file'); r.dataset.path = it.path; r.dataset.how = how;
        r.style.setProperty('--depth', depth);
        const main = mk('button', 'zip-main'); main.type = 'button';
        main.title = txt(`app.zip.how_${how}`, { name: it.name });
        main.innerHTML = icon(how === 'open' ? 'open' : how === 'text' ? 'note' : 'download');
        const nm = mk('span', 'zip-name'); nm.textContent = it.name;
        const meta = mk('span', 'zip-meta'); meta.textContent = [fmtSize(it.size), fmtDate(it.date)].filter(Boolean).join(' · ');
        main.append(nm, meta);
        main.onclick = () => (how === 'open' ? extract(it, r) : how === 'text' ? showText(it, r) : download(it, r));
        const dl = iconBtn('download', txt('app.zip.download_one', { name: it.name }));
        dl.onclick = () => download(it, r);
        r.append(main, dl);
        out.push(r);
      }
      return out;
    };
    const all = rows(tree.root, '', 0);
    list.append(...all);
    if (!tree.count) { const e = mk('div', 'zip-empty'); e.textContent = txt('app.zip.empty'); list.append(e); }
    else if (q && !shown) { const e = mk('div', 'zip-empty'); e.textContent = txt('app.zip.no_match'); list.append(e); }
    finder.say(q ? txt('app.zip.match_n', { n: shown }) : '');
    view.replaceChildren(list);
  }

  async function draw() {
    if (drawn) return;
    drawn = true;
    view.textContent = txt('app.zip.loading'); view.classList.remove('err');
    try {
      Z = await zips.get(f.url);
      tree = treeOf(Z);
      info.textContent = txt('app.zip.summary', { n: tree.count, size: fmtSize(tree.total) });
      paint();
    } catch (e) {
      drawn = false;
      const m = String(e?.message || e);
      view.textContent = txt('app.zip.open_failed', { v1: /encrypt/i.test(m) ? txt('app.zip.encrypted') : m });
      view.classList.add('err');
    }
  }
  whenNear(card, draw);

  allB.onclick = async () => {
    allB.disabled = true;
    try {
      await flushAll();
      const blob = await (await fetch(f.url)).blob();
      await app.unzipAll(new File([blob], f.name), nodeId());
    } catch (e) { toast(txt('app.zip.extract_failed', { v1: e.message || e }), 5000, true); }
    finally { allB.disabled = false; }
  };
  /** 안의 파일 하나를 보여 줘요 (jump의 '파일 내용'에서 고를 때) — 찾기 칸에 그 경로를 넣어 그 파일만 보이게, 그 줄로 커서. 글 파일이면 펼쳐 find를 칠해요 */
  card._goFind = async (path, find = '', regex = false) => {
    finder.fill(path); finder.set(true);
    draw();
    await opened(view, () => tree); // 아직 여는 중이면 기다려요
    card.scrollIntoView({ block: 'nearest' });
    if (!tree) return;
    paint();
    const r = [...view.querySelectorAll('.zip-file')].find((x) => x.dataset.path === path);
    if (!r) return;
    r.classList.add('hit');
    r.querySelector('.zip-main').focus({ preventScroll: true });
    if (r.dataset.how !== 'text') return;
    let re = null;
    try { re = find.trim() ? findRe(find.trim(), { regex }) : null; } catch { /* 잘못된 정규식 — 칠하지 않고 열기만 */ }
    await showText(itemAt(path), r, re);
  };
  return card;
}

export { zipCard, zipText };
