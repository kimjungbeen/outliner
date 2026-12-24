// 빈 문서 — 명령 이름 blank (기본 단축키 없음 — ⌘/에서 지정). 예전 note(노트 PDF) · sheet(빈 엑셀)를 하나로 합치고 Word를 더했어요
// 커서 항목 아래에 빈 파일을 새 항목으로 넣고 바로 열어요:
//   PDF  — 노트(줄 노트 · 모눈 · 점 · 빈 종이, A4 세로 · 가로 · 정사각, 쪽 수) → 화면 가득 · 펜으로. 쪽이 모자라면 편집 막대의 '쪽 추가'
//   엑셀 — .xlsx (시트 이름은 정해요) → 바로 칸 고치기. 내려받으면 엑셀 · Numbers · 구글 시트에서 그대로
//   워드 — .docx (A4, 빈 문단 하나) → 바로 글 고치기 (Enter로 문단 나누기). 서식은 Word에서
import { command } from './_kit.js';

const KINDS = [['pdf', 'PDF'], ['xlsx', '엑셀'], ['docx', '워드']];
const PAPERS = [['lined', '줄 노트'], ['grid', '모눈'], ['dot', '점'], ['blank', '빈 종이']];
const SIZES = [['portrait', 'A4 세로'], ['landscape', 'A4 가로'], ['square', '정사각']];
const BASE = { pdf: '노트', xlsx: '표', docx: '문서' };
const today = () => new Date().toLocaleDateString('sv-SE');
const nameOf = (kind) => `${BASE[kind]} ${today()}`;

export default (api) => command(api, {
  name: 'blank', category: '파일', preload: false,
  params: {
    kind: { one: KINDS.map(([v]) => v), desc: '파일 종류 (기본 pdf)' },
    title: { type: 'text', desc: '파일 이름' },
    paper: { one: PAPERS.map(([v]) => v), desc: 'pdf: 종이 (기본 lined)' },
    size: { one: SIZES.map(([v]) => v), desc: 'pdf: 모양 (기본 portrait)' },
    pages: { type: 'number', desc: 'pdf: 쪽 수 1~200 (기본 5)' },
    sheets: { type: 'text', desc: 'xlsx: 시트 이름들 (쉼표로)' },
    open: { type: 'boolean', desc: '바로 고치게 열면 true' },
  },
  async perform(a, u, t, { kind = 'pdf', title, paper = 'lined', size = 'portrait', pages = 5, sheets = '시트1', open = false }) {
    const file = await create(a, { kind, name: cleanName(title, kind), paper, size, pages: pageCount(pages), sheets: sheetNames(sheets) }, open);
    return `${file}을 넣었어요`;
  },
  label: '빈 문서 만들기',
  examples: [{ say: '빈 워드 문서 하나 만들어 줘', args: { kind: 'docx' } }, { say: '모눈 노트 10쪽', args: { kind: 'pdf', paper: 'grid', pages: 10 } }],
  make: (api, ui) => ({ blank: () => blank(api, ui) }),
});

const pageCount = (n) => Math.max(1, Math.min(200, Math.round(+n) || 1));
const sheetNames = (text) => String(text || '').split(/[,，]/).map((s) => s.trim()).filter(Boolean);
const cleanName = (name, kind) => String(name || '').trim().replace(/\.(pdf|xlsx|docx)$/i, '') || nameOf(kind);

/** 빈 파일을 커서 항목 아래에 넣어요 → 파일 이름 */
async function create(api, { kind, name, paper, size, pages, sheets }, open) {
  await api.view.flush();
  const file = `${name}.${kind}`;
  const blob = kind === 'pdf' ? new Blob([await api.files.notePdf({ paper, size, pages })], { type: 'application/pdf' })
    : kind === 'xlsx' ? new Blob([await api.files.blankSheet({ sheets })], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
      : await api.files.blankDoc();
  const r = await api.files.upload(blob, file);
  await api.files.insert([r.markdown]);
  if (open) await (kind === 'pdf' ? api.files.openPdf : kind === 'xlsx' ? api.files.openSheet : api.files.openDoc)(r.url, { edit: true });
  return file;
}

async function blank(api, ui) {
  const last = (await api.storage.get('last').catch(() => null)) || {};
  const kind0 = KINDS.some(([v]) => v === last.kind) ? last.kind : 'pdf';
  const isPdf = (v) => v.kind === 'pdf';
  const f = await ui.form({
    title: '빈 문서 만들기', submit: '만들기', focus: 'name',
    values: {
      kind: kind0, name: nameOf(kind0),
      paper: PAPERS.some(([v]) => v === last.paper) ? last.paper : 'lined',
      size: SIZES.some(([v]) => v === last.size) ? last.size : 'portrait',
      pages: last.pages || 5, sheets: last.sheets || '시트1',
    },
    change: (key, v, prev) => (key === 'kind' && (!v.name.trim() || v.name === nameOf(prev)) ? { name: nameOf(v.kind) } : null), // 손대지 않은 이름은 종류를 따라가요
    fields: [
      { key: 'kind', label: '종류', type: 'seg', options: KINDS },
      { key: 'name', label: '파일 이름', type: 'text' },
      { key: 'paper', label: '종이', type: 'seg', options: PAPERS, show: isPdf },
      { key: 'size', label: '모양', type: 'seg', options: SIZES, show: isPdf, more: true },
      { key: 'pages', label: '쪽 수', type: 'number', min: 1, max: 200, step: 1, show: isPdf, more: true },
      { key: 'sheets', label: '시트 이름 (쉼표로 여러 개)', type: 'text', placeholder: '시트1, 시트2', show: (v) => v.kind === 'xlsx', more: true },
    ],
  });
  if (!f) return;
  const { kind, paper, size } = f, pages = pageCount(f.pages), sheets = sheetNames(f.sheets);
  api.storage.set('last', { kind, paper, size, pages, sheets: sheets.join(', ') || '시트1' }).catch(() => {});
  try {
    await create(api, { kind, name: cleanName(f.name, kind), paper, size, pages, sheets }, true);
  } catch (e) { api.ui.toast(`만들지 못했어요: ${e.message}`, 4); }
}
