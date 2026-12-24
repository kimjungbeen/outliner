// 찾기 창 부품 — jump · find가 같은 모양을 써요. 틀은 앱의 치고 고르는 목록(ui.PickList — ⌘/ · prompt와 같은 것)이고, 여기는 '정규식' 켜기 · 결과 줄 글만 더해요
// ui.sheet({ size: 'palette', body: (s, set) => searchPalette(ui, { … }) })처럼 써요. 키(↑↓ · Enter · Esc)는 명령마다 onKey로

/** 창 전체: { q, onType(글), placeholder, label, regex, onRegex(켜짐), info, items, row(항목, i), listKey, onScroll(목록), field(입력 칸 뷰 → 뷰), under(입력 칸 아래 왼쪽 뷰 — 있으면 '정규식'도 그 줄 오른쪽으로) } */
export function searchPalette(ui, { regex = false, onRegex = null, ...o }) {
  const rx = onRegex && ui.Toggle('정규식', regex, onRegex).attr('data-f', 'regex'); // replace · delete의 '정규식'과 같은 켜고 끄기
  return ui.PickList({ ...o, side: rx });
}

/** 결과 줄 하나: { active(고른 줄인지), onTap(e), onPoint(마우스가 올라오면), kind, key } + 줄 안의 뷰들 */
export const hitRow = (ui, { active, onTap, onPoint, kind = 'hit', key }, ...kids) => ui.PickRow({ active, onTap, onPoint, kind, key }, ...kids);

/** 결과 줄의 글: 위에 어디인지(작게) · 아래에 찾은 글(강조 조각) */
export const hitText = (ui, where, segs) => ui.VStack({ gap: 1 },
  ui.Text(where).font('caption').lines(1).attr('data-f', 'hit-path'),
  ui.Marked(segs).wrap().attr('data-f', 'hit-text'),
).grow();
