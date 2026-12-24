// 앱 아이콘을 한 곳에 — 코드에서는 이름으로 불러요
//   icon('copy')                 → <svg> 글 (innerHTML에 넣기)
//   iconBtn('copy', 설명)         → 아이콘 단추 (설명은 툴팁 · 화면 읽기 프로그램용)
//   setIcon(단추, 'check', 설명)  → 있는 단추를 아이콘 단추로
// 새 아이콘은 ICONS에 16×16 선 그림(path)으로 더하면 돼요. 글자색을 따라가요.
import { mk } from './base.js';

const svg = (d, size = 16) => `<svg viewBox="0 0 16 16" width="${size}" height="${size}" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;

/** 선 아이콘 (16px · 선 굵기 1.6) */
export const ICONS = Object.fromEntries(Object.entries({
  prev: '<path d="M10 3.5 5.5 8l4.5 4.5"/>',
  next: '<path d="M6 3.5 10.5 8 6 12.5"/>',
  fitW: '<rect x="1.8" y="3" width="12.4" height="10" rx="1.6"/><path d="M4.8 8h6.4M4.8 8l1.7-1.7M4.8 8l1.7 1.7M11.2 8 9.5 6.3M11.2 8l-1.7 1.7"/>',
  fitH: '<rect x="3" y="1.8" width="10" height="12.4" rx="1.6"/><path d="M8 4.8v6.4M8 4.8 6.3 6.5M8 4.8l1.7 1.7M8 11.2 6.3 9.5M8 11.2l1.7-1.7"/>',
  edit: '<path d="M10.3 3.2 12.8 5.7 6 12.5l-3.1.6.6-3.1z"/><path d="M8.8 4.7l2.5 2.5"/>',
  split: '<rect x="2" y="3" width="12" height="10" rx="1.5"/><path d="M9.5 3v10"/>',
  pop: '<rect x="2" y="3" width="12" height="10" rx="1.5"/><rect x="7.5" y="7.5" width="4.5" height="3.5" rx=".6"/>',
  inline: '<rect x="2" y="3" width="12" height="10" rx="1.5"/><path d="M4.5 6.5h7M4.5 9.5h4.5"/>',
  full: '<path d="M2.5 6V2.5H6M10 2.5h3.5V6M13.5 10v3.5H10M6 13.5H2.5V10"/>',
  unfull: '<path d="M6 2.5V6H2.5M13.5 6H10V2.5M10 13.5V10h3.5M2.5 10H6v3.5"/>',
  fold: '<path d="M3.5 10 8 5.5l4.5 4.5"/>',
  unfold: '<path d="M3.5 6 8 10.5 12.5 6"/>',
  hl: '<path d="m9.6 2.8 3.6 3.6-5.3 5.3H4.3V8.1z"/><path d="M2.5 14h11"/>',
  note: '<path d="M3 2.5h10v7.5l-3.5 3.5H3z"/><path d="M13 10H9.5v3.5M5.5 5.5h5M5.5 8h3"/>',
  pen: '<path d="M2.5 13.5c1.5-.3 2.6-1 3.4-1.8l6.6-6.6a1.4 1.4 0 0 0-2-2L3.9 9.7c-.8.8-1.5 1.9-1.4 3.8z"/><path d="M9.3 4.3l2 2"/>',
  text: '<path d="M3 4V2.8h10V4M8 2.8v10.4M6 13.2h4"/>',
  rotate: '<path d="M12.8 7.2A5 5 0 1 1 11 3.9"/><path d="M11.3 1.6v2.6h-2.6"/>',
  up: '<path d="M8 13V3.5M4 7.5l4-4 4 4"/>',
  down: '<path d="M8 3v9.5M4 8.5l4 4 4-4"/>',
  del: '<path d="M3 4.5h10M6.5 4.5V3.2c0-.4.3-.7.7-.7h1.6c.4 0 .7.3.7.7v1.3M4.3 4.5l.6 8.2c0 .7.6 1.3 1.3 1.3h3.6c.7 0 1.3-.6 1.3-1.3l.6-8.2"/>',
  merge: '<path d="M6 2.2h6.2a1 1 0 0 1 1 1v8.3"/><rect x="2.8" y="4.6" width="8" height="9.6" rx="1"/><path d="M6.8 6.8v4.6M4.9 9.6l1.9 1.9 1.9-1.9"/>',
  undo: '<path d="M5.5 3.5 2.8 6.2l2.7 2.7"/><path d="M2.8 6.2h6.7a3.6 3.6 0 0 1 0 7.2H6"/>',
  redo: '<path d="M10.5 3.5l2.7 2.7-2.7 2.7"/><path d="M13.2 6.2H6.5a3.6 3.6 0 0 0 0 7.2H10"/>',
  filter: '<path d="M2.5 3h11L9.2 8.2v4.3l-2.4 1.2V8.2z"/>',
  find: '<circle cx="7" cy="7" r="4.5"/><path d="m10.3 10.3 3.2 3.2"/>',
  zin: '<circle cx="7" cy="7" r="4.5"/><path d="m10.3 10.3 3.2 3.2M5 7h4M7 5v4"/>',
  zout: '<circle cx="7" cy="7" r="4.5"/><path d="m10.3 10.3 3.2 3.2M5 7h4"/>',
  fit: '<rect x="2" y="2.5" width="12" height="11" rx="1.6"/><path d="M5 6.5V5h1.5M11 6.5V5H9.5M5 9.5V11h1.5M11 9.5V11H9.5"/>',
  link: '<path d="M6.8 9.2a3 3 0 0 0 4.2 0l2-2a3 3 0 0 0-4.2-4.2l-.9.9M9.2 6.8a3 3 0 0 0-4.2 0l-2 2a3 3 0 0 0 4.2 4.2l.9-.9"/>',
  copy: '<rect x="5.5" y="5.5" width="8" height="8" rx="1.5"/><path d="M10.5 5.5V4a1.5 1.5 0 0 0-1.5-1.5H4A1.5 1.5 0 0 0 2.5 4v5A1.5 1.5 0 0 0 4 10.5h1.5"/>',
  check: '<path d="M3 8.5l3.2 3L13 4.5"/>',
  open: '<path d="M9 2.5h4.5V7M13.5 2.5 7.5 8.5M11.5 9.5v3a1 1 0 0 1-1 1h-7a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1h3"/>',
  close: '<path d="M4 4l8 8M12 4l-8 8"/>',
  erase: '<path d="M6 13.5h7.5M3.2 9.9 9.6 3.5a1.4 1.4 0 0 1 2 0l2 2a1.4 1.4 0 0 1 0 2L8 13.1a1.4 1.4 0 0 1-2 0L3.2 11.9a1.4 1.4 0 0 1 0-2z"/><path d="M6.4 6.7l4 4"/>',
  mark: '<path d="M4.5 2.5h7v11L8 10.8 4.5 13.5z"/>',
  download: '<path d="M8 2.5v8M4.8 7.5 8 10.7l3.2-3.2M3 13.5h10"/>',
  play: '<path d="M5 3.2v9.6L12.6 8z"/>',
  pause: '<path d="M5.5 3.5v9M10.5 3.5v9"/>',
  stop: '<rect x="4" y="4" width="8" height="8" rx="1.2"/>',
  refresh: '<path d="M13 8a5 5 0 1 1-1.5-3.6"/><path d="M11.8 1.8v2.8H9"/>',
  send: '<path d="M2.5 7.6 13.5 2.5 9.6 13.5 7.4 8.6z"/><path d="M7.4 8.6 13.5 2.5"/>',
  attach: '<path d="M12.2 7.4 7.7 11.9a2.6 2.6 0 0 1-3.7-3.7l5-5a1.8 1.8 0 0 1 2.5 2.5l-4.8 4.8a.9.9 0 0 1-1.3-1.3l4.4-4.4"/>',
  settings: '<path d="M2.5 4.5h6M11.5 4.5h2M2.5 11.5h2M7.5 11.5h6"/><circle cx="10" cy="4.5" r="1.5"/><circle cx="6" cy="11.5" r="1.5"/>',
  folder: '<path d="M2 4.5a1 1 0 0 1 1-1h3.2l1.4 1.5H13a1 1 0 0 1 1 1V12a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1z"/>',
  cloud: '<path d="M4.6 12.5a2.9 2.9 0 0 1-.4-5.8 4 4 0 0 1 7.7.9 2.5 2.5 0 0 1-.4 4.9z"/>',
  home: '<path d="M2.5 7.5 8 3l5.5 4.5M4 6.5V13h3V9.5h2V13h3V6.5"/>',
  file: '<path d="M4 1.8h5l3.5 3.5v8.9H4z"/><path d="M9 1.8v3.5h3.5"/>',
  zip: '<rect x="2" y="3" width="12" height="3.2" rx=".8"/><path d="M3 6.2V13h10V6.2M6.5 9h3"/>',
  clean: '<path d="M10.8 2.5 8.2 7.4M3.5 9.2l4.7-1.8 2.2 2.1-1.4 4H4.2z"/><path d="M6.2 13.5l.8-2.6"/>',
  insert: '<path d="M2.5 4h11M2.5 7.5h6.5M11.5 9.3v4.4M9.3 11.5h4.4"/>',
  save: '<path d="M3 2.5h8l2.5 2.5v8.5H3z"/><path d="M5.5 2.5v3h4.5v-3M5.5 13.5V9.5h5v4"/>',
  ruler: '<path d="M2.2 10.6 10.6 2.2l3.2 3.2-8.4 8.4z"/><path d="M4.6 8.2l1.4 1.4M6.6 6.2l1.4 1.4M8.6 4.2l1.4 1.4"/>',
  camera: '<path d="M2.5 5.5a1 1 0 0 1 1-1h1.8l1-1.5h3.4l1 1.5h1.8a1 1 0 0 1 1 1V12a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1z"/><circle cx="8" cy="8.6" r="2.3"/>',
  pageAdd: '<rect x="3.2" y="1.8" width="9.6" height="12.4" rx="1" stroke-dasharray="2.2 1.5"/><path d="M8 5.6v4.8M5.6 8h4.8"/>',
  markAdd: '<rect x="2" y="3.5" width="12" height="9" rx="1.2" stroke-dasharray="2.2 1.6"/><path d="M8 6v4M6 8h4"/>',
  chevUp: '<path d="M4 10l4-4 4 4"/>',
  chevDown: '<path d="M4 6l4 4 4-4"/>',
  regex: '<path d="M3.5 3.5c-1 1.2-1.5 2.8-1.5 4.5s.5 3.3 1.5 4.5M12.5 3.5c1 1.2 1.5 2.8 1.5 4.5s-.5 3.3-1.5 4.5"/><path d="M9.2 4.5v4M7.5 5.5l3.4 2M7.5 7.5l3.4-2"/><circle cx="6" cy="11" r=".6" fill="currentColor"/>',
  all: '<rect x="2.5" y="2.5" width="4.5" height="4.5" rx="1"/><rect x="9" y="2.5" width="4.5" height="4.5" rx="1"/><rect x="2.5" y="9" width="4.5" height="4.5" rx="1"/><rect x="9" y="9" width="4.5" height="4.5" rx="1"/>',
  plus: '<path d="M8 3v10M3 8h10"/>',
  crop: '<path d="M4.5 1.5v10h10M1.5 4.5h10v10"/>',
  compare: '<rect x="2" y="3" width="12" height="10" rx="1.5"/><path d="M8 1.5v13"/><path d="M8 3h4.5A1.5 1.5 0 0 1 14 4.5v7a1.5 1.5 0 0 1-1.5 1.5H8z" fill="currentColor" stroke="none"/>',
  export: '<path d="M8 10V2.5M4.8 5.7 8 2.5l3.2 3.2"/><path d="M3 9v3.5a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1V9"/>',
  picker: '<path d="M9.6 3.4 12.6 6.4M11 2a1.4 1.4 0 0 1 2 0l1 1a1.4 1.4 0 0 1 0 2l-1.4 1.4-3-3z"/><path d="M10.2 5.8 4.4 11.6 3 13l-.6-.6L3.8 11l5.8-5.8"/>',
  rotL: '<path d="M3.2 7.2A5 5 0 1 0 5 3.9"/><path d="M4.7 1.6v2.6h2.6"/>',
  eye: '<path d="M1.5 8s2.4-4.5 6.5-4.5S14.5 8 14.5 8 12.1 12.5 8 12.5 1.5 8 1.5 8z"/><circle cx="8" cy="8" r="2"/>',
  eyeOff: '<path d="M1.5 8s2.4-4.5 6.5-4.5S14.5 8 14.5 8 12.1 12.5 8 12.5 1.5 8 1.5 8z" opacity=".45"/><path d="M2.5 13.5 13.5 2.5"/>',
  layers: '<path d="M8 2 14 5.2 8 8.4 2 5.2z"/><path d="M2 8l6 3.2L14 8M2 10.8 8 14l6-3.2"/>',
  refLine: '<path d="M3 11.5 13 4.5"/><path d="M1.8 9.8l2.4 3.4M11.8 2.8l2.4 3.4"/>',
  flipH: '<path d="M8 1.5v13" stroke-dasharray="1.6 1.6"/><path d="M6 4 2 12h4zM10 4l4 8h-4z"/>',
}).map(([k, d]) => [k, svg(d)]));

/** 링크 표시 (14px — 글 사이에 넣는 것) */
export const LINK_ICON = svg('<path d="M6.8 9.2a3 3 0 0 0 4.2 0l2-2a3 3 0 0 0-4.2-4.2l-.9.9M9.2 6.8a3 3 0 0 0-4.2 0l-2 2a3 3 0 0 0 4.2 4.2l.9-.9"/>', 14);

/** 항목 접기 · 펼치기 꺾쇠 (10px) */
export const CARET = '<svg viewBox="0 0 10 10" width="10" height="10" aria-hidden="true"><path d="M2 3.5 5 6.5 8 3.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';

// 미디어 조작부 아이콘 — icon('media.play')처럼 불러요 (선 굵기 1.5 · 재생 같은 것은 채운 모양)
export const MSVG = (d, fill = false) => `<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" ${fill ? 'fill="currentColor"' : 'fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"'}>${d}</svg>`;
export const MEDIA_ICONS = {
  play: MSVG('<path d="M5 3.5v9l7-4.5z"/>', true),
  pause: MSVG('<path d="M5 3.5h2v9H5zM9 3.5h2v9H9z"/>', true),
  prev: MSVG('<path d="M4 3.5v9M12.5 3.5v9L6 8z"/>', true),
  next: MSVG('<path d="M12 3.5v9M3.5 3.5v9L10 8z"/>', true),
  shuffle: MSVG('<path d="M2.5 4.5h2.2c1.2 0 2.3.6 3 1.6l1.6 2.3c.7 1 1.8 1.6 3 1.6h1.2M2.5 11.5h2.2c1.2 0 2.3-.6 3-1.6M10 5.6c.6-.7 1.4-1.1 2.3-1.1h1.2M12 2.8l1.7 1.7L12 6.2M12 8.3l1.7 1.7-1.7 1.7"/>'),
  repeat: MSVG('<path d="M3 7V6a2 2 0 0 1 2-2h7.5M10.5 2l2 2-2 2M13 9v1a2 2 0 0 1-2 2H3.5M5.5 14l-2-2 2-2"/>'),
  repeatOne: MSVG('<path d="M3 7V6a2 2 0 0 1 2-2h7.5M10.5 2l2 2-2 2M13 9v1a2 2 0 0 1-2 2H3.5M5.5 14l-2-2 2-2"/><path d="M7.4 7.2 8.5 6.5v3.6" stroke-width="1.3"/>'),
  close: MSVG('<path d="M4 4l8 8M12 4l-8 8"/>'),
  mini: MSVG('<path d="M4 6l4 4 4-4"/>'),
  expand: MSVG('<path d="M4 10l4-4 4 4"/>'),
  full: MSVG('<path d="M2.5 6V2.5H6M10 2.5h3.5V6M13.5 10v3.5H10M6 13.5H2.5V10"/>'),
  camera: MSVG('<path d="M2.5 5.5a1 1 0 0 1 1-1h1.8l1-1.5h3.4l1 1.5h1.8a1 1 0 0 1 1 1V12a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1z"/><circle cx="8" cy="8.6" r="2.3"/>'),
  download: MSVG('<path d="M8 2.5v8M4.8 7.5 8 10.7l3.2-3.2M3 13.5h10"/>'),
  queue: MSVG('<path d="M2.5 4h11M2.5 8h11M2.5 12h6.5M11.5 10.2v3.6l3-1.8z"/>'),
  toBar: MSVG('<rect x="1.75" y="2.75" width="12.5" height="10.5" rx="1.5"/><rect x="8" y="8" width="4.5" height="3.5" rx=".6" fill="currentColor" stroke="none"/>'),
  mark: MSVG('<path d="M4.5 2.5h7v11L8 10.8 4.5 13.5z"/>'),
  toNode: MSVG('<rect x="1.75" y="2.75" width="12.5" height="10.5" rx="1.5"/><path d="M5.5 5.5h4v4M9.5 5.5 5 10"/>'),
};

