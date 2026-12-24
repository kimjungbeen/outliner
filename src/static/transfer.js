// 파일 가져오기 · 내보내기 주소
import { paletteCommands, runCommandNow } from './commands.js';
import { http, postForm, state, toast } from './base.js';
import { flushAll, refresh, write } from './data.js';
import { askChoice } from './dialog.js';
import { flattenJson, parseHtml, parsePaste } from './lib.js';
import { mergeMarks } from './marks.js';
import { loadImgInk, loadImgMarks, loadMediaMarks, loadPdfMarks } from './markup.js';
import { loadLoops } from './media.js';
import { undoApply } from './history.js';
import { topSelected } from './select.js';
import { txt } from './text.js';

// ---- 내보내기 / 가져오기 ----
function exportUrl(fmt) {
  if (fmt === 'db') return '/api/export/db';
  if (fmt === 'all') return '/api/export/all';
  const ids = state.sel.size ? topSelected() : state.zoom !== null ? [state.zoom] : [];
  return `/api/export?format=${fmt}&ids=${ids.join(',')}`;
}
// ---- DB 파일 가져오기 (내보내기의 'DB 파일 전체 백업'으로 받은 파일) ----
async function importDbFile(file) {
  const scope = state.zoom !== null ? txt('app.transfer.screen_bottom', { get: state.nodes.get(state.zoom)?.content || txt('app.transfer.empty_item') }) : txt('app.transfer.home_bottom');
  const send = async (mode) => {
    const fd = new FormData();
    fd.append('file', file, file.name); fd.append('mode', mode);
    if (mode === 'append' && state.zoom !== null) fd.append('parent_id', state.zoom);
    const r = await postForm('/api/import/db', fd);
    if (r.error) throw Object.assign(new Error(r.error), { filesZip: r.files_zip });
    return r;
  };
  await flushAll();
  // 먼저 읽을 수 있는 파일인지 봐요 (전체 백업이면 첨부 개수도)
  let pre = null;
  try { pre = await send('check'); } catch (err) {
    if (err.filesZip) return 'files-zip'; // 백업이 아닌 ZIP → 가져오기(addFiles)가 첨부 파일 ZIP으로 풀어요
    toast(txt('app.transfer.read_failed', { message: err.message }), 6000); return;
  }
  const foot = pre.files != null
    ? txt('app.transfer.full_backup_note', { files: pre.files })
    : txt('app.transfer.db_only_note');
  const html = `<b>${file.name.replace(/[<>&]/g, '')}</b> (${(file.size / 1048576).toFixed(1)} MB)<br><br>` +
    txt('app.transfer.append_note', { scope }) +
    txt('app.transfer.replace_note') + foot;
  const mode = await askChoice(/\.zip$/i.test(file.name) ? txt('app.transfer.full_backup_title') : txt('app.transfer.db_title'), html,
    [{ label: txt('common.cancel'), value: null }, { label: txt('app.transfer.replace'), value: 'replace' }, { label: txt('app.transfer.append'), value: 'append', primary: true }]);
  if (!mode) return;
  await flushAll();
  toast(/\.zip$/i.test(file.name) ? txt('app.transfer.importing_backup') : txt('app.transfer.importing_db'), 600000);
  try {
    const r = await send(mode);
    const filesNote = r.files != null ? txt('app.transfer.files_added', { files_added: r.files_added, v2: r.files - r.files_added }) : '';
    if (mode === 'replace') { // 새로고침해서 화면 상태 · 미리 받은 번호를 모두 새 DB 기준으로
      try { sessionStorage.setItem('outliner.toast', txt('app.transfer.replaced', { count: r.count, filesNote, backup: r.backup })); } catch { /* 무시 */ }
      location.hash = ''; location.reload(); return;
    }
    await refresh();
    if (r.records) await Promise.all([loadLoops(), loadPdfMarks(), loadImgMarks(), loadMediaMarks(), loadImgInk()]); // 더한 북마크 · 구간 기록을 다시 받아, 예전 목록으로 덮어쓰지 않게
    const recNote = r.records ? txt('app.transfer.records', { records: r.records }) : '';
    toast(txt('app.transfer.appended', { count: r.count, filesNote, recNote }), 8000);
  } catch (err) { toast(txt('app.transfer.import_failed', { message: err.message }), 6000); }
}

// .json(내보내기 파일, 접힘 상태까지 복원) · .html(목록 · 제목 · 문단 구조 유지) · .md / .txt(붙여넣기와 같은 규칙). 현재 화면의 맨 아래에 추가돼요.
/** 글 파일 가져오기 (.json · .html · .md · .txt) → 지금 화면 맨 아래에 항목으로. 파일 넣기(addFiles)가 나눠서 불러요 */
async function importOutlineFile(file) {
  try {
    const raw = await file.text();
    const json = /\.json$/i.test(file.name) ? JSON.parse(raw) : null;
    const taker = typeof json?.outliner === 'string' && [...paletteCommands.values()].find((c) => c.takes?.includes(json.outliner)); // 항목이 아니라 설정 같은 파일 — 받는 명령에게
    if (taker) return await runCommandNow(taker, json);
    const items = json ? flattenJson(json)
      : /\.html?$/i.test(file.name) ? parseHtml(new DOMParser().parseFromString(raw, 'text/html').body)
      : parsePaste(raw);
    if (!items.length) { toast(txt('app.transfer.nothing', { name: file.name }), 3500); return; }
    // 큰 파일은 첫 단계만 펼쳐서 넣어요(전부 펼치면 화면 그리기만 오래 걸려요). 접힘 상태가 담긴 JSON은 그대로.
    if (items.length > 2000 && !items.some((i) => i.collapsed)) for (const i of items) i.collapsed = i.depth >= 1;
    await flushAll();
    const w = await write([{ import: { parent_id: state.zoom, position: null, items } }]);
    if (w.error) { toast(w.error, 4000, true); return; }
    undoApply(w);
    const r = w.made[0];
    let marks = 0; // JSON 내보내기에 담긴 북마크 (파일 주소마다)
    if (/\.json$/i.test(file.name)) (function walk(list) {
      for (const n of Array.isArray(list) ? list : []) {
        for (const [kind, key] of [['pdf', 'pdf_marks'], ['doc', 'doc_marks'], ['sheet', 'sheet_marks'], ['img', 'img_marks'], ['media', 'media_marks']]) for (const [url, ms] of Object.entries(n?.[key] || {})) marks += mergeMarks(kind, url, ms);
        walk(n?.children);
      }
    })(json);
    await refresh();
    toast(txt('app.transfer.imported', { name: file.name, count: r.count, v3: marks ? txt('app.transfer.with_marks', { marks }) : '' }), 4000);
  } catch (err) { toast(txt('app.transfer.failed', { name: file.name, message: err.message }), 5000); }
}

export { exportUrl, importDbFile, importOutlineFile };
