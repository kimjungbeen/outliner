// 첨부 넣기: 항목 글 속 첨부 표시 → 카드, 업로드 · 끌어놓기 · 붙여넣기

import { fileTokens, fmtTime } from './lib.js';
import { mdImages } from './markdown.js';
import { uploadFile } from './attachfile.js';
import { CLIENT_ID, http, httpError, mk, postForm, state, toast } from './base.js';
import { fmtSize } from './kit/format.js';
import { progress } from './progress.js';
import { flushAll, hasKids, hooks, read, refresh, write } from './data.js';
import { undoApply } from './history.js';
import { inlinePlayer, mediaBtn, reuseMedia, videoZoom } from './media.js';
import { embedEl } from './embed.js';
import { pdfCard } from './pdf.js';
import { docCard } from './doc.js';
import { sheetCard } from './sheet.js';
import { hwpCard } from './hwp.js';
import { pptxCard } from './pptx.js';
import { zipCard } from './zip.js';
import { downloadAttachment, markHref, restoreMarksFrom } from './marks.js';
import { imgViewer } from './imgview.js';
import { viewFrame } from './viewframe.js';
import { txt } from './text.js';
import { icon, iconBtn } from './icons.js';

// 다시 그릴 때 이미 불러온 첨부 이미지는 같은 요소를 옮겨 써요 — 새로 만들면 디코딩하는 동안 잠깐 비어 보여요
let imgPool = null;
function takeImg(url) { // 그대로 둔 줄(rowsync.js)이 쓰고 있는 이미지는 안 가져와요 — 떨어져 나온 것만
  const l = imgPool?.get(url), i = l ? l.findLastIndex((im) => !im.isConnected) : -1;
  return i < 0 ? null : l.splice(i, 1)[0];
}
/** run이 트리를 다시 그리는 동안 지금 있는 이미지를 옮겨 쓸 수 있게 해요 */
function holdImgs(run) {
  imgPool = new Map();
  for (const im of document.querySelectorAll('#tree :is(.att-img, .att-web) img')) { const k = im.getAttribute('src'); if (!imgPool.has(k)) imgPool.set(k, []); imgPool.get(k).push(im); }
  try { run(); } finally { imgPool = null; }
}


/** 영상의 지금 장면 → 이미지로 그 영상 항목의 하위(맨 끝)에 넣어요: ![장면 1:23](…) [1:23](그 시간부터 재생하는 링크) */
async function captureFrame(v, f, card) {
  if (!v.videoWidth) return toast(txt('app.attach.video_not_ready'));
  const t = v.currentTime, at = fmtTime(t);
  const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight;
  c.getContext('2d').drawImage(v, 0, 0);
  const blob = await new Promise((ok) => c.toBlob(ok, 'image/png'));
  if (!blob) return toast(txt('app.attach.frame_failed'), 4000, true);
  const base = (f.name || txt('common.kind_video')).replace(/\.[^.]+$/, '');
  let r;
  try { r = await uploadFile(blob, `${base} ${at.replace(/:/g, '-')}.png`); } catch (e) { return toast(txt('app.attach.frame_upload_failed', { error: e.message }), 4000, true); }
  const nid = card.closest('.node')?.dataset.nid, node = nid != null ? +nid : state.zoom;
  const link = markHref('media', f.url, { t: Math.round(t * 1000) / 1000 }, { n: node, at: state.zoom });
  if (node == null) { await placeTokens([txt('app.attach.frame_markdown', { at, url: r.url, link })], null, { keepFocus: true }); return toast(txt('app.attach.frame_added', { at })); }
  await flushAll();
  const made = await write([{ create: { parent_id: node, position: null, content: txt('app.attach.frame_markdown', { at, url: r.url, link }) } }]); // 영상 항목의 하위 맨 끝에
  if (made?.error) return toast(txt('app.attach.frame_add_failed', { error: made.error }), 4000, true);
  undoApply(made);
  await refresh();
  toast(txt('app.attach.frame_added_under', { at }));
}

