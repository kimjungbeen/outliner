// 이미지 마크업 레이어 — 그린 것(펜 · 형광펜 · 글자 · 기준선 · 재기)을 레이어마다 따로 두어요 (imgview.js 마크업이 써요)
//   레이어 칸: 새 레이어 · 고르기(새로 그리는 것은 고른 레이어로) · 눈(보이기 · 숨기기) · 위로 · 아래로 · 이름 바꾸기 · 지우기
//   내보내기: 레이어를 여러 개 골라요 (처음엔 보이는 레이어)
// 기록(DB 'core' img_ink): 저장한 이미지 주소 → { base: 원본 주소, layers: [{ id, name, hidden?, items: [...] }] }
//   예전 모양 { base, marks: [...] }은 레이어 하나로 읽어요. 레이어마다 기준선은 하나 (imgmeasure.js)
import { mk } from './base.js';
import { askText, modal } from './dialog.js';
import { txt } from './text.js';
import { iconBtn } from './icons.js';

const newId = () => `l${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
/** 새 레이어 (이름이 없으면 '레이어 n' — 있는 이름과 겹치지 않게) */
export function newLayer(layers = [], name = '') {
  let n = 1;
  while (!name && layers.some((L) => L.name === txt('app.imglayers.layer_n', { n }))) n++;
  return { id: newId(), name: name || txt('app.imglayers.layer_n', { n }), items: [] };
}
/** 기록 → 고칠 레이어들 (복사본). 예전 모양(marks)은 레이어 하나로 */
export function readLayers(d) {
  const src = Array.isArray(d?.layers) ? d.layers : Array.isArray(d?.marks) ? [{ name: txt('app.imglayers.markup'), items: d.marks }] : [];
  return JSON.parse(JSON.stringify(src)).filter((L) => L && typeof L === 'object').map((L, i) => ({
    id: typeof L.id === 'string' && L.id ? L.id : newId(), name: String(L.name || txt('app.imglayers.layer_n', { n: i + 1 })),
    ...(L.hidden ? { hidden: true } : {}), items: Array.isArray(L.items) ? L.items.filter((m) => m && typeof m === 'object') : [],
  }));
}
/** 그린 것이 하나라도 있나 (hiddenToo: 숨긴 레이어까지) */
export const hasItems = (layers, hiddenToo = true) => layers.some((L) => (hiddenToo || !L.hidden) && L.items.length);

/** 레이어 칸. get(): { layers, cur } · pick(i): 고르기 · change(fn): 바꾸기 (되돌리기 · 다시 그리기를 맡아요) · refocus(): 창으로 커서
 *  → { el, paint } — 목록은 위 레이어가 먼저 (위에 있을수록 나중에 그려요) */
export function layerPanel({ get, pick, change, refocus }) {
  const el = mk('div', 'att-pdfmarks imgview-layers'); el.hidden = true;
  const head = mk('div', 'imgview-layhead'), title = mk('span', 'imgview-laytitle'); title.textContent = txt('app.imglayers.title');
  const addB = iconBtn('plus', txt('app.imglayers.add'));
  head.append(title, addB);
  const list = mk('ul', 'imgview-laylist'); list.setAttribute('role', 'listbox'); list.setAttribute('aria-label', txt('app.imglayers.title'));
  const acts = mk('div', 'imgview-layacts');
  const upB = iconBtn('up', txt('app.imglayers.up')), downB = iconBtn('down', txt('app.imglayers.down')), renB = iconBtn('edit', txt('app.imglayers.rename')), delB = iconBtn('del', txt('app.imglayers.remove'));
  acts.append(upB, downB, renB, delB);
  el.append(head, list, acts);
  const cur = () => get().layers[get().cur];
  async function rename(i) {
    const L = get().layers[i]; if (!L) return;
    const ans = await askText(txt('app.imglayers.rename'), L.name, [{ label: txt('common.cancel'), value: null }, { label: txt('app.imglayers.ok'), value: 'ok', primary: true }], '', { select: true, line: true });
    refocus();
    if (ans?.text && ans.text !== L.name) change(() => { L.name = ans.text; });
  }
  function move(dir) {
    const { layers, cur: i } = get(), j = i + dir;
    if (j < 0 || j >= layers.length) return;
    change(() => { [layers[i], layers[j]] = [layers[j], layers[i]]; pick(j, true); });
  }
  addB.onclick = () => { change(() => { const { layers } = get(); layers.push(newLayer(layers)); pick(layers.length - 1, true); }); refocus(); };
  upB.onclick = () => { move(1); refocus(); };
  downB.onclick = () => { move(-1); refocus(); };
  renB.onclick = () => rename(get().cur);
  delB.onclick = () => {
    change(() => {
      const { layers, cur: i } = get();
      layers.splice(i, 1);
      if (!layers.length) layers.push(newLayer(layers)); // 레이어는 늘 하나 이상
      pick(Math.min(i, layers.length - 1), true);
    });
    refocus();
  };
  function paint() {
    const { layers, cur: ci } = get();
    list.replaceChildren(...layers.map((L, i) => {
      const li = mk('li', 'imgview-layer'); li.setAttribute('role', 'option'); li.setAttribute('aria-selected', i === ci); li.dataset.i = i;
      if (L.hidden) li.classList.add('off');
      const eye = iconBtn(L.hidden ? 'eyeOff' : 'eye', L.hidden ? txt('app.imglayers.show') : txt('app.imglayers.hide'));
      eye.classList.add('imgview-layeye');
      eye.onclick = (e) => { e.stopPropagation(); change(() => { if (L.hidden) delete L.hidden; else L.hidden = true; }); refocus(); };
      const name = mk('span', 'imgview-layname'); name.textContent = L.name; name.title = L.name;
      const n = mk('span', 'imgview-laycount'); n.textContent = L.items.length || '';
      li.append(eye, name, n);
      li.onclick = () => { if (i !== get().cur) pick(i); refocus(); };
      li.ondblclick = (e) => { e.preventDefault(); rename(i); };
      return li;
    }).reverse());
    upB.disabled = ci >= layers.length - 1; downB.disabled = ci <= 0; delB.disabled = !cur();
  }
  return { el, paint };
}

/** 내보낼 레이어 고르기 → 고른 레이어 id들 (취소 = null). 처음엔 보이는 레이어를 골라 둬요 */
export async function askLayers(layers) {
  const boxes = [];
  const body = () => {
    const wrap = mk('div', 'imgview-exportlist');
    const p = mk('p', 'pdf-sub'); p.textContent = txt('app.imglayers.export_help');
    wrap.append(p);
    const all = mk('label', 'imgview-exportrow all'), allC = mk('input'); allC.type = 'checkbox';
    const sync = () => { const on = boxes.filter((b) => b.checked).length; allC.checked = on === boxes.length; allC.indeterminate = on > 0 && on < boxes.length; };
    allC.onchange = () => { for (const b of boxes) b.checked = allC.checked; sync(); };
    all.append(allC, txt('app.imglayers.all'));
    wrap.append(all);
    for (const L of [...layers].reverse()) {
      const row = mk('label', 'imgview-exportrow'), c = mk('input'); c.type = 'checkbox'; c.checked = !L.hidden; c.value = L.id; c.onchange = sync;
      const n = mk('span', 'imgview-laycount'); n.textContent = L.items.length ? txt('app.imglayers.items', { n: L.items.length }) : txt('app.imglayers.empty');
      row.append(c, L.name, n); boxes.push(c); wrap.append(row);
    }
    sync();
    return wrap;
  };
  const v = await modal({ title: txt('app.imglayers.export_title'), body, cls: 'imgview-exportdlg', buttons: [{ label: txt('common.cancel'), value: null }, { label: txt('app.imglayers.export'), value: 'ok', primary: true }] });
  return v === 'ok' ? boxes.filter((b) => b.checked).map((b) => b.value) : null;
}
