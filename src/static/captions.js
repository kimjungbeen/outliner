// 자막 읽기 (서버 · 화면과 무관한 순수 함수): .srt · .vtt 글, mp4 안의 자막 트랙

const capTime = (s) => { const p = s.replace(',', '.').split(':').map(Number); return p.reduce((a, v) => a * 60 + v, 0); };
const capText = (s) => s.replace(/<[^>]*>|\{\\[^}]*\}/g, '').replace(/\s*\r?\n\s*/g, ' ').replace(/\\N/g, ' ').trim();
/** 자막 파일 바이트 → 글 (UTF-8 · UTF-16 · 예전 한글 파일의 EUC-KR) */
export function decodeCaptions(bytes) {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return new TextDecoder('euc-kr').decode(bytes); }
}
/** .srt · .vtt 글 → [{ t, end, text }] (시간 차례) */
export function parseCaptions(text) {
  const TIME = /((?:\d+:)?\d{1,2}:\d{2}[.,]\d{1,3})\s*-->\s*((?:\d+:)?\d{1,2}:\d{2}[.,]\d{1,3})/;
  const lines = String(text).replace(/^﻿/, '').split(/\r?\n/), out = [];
  for (let i = 0; i < lines.length; i++) {
    const m = TIME.exec(lines[i]); if (!m) continue;
    const body = [];
    while (i + 1 < lines.length && lines[i + 1].trim() && !TIME.test(lines[i + 1])) body.push(lines[++i]);
    const t = capText(body.join('\n'));
    if (t) out.push({ t: capTime(m[1]), end: capTime(m[2]), text: t });
  }
  return out.sort((a, b) => a.t - b.t);
}
function* mp4Boxes(dv, s, e) {
  while (s + 8 <= e) {
    let n = dv.getUint32(s), h = 8;
    const type = String.fromCharCode(dv.getUint8(s + 4), dv.getUint8(s + 5), dv.getUint8(s + 6), dv.getUint8(s + 7));
    if (n === 1) { n = Number(dv.getBigUint64(s + 8)); h = 16; } else if (n === 0) n = e - s;
    if (n < h || s + n > e) return;
    yield { type, s: s + h, e: s + n };
    s += n;
  }
}
const mp4Child = (dv, box, ...path) => { for (const name of path) { box = box && [...mp4Boxes(dv, box.s, box.e)].find((b) => b.type === name); } return box || null; };
const mp4Tag = (dv, o) => String.fromCharCode(dv.getUint8(o), dv.getUint8(o + 1), dv.getUint8(o + 2), dv.getUint8(o + 3));
/** 한 트랙의 자막 칸들 [{ off, size, t, end }] */
function mp4Samples(dv, trak, movieScale) {
  const stbl = mp4Child(dv, trak, 'mdia', 'minf', 'stbl'), mdhd = mp4Child(dv, trak, 'mdia', 'mdhd');
  const stts = mp4Child(dv, stbl, 'stts'), stsz = mp4Child(dv, stbl, 'stsz'), stsc = mp4Child(dv, stbl, 'stsc'), stco = mp4Child(dv, stbl, 'stco'), co64 = mp4Child(dv, stbl, 'co64');
  if (!mdhd || !stts || !stsz || !stsc || !(stco || co64)) return [];
  const v1 = dv.getUint8(mdhd.s) === 1, scale = dv.getUint32(mdhd.s + (v1 ? 20 : 12)) || 1;
  const count = dv.getUint32(stsz.s + 8), fixed = dv.getUint32(stsz.s + 4), sizeOf = (i) => fixed || dv.getUint32(stsz.s + 12 + i * 4);
  // 편집 목록: 앞의 빈 구간(-1)만큼 뒤로 · 시작점만큼 앞으로
  let shift = 0, start = 0;
  const elst = mp4Child(dv, trak, 'edts', 'elst');
  if (elst) {
    const v = dv.getUint8(elst.s), w = v === 1 ? 20 : 12, n = dv.getUint32(elst.s + 4);
    for (let i = 0, o = elst.s + 8; i < n; i++, o += w) {
      const dur = v === 1 ? Number(dv.getBigUint64(o)) : dv.getUint32(o), mt = v === 1 ? Number(dv.getBigInt64(o + 8)) : dv.getInt32(o + 4);
      if (mt === -1) shift += dur / movieScale; else { start = mt; break; }
    }
  }
  const chunks = [], nChunks = dv.getUint32((stco || co64).s + 4);
  for (let i = 0; i < nChunks; i++) chunks.push(stco ? dv.getUint32(stco.s + 8 + i * 4) : Number(dv.getBigUint64(co64.s + 8 + i * 8)));
  const out = []; let tick = 0, sttsI = 0, sttsLeft = 0, delta = 0, sample = 0;
  const nStsc = dv.getUint32(stsc.s + 4), first = (i) => dv.getUint32(stsc.s + 8 + i * 12), perChunk = (i) => dv.getUint32(stsc.s + 12 + i * 12);
  for (let c = 0, e = 0; c < chunks.length && sample < count; c++) {
    while (e + 1 < nStsc && first(e + 1) <= c + 1) e++;
    let off = chunks[c];
    for (let k = perChunk(e); k > 0 && sample < count; k--, sample++) {
      if (!sttsLeft) { sttsLeft = dv.getUint32(stts.s + 8 + sttsI * 8); delta = dv.getUint32(stts.s + 12 + sttsI * 8); sttsI++; }
      sttsLeft--;
      const size = sizeOf(sample);
      out.push({ off, size, t: (tick - start) / scale + shift, end: (tick + delta - start) / scale + shift });
      off += size; tick += delta;
    }
  }
  return out;
}
const mp4Cue = (b) => { // 앞 2바이트 = 글 길이, 그 뒤 글 (뒤따르는 꾸밈 정보는 버려요)
  if (b.length < 3) return '';
  const n = (b[0] << 8) | b[1], u = b.subarray(2, 2 + n);
  return capText(u[0] === 0xfe && u[1] === 0xff ? new TextDecoder('utf-16be').decode(u.subarray(2)) : new TextDecoder().decode(u));
};
/** MP4 · MOV 안의 글자 자막 → [{ lang, cues: [{ t, end, text }] }]
 *  read(start, end): 파일의 [start, end) 바이트 → Uint8Array. 파일 전체를 받지 않아요. */
