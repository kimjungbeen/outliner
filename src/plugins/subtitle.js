// 자막을 항목으로 — 명령 이름 subtitle (기본 단축키 없음 — ⌘/에서 지정)
// 커서가 있는 영상 · 오디오 항목 아래에 자막을 한 줄씩 항목으로 넣어요. 앞의 시간은 북마크 링크예요 — ⌘+클릭하면 그 자리부터 재생돼요.
// 자막: 영상 안의 글자 자막(MP4 · MOV) · 없으면 .srt · .vtt 파일을 골라요.
import { command } from './_kit.js';

export default (api) => command(api, {
  name: 'subtitle', category: '파일', preload: false, params: { track: { type: 'number', desc: '파일 안 자막 번호 (0부터, 기본 0)' } },
  async perform(a, u, t, { track = 0 }) {
    const found = findMedia(a);
    if (!found) return { ok: false, message: '영상 · 오디오 항목에 커서를 두세요' };
    let none = false;
    const put = await putCues(a, found, (tracks) => { none = !tracks[+track]; return tracks[+track]?.cues ?? null; });
    if (put.dup) return { ok: false, message: DUP };
    return put.n ? `자막 ${put.n}줄을 넣었어요` : { ok: false, message: none ? '파일 안에 그 자막이 없어요 (.srt · .vtt 파일은 창에서 골라 주세요)' : '넣을 자막이 없어요' };
  },
  label: '영상 자막을 항목으로',
  make: (api, ui) => ({ subtitle: () => subtitle(api, ui) }),
});

/** 커서 항목 · 그 위 항목 · 지금 화면에서 가장 가까운 영상 · 오디오 */
function findMedia(api) {
  for (let n = api.nodes.get(api.view.cursorId() ?? api.view.zoomId()); n; n = n.parent_id == null ? null : api.nodes.get(n.parent_id)) {
    const f = api.files.tokens(n.content).find((x) => x.kind === 'video' || x.kind === 'audio');
    if (f) return { node: n, file: f };
  }
  return null;
}

const FILE = '__file';
async function chooseCues(api, ui, tracks) {
  if (tracks.length === 1) return tracks[0].cues;
  const options = [...tracks.map((t, i) => [String(i), `${t.label} (${t.cues.length}줄)`]), [FILE, '파일에서 (.srt · .vtt)']];
  const f = tracks.length
    ? await ui.form({ title: '어떤 자막을 넣을까요?', submit: '넣기', values: { track: '0' }, fields: [{ key: 'track', label: '자막', type: 'seg', options }] })
    : await ui.form({ title: '파일 안에 자막이 없어요', submit: '자막 파일 고르기', values: {}, fields: [] });
  if (!f) return null;
  if (tracks.length && f.track !== FILE) return tracks[+f.track].cues;
  const picked = await api.files.pickCaptions();
  if (picked && !picked.cues.length) { api.ui.toast(`${picked.name}에서 자막을 찾지 못했어요`, 4); return null; }
  return picked?.cues || null;
}

const DUP = '이미 자막 항목이 있어요 — 다시 넣으려면 그 항목들을 지우고 실행해 주세요';
/** 자막을 항목으로 넣어요. pick(자막들) → 넣을 줄들 | null → { n } | { dup: true } */
async function putCues(api, { node, file }, pick) {
  await api.view.flush();
  await api.nodes.loadSubtree(node.id);
  if (api.nodes.children(node.id).some((k) => k.content.includes(`media=${encodeURIComponent(file.url)}`))) return { dup: true };
  const cues = await pick(await api.files.subtitles(file.url));
  if (!cues) return { n: 0 };
  const items = cues.map((c) => ({ depth: 0, text: `[${c.at}](${api.files.mediaLink(file.url, c.t, { node: node.id, at: node.parent_id })}) ${c.text}` }));
  await api.nodes.importItems(node.id, null, items);
  if (node.collapsed) await api.nodes.update(node.id, { collapsed: false });
  await api.view.refresh();
  return { n: items.length };
}

async function subtitle(api, ui) {
  const found = findMedia(api);
  if (!found) return api.ui.toast('영상 · 오디오 항목에 커서를 두세요', 4);
  const cursor = api.view.cursorId();
  const back = () => { if (cursor != null) api.view.focus(cursor); }; // 항목을 넣지 않고 끝나면 커서를 제자리로
  try {
    const put = await putCues(api, found, (tracks) => chooseCues(api, ui, tracks));
    if (put.dup) { api.ui.toast(DUP, 5); return back(); }
    if (!put.n) return back();
    api.ui.toast(`자막 ${put.n}줄을 넣었어요`);
  } catch (e) { api.ui.toast(`자막을 넣지 못했어요: ${e.message}`, 4); back(); }
}