/** 영상 · 오디오 카드의 자리 단추 (팝업 · 분할 — viewframe.js). 화면 가득은 영상만, 브라우저 전체 화면으로 (조작부 맨 끝)
 *  card.popOut: 재생 중인 항목을 접으면 media.js가 불러요 — 그 플레이어를 팝업으로 이어서 (다시 펼쳐도 플레이어는 하나) */
function placeBtns(card, kind) {
  const fr = viewFrame(card, { kind }); // 모든 보기와 같은 네 자리: 임베드 · 팝업 · 분할 · 화면 가득
  card.popOut = fr.popOut;
  return Object.values(fr.buttons).map((b) => { b.className = 'mp-btn'; return b; }); // 조작부 단추와 같은 모양
}

// ---- 첨부 (이미지 · 영상 · 오디오 · PDF · 문서 · 표) ----
// 항목 글에 ![이름](/files/…) 가 있으면 그 아래에 미리보기를 보여줘요 (느낌표 없는 [이름](/files/…)는 링크만). 글은 그대로 고칠 수 있고, 지우면 미리보기도 사라져요.
// fresh: 트리 밖(복습 창 등)에 그릴 때 — 트리의 재생 중인 영상 · 보던 PDF를 가져오지 않고 새로 만들어요, 이미지는 눌러도 새 탭으로
function attachEl(content, { fresh = false, nid } = {}) { // nid: 이 첨부가 달린 항목 (임베드 자기 반복 막기 — embed.js)
  const reuse = fresh ? (url, make) => make() : reuseMedia;
  const list = fileTokens(content).filter((f) => f.embed), webs = mdImages(content); // 느낌표 붙은 것만 보기로 (그냥 [이름](주소)는 링크)
  if (!list.length && !webs.length) return null;
  const box = mk('div', 'attach');
  box.dataset.sig = attachSig(content);
  for (const f of list) {
    if (f.kind === 'image') {
      const a = mk('a', 'att-img'); a.href = f.url; a.target = '_blank'; a.rel = 'noopener'; a.title = fresh ? txt('app.attach.open_tab_title', { v1: f.name || txt('common.kind_image') }) : txt('app.attach.open_big_title', { v1: f.name || txt('common.kind_image') });
      if (!fresh) a.addEventListener('click', (e) => { if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return; e.preventDefault(); imgViewer.openFrom(a); }); // ⌘ · Ctrl+클릭은 새 탭
      let im = takeImg(f.url);
      if (!im) { im = mk('img'); im.src = f.url; im.loading = 'lazy'; im.decoding = 'async'; }
      im.alt = f.name;
      a.append(im); box.append(a);
    } else if (f.kind === 'video') {
      box.append(reuse(f.url, () => {
        const card = mk('div', 'att-vid');
        const v = mk('video', 'att-video'); v.src = f.url; v.preload = 'metadata'; v.playsInline = true;
        v.onclick = () => (v.paused ? v.play().catch(() => {}) : v.pause());
        const frame = mk('div', 'att-vidframe'), zoomUi = videoZoom(v, frame);
        frame.append(v);
        card.append(frame, inlinePlayer(v, f.url, { extra: [zoomUi.out, zoomUi.txt, zoomUi.inn, mediaBtn(txt('app.attach.frame_button'), () => captureFrame(v, f, card), { icon: 'camera' }), ...placeBtns(card, 'vid')], download: () => downloadAttachment(f.url, f.name) }));
        return card;
      }));
    } else if (f.kind === 'audio') {
      box.append(reuse(f.url, () => {
        const card = mk('div', 'att-audio');
        const name = mk('span', 'att-name'); name.textContent = txt('app.attach.audio_title', { name: f.name });
        const a = mk('audio'); a.src = f.url; a.preload = 'metadata'; // 안 보이는 요소 — 조작은 아래 조작부로
        card.append(name, a, inlinePlayer(a, f.url, { extra: placeBtns(card, 'audio'), download: () => downloadAttachment(f.url, f.name) }));
        return card;
      }));
    } else if (f.kind === 'doc') {
      box.append(reuse(f.url, () => docCard(f)));
    } else if (f.kind === 'sheet') {
      box.append(reuse(f.url, () => sheetCard(f)));
    } else if (f.kind === 'hwp') {
      box.append(reuse(f.url, () => hwpCard(f)));
    } else if (f.kind === 'pptx') {
      box.append(reuse(f.url, () => pptxCard(f)));
    } else if (f.kind === 'zip') {
      box.append(reuse(f.url, () => zipCard(f, ZIP_APP)));
    } else if (f.kind === 'file') {
      box.append(reuse(f.url, () => fileCard(f)));
    } else {
      box.append(reuse(f.url, () => pdfCard(f)));
    }
  }
  for (const w of webs) box.append(embedEl(w, { reuse, takeImg, nid }));
  box.dataset.n = box.childElementCount;
  return box;
}
/** 미리보기 칸이 바뀌었는지 볼 표시: 첨부 · 바깥 이미지 주소들 */
const attachSig = (content) => [...fileTokens(content).filter((f) => f.embed).map((f) => f.url), ...mdImages(content).map((w) => w.url)].join('|');
/** 보기로 열 수 없는 파일(.bin으로 저장) — 이름 · 크기 · 내려받기만. 이름은 글에 적힌 원래 이름(확장자 포함) */
function fileCard(f) {
  const card = mk('div', 'att-file'), ic = mk('span', 'att-fileicon');
  ic.innerHTML = icon('file');
  const name = mk('span', 'att-name'); name.textContent = f.name || txt('app.attach.file');
  const size = mk('span', 'att-filesize');
  fetch(f.url, { method: 'HEAD' }).then((r) => { const n = r.headers.get('content-length'); if (r.ok && n) size.textContent = fmtSize(+n); }).catch(() => {});
  const down = iconBtn('download', txt('app.attach.file_download'));
  down.onclick = () => downloadAttachment(f.url, f.name);
  card.title = txt('app.attach.file_title');
  card.append(ic, name, size, down);
  return card;
}
const attachTimers = new Map();
function scheduleAttach(n) {
  clearTimeout(attachTimers.get(n.id));
  attachTimers.set(n.id, setTimeout(() => {
    attachTimers.delete(n.id);
    const wrap = document.querySelector(`#tree .node[data-nid="${n.id}"]`);
    if (wrap) syncAttach(wrap, n);
  }, 250));
}
/** 줄(.node)의 첨부 미리보기를 글에 맞춰요 — 그대로면 두고, 바뀌었거나 카드를 다른 줄이 가져갔으면(같은 파일을 여러 항목에서 쓸 때, media.js reuseMedia) 새로 */
function syncAttach(wrap, n) {
  const old = wrap.querySelector(':scope > .attach');
  if ((old?.dataset.sig ?? '') === attachSig(n.content) && !(old && old.childElementCount < +old.dataset.n)) return;
  old?.remove();
  const el = attachEl(n.content, { nid: n.id });
  if (el) wrap.querySelector(':scope > .row').after(el);
}