export async function mp4Subtitles(read) {
  const view = (u) => new DataView(u.buffer, u.byteOffset, u.byteLength);
  let pos = 0, moov = null;
  for (let i = 0; i < 64 && !moov; i++) { // 맨 위 칸들에서 moov 찾기 (파일 앞 · 뒤 어디든)
    const h = await read(pos, pos + 16); if (h.length < 8) return [];
    const d = view(h); let n = d.getUint32(0);
    if (n === 1 && h.length >= 16) n = Number(d.getBigUint64(8));
    const tag = mp4Tag(d, 4);
    if (i === 0 && tag !== 'ftyp' && !/^(moov|mdat|free|wide|skip|pnot)$/.test(tag)) return []; // MP4가 아니에요
    if (tag === 'moov') moov = await read(pos, pos + n);
    if (n < 8) return [];
    pos += n;
  }
  if (!moov) return [];
  const dv = view(moov), root = { s: 8, e: moov.length }, tracks = [];
  const mvhd = mp4Child(dv, root, 'mvhd'), movieScale = mvhd ? dv.getUint32(mvhd.s + (dv.getUint8(mvhd.s) === 1 ? 20 : 12)) || 1 : 1;
  for (const trak of mp4Boxes(dv, root.s, root.e)) {
    if (trak.type !== 'trak') continue;
    const hdlr = mp4Child(dv, trak, 'mdia', 'hdlr'), stsd = mp4Child(dv, trak, 'mdia', 'minf', 'stbl', 'stsd'), mdhd = mp4Child(dv, trak, 'mdia', 'mdhd');
    if (!hdlr || !stsd || !mdhd || !/^(sbtl|text|subt)$/.test(mp4Tag(dv, hdlr.s + 8))) continue;
    if (!/^(tx3g|text)$/.test(mp4Tag(dv, stsd.s + 12))) continue;
    const pk = dv.getUint16(mdhd.s + (dv.getUint8(mdhd.s) === 1 ? 32 : 20));
    const lang = pk ? String.fromCharCode(((pk >> 10) & 31) + 96, ((pk >> 5) & 31) + 96, (pk & 31) + 96) : 'und';
    const samples = mp4Samples(dv, trak, movieScale).filter((x) => x.size > 2), cues = new Array(samples.length);
    let next = 0;
    await Promise.all(Array.from({ length: 12 }, async () => { // 칸마다 조금씩 (한 번에 12개까지)
      while (next < samples.length) { const i = next++, x = samples[i]; cues[i] = { t: x.t, end: x.end, text: mp4Cue(await read(x.off, x.off + x.size)) }; }
    }));
    const list = cues.filter((c) => c.text);
    if (list.length) tracks.push({ lang, cues: list });
  }
  return tracks;
}
