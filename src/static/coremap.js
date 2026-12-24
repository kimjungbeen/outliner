// 앱이 파일마다 기억하는 것 (DB plugin_data 'core'의 한 칸: 이름 → 값) — 북마크 · 마크업 · 구간 반복 · RAW 보정이 같이 써요
//   coreMap('media_loops', { event: 'medialoops', failed: (오류) => 알릴 글 }) → { map, save(), load(), ready() }
//   map을 고친 뒤 save(). 다른 창이 바꾸면 저절로 다시 읽어요
import { http, toast } from './base.js';
import { debounce } from './kit/async.js';

/** event: 읽거나 바뀌면 문서에 보낼 이벤트 (목록 · 그림을 다시 그리게) · valid(값): 읽을 때 쓸 값인지 · failed(오류 글): 저장하지 못했을 때 알릴 글
 *  delay: 잇달아 바꾸면 이만큼 모아서 한 번에 저장 · lazy: 처음 ready()를 부를 때 읽어요 (기본은 지금) */
export function coreMap(key, { event = '', valid = Array.isArray, failed, delay = 0, lazy = false }) {
  const map = new Map(), url = `/api/plugin-data/core/${key}`;
  const tell = () => { if (event) document.dispatchEvent(new Event(event)); };
  const load = () => http(url).then((r) => {
    map.clear();
    for (const [k, v] of Object.entries(r?.value || {})) if (valid(v)) map.set(k, v);
    tell();
  }).catch(() => {});
  let first = lazy ? null : load();
  // 저장은 한 번에 하나씩: 잇달아 바꾸면(여러 개를 한꺼번에 더하기) 요청이 뒤바뀌어 옛 목록이 마지막에 남을 수 있어요. 보내는 동안 또 바뀌면 끝난 뒤 한 번 더 (그때의 최신 목록)
  let busy = false, again = false;
  const send = () => {
    if (busy) { again = true; return; }
    busy = true; again = false;
    http(url, 'PUT', { value: Object.fromEntries(map) })
      .catch((e) => toast(failed(e.message), 4000))
      .finally(() => { busy = false; if (again) send(); });
  };
  const put = delay ? debounce(send, delay) : send;
  document.addEventListener('plugindata', (e) => { if (e.detail === `core/${key}`) first = load(); }); // 다른 창이 바꿨으면
  return { map, load, save: () => { tell(); put(); }, ready: () => (first ??= load()) };
}
