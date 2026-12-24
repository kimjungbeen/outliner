// 타이머 (timer) — 카운트다운 · 스톱워치. 녹음(record)과 같은 모양이에요:
//   작은 창에서 시간을 맞추고(자주 쓰는 시간은 한 번에), 시작하면 왼쪽 아래 막대만 떠요 — 글을 계속 쓸 수 있고, 끌면 가까운 모서리로 붙어요.
//   막대: 점 · 남은 시간 · 진행 막대 · 일시정지/이어서 · ✕(끝내기). 끝나면 짧은 소리 · 알림 · 탭 제목으로 알려요 (다른 탭에 있어도 보이게).
// 시간은 시각(Date.now)으로 재요: 탭이 뒤에 있어 화면 고침이 느려져도 어긋나지 않아요.
// 낭독 시간 예측: 스톱워치로 견본을 소리 내어 읽고 막대의 자 단추를 누르면 창에 칸 두 개 — 견본 글 · 나머지 글을 붙여 넣으면
//   읽은 빠르기로 나머지를 다 읽는 데 걸릴 시간을 바로 어림해요. 붙여 넣은 글은 창을 다시 열어도 그대로예요.
//   글자 수는 읽는 글자만 세요: 빈칸 · 문장 부호 · 마크다운 기호 · 주소 · 첨부는 빼고, 링크는 글자만.
// 값으로 바로: api.commands.perform('timer', { minutes: 5 }) — 창 없이 그 시간으로 시작해요 (Baruk: "5분 타이머 맞춰 줘")
import { command } from './_kit.js';
import { pad2 } from '/kit/format.js';

const TICK_MS = 250;
const MAX_MINUTES = 24 * 60;
const PRESETS = [1, 3, 5, 10, 25, 50]; // 분
/** 초 → '4:05' · '1:02:03' */
const format = (sec) => {
  const s = Math.max(0, sec), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return h ? `${h}:${pad2(m)}:${pad2(r)}` : `${m}:${pad2(r)}`;
};
/** 분 · 초 → 초 | 오류 글 */
function durationOf(minutes, seconds) {
  const m = Number(minutes || 0), s = Number(seconds || 0);
  if (!Number.isInteger(m) || !Number.isInteger(s) || m < 0 || s < 0 || s > 59) return '분과 초를 0 이상의 정수로 적어 주세요 (초는 0~59)';
  if (m > MAX_MINUTES) return `${MAX_MINUTES}분까지 맞출 수 있어요`;
  return m * 60 + s || '1초 이상으로 맞춰 주세요';
}
const LINK = /!?\[([^\]\n]*)\]\(([^)\s]+)\)/gu; // [글자](주소) → 글자 · 첨부(/files/…)와 이미지는 빼요
const BARE_URL = /\b(?:https?:\/\/|www\.)\S+/giu;
/** 항목 글 → 소리 내어 읽는 글자 수 (글자 · 숫자만) */
export function spokenChars(s, segments = () => null) {
  let t = String(s ?? '').replace(LINK, (all, label, url) => (all[0] === '!' || url.startsWith('/files/') ? ' ' : label)).replace(BARE_URL, ' ');
  const r = segments(t);
  if (r && r.block !== 'hr') t = r.segs.filter((x) => x.k !== 'mk').map((x) => x.t).join('');
  return (t.match(/[\p{L}\p{N}]/gu) || []).length;
}
/** 견본 글자 수 · 걸린 초 · 나머지 글자 수 → 어림 { rate: 1분에 몇 자, rest: 나머지 초 } */
export function readingEstimate(sampleChars, seconds, restChars) {
  if (!(sampleChars > 0) || !(seconds > 0)) return null;
  return { rate: Math.round(sampleChars / seconds * 60), rest: Math.round(restChars * seconds / sampleChars) };
}

/** 끝날 때 짧은 소리 세 번 (파일 없이 브라우저가 만들어요) */
function chime() {
  try {
    const ctx = new AudioContext();
    for (let i = 0; i < 3; i++) {
      const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + i * 0.35;
      o.frequency.value = 880;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.2, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);
      o.connect(g).connect(ctx.destination);
      o.start(t); o.stop(t + 0.3);
    }
    setTimeout(() => ctx.close(), 1500);
  } catch { /* 소리를 낼 수 없는 환경이면 알림만 */ }
}

