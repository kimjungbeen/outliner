// 첨부에서 꺼낸 글 기억하기 — PDF · 문서 · 표 · 한글 · 슬라이드 · 압축 · 자막이 같이 써요 (jump의 '파일 내용' · AI가 읽어요)
//   const pdfText = fileText(async (url) => ['1쪽 글', …]);   → pdfText(주소) → Promise<같은 모양>
//   서버에 꺼내 둔 글이 있으면 그걸로, 없을 때만 read로 읽고 서버에 남겨요 → 다음부터 · 다른 기기도 바로. 첨부는 내용이 바뀌지 않아서(고치면 새 주소) 한 번이면 돼요
//   압축 안의 파일(blob: 주소 — zip.js가 잠깐 만들어요)은 첨부가 아니라서 서버에 남기지도 기억하지도 않아요
import { http } from './base.js';
import { cached } from './kit/async.js';

export const isBlob = (url) => url.startsWith('blob:');

/** read(url, …): 파일에서 글 꺼내기 → 조각들 · pack / unpack: 조각 ↔ 서버에 남길 글 (조각이 글이 아닐 때) */
export function fileText(read, { pack = null, unpack = null } = {}) {
  const texts = cached(async (url, ...more) => {
    const api = `/api/file-text/${encodeURIComponent(url.split('/').pop())}`;
    const saved = await http(api).catch(() => null);
    if (Array.isArray(saved?.pages)) return unpack ? saved.pages.map((x) => unpack(JSON.parse(x))) : saved.pages;
    const out = await read(url, ...more);
    http(api, 'PUT', { pages: pack ? out.map((x) => JSON.stringify(pack(x))) : out }).catch(() => {}); // 남기지 못해도 이번에는 그대로 써요
    return out;
  });
  return (url, ...more) => (isBlob(url) ? Promise.resolve(read(url, ...more)) : texts.get(url, ...more));
}
