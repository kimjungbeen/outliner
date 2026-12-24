// 점 · 선 계산 (순수 함수 — 화면 · 앱을 몰라요). 점은 [x, y]

/** v를 a ~ b 안으로 */
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// ---- 펜 자국 다듬기: 점들 → 부드러운 곡선 (가운데 점들을 지나는 2차 곡선), 저장 전에 쓸데없는 점 줄이기 ----
export function smoothSegs(pts) {
  const out = [['M', pts[0]]];
  if (pts.length < 3) { for (const p of pts.slice(1)) out.push(['L', p]); return out; }
  for (let i = 1; i < pts.length - 1; i++) out.push(['Q', pts[i], [(pts[i][0] + pts[i + 1][0]) / 2, (pts[i][1] + pts[i + 1][1]) / 2]]);
  out.push(['L', pts.at(-1)]);
  return out;
}
export const svgPathD = (pts, dp = 1) => smoothSegs(pts).map(([t, a, b]) => `${t}${a[0].toFixed(dp)} ${a[1].toFixed(dp)}${b ? ` ${b[0].toFixed(dp)} ${b[1].toFixed(dp)}` : ''}`).join(' ') + (pts.length === 1 ? ' l0.01 0' : '');
/** 선을 거의 그대로 두고 점 수만 줄여요 (Ramer–Douglas–Peucker, eps = 허용 오차) */
export function simplifyPts(pts, eps) {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop(), [ax, ay] = pts[a], [bx, by] = pts[b], len = Math.hypot(bx - ax, by - ay) || 1e-9;
    let md = 0, mi = -1;
    for (let i = a + 1; i < b; i++) { const d = Math.abs((bx - ax) * (ay - pts[i][1]) - (ax - pts[i][0]) * (by - ay)) / len; if (d > md) { md = d; mi = i; } }
    if (md > eps) { keep[mi] = 1; stack.push([a, mi], [mi, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}
/** (x, y)가 꺾은선에서 d 안쪽인지 (지우개) */
export const nearPolyline = (ps, x, y, d) => ps.some((p, i) => {
  const q = ps[i + 1] || p, dx = q[0] - p[0], dy = q[1] - p[1], l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((x - p[0]) * dx + (y - p[1]) * dy) / l2)) : 0;
  return Math.hypot(p[0] + t * dx - x, p[1] + t * dy - y) <= d;
});