// 보기로 열 수 있는 첨부 (그 밖의 파일도 첨부는 돼요 — 이름 · 크기 · 내려받기 카드로)
const ATTACH_OK = /\.(png|jpe?g|gif|webp|avif|bmp|heic|heif|mp4|webm|mov|m4v|ogv|pdf|docx|xlsx|hwpx?|pptx|zip|cr2|cr3|crw|nef|nrw|arw|srf|sr2|dng|raf|orf|rw2|rwl|pef|srw|x3f|3fr|fff|iiq|mos|mrw|kdc|dcr|erf|mp3|wav|m4a|aac|ogg|oga|opus|flac|weba)$/i;
/** 파일 하나 올리기 (보낸 만큼 onSent(바이트)로 알려줘요 — fetch는 올리는 진행을 못 알려줘서 XHR로) → 서버 응답 */
function sendFile(file, onSent) {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest(), fd = new FormData();
    fd.append('file', file, file.name);
    x.open('POST', '/api/upload'); x.setRequestHeader('X-Client-Id', CLIENT_ID); x.responseType = 'json';
    x.upload.onprogress = (e) => onSent(e.loaded);
    x.onload = () => (x.response ? resolve(x.response) : reject(new Error(httpError(x.status))));
    x.onerror = () => reject(new Error(txt('app.attach.disconnected')));
    x.send(fd);
  });
}
async function uploadFiles(files, target) {
  files = [...files];
  if (!files.length) return;
  await flushAll();
  const tokens = [], total = files.reduce((s, f) => s + f.size, 0) || 1, job = progress();
  let restored = 0, done = 0;
  const show = (sent, k) => { // 맨 위 막대 + 알림에 몇 번째 · 몇 %
    const f = Math.min(1, (done + sent) / total);
    job.set(f);
    toast(txt('app.attach.uploading', { v1: files.length > 1 ? `${k + 1}/${files.length} · ` : '', round: Math.round(f * 100) }), 60000);
  };
  try {
    for (const [k, f] of files.entries()) {
      show(0, k);
      const r = await sendFile(f, (sent) => show(sent, k));
      done += f.size;
      if (r.error) throw new Error(r.error);
      tokens.push(r.markdown);
      restored += await restoreMarksFrom(f, r.url); // 내려받을 때 담아 둔 북마크가 있으면 되살려요
    }
  } catch (e) { job.done(); toast(txt('app.attach.upload_failed', { message: e.message }), 5000); return; }
  job.done();
  await placeTokens(tokens, target);
  toast(txt('app.attach.attached', { n: tokens.length, v2: restored ? txt('app.attach.restored_marks', { restored }) : '' }));
}
/** 첨부 표시(![이름](/files/…))들을 target 항목 아래에 새 항목으로 넣어요. 그 항목이 비어 있으면 그 자리에 첫 개를. target이 없으면 현재 화면 맨 아래 */
async function placeTokens(tokens, target, { keepFocus = false } = {}) { // keepFocus: 커서는 지금 자리에 (뒤에서 끝난 일을 넣을 때)
  let t = target != null ? state.nodes.get(target) : null;
  let at = t ? state.ch.get(t.parent_id)?.ids.indexOf(t.id) ?? -1 : -1;
  if (t && at < 0) { // 지금 불러와 있지 않은 자리 (다른 화면 · 아직 안 받은 쪽) — 서버에 물어요. 그 사이 지워졌으면 지금 화면 끝에
    const r = await read('index', { id: t.id }).catch(() => null);
    if (Number.isInteger(r?.index)) at = r.index; else t = null;
  }
  const pid = t ? t.parent_id : state.zoom;
  let pos = t ? at + 1 : null, last = null;
  const ops = [], fill = t && !t.content.trim() && !hasKids(t); // 빈 항목이면 첫 개는 그 자리에
  tokens.forEach((tok, i) => {
    if (i === 0 && fill) ops.push({ id: t.id, content: tok });
    else ops.push({ create: { parent_id: pid, position: pos === null ? null : pos++, content: tok } });
  });
  const w = await write(ops); // 한 번에 · ⌘Z 한 번에
  if (w.error) return toast(w.error, 4000, true);
  undoApply(w);
  if (fill) t.content = tokens[0];
  last = w.made.at(-1) ?? (fill ? t.id : null);
  if (!keepFocus) {
    state.focusId = last; state.focusPos = 'end';
    if (t) state.ensure = pid === state.zoom ? last : null;
  }
  await refresh();
  return tokens.length;
}
// ---- 파일 넣기: 고르든(import 명령 · 파일 선택) 끌어다 놓든 하나로 — 파일 종류를 보고 알아서 나눠요 ----
//   .json · .html · .md · .txt → 항목으로 가져오기 (지금 화면 맨 아래에)
//   .zip · .db (전체 백업 · DB) → 아래에 추가 / 대체하기 고르는 창 · 백업이 아닌 .zip은 압축 파일 첨부로 (zip.js — 카드에서 안의 파일을 꺼내요)
//   그 밖의 파일 모두 → 첨부 (놓은 항목 · 커서 항목 아래에) — 보기가 없는 파일은 이름 · 크기 · 내려받기 카드로
const DOC_RE = /\.(json|html?|md|markdown|txt)$/i, BACKUP_RE = /\.(db|sqlite3?|zip)$/i;
async function addFiles(files, target) {
  files = [...files].map(nameFile);
  const docs = files.filter((f) => DOC_RE.test(f.name)), backups = files.filter((f) => BACKUP_RE.test(f.name));
  const media = files.filter((f) => !docs.includes(f) && !backups.includes(f));
  if (media.length) await uploadFiles(media, target);
  for (const f of docs) await hooks.importOutlineFile(f);
  for (const f of backups) if ((await hooks.importDbFile(f)) === 'files-zip') await uploadFiles([f], target); // 하나씩 (아래에 추가 / 대체하기를 묻는 창) · 백업이 아닌 ZIP은 압축 파일 첨부로 (카드에서 꺼내요)
}
/** 첨부 파일 ZIP(file 창에서 여럿 내려받은 것 등) → 안의 이미지 · 영상 · 오디오 · PDF를 풀어 target 항목 아래에.
 *  파일 안에 담아 둔 북마크 · 마크업도 되살려요 (첨부를 하나씩 올릴 때와 같아요) */
