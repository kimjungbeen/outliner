// 파일 내용 찾기 — jump의 '파일 내용' 범위: 글에 붙은 모든 PDF · Word 문서 · 한글 문서 · 파워포인트 · 엑셀의 글과 영상 · 오디오의 자막(MP4 · MOV 안의 글자 자막)을 한 번에 찾아, 고르면 그 파일의 그 자리로
// 압축(.zip)은 안까지: 안의 파일 이름 · 글 파일(.txt · .md …)의 줄 · 안에 든 PDF · Word · 한글 · 파워포인트 · 엑셀의 글. 결과 줄에 '압축 · 이름 › 안의/경로'로 어느 파일인지, 고르면 압축 카드에서 그 파일로 (글 파일은 펼쳐 칠해요)
// 범위를 고른 뒤 파일을 차례로 읽으며(한 번 읽은 파일은 앱이 기억하고 서버에도 남겨요) 읽은 만큼 바로 찾아요. 대소문자 무시 · 띄어쓰기는 몇 칸이든 같게 · 정규식도
// 그림만 있는(스캔한) PDF는 글이 없어서 찾지 못해요. 앱과는 api로만 (api.files.list · pdfText · docText · hwpText · pptxText · sheetText · mediaText · zipText · showPdf · showDoc · showHwp · showPptx · showSheet · showMedia · showZip)
import { escapeRe, findRe } from '/kit/text.js';

const MAX_HITS = 500; // 이보다 많으면 여기서 멈추고 검색어를 좁히도록 안내해요
const KINDS = ['pdf', 'doc', 'hwp', 'pptx', 'sheet', 'zip', 'video', 'audio'];
const KIND_NAME = { pdf: 'PDF', doc: '문서', hwp: '한글', pptx: '슬라이드', sheet: '표', zip: '압축', video: '영상', audio: '오디오' };
const MEDIA = new Set(['video', 'audio']);
const HAS_SUBS = /\.(mp4|m4v|mov|m4a)$/i; // 앱이 안의 자막을 읽을 수 있는 형식

/** 글 한 덩이에서 찾기 → { segs: 강조 조각, n: 찾은 수 } (빈 일치 ^ · a* …는 건너뛰어요) */
function cut(text, re) {
  const segs = []; let last = 0, n = 0;
  for (const m of text.matchAll(re)) {
    if (!m[0]) continue;
    segs.push(text.slice(last, m.index), { hit: m[0] }); last = m.index + m[0].length; n++;
  }
  if (n) segs.push(text.slice(last));
  return { segs: segs.filter((x) => x !== ''), n };
}

