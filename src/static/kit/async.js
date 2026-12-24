// 기다리기 · 한 번만 하기 (순수 함수 — 화면 · 앱을 몰라요)

export const sleep = (ms = 0) => new Promise((ok) => setTimeout(ok, ms));

/** test()가 참 같은 값을 줄 때까지 every(ms)마다 물어봐요 → 그 값 (tries번 안에 안 되면 마지막 값) */
export async function until(test, { tries = 200, every = 50 } = {}) {
  let v = test();
  for (let i = 0; i < tries && !v; i++) { await sleep(every); v = test(); }
  return v;
}

/** 잇달아 불러도 ms 동안 조용해진 뒤 한 번만 → fn처럼 부르는 함수 · cancel(): 기다리던 것 그만두기 */
export function debounce(fn, ms) {
  let t = 0;
  const later = (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
  later.cancel = () => clearTimeout(t);
  return later;
}

/** 처음 부를 때 한 번만 만들고 그 뒤로는 같은 것 (외부 라이브러리 불러오기). 실패하면 잊어서 다음에 다시 해 봐요 */
export function lazy(make) {
  let p = null;
  return () => (p ??= Promise.resolve().then(make).catch((e) => { p = null; throw e; }));
}

/** 이름마다 한 번만 만드는 기억 칸: get(이름, …make에 더 줄 값) → Promise. 실패하면 잊어요. max: 이보다 많으면 오래된 것부터 버려요 */
export function cached(make, { max = Infinity } = {}) {
  const map = new Map();
  return {
    get(key, ...more) {
      if (!map.has(key)) {
        if (map.size >= max) map.delete(map.keys().next().value);
        const p = Promise.resolve().then(() => make(key, ...more));
        map.set(key, p);
        p.catch(() => { if (map.get(key) === p) map.delete(key); });
      }
      return map.get(key);
    },
    has: (key) => map.has(key),
    delete: (key) => map.delete(key),
  };
}
