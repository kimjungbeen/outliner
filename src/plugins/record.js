// 녹음 — 명령 이름 record (기본 단축키 없음 — ⌘/에서 지정)
// 마이크로 녹음해 mp3를 만들고, 부를 때 커서가 있던 항목 아래에 오디오 첨부로 넣어요 (넣은 뒤에는 다른 오디오와 같아요: 플레이어 · 구간 반복 · 북마크).
// 음질을 고르고 시작하면 창이 닫히고 뒤에서 녹음해요 — 글을 쓰거나 다른 화면으로 가도 계속돼요. 왼쪽 아래 막대: 걸린 시간 · 소리 크기 · 일시정지/이어서 · 끝내기 (record를 다시 불러도 끝내요).
// 끝내면 미리 듣고 이름을 정해 '넣기', 또는 '다시 녹음' · '버리기'. 넣어도 커서는 쓰던 자리에 그대로예요.
// mp3는 브라우저 안에서 바로 만들어요 (lamejs — src/static/vendor/lamejs, LGPL-3.0, api.vendor로 불러요): 서버나 다른 프로그램이 필요 없고, 녹음하는 동안 조금씩 만들어 두어 끝내면 바로 들을 수 있어요.
// 녹음은 이 탭의 메모리에 있어요 — 녹음 중에 새로고침하거나 탭을 닫으려 하면 브라우저가 물어봐요. 음질(64 · 96 · 128 kbps)은 기억해요.
import { command } from './_kit.js';
import { pad2, ymd } from '/kit/format.js';

const RATES = [[64, '작은 파일'], [96, '보통'], [128, '좋은 음질']];
// 마이크 소리를 128샘플씩 받아 오는 작은 처리기 (여러 채널이면 섞어 모노로)
const TAP = `registerProcessor('outliner-rec-tap', class extends AudioWorkletProcessor {
  process(inputs) {
    const ch = inputs[0];
    if (ch && ch.length && ch[0].length) {
      const n = ch[0].length, m = new Float32Array(n);
      for (const c of ch) for (let i = 0; i < n; i++) m[i] += c[i] / ch.length;
      this.port.postMessage(m, [m.buffer]);
    }
    return true;
  }
});`;
const fmt = (s) => `${Math.floor(s / 60)}:${pad2(Math.floor(s % 60))}`;
const stamp = () => { const d = new Date(); return `녹음 ${ymd(d)} ${pad2(d.getHours())}-${pad2(d.getMinutes())}`; };
export default (api) => command(api, {
  name: 'record', category: '파일', preload: false, label: '녹음',
  make: (api, ui) => {
    let finish = null; // 녹음 중이면 끝내는 함수
    return { record: () => (finish ? finish() : record(api, ui, (f) => { finish = f; }, api.view.cursorId())) };
  },
});

