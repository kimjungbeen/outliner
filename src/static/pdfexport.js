// PDF 내보내기: 옵션에 맞춘 인쇄용 HTML 문서 만들기 (화면과 무관한 순수 함수 — export 플러그인이 api로 써요)
import { escapeHtml as esc } from './kit/text.js';
import { FILE_RE, fileKind } from './lib.js';
import { HL_COLOR_RE, hlDark, hlHex, mdImages, mdLinks } from './markdown.js';
import { txt } from './text.js';

export const PDF_DEFAULTS = {
  paper: 'A4', orient: 'portrait', margin: 20, font: 'sans', fontPt: 11, lineH: 1.5, indent: 8, gap: 1.2,
  bullet: 'disc', headings: 0, title: '', pageNum: true, images: true, skipEmpty: true, color: false, markdown: true, addNode: false,
};
const FONTS = {
  sans: '"Apple SD Gothic Neo","Malgun Gothic","Noto Sans KR","Noto Sans CJK KR",system-ui,-apple-system,"Segoe UI",sans-serif',
  serif: '"Noto Serif KR","Noto Serif CJK KR","AppleMyungjo","Batang",Georgia,"Times New Roman",serif',
  mono: 'ui-monospace,SFMono-Regular,Menlo,Consolas,"D2Coding","Noto Sans Mono CJK KR",monospace',
};
/** 마크다운 글자 서식 → HTML (이미 HTML 이스케이프하기 전의 글). `코드` 안은 그대로 두고, 나머지에서
 *  **굵게** · __굵게__ · *기울임* · _기울임_ · ~~취소선~~ · ==형광펜== 을 바꿔요. 짝이 안 맞는 기호는 글자 그대로. */
