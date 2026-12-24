// HEIC · HEIF → JPEG 일꾼 (heic.js가 띄워요): 화면 밖에서 풀고 다시 묶어요 — 아이폰 사진(1200만 화소)도 화면이 멈추지 않게
// 받는 것 { id, src: 파일 주소 또는 Blob } → 보내는 것 { id, blob } 또는 { id, error }. 한 장씩 차례로 (큰 사진 여러 장을 한꺼번에 풀면 메모리가 모자라요)
// 푸는 일은 libheif(vendor/libheif — C++ → WebAssembly, LGPL-3.0). 사진 안의 회전 · 뒤집기 · 잘라내기는 libheif가 맞춰 줘요
/* global libheif */
importScripts('/vendor/libheif/libheif.js');

let libP = null;
const lib = () => (libP ??= new Promise((ok, no) => {
  const m = { locateFile: (f) => `/vendor/libheif/${f}`, onRuntimeInitialized: () => ok(m), onAbort: (e) => no(new Error(String(e))) }; // 넘긴 칸이 그대로 도구가 돼요
  libheif(m);
}).catch((e) => { libP = null; throw e; }));

async function convert(src) {
  let bytes;
  if (src instanceof Blob) bytes = new Uint8Array(await src.arrayBuffer());
  else {
    const r = await fetch(src);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    bytes = new Uint8Array(await r.arrayBuffer());
  }
  const m = await lib(), dec = new m.HeifDecoder(), imgs = dec.decode(bytes);
  try {
    if (!imgs.length) throw new Error('not heif');
    const im = imgs.find((i) => i.is_primary()) || imgs[0]; // 라이브 포토 · 연속 사진은 대표 사진
    const w = im.get_width(), h = im.get_height(), alpha = im.has_alpha_channel();
    const out = new ImageData(w, h);
    await new Promise((ok, no) => im.display(out, (d) => (d ? ok() : no(new Error('decode failed')))));
    const c = new OffscreenCanvas(w, h);
    c.getContext('2d').putImageData(out, 0, 0);
    return await c.convertToBlob(alpha ? { type: 'image/png' } : { type: 'image/jpeg', quality: 0.92 }); // 투명한 곳이 있으면 PNG
  } finally {
    for (const i of imgs) i.free();
    if (dec.decoder) m.heif_context_free(dec.decoder);
  }
}

let line = Promise.resolve();
self.onmessage = ({ data: { id, src } }) => {
  line = line.then(() => convert(src)).then((blob) => self.postMessage({ id, blob }), (e) => self.postMessage({ id, error: String(e?.message || e) }));
};