function make(api, ui) {
  const { VStack, HStack, Text, Button, IconButton, TextField, Segmented, Grid, Dot, Meter } = ui;
  // 맞춘 값(mode · minutes · seconds)은 기억해요. 나머지는 지금 도는 시간
  const job = { mode: 'timer', minutes: 5, seconds: 0, running: false, done: false, total: 0, left: 0, elapsed: 0, ms: 0, until: 0, since: 0 };
  let bar = null, ticker = null, title = null;
  const saved = api.storage.get('last').then((v) => { if (v && typeof v === 'object') Object.assign(job, { mode: v.mode === 'stopwatch' ? 'stopwatch' : 'timer', minutes: v.minutes ?? 5, seconds: v.seconds ?? 0 }); }).catch(() => {});

  const view = () => ({ ...job });
  const paint = () => bar?.set(view());
  const stopTick = () => { clearInterval(ticker); ticker = null; };
  const unflag = () => { if (title !== null) { document.title = title; title = null; } }; // 끝났다고 바꾼 탭 제목을 되돌려요

  function finish() {
    Object.assign(job, { running: false, done: true, left: 0 });
    stopTick();
    chime();
    ui.toast('⏰ 타이머가 끝났어요', 6);
    if (document.hidden) { title ??= document.title; document.title = '⏰ 타이머 끝'; addEventListener('focus', unflag, { once: true }); }
    paint();
  }
  function tick() {
    if (job.mode === 'timer') {
      job.left = Math.max(0, Math.ceil((job.until - Date.now()) / 1000)); // 남은 시간은 올림: 5:00부터 보이고, 0:00이 되면 끝
      if (!job.left) return finish();
    } else { job.ms = Date.now() - job.since; job.elapsed = Math.floor(job.ms / 1000); } // ms: 낭독 예측은 초 아래까지
    paint();
  }
  function run() {
    job.running = true; job.done = false;
    if (job.mode === 'timer') job.until = Date.now() + job.left * 1000; else job.since = Date.now() - job.ms;
    unflag();
    stopTick();
    ticker = setInterval(tick, TICK_MS);
    showBar();
    paint();
  }
  /** 맞춘 값으로 처음부터 → 오류 글 | null */
  function begin() {
    if (job.mode === 'timer') {
      const d = durationOf(job.minutes, job.seconds);
      if (typeof d === 'string') return d;
      job.total = job.left = d;
    } else job.elapsed = job.ms = 0;
    api.storage.set('last', { mode: job.mode, minutes: job.minutes, seconds: job.seconds }).catch(() => {});
    run();
    return null;
  }
  function pause() { if (!job.running) return; tick(); job.running = false; stopTick(); paint(); }
  /** 낭독 시간 예측: 잰 시간 동안 견본 칸의 글을 읽었다고 보고, 나머지 칸의 글을 읽는 데 걸릴 시간을 어림해요 (적는 대로 바로) */
  const texts = { sample: '', rest: '' }; // 창을 다시 열어도 붙여 넣은 글은 그대로
  async function estimate() {
    pause();
    const sec = job.ms / 1000;
    if (sec < 1) return ui.toast('먼저 스톱워치로 견본을 읽는 시간을 재 주세요', 4, true);
    const f = (n) => n.toLocaleString('ko-KR');
    const { VStack, Text, TextField, LabeledValue, Button } = ui;
    await ui.sheet({
      title: '낭독 시간 예측',
      state: { ...texts },
      body: (s, set, close) => {
        Object.assign(texts, s);
        const sc = spokenChars(s.sample, api.md.segments), rc = spokenChars(s.rest, api.md.segments);
        const e = readingEstimate(sc, sec, rc);
        const end = e && new Date(Date.now() + e.rest * 1000);
        const field = (key, label) => VStack({ gap: 4 }, Text(label).font('caption').color('mute'),
          TextField(s[key], (v) => set({ [key]: v }), { multiline: true, rows: 4, placeholder: '여기에 붙여 넣기' }).label(label).attr('data-f', key));
        return VStack({ gap: 10 },
          field('sample', `${format(job.elapsed)} 동안 읽은 글`),
          field('rest', '앞으로 읽을 글'),
          VStack({ gap: 6 },
            LabeledValue('읽는 빠르기', sc ? `1분에 약 ${f(e.rate)}자` : '—').attr('data-f', 'srate'),
            LabeledValue(rc ? `앞으로 ${f(rc)}자` : '앞으로', e && rc ? `약 ${format(e.rest)}` : '—').attr('data-f', 'rest_time'),
            e && rc ? LabeledValue('지금 이어 읽으면', `${pad2(end.getHours())}:${pad2(end.getMinutes())}쯤 끝나요`).attr('data-f', 'end') : null,
          ),
          Button('닫기', () => close()).cls('v-wide'),
        );
      },
    });
  }
  /** 끝내기: 막대를 닫아요 */
  function stop() {
    stopTick();
    Object.assign(job, { running: false, done: false, left: 0, elapsed: 0, ms: 0 });
    unflag();
    bar?.close(); bar = null;
  }

  /** 왼쪽 아래 막대 — 녹음 막대와 같은 모양 */
  function showBar() {
    if (bar) return;
    bar = ui.floating({
      id: 'timer',
      state: view(),
      body: (s) => {
        const timer = s.mode === 'timer';
        return HStack({ gap: 8 },
          Dot(s.done ? 'danger' : s.running ? 'ok' : 'mute', { pulse: s.running }),
          Text(s.done ? '끝났어요' : format(timer ? s.left : s.elapsed)).css({ fontVariantNumeric: 'tabular-nums' }).attr('data-f', 'time'),
          timer && !s.done && Meter(s.total ? s.left / s.total : 0).frame({ width: 56 }).attr('data-f', 'meter'),
          !timer && IconButton(ui.icon('ruler'), estimate, '낭독 시간 예측').attr('data-f', 'estimate'),
          s.done ? IconButton(ui.icon('refresh'), () => begin(), '다시').attr('data-f', 'again')
            : s.running ? IconButton(ui.icon('pause'), pause, '일시정지').attr('data-f', 'pause') : IconButton(ui.icon('play'), run, '이어서').attr('data-f', 'resume'),
          IconButton(ui.icon('close'), stop, timer ? '타이머 끝내기' : '스톱워치 끝내기').attr('data-f', 'stop'),
        ).attr('data-f', 'timerbar').attr('data-state', s.done ? 'done' : s.running ? 'running' : 'paused');
      },
    });
  }

  /** 시간 맞추는 창 (녹음 시작 창과 같은 모양) */
  async function setup() {
    await saved;
    const go = await ui.sheet({
      title: '타이머', cls: 'narrow',
      state: { mode: job.mode, minutes: job.minutes, seconds: job.seconds },
      body: (s, set, close) => {
        const d = durationOf(s.minutes, s.seconds), bad = s.mode === 'timer' && typeof d === 'string';
        const submit = () => { if (!bad) close(s); };
        const enter = (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); submit(); } };
        const field = (key, label, max) => TextField(s[key], (v) => set({ [key]: v }), { number: true, min: 0, max, step: 1 })
          .label(label).css({ width: '4.5rem', textAlign: 'center' }).event('keydown', enter).attr('data-f', key);
        return VStack({ gap: 16 },
          Segmented([['timer', '타이머'], ['stopwatch', '스톱워치']], s.mode, (v) => set({ mode: v })).css({ alignSelf: 'center' }).attr('data-f', 'mode'),
          s.mode === 'timer' && Grid({ columns: 3, gap: 8 }, PRESETS.map((m) => Button(`${m}분`, () => close({ ...s, minutes: m, seconds: 0 })).padding({ y: 13 }).radius('md').tooltip('바로 시작').key(`p${m}`))).attr('data-f', 'presets'),
          s.mode === 'timer' && HStack({ gap: 8, justify: 'center' }, field('minutes', '분', MAX_MINUTES), Text('분'), field('seconds', '초', 59), Text('초')),
          bad && Text(d).font('callout').color('danger').align('center').attr('data-f', 'preview'),
          VStack({ gap: 6, align: 'center' },
            Button('시작', submit).style('primary').cls('v-wide').disabled(bad).autofocus(s.mode === 'stopwatch').key(s.mode).attr('data-f', 'start'),
            Button('취소', () => close(null)).style('plain').size('sm')),
        );
      },
    });
    if (!go) return;
    Object.assign(job, { mode: go.mode, minutes: Number(go.minutes || 0), seconds: Number(go.seconds || 0) });
    stopTick();
    const bad = begin();
    if (bad) ui.toast(bad, 4, true);
  }

  return {
    /** 막대가 떠 있으면 일시정지 · 이어서, 아니면 시간 맞추는 창 */
    timer() {
      if (!bar) return setup();
      if (job.done) return begin();
      return job.running ? pause() : run();
    },
    /** 창 없이: 그 시간으로 타이머 시작 */
    perform({ minutes = 0, seconds = 0 }) {
      const d = durationOf(minutes, seconds);
      if (typeof d === 'string') return { ok: false, message: d };
      stopTick();
      Object.assign(job, { mode: 'timer', minutes: Number(minutes || 0), seconds: Number(seconds || 0) });
      begin();
      return `${format(d)} 타이머를 시작했어요`;
    },
  };
}

let shared = null; // 단축키 · 명령 목록 · 값으로 부르기가 같은 타이머를 써요
const once = (api, ui) => (shared ??= make(api, ui));

export default (api) => command(api, {
  name: 'timer', category: '도구', preload: false,
  label: '타이머 · 스톱워치',
  params: { minutes: { type: 'number', desc: '분' }, seconds: { type: 'number', desc: '초 (0~59)' } },
  risk: 'read',
  examples: [{ say: '5분 타이머 맞춰 줘', args: { minutes: 5 } }],
  perform: (a, u, t, values) => once(a, u).perform(values),
  make: (a, u) => once(a, u),
});