async function record(api, ui, live, target) {
  if (!navigator.mediaDevices?.getUserMedia || !window.AudioWorkletNode) return api.ui.toast('이 브라우저에서는 녹음할 수 없어요', 4);
  const last = (await api.storage.get('last').catch(() => null)) || {};
  const lamejs = api.vendor('lamejs/lamejs.js'); // 창을 여는 동안 미리 불러요
  const { VStack, HStack, Text, Button, Segmented, Meter, Dot, Audio, TextField, IconButton } = ui;

  // ---- 녹음 ----
  let stream = null, ctx = null, enc = null, chunks = [], pend = [], pendN = 0, samples = 0, rate = 48000, level = 0, ticker = 0, bar = null, kbps = 96;
  let phase = 'idle'; // idle → rec ⇄ paused → done
  const BLOCK = 1152 * 8;
  const encodePending = (all = false) => { // 모아 둔 소리를 mp3로 (조금씩)
    if (!enc || (!all && pendN < BLOCK)) return;
    const pcm = new Int16Array(pendN);
    let k = 0;
    for (const a of pend) for (let i = 0; i < a.length; i++) { const v = Math.max(-1, Math.min(1, a[i])); pcm[k++] = v < 0 ? v * 0x8000 : v * 0x7fff; }
    pend = []; pendN = 0;
    for (let i = 0; i < pcm.length; i += 1152) { const out = enc.encodeBuffer(pcm.subarray(i, i + 1152)); if (out.length) chunks.push(out); }
  };
  const warnLeave = (e) => { e.preventDefault(); e.returnValue = ''; }; // 녹음 중에 새로고침 · 탭 닫기를 하면 브라우저가 물어봐요
  async function start() {
    try {
      const { Mp3Encoder } = await lamejs;
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      ctx = new AudioContext();
      rate = ctx.sampleRate;
      enc = new Mp3Encoder(1, rate, kbps);
      const src = URL.createObjectURL(new Blob([TAP], { type: 'text/javascript' }));
      await ctx.audioWorklet.addModule(src); URL.revokeObjectURL(src);
      const node = new AudioWorkletNode(ctx, 'outliner-rec-tap');
      node.port.onmessage = (e) => {
        const m = e.data;
        let sum = 0; for (let i = 0; i < m.length; i++) sum += m[i] * m[i];
        level = Math.max(level, sum / m.length);
        if (phase !== 'rec') return;
        pend.push(m); pendN += m.length; samples += m.length;
        encodePending();
      };
      const mute = ctx.createGain(); mute.gain.value = 0; // 처리기가 계속 돌도록 이어만 두고 소리는 내지 않아요
      ctx.createMediaStreamSource(stream).connect(node); node.connect(mute); mute.connect(ctx.destination);
      stream.getAudioTracks()[0].addEventListener('ended', finish); // 마이크가 빠지면 거기까지 받아요
      api.storage.set('last', { kbps }).catch(() => {});
      phase = 'rec'; // 창이 닫히는 동안의 소리도 받아요
      return true;
    } catch (e) {
      stopMic();
      api.ui.toast(/denied|NotAllowed|Permission/i.test(`${e?.name} ${e?.message}`) ? '마이크를 쓸 수 없어요 — 브라우저 주소창의 권한에서 마이크를 허용해 주세요' : `녹음을 시작하지 못했어요: ${e?.message ?? e}`, 6);
      return false;
    }
  }
  function stopMic() {
    clearInterval(ticker);
    removeEventListener('beforeunload', warnLeave);
    stream?.getTracks().forEach((t) => t.stop());
    ctx?.close().catch(() => {});
    stream = ctx = null;
  }
  const setPhase = (p) => { phase = p; bar?.set({ phase: p }); };
  /** 뒤에서 녹음: 왼쪽 아래 막대만 떠 있어요 */
  function runInBackground() {
    bar = ui.floating({
      id: 'record',
      state: { phase, time: '0:00', level: 0 },
      body: (s) => HStack({ gap: 8 },
        Dot(s.phase === 'rec' ? 'danger' : 'mute', { pulse: s.phase === 'rec' }),
        Text(s.time).css({ fontVariantNumeric: 'tabular-nums' }).attr('data-f', 'time'),
        Meter(s.level).frame({ width: 56 }).attr('data-f', 'meter'),
        s.phase === 'rec' ? IconButton(ui.icon('pause'), () => setPhase('paused'), '일시정지').attr('data-f', 'pause') : IconButton(ui.icon('play'), () => setPhase('rec'), '이어서').attr('data-f', 'resume'),
        IconButton(ui.icon('stop'), finish, '끝내기 — 미리 듣고 넣어요').style('primary').attr('data-f', 'finish'),
      ).attr('data-f', 'recbar').attr('data-phase', s.phase),
    });
    ticker = setInterval(() => { bar.set({ time: fmt(samples / rate), level: Math.min(1, Math.sqrt(level) * 1.4) }); level *= 0.6; }, 100); // 글을 쓰는 데 방해되지 않게 가끔만 다시 그려요
    addEventListener('beforeunload', warnLeave);
    live(finish);
  }
  function finish() {
    if (phase !== 'rec' && phase !== 'paused') return;
    phase = 'done';
    encodePending(true);
    const tail = enc.flush(); if (tail.length) chunks.push(tail);
    stopMic();
    bar.close(); bar = null;
    live(null);
    return review();
  }

  // ---- 시작 창: 음질 · 시작하면 닫혀요 ----
  kbps = RATES.some(([v]) => v === last.kbps) ? last.kbps : 96;
  const go = await ui.sheet({
    title: '녹음', cls: 'narrow',
    state: { kbps, starting: false },
    body: (s, set, close) => VStack({ gap: 14 },
      VStack(Segmented(RATES, s.kbps, (v) => { kbps = v; set({ kbps: v }); }).css({ alignSelf: 'center' }).attr('data-f', 'rate')).attr('data-f', 'rec'),
      VStack({ gap: 6, align: 'center' }, Button('● 시작', async () => {
        if (s.starting) return;
        set({ starting: true });
        if (await start()) close(true); else set({ starting: false });
      }).style('danger').cls('v-wide').autofocus(), Button('취소', () => close(null)).style('plain').size('sm')),
    ),
  });
  api.view.restoreFocus();
  if (go) runInBackground();

  // ---- 끝낸 뒤: 미리 듣기 · 이름 ----
  async function review() {
    const blob = new Blob(chunks, { type: 'audio/mpeg' }), url = URL.createObjectURL(blob), back = api.view.keepCursor(); // 끝내는 순간 쓰던 자리로 돌아와요
    let view = null;
    const res = await ui.sheet({
      title: '녹음', cls: 'narrow', outside: false, // 바깥을 잘못 눌러도 녹음을 잃지 않게
      state: { name: stamp() },
      task: (s) => { view = s; },
      body: (s, set, close) => VStack({ gap: 14 },
        VStack({ gap: 10, align: 'stretch' },
          Audio(url),
          TextField(s.name, (v) => set({ name: v }), { placeholder: '이름', onSubmit: () => close('save') }).autoselect().attr('data-f', 'name'),
          Text(`${fmt(samples / rate)} · ${(blob.size / 1048576).toFixed(blob.size < 1048576 ? 2 : 1)} MB`).font('caption').attr('data-f', 'size'),
        ),
        VStack({ gap: 6 }, Button('넣기', () => close('save')).style('primary').cls('v-wide'),
          HStack({ gap: 8, justify: 'center' }, Button('다시 녹음', () => close('again')).style('plain').size('sm'), Button('버리기', async () => { if (await ui.confirmDelete('이 녹음', '아직 넣지 않았어요')) close(null); }).style('plain').size('sm'))),
      ),
      onKey: (e, s, set, c) => {
        if (e.isComposing || e.key !== 'Escape') return false;
        e.preventDefault(); e.stopPropagation();
        ui.confirmDelete('이 녹음', '창을 닫으면 녹음이 사라져요').then((ok) => ok && c(null)); // 녹음한 게 있으니 묻고 닫아요
        return true;
      },
    });
    URL.revokeObjectURL(url);
    back();
    if (res === 'again') return record(api, ui, live, target);
    if (res !== 'save') return;
    try {
      await api.view.flush();
      const file = `${(view.name.trim() || stamp()).replace(/[\\/:*?"<>|]/g, '-')}.mp3`;
      const r = await api.files.upload(blob, file);
      await api.files.insert([r.markdown], target, { keepFocus: true }); // 뒤에서 한 일이라 커서는 지금 쓰던 자리에
      api.ui.toast(`녹음을 넣었어요 · ${file}`);
    } catch (e) {
      api.ui.toast(`녹음을 넣지 못했어요: ${e.message}`, 5);
    }
  }
}
