// 앱 조립: 나뉜 모듈을 잇고(hooks) 플러그인 API에 줄 것(core)을 묶어요. 일은 각 모듈에 있어요
import { http, isMac, state, toast } from './base.js';
import { ck, create, flushAll, kidNodes, PAGE, read, refresh, setHooks, showChanged, updateNode } from './data.js';
import { applyHeading, applyMd, fmtBar, headingOf, hlSet, mdWrapped, selOffsets } from './format.js';

import { printHtml } from './print.js';
import { undoClear, undoPush } from './history.js';
import { leaveText, paintSel, topSelected, visibleIds } from './select.js';
import { textElOf } from './paint.js';
import { afterDraw, showUpTo, loadZoom, openAppLink, redraw, render, settleFlash, setZoom, showDoc, showHwp, showPdf, showPptx, showSheet, showZip, zoomTo } from './render.js';
import { moveNodes, onInput, onPaste } from './edit.js';
import { duplicateNode, onKey, openCmds } from './keyboard.js';
import { onBulletDown } from './drag.js';
import { exportUrl, importDbFile, importOutlineFile } from './transfer.js';
import { txt } from './text.js';
import { LINK_ICON } from './icons.js';

// ---- 플러그인 API ----
/** id 아래 모든 하위 항목을 불러와요 → { count, truncated } (화면은 그대로) */
async function loadSubtree(id = state.zoom) {
  const r = await read('subtree', { root: ck(id) });
  const walk = (pid) => { const c = state.ch.get(pid); if (c) for (const cid of c.ids) { walk(cid); state.nodes.delete(cid); } state.ch.delete(pid); };
  if (id !== state.zoom) walk(id); // 옛 값 정리 (화면 자체는 그대로 둬요)
  const byParent = new Map();
  for (const n of r.nodes.sort((a, b) => a.position - b.position)) {
    const { position, ...node } = n;
    void position;
    const o = state.nodes.get(node.id);
    if (o) Object.assign(o, node); else state.nodes.set(node.id, node);
    if (!byParent.has(node.parent_id)) byParent.set(node.parent_id, []);
    byParent.get(node.parent_id).push(node.id);
  }
  for (const [pid, ids] of byParent) {
    const old = state.ch.get(pid);
    state.ch.set(pid, { ids, total: ids.length, show: Math.max(PAGE, old?.show ?? 0) });
  }
  if (r.truncated) toast(txt('app.app.partial_load'));
  return { count: r.nodes.length, truncated: r.truncated };
}
// 플러그인 API(api.js)가 쓰는 앱 안쪽 — 플러그인은 이걸 직접 만지지 못하고, api.js가 묶어서 api.* 로만 내줘요
const core = {
  get isMac() { return isMac; }, get LINK_ICON() { return LINK_ICON; },
  kidNodes, loadSubtree, showUpTo, create, updateNode, showChanged, moveNodes, duplicateNode, visibleIds, leaveText, paintSel, zoomTo, afterDraw, refresh, flushAll, topSelected, exportUrl,
  undoClear, undoPush, printHtml, openCmds, showPdf, showDoc, showHwp, showPptx, showSheet, showZip, textElOf, fmtBar, selOffsets, applyMd, mdWrapped, applyHeading, headingOf, hlSet,
};
setHooks({ reload: loadZoom, redraw, render, afterDraw, setZoom, settleFlash, openLink: openAppLink, importDbFile, importOutlineFile, onBulletDown, onInput, onKey, onPaste, openCmds });

export { core, openAppLink };
