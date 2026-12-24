// 첨부 파일 받고 · 올리기 — 보기(PDF · 문서 · 표 · 한글 · 슬라이드 · 압축 · 이미지)가 같이 써요
//   첨부는 내용이 바뀌지 않아요: 고치면 새 첨부로 올리고, 그 항목 글의 주소를 새 주소로 바꿔요 (원래 파일은 첨부 관리에서 지울 수 있어요)
import { postForm, state } from './base.js';
import { updateNode } from './data.js';
import { txt } from './text.js';

/** 첨부 내용 받기 → Response (.blob() · .arrayBuffer() …). 없는 파일이면 예외 */
export async function fetchFile(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(txt('app.attach.file_status', { status: r.status }));
  return r;
}

/** 파일 하나 올리기 → { name, url, markdown } (안 되면 예외) */
export async function uploadFile(blob, name) {
  const fd = new FormData(); fd.append('file', blob, name);
  const r = await postForm('/api/upload', fd);
  if (r.error) throw new Error(r.error);
  return r;
}
/** 이름에 확장자 붙이기 — 글에 적힌 이름에는 없을 수 있어요. ext: 'docx' · drop: 떼어 낼 확장자 (기본: 같은 것) */
export const withExt = (name, ext, drop = new RegExp(`\\.${ext}$`, 'i')) => `${name.replace(drop, '')}.${ext}`;

/** 보기 카드가 든 항목 → 항목 | undefined. 항목 아래 첨부가 아니면 제목 아래 첨부(들어와 있는 항목) */
export const nodeOfCard = (card) => state.nodes.get(+(card.closest('.node')?.querySelector(':scope > .row')?.dataset.id ?? state.zoom));
/** 항목 글의 첨부 주소를 from → to로 */
export const swapFile = (n, from, to) => updateNode(n.id, { content: n.content.split(from).join(to) });