/** 이름 → <svg> 글 ('' = 없는 이름). size로 크기(px)를 바꿔요
 *  이름: ICONS의 이름 · 'link' · 'bookmark'(= mark) · 'caret' · 'media.<이름>'(MEDIA_ICONS: media.play …) */
export function icon(name, size) {
  const s = name === 'link' ? LINK_ICON : name === 'caret' ? CARET
    : name?.startsWith?.('media.') ? MEDIA_ICONS[name.slice(6)] : ICONS[name === 'bookmark' ? 'mark' : name];
  if (!s) return '';
  return size ? s.replace(/width="\d+" height="\d+"/, `width="${size}" height="${size}"`) : s;
}

/** 쓸 수 있는 아이콘 이름 전부 */
export const iconNames = () => [...Object.keys(ICONS), 'link', 'bookmark', 'caret', ...Object.keys(MEDIA_ICONS).map((k) => `media.${k}`)];

/** 있는 단추를 아이콘 단추로: 글자 대신 아이콘, 설명은 툴팁(title)과 aria-label로 */
export function setIcon(b, name, label) {
  b.innerHTML = icon(name); b.classList.add(b.classList.contains('att-btn') ? 'att-ico' : 'ico');
  if (label != null) { b.title = label; b.setAttribute('aria-label', label); }
  return b;
}

/** 아이콘 단추 만들기 (보기 도구 막대의 att-btn 모양) */
export function iconBtn(name, label, tag = 'button') {
  const b = mk(tag, 'att-btn att-ico');
  if (tag === 'button') b.type = 'button';
  b.innerHTML = icon(name); b.title = label; b.setAttribute('aria-label', label);
  return b;
}