export function mdInline(text) {
  let out = '';
  for (const [i, part] of String(text).split(/(`[^`\n]+`)/).entries()) {
    if (i % 2) { out += `<code>${esc(part.slice(1, -1))}</code>`; continue; }
    out += esc(part)
      .replace(/\*\*(?=\S)(.+?)(?<=\S)\*\*/gu, '<b>$1</b>')
      .replace(/(?<![\p{L}\p{N}_])__(?=\S)(.+?)(?<=\S)__(?![\p{L}\p{N}_])/gu, '<b>$1</b>')
      .replace(/(?<![*\p{L}\p{N}])\*(?=[^\s*])(.+?)(?<=[^\s*])\*(?![*\p{L}\p{N}])/gu, '<i>$1</i>')
      .replace(/(?<![\p{L}\p{N}_])_(?=[^\s_])(.+?)(?<=[^\s_])_(?![\p{L}\p{N}_])/gu, '<i>$1</i>')
      .replace(/~~(?=\S)(.+?)(?<=\S)~~/g, '<s>$1</s>')
      .replace(/==(?=\S)(.+?)(?<=\S)==/g, (_, x) => {
        const c = HL_COLOR_RE.exec(x), hex = hlHex(c ? c[1] : 'yellow');
        return `<mark style="background:${hex}${hlDark(hex) ? ';color:#fff' : ''}">${c ? x.slice(c[0].length) : x}</mark>`;
      });
  }
  return out;
}
/** 항목 한 줄의 마크다운 블록 표시: "# 제목"(1~6) · "> 인용" · "---" 구분선 · "[ ] / [x] 할 일" → {kind, level, text} */
export function mdBlock(content) {
  const c = String(content);
  if (c.includes('\n')) return { kind: 'p', text: c };
  let m;
  if ((m = /^(#{1,6})\s+(.*)$/.exec(c))) return { kind: 'h', level: m[1].length, text: m[2] };
  if ((m = /^>\s?(.*)$/.exec(c))) return { kind: 'quote', text: m[1] };
  if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(c)) return { kind: 'hr', text: '' };
  if ((m = /^(?:[-*+]\s+)?\[([ xX])\]\s+(.*)$/.exec(c))) return { kind: 'p', text: `${m[1] === ' ' ? '☐' : '☑'} ${m[2]}` };
  return { kind: 'p', text: c };
}
/** items: [{content, children:[…]}] (내보내기 JSON 그대로). 반환: 완성된 HTML 문서 문자열 */
export function buildPdfHtml(items, o = {}) {
  o = { ...PDF_DEFAULTS, ...o };
  const num = (v, d, lo, hi) => Math.min(hi, Math.max(lo, Number.isFinite(+v) ? +v : d));
  const margin = num(o.margin, 20, 0, 60), fontPt = num(o.fontPt, 11, 6, 40), lineH = num(o.lineH, 1.5, 1, 3), indent = num(o.indent, 8, 0, 30), gap = num(o.gap, 1.2, 0, 10);
  const paper = ['A4', 'A3', 'A5', 'Letter', 'Legal'].includes(o.paper) ? o.paper : 'A4';
  const orient = o.orient === 'landscape' ? 'landscape' : 'portrait';
  const headings = Math.round(num(o.headings, 0, 0, 6)); // 위에서부터 몇 단계를 제목(h1 ~ h6)으로 강조할지
  const lines = [];
  const inl = o.markdown ? mdInline : esc; // 마크다운 서식을 켜면 **굵게** 등을 서식으로
  const links = (t) => { // 글자 조각: [글자](주소)는 링크로, 나머지는 안전하게
    let o2 = '', at = 0;
    for (const l of mdLinks(t)) { o2 += inl(t.slice(at, l.index)) + `<a href="${esc(l.url)}">${inl(l.label)}</a>`; at = l.end; }
    return o2 + inl(t.slice(at));
  };
  const seg = (t) => { // 바깥 이미지 ![설명](https://주소): 이미지를 넣을 때는 그림, 아니면 설명(없으면 주소)을 링크로
    let o2 = '', at = 0;
    for (const m of mdImages(t)) {
      o2 += links(t.slice(at, m.index)) + (o.images ? `<img src="${esc(m.url)}" alt="${esc(m.alt)}">` : `<a href="${esc(m.url)}">${esc(m.alt || m.url)}</a>`);
      at = m.end;
    }
    return o2 + links(t.slice(at));
  };
  const inline = (text) => {
    let out = '', last = 0;
    for (const m of String(text).matchAll(FILE_RE)) {
      out += seg(text.slice(last, m.index));
      last = m.index + m[0].length;
      const kind = fileKind(m[4]);
      if (kind === 'image' && o.images) out += `<img src="${esc(m[3])}" alt="${esc(m[2])}">`;
      else out += `<span class="att">${kind === 'pdf' ? 'PDF' : kind === 'doc' ? txt('common.kind_doc') : kind === 'sheet' ? txt('common.kind_sheet') : kind === 'video' ? txt('app.pdfexport.video') : kind === 'audio' ? txt('common.kind_audio') : kind === 'file' ? txt('common.kind_file') : txt('common.kind_image')}: ${esc(m[2] || m[3])}</span>`;
    }
    return out + seg(text.slice(last));
  };
  const walk = (list, depth, prefix) => {
    let i = 0;
    for (const n of list) {
      const content = n.content ?? '';
      if (o.skipEmpty && !content.trim() && !(n.children || []).length) continue;
      i++;
      const blk = o.markdown ? mdBlock(content) : { kind: 'p', text: content };
      const ml = `margin-left:${(depth * indent).toFixed(1)}mm`;
      if (blk.kind === 'hr') { lines.push(`<div class="n hr" style="${ml}"><hr></div>`); i--; }
      else {
        const hl = blk.kind === 'h' ? blk.level : depth < headings ? depth + 1 : 0; // "# 제목"이 먼저, 아니면 1단계 → h1, 2단계 → h2 … 6단계 → h6
        const label = o.bullet === 'number' ? `${prefix}${i}.` : hl ? '' : o.bullet === 'dash' ? '–' : o.bullet === 'disc' ? '•' : ''; // 제목에는 •·– 를 붙이지 않아요 (번호는 유지)
        const body = inline(blk.text) || '&nbsp;';
        const tag = hl ? `<h${hl} class="t">${body}</h${hl}>` : `<span class="t">${body}</span>`;
        lines.push(`<div class="n${hl ? ` h h${hl}` : ''}${blk.kind === 'quote' ? ' q' : ''}" style="${ml}">${label ? `<span class="b">${esc(label)}</span>` : ''}${tag}</div>`);
      }
      if (n.children?.length) walk(n.children, depth + 1, o.bullet === 'number' ? `${prefix}${i}.` : '');
    }
  };
  walk(items, 0, '');
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>${esc(o.title || 'Outline')}</title><style>
@page { size: ${paper} ${orient}; margin: ${margin}mm;${o.pageNum ? ' @bottom-center { content: counter(page) " / " counter(pages); font: 9pt sans-serif; color: #888; }' : ''} }
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; background: #fff; }
body { font-family: ${FONTS[o.font] || FONTS.sans}; font-size: ${fontPt}pt; line-height: ${lineH}; color: ${o.color ? '#000' : '#111'}; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
h1.doc { font-size: ${(fontPt * 2).toFixed(1)}pt; line-height: 1.25; margin: 0 0 ${(fontPt * 1.1).toFixed(1)}pt; break-after: avoid; }
.n.h { align-items: baseline; break-after: avoid; }
.n.h .t { margin: 0; line-height: 1.3; font-weight: 700; color: #000; }
.n.h1 { margin-top: ${(gap * 2 + 3).toFixed(1)}mm; } .n.h1 .t { font-size: ${(fontPt * 1.6).toFixed(1)}pt; }
.n.h2 { margin-top: ${(gap * 1.5 + 2).toFixed(1)}mm; } .n.h2 .t { font-size: ${(fontPt * 1.3).toFixed(1)}pt; }
.n.h3 { margin-top: ${(gap + 1).toFixed(1)}mm; } .n.h3 .t { font-size: ${(fontPt * 1.12).toFixed(1)}pt; }
.n.h4 { margin-top: ${(gap + .6).toFixed(1)}mm; } .n.h4 .t { font-size: ${(fontPt * 1.04).toFixed(1)}pt; }
.n.h5 .t { font-size: ${fontPt}pt; } .n.h6 .t { font-size: ${fontPt}pt; font-weight: 600; color: #333; }
.n.h1 { border-bottom: .3mm solid #ddd; padding-bottom: .8mm; }
.n.h .b { color: #000; font-weight: 700; }
body > .n.h:first-child, h1.doc + .n.h { margin-top: 0; }
.n { display: flex; gap: .55em; margin-bottom: ${gap}mm; break-inside: avoid; }
.b { flex: none; min-width: 1.1em; color: #666; text-align: right; }
.t { flex: 1; min-width: 0; white-space: pre-wrap; overflow-wrap: anywhere; }
img { display: block; max-width: 100%; max-height: 150mm; margin: 1mm 0; break-inside: avoid; object-fit: contain; }
.n.q .t { border-left: .8mm solid #ccc; padding-left: 2.5mm; color: #444; }
.n.hr hr { flex: 1; border: 0; border-top: .3mm solid #bbb; margin: 1.5mm 0; }
code { font-family: ${FONTS.mono}; font-size: .9em; background: #f1f1f1; border-radius: 1mm; padding: 0 1mm; }
mark { color: inherit; padding: 0 .3mm; border-radius: .6mm; }
.att { color: #555; font-size: .9em; border: .3mm solid #bbb; border-radius: 1.2mm; padding: 0 1.5mm; }
</style></head><body>${o.title ? `<h1 class="doc">${esc(o.title)}</h1>` : ''}${lines.join('\n')}</body></html>`;
}
