// 수 · 날짜 · 시간 · 크기 ↔ 보여 줄 글 (순수 함수 — 화면 · 앱을 몰라요)

/** 두 자리로: 7 → '07' */
export const pad2 = (n) => String(n).padStart(2, '0');
/** 날짜 → '2026-01-07' (이 기기의 시간대) */
export const ymd = (d = new Date()) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
/** 그날 0시 · n일 뒤 0시 */
export const dayStart = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
export const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
/** 시각 → '09:05:03' */
export const hms = (d = new Date()) => `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;

const KB = 1024, MB = KB ** 2, GB = KB ** 3;
/** 바이트 → '1.2 MB'. 작은 파일은 '1 KB'부터 — bytes: true면 1 KB 아래를 '512 B'로 */
export const fmtSize = (b, { bytes = false } = {}) => (b >= GB ? `${(b / GB).toFixed(1)} GB` : b >= MB ? `${(b / MB).toFixed(1)} MB` : bytes && b < KB ? `${b} B` : `${Math.max(1, Math.round(b / KB))} KB`);

/** 초 → '1:23' · '1:02:03' */
export const fmtTime = (t) => {
  if (!Number.isFinite(t)) return '0:00';
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), sec = pad2(Math.floor(t % 60));
  return h ? `${h}:${pad2(m)}:${sec}` : `${m}:${sec}`;
};
/** 시간 글 → 초: '1:23' · '1:02:03' · '95' · '1분 30초' (시간이 아니면 null) */
export const parseTime = (v) => {
  v = String(v).trim();
  const ko = v.match(/^(?:(\d+)\s*시간)?\s*(?:(\d+)\s*분)?\s*(?:(\d+(?:\.\d+)?)\s*초)?$/);
  if (ko && (ko[1] || ko[2] || ko[3])) return (+ko[1] || 0) * 3600 + (+ko[2] || 0) * 60 + (+ko[3] || 0);
  if (!/^\d+(?::\d{1,2}){0,2}(?:\.\d+)?$/.test(v)) return null;
  return v.split(':').reduce((t, x) => t * 60 + Number(x), 0);
};
