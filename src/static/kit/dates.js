// 달력 셈: 달 · 주의 날짜들 · 달 옮기기 · 요일 (순수 함수 — 화면 · 앱을 몰라요). 날짜 하나의 글자는 format.js(ymd · addDays …)
import { addDays, dayStart } from './format.js';

export const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];
/** 달을 n만큼 옮기되 날은 그 달 끝을 넘지 않게 (1월 31일 → 2월 28일) */
export const addMonths = (d, n) => {
  const last = new Date(d.getFullYear(), d.getMonth() + n + 1, 0).getDate();
  return new Date(d.getFullYear(), d.getMonth() + n, Math.min(d.getDate(), last));
};
/** 그 주의 7일 (일요일부터) */
export const weekDays = (d) => { const start = addDays(dayStart(d), -d.getDay()); return Array.from({ length: 7 }, (_, i) => addDays(start, i)); };
/** 그 달을 주 단위로 채운 날들 (앞뒤 달의 날도 — 일요일부터) */
export const monthDays = (d) => {
  const y = d.getFullYear(), m = d.getMonth();
  const first = new Date(y, m, 1).getDay(), n = new Date(y, m + 1, 0).getDate();
  return Array.from({ length: Math.ceil((first + n) / 7) * 7 }, (_, i) => new Date(y, m, i - first + 1));
};
/** '12월 5일 (토)' — year: 연도를 언제 붙일지 ('auto' 올해가 아니면 · true 늘 · false 안 붙임) */
export const dayLabel = (d, { year = 'auto', now = new Date() } = {}) =>
  `${year === true || (year === 'auto' && d.getFullYear() !== now.getFullYear()) ? `${d.getFullYear()}년 ` : ''}${d.getMonth() + 1}월 ${d.getDate()}일 (${WEEKDAYS[d.getDay()]})`;
