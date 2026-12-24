// 첨부 파일 관리 file (예전 af): 목록 · 골라서 내려받기 · 전체 ZIP · 삭제 · 항목으로 넣기 · 안 쓰는 파일 정리 · 폴더 경로 복사 (예전 afx · afo · afz를 합쳤어요)
// 내려받을 때 북마크 · 마크업은 파일 안에 담겨요
import { command } from './_kit.js';
import { GROUPS, KIND, SORTS, grouped, plainText, search, size, sorted } from './_filelist.js';
function make(api, ui, t) {
  const date = (s) => new Date(s * 1000).toLocaleString('ko-KR', { dateStyle: 'short', timeStyle: 'short' });

  async function cleanUnused(list) {
    const orphans = (list ?? (await api.files.list()).files).filter((f) => !f.ref_count && !f.ink_base); // 마크업 원본은 남겨요 (다시 고칠 때 필요)
    if (!orphans.length) { ui.toast('안 쓰는 파일이 없어요', 2); return false; }
    const total = orphans.reduce((s, f) => s + f.size, 0);
    const ok = await ui.confirmDelete('안 쓰는 첨부 정리', `어떤 항목의 글에도 적혀 있지 않은 파일 **${orphans.length}개** (${size(total)})를 컴퓨터에서 **완전히 삭제**할까요? 되돌릴 수 없어요.`, '삭제');
    if (!ok) return false;
    const r = await api.files.remove({ orphans: true });
    ui.toast(`${r.deleted.length}개 삭제 · ${size(r.freed)} 확보`, 3);
    return true;
  }

  const { VStack, HStack, Text, Button, IconButton, Checkbox, Link, Image, Badge, Spacer, TextField, Picker } = ui;

  /** 파일 한 줄: 체크 · 그림(또는 종류) · 이름(새 탭) · 종류 · 크기 · 날짜 · 쓰는 곳 */
  function fileRow(f, s, set, close) {
    const on = s.chosen.includes(f.name), open = s.opened.includes(f.name);
    const toggle = (list, x) => (list.includes(x) ? list.filter((y) => y !== x) : [...list, x]);
    let side;
    if (f.ref_count === 1) side = Button('쓰는 곳 →', () => close({ go: f.refs[0].parent_id, id: f.refs[0].id })).style('plain').size('sm').tooltip('이 파일을 쓰는 항목으로 이동');
    else if (f.ref_count > 1) side = Button(`쓰는 곳 ${f.ref_count} ${open ? '▴' : '▾'}`, () => { set({ opened: toggle(s.opened, f.name) }); if (!s.refs[f.name]) loadRefs(f, set, s); })
      .style('plain').size('sm').selected(open).tooltip('이 파일을 쓰는 항목 모두 보기'); // 여러 곳에서 쓰면 줄 아래에 전부 → 고르면 그 항목으로
    else if (f.ink_base) side = Badge('마크업 원본').tooltip('마크업한 이미지의 원본이에요 — 마크업을 다시 고칠 때 써요 (정리에서 빠져요)');
    else side = Badge('안 쓰는 파일');
    const row = HStack({ gap: 12 },
      Checkbox(on, () => set({ chosen: toggle(s.chosen, f.name) }), '선택 (내려받기 · 삭제 · 항목으로 넣기)'),
      (f.kind === 'image' ? Image(f.url) : Text(KIND[f.kind]).font('caption').align('center')).frame({ width: 44, height: 44 }).radius('sm').background('fill').css({ objectFit: 'cover', display: 'flex', alignItems: 'center', justifyContent: 'center', flex: 'none' }),
      VStack({ gap: 2 }, Link(plainText(f.refs[0]?.content || '') || f.name, f.url).tooltip('새 탭에서 열기'), Text(`${KIND[f.kind]} · ${size(f.size)} · ${date(f.mtime)}`).font('caption')).grow(),
      side,
    ).padding({ x: 10, y: 7 }).radius('md').background(on ? 'fill' : 'transparent').onTap(() => set({ chosen: toggle(s.chosen, f.name) }))
      .attr('data-f', 'file-row').attr('data-unused', !f.ref_count && !f.ink_base);
    if (!open) return row.key(f.name);
    const refs = s.refs[f.name];
    return VStack({ gap: 2 }, row,
      VStack({ gap: 2 }, !refs ? Text('불러오는 중…').font('caption') : refs.error ? Text('불러오지 못했어요').font('caption')
        : refs.map((r) => Button(VStack({ gap: 0, align: 'leading' }, Text(['홈', ...r.path.map((p) => p.content || '(빈 항목)')].slice(-3).join(' › ')).font('caption'), Text(plainText(r.content) || '(빈 항목)').lines(1)),
          () => close({ go: r.parent_id, id: r.id })).style('plain').css({ justifyContent: 'flex-start', textAlign: 'left', width: '100%' }))).padding({ left: 66 }),
    ).key(f.name);
  }
  const loadRefs = (f, set, s) => api.files.refs(f.name).then((r) => set({ refs: { ...s.refs, [f.name]: r.refs || [] } })).catch(() => set({ refs: { ...s.refs, [f.name]: { error: true } } }));

  const VIEW0 = { sortKey: 'mtime', desc: true, group: 'none' };
  /** 묶음 머리: 꺽쇠 · 이름 · 개수 · 크기 — 눌러서 접어요 */
  const groupHead = (g, s, set) => {
    const shut = s.shut.includes(g.name);
    return HStack({ gap: 6 },
      IconButton(ui.icon(shut ? 'unfold' : 'fold'), () => set({ shut: shut ? s.shut.filter((n) => n !== g.name) : [...s.shut, g.name] }), shut ? '펼치기' : '접기'),
      Text(g.name).bold(), Text(`${g.files.length}개 · ${size(g.bytes)}`).font('caption'),
    ).padding({ x: 6, y: 4 }).attr('data-f', 'group').key(`g:${g.name}`);
  };

  async function manage() {
    let view = { ...VIEW0, ...((await api.storage.get('view').catch(() => null)) || {}) }, query = ''; // 정렬 · 묶기는 기억해요 · 찾을 말은 이 창에서만
    for (;;) {
      const data = await api.files.list();
      const files = data.files;
      let st = null; // 창의 상태 (닫은 뒤 고른 파일을 봐요)
      const act = await ui.sheet({
        task: (s) => { st = s; },
        title: '첨부 파일', size: 'wide',
        state: { ...view, query, shut: [], chosen: [], opened: [], refs: {} },
        body: (s, set, close) => {
          const sub = Text(`${files.length}개 · ${size(data.total_size)}${data.missing.length ? ` · 파일이 없는 참조 ${data.missing.length}개` : ''}`).font('caption').tooltip(data.folder);
          if (!files.length) return VStack({ gap: 12 }, sub, Text('첨부한 파일이 없어요. 파일을 항목에 끌어다 놓거나 붙여넣어 보세요.').color('mute').align('center').padding(32),
            HStack({ gap: 6, justify: 'trailing' }, Button('폴더 경로 복사', () => close('open')).style('plain').size('sm').tooltip('첨부가 저장된 폴더'), Button('닫기', () => close('close'))));
          const found = search(files, s.query), groups = grouped(sorted(found, s.sortKey, s.desc), s.group);
          const shownNames = found.map((f) => f.name), allShown = shownNames.length > 0 && shownNames.every((n) => s.chosen.includes(n));
          const hidden = s.chosen.filter((n) => !shownNames.includes(n)).length; // 찾기 밖에 고른 파일도 삭제 · 내려받기에 들어가요 — 숫자로 알려요
          const picked = files.filter((f) => s.chosen.includes(f.name)), bytes = picked.reduce((t, f) => t + f.size, 0);
          const sortBy = (key) => set(s.sortKey === key ? { desc: !s.desc } : { sortKey: key, desc: key !== 'name' });
          return VStack({ gap: 10 },
            sub,
            HStack({ gap: 6 },
              TextField(s.query, (v) => set({ query: v }), { placeholder: '이름 · 종류 · 쓰는 항목 글로 찾기' }).grow().autofocus().label('파일 찾기').attr('data-f', 'query'),
              Picker(GROUPS, s.group, (v) => set({ group: v, shut: [] })).attr('data-f', 'groupby').tooltip('묶기'),
            ),
            HStack({ gap: 4, wrap: true }, // 알약 탭(정렬) · 전체 선택
              SORTS.map(([key, label]) => Button(s.sortKey === key ? `${label} ${s.desc ? '↓' : '↑'}` : label, () => sortBy(key)).style('tab').selected(s.sortKey === key)),
              Spacer(),
              Button(allShown ? '선택 해제' : '전체 선택', () => set({ chosen: allShown ? s.chosen.filter((n) => !shownNames.includes(n)) : [...new Set([...s.chosen, ...shownNames])] })).style('plain').size('sm').disabled(!shownNames.length).attr('data-f', 'all'),
            ),
            (groups.length
              ? VStack({ gap: 2 }, groups.flatMap((g) => [g.name && groupHead(g, s, set), ...(s.shut.includes(g.name) ? [] : g.files.map((f) => fileRow(f, s, set, close)))]))
              : Text('찾은 파일이 없어요').color('mute').align('center').padding(32)).scroll('55vh'),
            // 아래 막대: 고른 게 없으면 정리 · 백업 같은 조용한 단추, 고르면 그 파일들에 할 일 (내려받기만 강조)
            HStack({ gap: 6, wrap: true, justify: 'trailing' },
              Text(picked.length ? `${picked.length}개 선택${hidden ? ` (찾기 밖 ${hidden}개)` : ''} · ${size(bytes)}` : s.query.trim() ? `${found.length}개 찾음` : '').font('caption').attr('data-f', 'count'), Spacer(),
              picked.length
                ? [Button('삭제', () => close('del')).style('plain').color('danger').tooltip('컴퓨터에서 지워요').attr('data-f', 'del'), Button('항목으로 넣기', () => close('add')).style('plain').attr('data-f', 'add'), Button('내려받기', () => close('down')).style('primary').attr('data-f', 'down')]
                : [Button('안 쓰는 파일 정리', () => close('clean')).style('plain').size('sm').attr('data-f', 'clean'), Button('모두 내려받기', () => close('zip')).style('plain').size('sm').tooltip('ZIP 하나로').attr('data-f', 'zip'), Button('폴더 경로 복사', () => close('open')).style('plain').size('sm').tooltip('첨부가 저장된 폴더').attr('data-f', 'open'), Button('닫기', () => close('close'))],
            ).attr('data-f', 'foot'),
          );
        },
      });
      const chosen = new Set(st?.chosen ?? []);
      if (st) { // 다시 열어도 그대로 (지우고 돌아올 때 · 다음에 열 때)
        query = st.query;
        view = { sortKey: st.sortKey, desc: st.desc, group: st.group };
        api.storage.set('view', view).catch(() => {});
      }
      if (act && typeof act === 'object' && act.go !== undefined) {
        await api.view.zoomTo(act.go ?? null);
        setTimeout(() => api.view.highlight([act.id]), 600);
        return;
      }
      if (act === 'open') { const { folder } = await api.files.list(); try { await navigator.clipboard.writeText(folder); ui.toast(`복사했어요: ${folder}`, 4); } catch { ui.toast(`첨부 폴더: ${folder}`, 8); } return; }
      if (act === 'zip') { await api.files.download('all'); return; } // 전체를 ZIP 하나로 (북마크 · 마크업은 파일 안에)
      if (act === 'down') { // 하나면 그 파일, 여럿이면 ZIP 하나로 (글에 적힌 이름으로 저장돼요)
        if (!chosen.size) { ui.toast('먼저 내려받을 파일을 선택하세요', 2.5, true); continue; }
        await api.files.download([...chosen]); // 하나면 그 파일 · 여럿이면 ZIP (북마크 · 마크업은 파일 안에)
        return;
      }
      if (act === 'clean') { if (await cleanUnused(files)) continue; return; }
      if (act === 'add') {
        if (!chosen.size) { ui.toast('먼저 항목으로 넣을 파일을 선택하세요', 2.5, true); continue; }
        const label = (f) => f.refs[0]?.content?.match(/\[([^\]]*)\]\(/)?.[1] || KIND[f.kind];
        const tokens = files.filter((f) => chosen.has(f.name)).map((f) => `![${label(f)}](${f.url})`);
        const n = await api.files.insert(tokens);
        ui.toast(`${n}개 파일을 항목으로 넣었어요`, 2.5);
        return;
      }
      if (act === 'del') {
        if (!chosen.size) { ui.toast('먼저 삭제할 파일을 선택하세요', 2.5, true); continue; }
        const inUse = files.filter((f) => chosen.has(f.name) && f.ref_count).length;
        const ok = await ui.confirmDelete('선택한 첨부 삭제', `**${chosen.size}개** 파일을 컴퓨터에서 완전히 삭제할까요?${inUse ? `\n\n그중 **${inUse}개**는 아직 항목에서 쓰고 있어서, 삭제하면 그 항목의 미리보기가 깨져요.` : ''}`, '삭제');
        if (ok) {
          const r = await api.files.remove({ names: [...chosen], force: true });
          ui.toast(`${r.deleted.length}개 삭제 · ${size(r.freed)} 확보`, 3);
          await api.view.refresh();
        }
        continue;
      }
      return;
    }
  }

  const namesOf = (v) => (Array.isArray(v) ? v : String(v ?? '').split(',')).map((x) => String(x).trim()).filter(Boolean);
  /** 창 없이: list · clean · zip · download · delete · add (묻는 일은 부르는 쪽이 맡아요) */
  async function fileWith({ action = 'list', names, query }) {
    const chosen = namesOf(names);
    if (['download', 'delete', 'add'].includes(action) && !chosen.length) return { ok: false, message: 'names에 파일 이름을 주세요 (list로 볼 수 있어요)' };
    if (action === 'zip') { await api.files.download('all'); return '전체 ZIP을 내려받아요'; }
    if (action === 'download') { await api.files.download(chosen); return `${chosen.length}개 파일을 내려받아요`; }
    if (action === 'clean' || action === 'delete') {
      const r = await api.files.remove(action === 'clean' ? { orphans: true } : { names: chosen, force: true });
      await api.view.refresh();
      return `${r.deleted.length}개 삭제 · ${size(r.freed)} 확보`;
    }
    const { files, total_size: total } = await api.files.list();
    if (action === 'add') {
      const label = (f) => f.refs[0]?.content?.match(/\[([^\]]*)\]\(/)?.[1] || KIND[f.kind];
      const n = await api.files.insert(files.filter((f) => chosen.includes(f.name)).map((f) => `![${label(f)}](${f.url})`));
      return `${n}개 파일을 항목으로 넣었어요`;
    }
    const found = search(files, query);
    return `첨부 ${files.length}개 · ${size(total || 0)}${query ? ` · 찾은 파일 ${found.length}개` : ''}\n${found.slice(0, 50).map((f) => `- ${f.name} (${KIND[f.kind]} · ${size(f.size)} · 쓰는 곳 ${f.ref_count})`).join('\n')}`;
  }

  return {
    fileWith,
    file: manage, // 안 쓰는 파일 정리 · 폴더 경로 복사 · 전체 ZIP은 이 창의 단추로 (예전 af · afx · afo · afz)
  };
}

export default (api) => command(api, { name: 'file', category: '파일', risk: 'destroy', params: { action: { one: ['list', 'clean', 'zip', 'download', 'delete', 'add'], desc: 'list(목록, 기본) · clean(안 쓰는 파일 삭제) · zip(전체 내려받기) · download · delete(완전 삭제) · add(항목으로 넣기)' }, names: { desc: 'download · delete · add: 저장 이름들 (쉼표로)' }, query: { type: 'text', desc: 'list: 찾을 말' } }, perform: (a, u, t, v) => make(a, u, t).fileWith(v), label: '첨부 파일 관리', preload: false, make });
