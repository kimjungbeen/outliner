// 보관함 (vault) — 글 · 첨부 · 설정을 두는 폴더를 바꿔요. 서버를 다시 켤 때부터 그 폴더를 써요 — 창의 '지금 다시 켜기'면 서버가 스스로 다시 켜지고 화면을 새로 열어요
// 창 하나에서: 지금 보관함 · 써 온 보관함(기록은 보관함 밖 vaults.json이라 바꿔도 그대로) → 다른 폴더 고르기(눌러 들어가거나 경로 적기) → 확인 → 다시 켜기
// 폴더 목록은 서버가 줘요 (브라우저 파일 창은 고른 폴더의 실제 경로를 알려 주지 않아서)
// 빈 폴더 → 지금 글을 옮겨 가거나(켜면서 옮겨요) 새로 시작 · 글이 있는 폴더 → 그 글을 써요 (지금 글은 그 자리에 그대로)
import { command } from './_kit.js';
import { sceneKit } from './_scene.js';

const OLD = '서버가 예전 판이에요 — 서버를 껐다 켠 뒤(Ctrl+C → python -m outliner) 새로고침해 주세요';
const nameOf = (path) => path.split(/[\\/]/).filter(Boolean).at(-1) || path;
const join = (dir, name) => `${dir.replace(/[\\/]$/, '')}${dir.includes('\\') ? '\\' : '/'}${name}`;

/** 서버를 다시 켜서 바꿔 둔 보관함으로 → 켜지면 화면 새로고침 */
async function restartNow({ ui, vault }) {
  ui.toast('서버를 다시 켜는 중… (옮겨 가기면 잠깐 걸려요)', 180);
  let r;
  try { r = await vault.restart(); } catch { r = { error: OLD }; }
  if (r.ok) { location.reload(); return; }
  ui.toast(r.error || '서버가 다시 켜지지 않았어요 — 터미널을 보고 서버를 켜 주세요 (python -m outliner)', 8, true);
}

