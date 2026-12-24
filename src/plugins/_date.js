// 날짜 창들(calendar · datepicker)이 같이 쓰는 모양 — 머리의 '‹ 오늘 ›' · 요일 줄. 날짜 셈은 /kit/dates.js
import { WEEKDAYS } from '/kit/dates.js';

/** ‹ 오늘 › — go(-1 | 1): 앞뒤로 · today(): 오늘로. tips: [이전, 오늘, 다음] 말풍선 */
export const pager = (ui, go, today, tips) => ui.HStack({ gap: 2 },
  ui.IconButton('prev', () => go(-1), tips[0]),
  ui.Button('오늘', today).style('plain').size('sm').tooltip(tips[1]),
  ui.IconButton('next', () => go(1), tips[2]));
/** 요일 줄의 칸 일곱 개 (일요일만 빨갛게) */
export const weekdayRow = (ui) => WEEKDAYS.map((d, i) => ui.Text(d).font('caption').align('center').color(i ? 'mute' : 'danger').padding({ y: 6 }));
