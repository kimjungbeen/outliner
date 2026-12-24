// 치고 고르는 목록 (PickList) — 찾기 칸 + 결과 줄들. ⌘/ 명령 목록 · prompt(고르는 입력창) · jump · find가 모두 이 모양 하나예요.
// view.js만 써요. 상태(친 글 q · 고른 줄 at)는 부르는 쪽이 가지고, 걸러 보기도 부르는 쪽이 해요 — 이 부품은 그리기와 키만.
//
//   PickList({ q, onType, items, at, onAt, onPick, row: (item, i, active) => 뷰 })
//
// 키 (onAt을 주면): ↑↓ 줄 고르기 · Enter = onEnter() 또는 onPick(고른 줄) · numbers면 1~9 (칸이 비었을 때 · 숫자 키패드는 언제나)
//   onKey(e, 고른 줄, 번호) → true면 받은 거예요 (먼저 불러요 — ⇧Enter · Tab 같은 명령마다의 키)
// 줄: row가 돌려준 뷰가 이미 줄(v-row)이면 그대로, 아니면 줄로 감싸요 (누르기 · 마우스 따라 고르기 · 번호 · 고른 줄로 스크롤)
// group(item) → 갈래 이름: 바뀔 때마다 제목 줄 (빈 글 · null이면 제목 없이)
import { View, VStack, HStack, Text, TextField, Divider, Spacer } from './view.js';

/** 마우스가 정말 움직였을 때만 true — 목록이 스크롤되거나 다시 그려지면 마우스가 가만있어도 mousemove가 와서, ↑↓로 고른 줄을 마우스 아래 줄이 빼앗았어요 */
export const pointerMoved = (ev) => ev.movementX !== 0 || ev.movementY !== 0;

/** 결과 줄 하나 (직접 줄을 만들 때): { active, onTap(e), onPoint(), num, key, kind } + 줄 안의 뷰들 */
export function PickRow({ active = false, onTap = null, onPoint = null, num = null, key = null, kind = 'hit' }, ...kids) {
  const v = HStack({ gap: 10 }, num != null && Text(String(num)).cls('v-pick-num'), ...kids).cls('v-row').selected(active).scrollIntoView(active)
    .attr('data-f', 'hit').attr('data-kind', kind).attr('data-active', active);
  if (onTap) v.onTap(onTap).cls('v-tappable');
  if (onPoint) v.event('mousemove', (e) => { if (!active && pointerMoved(e)) onPoint(); });
  return key != null ? v.key(key) : v;
}

/** 칠한 글: 찾는 글(q)이 든 첫 자리를 형광펜 조각으로 → Marked에 넣을 조각들 */
export function hitParts(text, q) {
  const s = String(text ?? ''), i = q ? s.toLowerCase().indexOf(String(q).toLowerCase()) : -1;
  return i < 0 ? [s] : [s.slice(0, i), { hit: s.slice(i, i + q.length) }, s.slice(i + q.length)];
}

/** 목록 창 전체.
 *  { q, onType(글), placeholder, label, items, row(item, i, active) → 뷰, at, onAt(i), onPick(item, i), onEnter(), onKey(e, item, i),
 *    numbers, group(item), empty(맞는 것이 없을 때 글 — 없으면 목록을 숨겨요), info(입력 칸 아래 안내), side(입력 칸 오른쪽 뷰), under(입력 칸 아래 줄 왼쪽 뷰),
 *    field(입력 칸 뷰 → 뷰), after(목록 뒤에 붙일 뷰 — 고를 수 없는 줄들), listKey, onScroll(목록 칸), font('large' 기본) } */
export function PickList(o) {
  const { q = '', onType, placeholder = '', label = placeholder, items = [], row, at = 0, onAt = null, onPick = null, onEnter = null, onKey = null,
    numbers = false, group = null, empty = '', info = '', side = null, under = null, field = (f) => f, after = null, listKey = 'list', onScroll = null, font = 'large' } = o;
  const keys = (e) => {
    if (e.isComposing || e.keyCode === 229) return; // 한글 조합 중에는 무시
    const item = items[at];
    if (onKey?.(e, item, at)) { e.preventDefault(); return; }
    if (!onAt) return;
    const plain = !e.metaKey && !e.ctrlKey && !e.altKey;
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && plain && !e.shiftKey) {
      e.preventDefault();
      if (items.length) onAt(Math.max(0, Math.min(items.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1))));
    } else if (e.key === 'Enter' && plain && !e.shiftKey) {
      e.preventDefault();
      if (onEnter) onEnter(); else if (item !== undefined) onPick?.(item, at);
    } else if (numbers && plain && /^[1-9]$/.test(e.key) && (e.code?.startsWith('Numpad') || !q) && items[+e.key - 1] !== undefined) {
      e.preventDefault(); // 숫자 키: 그 번호 줄 (글을 치는 중이면 숫자 키패드만)
      onPick?.(items[+e.key - 1], +e.key - 1);
    }
  };
  const input = field(TextField(q, onType, { placeholder }).font(font).autoselect().grow().label(label).attr('autocomplete', 'off').attr('data-f', 'search').event('keydown', keys));
  const rows = [];
  let g = null;
  items.forEach((it, i) => {
    const name = group?.(it);
    if (name && name !== g) rows.push(Text(name).cls('v-pick-head').attr('data-f', 'head').key(`h:${name}`));
    g = name ?? g;
    const active = !!onAt && i === at, r = row(it, i, active);
    const isRow = r instanceof View && r.c.includes('v-row');
    rows.push(isRow ? r : PickRow({ active, num: numbers && i < 9 ? i + 1 : null, onTap: onPick && (() => onPick(it, i)), onPoint: onAt && (() => onAt(i)), key: i }, r));
  });
  const shown = rows.length > 0 || (!!empty && !!q) || !!after;
  const list = shown && VStack({ gap: 1 }, rows.length ? rows : (empty && q ? Text(empty).color('mute').padding(12).align('center').attr('data-f', 'empty') : null), after)
    .scroll().fill().padding(4).attr('data-f', 'list').key(listKey);
  return VStack({ gap: 0 },
    HStack({ gap: 10 }, input, !under && side).padding({ x: 8 }),
    under && HStack({ gap: 10 }, under, Spacer(), side).padding({ x: 8 }).css({ marginTop: '.4rem', minHeight: '1.8rem' }),
    Text(info).font('caption').padding({ x: 14, y: 4 }).attr('role', 'status').attr('data-f', 'info'), // 비면 CSS가 숨겨요 (:empty)
    shown && Divider(),
    list && (onScroll ? list.event('scroll', (e) => onScroll(e.currentTarget)) : list),
  ).fill().cls('v-pick');
}