/** 보관함 창 → '지금 다시 켜기'를 눌렀으면 'restart' */
function vaultSheet(api, info) {
  const { ui, vault } = api;
  const { VStack, HStack, Text, Button, IconButton, Badge, Spacer, TextField, Icon } = ui;
  const { badge, main, quiet, headline, scene, pick } = sceneKit(api);

  // 써 온 보관함: 기본 위치 → 기록 (지금 것 · 같은 경로는 빼고)
  const known = [], seen = new Set([info.path, info.next]);
  const add = (path, note) => { if (path && !seen.has(path)) { seen.add(path); known.push({ path, note }); } };
  const base = info.history.find((h) => h.path === info.default);
  if (!base || base.exists) add(info.default, '기본');
  for (const h of info.history) add(h.path, !h.exists ? '폴더 없음' : h.has_data ? '' : '비어 있음');

  const view = (s, set, close) => {
    const go = async (path, hidden = s.hidden) => {
      try {
        const d = await vault.browse(path, { hidden });
        set(d.error ? { error: d.error } : { step: 'browse', d, at: d.path, hidden, name: null, error: '' });
      } catch { set({ error: OLD }); } // 서버가 이 기능보다 먼저 켜져서 없으면(404) 답이 JSON이 아니에요
    };
    const choose = async (path) => {
      const chk = await vault.check(path);
      if (chk.error) set({ error: chk.error });
      else if (chk.current && !info.next) set({ error: '지금 쓰는 보관함이에요' });
      else if (chk.current) keep();
      else set({ step: 'confirm', target: chk, error: '' });
    };
    const keep = async () => { // 바꿔 둔 것 취소
      const r = await vault.set(info.path);
      if (r.error) set({ error: r.error }); else { close(null); ui.toast('바꾸지 않고 지금 보관함을 계속 써요'); }
    };
    const save = async (move) => {
      if (s.busy) return;
      set({ busy: true });
      const r = await vault.set(s.target.path, { move });
      set(r.error ? { busy: false, error: r.error } : { busy: false, error: '', step: 'done', target: { ...s.target, path: r.path, move } });
    };
    const error = s.error && Text(s.error).font('callout').color('danger').wrap().attr('data-f', 'error');
    const folder = (name, sub, tag, action) => HStack({ gap: 10 }, Icon(api.icon('folder', 16)).color('mute'),
      VStack({ gap: 0 }, Text(name).lines(1), sub && Text(sub).font('caption').lines(1)).grow(), tag && Badge(tag))
      .padding({ x: 10, y: 7 }).radius('md').cls('v-row v-tappable').onTap(action);

    if (s.step === 'done') return scene('check', 'ok', headline('다시 켜면 바뀌어요'), [s.target.path],
      VStack({ gap: 6, align: 'center' }, main('지금 다시 켜기', () => close('restart')).autofocus().attr('data-f', 'restart'), quiet('나중에', () => close(null)).attr('data-f', 'later')).frame({ width: '100%' }),
    ).attr('data-f', 'done');

    if (s.step === 'confirm') {
      const back = quiet('뒤로', () => set({ step: s.d ? 'browse' : 'home', error: '' })).attr('data-f', 'back');
      return s.target.has_data
        ? scene('folder', 'link', headline(`${nameOf(s.target.path)}의 글을 쓸까요?`), [s.target.path, '지금 글은 그 자리에 그대로 있어요'], error,
          VStack({ gap: 6, align: 'center' }, main('이 보관함 쓰기', () => save(false)).disabled(s.busy).autofocus().attr('data-f', 'use'), back).frame({ width: '100%' }))
        : scene('folder', 'link', headline('지금 글도 옮길까요?'), [s.target.path], error,
          VStack({ gap: 8 },
            pick('move', () => save(true), 'download', 'link', '옮겨 가기', '글 · 첨부 · 설정을 모두 새 폴더로').disabled(s.busy).autofocus(),
            pick('fresh', () => save(false), 'plus', 'link', '새로 시작', '빈 보관함으로 · 지금 글은 그대로').disabled(s.busy),
          ).frame({ width: '100%' }), back);
    }

    if (s.step === 'browse') {
      const { d } = s, made = s.name?.trim();
      return VStack({ gap: 12 },
        HStack({ gap: 4 },
          IconButton(ui.icon('up'), () => go(d.parent), '위 폴더로').disabled(!d.parent).attr('data-f', 'up'),
          IconButton(ui.icon('home'), () => go(d.home), '홈 폴더로').attr('data-f', 'home'),
          TextField(s.at, (v) => set({ at: v }), { mono: true, onSubmit: () => go(s.at) }).grow().label('폴더 경로').tooltip('경로를 적고 Enter').attr('data-f', 'cwd')),
        d.roots.length > 1 && HStack({ gap: 4, wrap: true }, d.roots.map((r) => Button(r, () => go(r)).style('pill').key(r))),
        VStack({ gap: 0 }, d.dirs.length
          ? d.dirs.map((x) => folder(x.name, '', x.has_data && '보관함', () => go(x.path)).attr('data-f', 'dir').key(x.path))
          : Text('안에 폴더가 없어요').color('mute').align('center').padding(20)).scroll('40vh').attr('data-f', 'dirs').key(d.path),
        s.name === null
          ? HStack({ gap: 4 }, quiet('새 폴더', () => set({ name: '' })).attr('data-f', 'new'), Spacer(), quiet(s.hidden ? '숨은 폴더 빼기' : '숨은 폴더 보기', () => go(d.path, !s.hidden)).attr('data-f', 'hidden'))
          : TextField(s.name, (v) => set({ name: v }), { placeholder: '새 폴더 이름', onSubmit: () => made && choose(join(d.path, made)) }).autofocus().attr('data-f', 'name'),
        error,
        VStack({ gap: 6, align: 'center' },
          (s.name === null ? main('이 폴더 쓰기', () => choose(d.path)) : main('새 폴더 쓰기', () => choose(join(d.path, made))).disabled(!made)).attr('data-f', 'pick'),
          quiet('뒤로', () => (s.name === null ? set({ step: 'home', d: null, error: '' }) : set({ name: null, error: '' }))).attr('data-f', 'back')),
      );
    }

    return VStack({ gap: 18 },
      HStack({ gap: 14 }, badge('folder', 'link', 48),
        VStack({ gap: 2 }, Text(nameOf(info.path)).font('headline').lines(1), Text(info.path).font('caption').wrap().css({ overflowWrap: 'anywhere' })).grow()).attr('data-f', 'now'),
      info.next && VStack({ gap: 8 },
        VStack({ gap: 2 }, Text(nameOf(info.next)).font('headline').lines(1), Text(info.move ? '다시 켜면 글을 옮기고 이 보관함을 써요' : '다시 켜면 이 보관함을 써요').font('caption').wrap()).tooltip(info.next),
        HStack({ gap: 6 }, Button('지금 다시 켜기', () => close('restart')).size('sm').attr('data-f', 'restart'), quiet('취소', keep).attr('data-f', 'keep')),
      ).padding({ x: 14, y: 12 }).radius('md').tint('link').attr('data-f', 'next'),
      known.length > 0 && VStack({ gap: 4 }, Text('쓰던 보관함').font('caption'),
        VStack({ gap: 0 }, known.map((k) => folder(nameOf(k.path), k.path, k.note, () => choose(k.path)).tooltip(k.path).attr('data-f', 'known').key(k.path))).scroll('36vh')),
      error,
      VStack({ gap: 6, align: 'center' }, main('다른 폴더 고르기', () => go(info.next || info.path)).autofocus().attr('data-f', 'browse'), quiet('닫기', () => close(null)).attr('data-f', 'close')),
    );
  };
  return ui.sheet({ title: '보관함', cls: 'narrow', state: { step: 'home', d: null, at: '', name: null, hidden: false, target: null, busy: false, error: '' }, body: view });
}

export default (api) => command(api, {
  name: 'vault', category: '파일', risk: 'destroy', params: { path: { type: 'text', required: true, desc: '보관함 폴더 경로' }, move: { type: 'boolean', desc: '빈 폴더로 지금 글을 옮겨 가면 true (기본: 새로 시작)' } },
  async perform({ vault }, u, t, { path, move = false }) {
    const info = await vault.get();
    if (info.fixed) return { ok: false, message: `이 실행은 보관함이 정해져 있어요: ${info.path}` };
    const chk = await vault.check(path);
    if (chk.error) return { ok: false, message: chk.error };
    if (chk.current && !info.next) return '지금 쓰는 보관함이에요';
    const res = await vault.set(chk.path, chk.current || chk.has_data ? {} : { move: !!move });
    if (res.error) return { ok: false, message: res.error };
    return chk.current ? '바꿔 둔 것을 취소했어요' : `서버를 다시 켜면 ${res.path}를 써요${move && !chk.has_data ? ' (켜면서 지금 글을 옮겨요)' : ''}`;
  },
  label: '보관함 바꾸기', menu: true, preload: false,
  make: (api) => ({
    async vault() {
      const info = await api.vault.get();
      if (info.fixed) return api.ui.toast(`이 실행은 보관함이 정해져 있어요: ${info.path}`, 4);
      if (await vaultSheet(api, info) === 'restart') await restartNow(api);
    },
  }),
});