export function fileSearch(api) {
  const READ = { pdf: api.files.pdfText, doc: api.files.docText, hwp: api.files.hwpText, pptx: api.files.pptxText, sheet: api.files.sheetText, zip: api.files.zipText, video: api.files.mediaText, audio: api.files.mediaText };
  let files = null, run = null; // files: [{ url, kind, name, node, text }] (읽은 것만 text) · run: 지금 읽는 차례

  /** 첨부 목록에서 글에 붙은 파일만 — 이름은 글에 적힌 이름 [이름](/files/…), 열 자리는 그 파일이 든 첫 항목. 이미 읽은 글은 그대로 */
  async function list() {
    const { files: all = [] } = await api.files.list(), have = new Map((files || []).map((f) => [f.url, f]));
    return all.filter((f) => KINDS.includes(f.kind) && f.ref_count > 0 && (!MEDIA.has(f.kind) || HAS_SUBS.test(f.url))).map((f) => {
      const ref = f.refs[0], m = ref && new RegExp(`\\[([^\\]]*)\\]\\(${escapeRe(f.url)}\\)`).exec(ref.content);
      return { url: f.url, kind: f.kind, name: (m?.[1] || f.name).replace(/\.(pdf|docx|hwpx?|pptx|xlsx|zip|mp4|m4v|mov|m4a)$/i, ''), node: ref?.id ?? null, text: have.get(f.url)?.text ?? null };
    }).sort((a, b) => a.name.localeCompare(b.name, 'ko'));
  }
  /** 찾을 것 → RegExp — 잘못된 정규식이면 오류 글 */
  function needle(q, regex) {
    const t = q.trim();
    if (!t) return null;
    try { return findRe(t, { regex }); } catch (e) { return `정규식 오류: ${e.message}`; }
  }
  /** 한 파일의 결과 줄 — 문단 · 칸 하나가 한 줄. nth: 고르면 파일 안에서도 바로 그 결과로 */
  function* hitsIn(f, re) {
    if (f.kind !== 'zip') return yield* hitsOf(f.kind, f.text, re, { f }, `${KIND_NAME[f.kind]} · ${f.name}`);
    for (const x of f.text) { // 압축: 안의 파일마다 — 이름이 맞으면 한 줄, 그다음 그 파일의 글
      const at = `${KIND_NAME.zip} · ${f.name} › ${x.path}`, base = { f, path: x.path };
      const { segs, n } = cut(x.path, re);
      if (n) yield { fileHit: true, ...base, n, segs, where: `${at} · 파일 이름` };
      if (x.kind !== 'name') yield* hitsOf(x.kind, x.text, re, base, at);
    }
  }
  /** 종류별 글(kind · text)에서 찾은 줄들 — base: 줄에 붙일 것({ f, path }), at: 어느 파일인지 (줄 위에 보여요) */
  function* hitsOf(kind, text, re, base, at) {
    const many = (n) => (n > 1 ? ` · ${n}곳` : '');
    if (kind === 'pdf' || kind === 'hwp' || kind === 'pptx') {
      for (let k = 0; k < text.length; k++) {
        let nth = 0;
        for (const para of text[k].split('\n')) {
          const { segs, n } = cut(para, re);
          if (n) { yield { fileHit: true, ...base, n, segs, nth, page: k + 1, where: `${at} · ${k + 1}${kind === 'pptx' ? '번 슬라이드' : '쪽'}${many(n)}` }; nth += n; }
        }
      }
    } else if (kind === 'doc' || kind === 'text') {
      let nth = 0;
      for (const para of text) {
        const { segs, n } = cut(para, re);
        if (n) { yield { fileHit: true, ...base, n, segs, nth, where: `${at}${many(n)}` }; nth += n; }
      }
    } else if (MEDIA.has(kind)) {
      for (const x of text) {
        const { segs, n } = cut(x.text, re);
        if (n) yield { fileHit: true, ...base, n, segs, t: x.t, where: [at, x.at, x.label].filter(Boolean).join(' · ') };
      }
    } else if (kind === 'sheet') {
      for (const x of text) {
        const { segs, n } = cut(x.t, re);
        if (n) yield { fileHit: true, ...base, n, segs, s: x.s, c: x.c, where: `${at} · ${x.s}!${x.c}` };
      }
    }
  }

  return {
    /** 목록을 받고 파일을 차례로 읽어요 (네 개씩) — 하나 읽을 때마다 onRead() */
    async start(onRead) {
      const me = (run = {});
      files = await list().catch(() => files || []);
      if (run !== me) return;
      onRead();
      let next = 0;
      const worker = async () => {
        while (next < files.length && run === me) {
          const f = files[next++];
          if (f.text) continue;
          f.text = await READ[f.kind](f.url).catch(() => []);
          if (run === me) onRead();
        }
      };
      await Promise.all(Array.from({ length: 4 }, worker));
    },
    stop() { run = null; },
    /** → { items, info } */
    search(q, regex) {
      if (!files) return { items: [], info: '파일 목록을 받는 중…' };
      const re = needle(q, regex);
      if (typeof re === 'string') return { items: [], info: re };
      const read = files.filter((f) => f.text).length, reading = read < files.length ? ` · 파일 ${files.length}개 중 ${read}개 읽음…` : '';
      if (!files.length) return { items: [], info: '글에 붙은 PDF · 문서 · 한글 · 슬라이드 · 표 · 압축 · 영상이 없어요' };
      if (!re) return { items: [], info: `${KINDS.map((k) => [KIND_NAME[k], files.filter((f) => f.kind === k).length]).filter(([, n]) => n).map(([l, n]) => `${l} ${n}개`).join(' · ')}${reading}` };
      const items = []; let count = 0, full = false;
      scan: for (const f of files) {
        if (!f.text) continue;
        for (const h of hitsIn(f, re)) {
          items.push(h); count += h.n;
          if (count >= MAX_HITS) { full = true; break scan; }
        }
      }
      const n = new Set(items.map((h) => h.f)).size;
      return { items, info: items.length ? `${count}${full ? '개 이상' : '개'} · 파일 ${n}개${full ? ` — ${MAX_HITS}개까지만, 검색어를 좁혀 보세요` : ''}${reading}` : `결과 없음${reading}` };
    },
    /** 고른 결과의 그 자리로 */
    open(h, q, regex) {
      const { url, node, kind } = h.f, find = q.trim();
      if (kind === 'zip') return api.files.showZip(url, { node, path: h.path, find, regex });
      if (kind === 'pdf') return api.files.showPdf(url, { node, page: h.page, find, regex, nth: h.nth });
      if (kind === 'doc') return api.files.showDoc(url, { node, find, regex, nth: h.nth });
      if (kind === 'pptx') return api.files.showPptx(url, { node, page: h.page, find, regex, nth: h.nth });
      if (kind === 'hwp') return api.files.showHwp(url, { node, page: h.page, find, regex, nth: h.nth });
      if (MEDIA.has(kind)) return api.files.showMedia(url, { t: h.t });
      return api.files.showSheet(url, { node, s: h.s, c: h.c });
    },
  };
}