async function importFilesZip(file, target) {
  const fd = new FormData(); fd.append('file', file, file.name);
  const r = await postForm('/api/import/files', fd);
  if (r.error) return toast(txt('app.attach.unzip_failed', { error: r.error }), 6000);
  if (!r.files.length) return toast(txt('app.attach.zip_empty'), 5000);
  let marks = 0;
  for (const f of r.files) {
    if (!/\.(pdf|png|jpe?g)$/i.test(f.url)) continue;
    try { marks += await restoreMarksFrom(new File([await (await fetch(f.url)).blob()], f.name), f.url); } catch { /* 북마크 없이 */ }
  }
  await placeTokens(r.files.map((f) => f.markdown), target);
  toast(txt('app.attach.zip_added', { n: r.files.length, v2: marks ? txt('app.attach.zip_marks', { marks }) : '', v3: r.skipped ? txt('app.attach.zip_skipped', { skipped: r.skipped }) : '' }), 4500);
}
/** 압축 파일 카드(zip.js)에 주는 도구 — zip.js가 이 파일을 가져오면 서로 물려서 여기서 줘요 */
const ZIP_APP = { canAttach: (name) => ATTACH_OK.test(name), place: (tokens, target) => placeTokens(tokens, target), unzipAll: (file, target) => importFilesZip(file, target) };
const fileInput = document.getElementById('importfile'); // 모든 파일 선택이 이 입력칸 하나로
let attachTarget = null;
fileInput.onchange = () => { const fs = [...fileInput.files]; fileInput.value = ''; addFiles(fs, attachTarget); attachTarget = null; };
/** 파일 고르는 창을 열어요 — 고른 첨부는 target 항목 아래에 */
function pickAttachFiles(target) { attachTarget = target; fileInput.click(); }
// 끌어다 놓기: 파일을 항목 위에 놓으면 그 항목 아래에(빈 항목이면 그 자리에), 그 밖에 놓으면 지금 화면 맨 아래에 — 글 파일 · 백업은 addFiles가 가져오기로
// 웹페이지에서 끌어온 이미지도 받아요. 브라우저가 파일 없이 주소만 주면 서버가 그 주소에서 내려받아요(/api/upload-url).
let fileOverTimer = 0, dragFromHere = false;
const fileOverOff = () => { clearTimeout(fileOverTimer); document.body.classList.remove('file-over'); };
addEventListener('dragstart', () => { dragFromHere = true; }, true); // 이 화면 안에서 시작한 끌기(글자 · 이미지)는 브라우저 기본 동작 그대로
addEventListener('dragend', () => { dragFromHere = false; }, true);
const dragHasImage = (dt) => !dragFromHere && dt?.types && (dt.types.includes('Files') || dt.types.includes('text/uri-list') || dt.types.includes('text/html'));
addEventListener('dragover', (e) => {
  if (!dragHasImage(e.dataTransfer)) return;
  e.preventDefault(); e.dataTransfer.dropEffect = 'copy';
  document.body.classList.add('file-over');
  clearTimeout(fileOverTimer); fileOverTimer = setTimeout(fileOverOff, 250); // 끌기가 멈추거나 취소(Esc)되면 저절로 사라져요 — 화면이 가려진 채 남지 않게
});
for (const ev of ['dragend', 'mousemove', 'keydown', 'pointerdown', 'blur']) addEventListener(ev, fileOverOff, true);
/** 이름에 확장자가 없거나 낯선 이미지 파일(웹에서 끌어온 것 등)은 형식에 맞는 이름을 붙여요 — 볼 수 있는 이미지 형식일 때만 (.dwg → image/vnd.dwg 같은 건 그대로) */
const nameFile = (f) => {
  const ext = f.type.startsWith('image/') ? (f.type.split('/')[1] || 'png').replace('jpeg', 'jpg').replace(/\+.*/, '') : '';
  if ((f.name && ATTACH_OK.test(f.name)) || !ATTACH_OK.test(`.${ext}`)) return f;
  return new File([f], `${(f.name || txt('app.attach.web_image')).replace(/\.[^.]*$/, '') || txt('app.attach.web_image')}.${ext}`, { type: f.type });
};
/** 끌어온 웹 이미지의 주소들: HTML의 <img src>가 먼저, 없으면 이미지 확장자로 끝나는 링크 */
function droppedImageUrls(dt) {
  const html = dt.getData('text/html');
  if (html) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const srcs = [...doc.querySelectorAll('img')].map((img) => img.getAttribute('src') || '').filter((u) => /^(https?:|data:image\/)/i.test(u));
    if (srcs.length) return [...new Set(srcs)];
  }
  return dt.getData('text/uri-list').split(/\r?\n/).map((u) => u.trim())
    .filter((u) => u && !u.startsWith('#') && /^https?:\/\/[^?#]+\.(png|jpe?g|gif|webp|avif|bmp|heic|heif)([?#]|$)/i.test(u));
}
async function uploadImageUrls(urls, target) {
  await flushAll();
  toast(txt('app.attach.downloading_images', { n: urls.length }), 60000);
  const tokens = [];
  try {
    for (const u of urls) {
      if (u.startsWith('data:')) { // 페이지에 글자로 박혀 있는 이미지는 브라우저에서 바로 파일로
        const b = await (await fetch(u)).blob();
        const file = nameFile(new File([b], txt('app.attach.web_image'), { type: b.type }));
        tokens.push((await uploadFile(file, file.name)).markdown); continue;
      }
      const own = u.match(/^https?:\/\/[^/]+(\/files\/[0-9a-f]{24}\.[a-z0-9]+)$/); // 이 앱의 첨부면 내려받지 않고 그대로
      if (own && new URL(u).origin === location.origin) { tokens.push(txt('app.attach.image_markdown', { v1: own[1] })); continue; }
      const r = await http('/api/upload-url', 'POST', { url: u });
      if (r.error) throw new Error(r.error);
      tokens.push(r.markdown);
    }
  } catch (e) { toast(txt('app.attach.image_failed', { message: e.message }), 5000); if (!tokens.length) return; }
  await placeTokens(tokens, target);
  toast(txt('app.attach.attached_n', { n: tokens.length }));
}
addEventListener('drop', (e) => {
  fileOverOff();
  const dt = e.dataTransfer;
  if (!dragHasImage(dt)) return;
  const id = e.target.closest?.('#tree .row')?.dataset.id, target = id ? +id : null;
  if (dt.files?.length) { e.preventDefault(); addFiles(dt.files, target); return; } // 첨부 · 글 파일 · 백업 모두
  const urls = droppedImageUrls(dt);
  if (urls.length) { e.preventDefault(); uploadImageUrls(urls, target); return; }
  if (!e.target.isContentEditable && !e.target.closest?.('input, textarea')) e.preventDefault(); // 이미지가 아닌 링크 · 글: 입력칸이면 기본대로 글로 들어가고, 그 밖이면 아무 일도 없게(페이지 이동 방지)
});

export { holdImgs, attachEl, attachSig, attachTimers, scheduleAttach, syncAttach, ATTACH_OK, uploadFiles, placeTokens, addFiles, attachTarget, pickAttachFiles, fileOverTimer, dragFromHere, fileOverOff, dragHasImage, nameFile, droppedImageUrls, uploadImageUrls };
