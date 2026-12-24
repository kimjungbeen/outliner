// 한꺼번에 하기 (each) — pick처럼 정규식 · 순서 · 단계로 고르고, 화면에서 고르거나 키를 누르지 않고 데이터를 바로 고쳐요.
//   고르기와 고치기를 서버에서 해요(api.nodes.pick → backend/pick.py): 화면 아래가 백만 개를 넘어도 브라우저로 불러오지 않고,
//   접힌 곳을 펼치지 않고, 화면은 한 번만 다시 그려요 (pick + key는 고른 항목을 화면에 보여야 해서 펼치고 그려요).
//   do: fold(접기) · unfold(펼치기) · indent(들여쓰기 = Tab) · outdent(내어쓰기 = Shift+Tab) · delete(하위까지 지우기 — 한 번 물어요)
//       · replace(찾아 바꾸기 — 예전 replace 명령: find · to · regex · icase. 고르기를 주지 않으면 찾을 글이 있는 항목 모두)
//   들여쓰기 · 내어쓰기는 여러 항목을 고른 채 Tab · Shift+Tab과 같아요: 고른 항목의 하위는 함께 움직이고(따로 세지 않아요),
//   이어서 고른 형제들은 한 묶음으로 바로 앞(고르지 않은) 형제 밑 맨 끝으로 · 내어쓰기는 부모 바로 뒤로.
//   들여쓰기 · 내어쓰기 · 지우기는 ⌘Z 한 번에 통째로 되돌려요 (api.nodes.apply가 서버에 전 모습을 남겨요).
//   화면에서 항목을 고른 채 부르면 그 항목들만 돌아요 ('어디서' — 조건은 '더 보기'의 '조건으로 골라서'를 켜야 · 바꾸기는 고른 항목 중 찾을 글이 있는 것). 매크로 · AI도 같아요
//   접기 · 펼치기는 앱의 접기처럼 기록하지 않고(그만큼 빨라요), 매크로 · AI도 묻지 않고 해요 (riskOf). 고르기는 _picker.js (pick과 같이)
import { command } from './_kit.js';
import { PICK_FIELDS, byOf, pickSaved, pickText, pickValues, viewOf, whereOf } from './_picker.js';
import { escapeRe } from '/kit/text.js';

const DO = [['fold', '접기'], ['unfold', '펼치기'], ['indent', '들여쓰기'], ['outdent', '내어쓰기'], ['delete', '지우기'], ['replace', '바꾸기']];
const NAME = Object.fromEntries(DO), DONE = { fold: '접었어요', unfold: '펼쳤어요', indent: '들여썼어요', outdent: '내어썼어요', delete: '지웠어요', replace: '바꿨어요' };
// 바꾸기의 바로 고르기 (찾을 글 · 바꿀 글을 채우고 고칠 자리 #태그를 골라 둬요 — 모두 정규식)
const REPLACE_PRESETS = [
  ['앞에 붙이기', { find: '^', to: '#태그 ', rx: true, $focus: 'to', $select: '#태그' }],
  ['뒤에 붙이기', { find: '$', to: ' #태그', rx: true, $focus: 'to', $select: '#태그' }],
  ['떼기', { find: '\\s*#태그(?=\\s|$)', to: '', rx: true, $focus: 'find', $select: '#태그' }],
];
/** 바꾸기: 고르기를 따로 하지 않으면 찾을 글이 있는 항목 모두 → 서버 고르기 { by: 'find', value } (^ · $처럼 자리만 맞아도 돼요) */
const matchOf = ({ find = '', rx = false, i = false }) => (find ? { by: 'find', value: `/${rx ? find : escapeRe(find)}/${i ? 'i' : ''}` } : null);
const replaceOf = (v) => ({ find: v.find, to: v.to ?? '', regex: !!v.rx, icase: !!v.i });
const isReplace = (v) => v.do === 'replace';
/** 화면에서 고른 항목만 돌까 (고른 게 있으면 기본) */
const inSel = (v, sel) => sel.length > 0 && v.within !== 'all';
/** 조건이 없어도 되나: 고른 항목만 · 바꾸기(찾을 글이 있는 항목) → 조건은 '조건으로 골라서'를 켤 때만 */
const free = (v, sel) => isReplace(v) || inSel(v, sel);
const picking = (v, sel) => !free(v, sel) || !!v.narrow;
/** 창 값 → 서버에 보낼 고르기.
 *  sel(화면에서 고른 항목)이 있으면 그 항목들 안에서만: 조건을 더 걸지 않으면 고른 항목 모두 (by 'all') */
function whereFor(v, sel = []) {
  const w = picking(v, sel) ? whereOf(v) : isReplace(v) ? matchOf(v) : { by: 'all', value: '' };
  return w && inSel(v, sel) ? { ...w, only: sel } : w;
}

function make(api, ui) {
  const fail = (message) => ({ ok: false, message });
  /** 서버 결과(act를 한) → 결과 글 */
  async function done(r, act) {
    if (!r) return fail('re(정규식) · nth(순서) · level(단계) 중 하나를 주세요');
    if (r.error) return fail(r.error);
    if (!r.picked) return fail('고른 항목이 없어요');
    if (!r.count) return fail(`고른 ${r.picked}개 중 ${NAME[act]}할 것이 없어요 (이미 그렇거나, 하위가 없거나, 더 갈 데가 없어요)`);
    return { ok: true, message: `${r.count}개 항목을 ${DONE[act]}` };
  }

  /** 서버에 묻기 · 하기 — 고르기(where)와 바꾸기 값을 함께 */
  const PREVIEW = 150;
  let sel = []; // 부를 때 화면에서 고른 항목 (창이 뜨면 고르기가 풀릴 수 있어 먼저 기억해요)
  const askFor = (v) => { const w = whereFor(v, sel); return w ? api.nodes.pick({ ...w, preview: PREVIEW, act: v.do, ...(isReplace(v) ? { replace: replaceOf(v) } : {}) }) : null; };
  const doFor = (v) => { const w = whereFor(v, sel); return w ? api.nodes.apply([{ where: w, do: v.do, ...(isReplace(v) ? { replace: replaceOf(v) } : {}) }]) : null; };

  /** given: 부를 때 하이라이트한 글자 → 바꾸기의 찾을 글로 (글자 그대로) */
  async function each(given = '') {
    sel = api.view.selection();
    await api.view.flush?.();
    const last = (await api.storage.get('last').catch(() => null)) || {};
    const text = typeof given === 'string' ? given : '';
    let cur = null;
    const NOTHING = '바뀔 것이 없어요';
    const f = await ui.form({
      title: '한꺼번에 하기', submit: '하기', focus: text ? 'to' : ({ nth: 'nth', depth: 'level' }[last.by] || 're'),
      values: { ...pickValues(last, 'depth'), do: text ? 'replace' : last.do || 'fold', within: sel.length ? 'sel' : 'all', narrow: false,
        find: text || (last.find ?? ''), to: text ? '' : last.to ?? '', rx: text ? false : !!last.rx, i: text ? false : !!last.i },
      moreOpen: (v) => v.narrow || (isReplace(v) && v.i),
      fields: [
        { key: 'do', type: 'seg', label: '무엇을', options: DO },
        { key: 'find', label: '찾을 글', type: 'text', show: isReplace },
        { key: 'rx', type: 'check', label: '정규식', inline: true, show: isReplace },
        { key: 'to', label: (v) => (v.rx ? '바꿀 글 ($1 = 첫 괄호)' : '바꿀 글'), type: 'text', show: isReplace },
        { type: 'presets', items: REPLACE_PRESETS, key: 'find', show: isReplace },
        ...(sel.length ? [{ key: 'within', type: 'seg', label: '어디서', options: [['sel', `고른 ${sel.length}개`], ['all', '이 화면 모두']] }] : []),
        { key: 'i', type: 'check', label: '대소문자 무시', more: true, show: isReplace },
        { key: 'narrow', type: 'check', label: '조건으로 골라서', more: true, show: (v) => free(v, sel) },
        ...PICK_FIELDS.map((x) => ({ ...x, show: (v) => picking(v, sel) && (x.show ? x.show(v) : true) })),
      ],
      history: {
        key: 'each',
        show: (v) => (isReplace(v) ? `${NAME.replace} · ${v.rx ? `/${v.find}/` : v.find} → ${v.to ?? ''}` : `${NAME[v.do]} · ${pickText(v)}`),
        pick: (v) => ({ ...pickSaved(v), do: v.do, find: v.find, to: v.to, rx: v.rx, i: v.i, narrow: isReplace(v) && (v.narrow ?? v.scope === 'pick') }), // scope: 예전 기록
      },
      previewLabel: '바뀔 항목',
      preview: async (v) => { // 서버에서 계산 (바꾸지 않고 몇 개가 바뀔지만)
        if (isReplace(v) && !v.find) return { ok: false, rows: [{ muted: true, text: '찾을 글을 적으세요' }], submit: NAME.replace };
        let r;
        try { r = await askFor(v); } catch (e) { r = { error: e.message }; }
        cur = r && !r.error ? { v, r } : null;
        const view = viewOf(r);
        if (!r || r.error || !r.picked) return { ...view, submit: NAME[v.do] };
        return { ...view, ok: r.count > 0, submit: r.count ? `${r.count}개 ${NAME[v.do]}` : NAME[v.do], note: r.count ? `${r.total}개 중 ${r.count}개` : NOTHING };
      },
    });
    if (!f || !cur?.r.count) return;
    api.storage.set('last', { ...pickSaved(f), do: f.do, find: f.find, to: f.to, rx: f.rx, i: f.i }).catch(() => {});
    if (f.do === 'delete' && !(await ui.confirmDelete('지우기', `**${cur.r.count}개 항목** — 하위 항목까지 지울까요? ⌘Z로 되살릴 수 있어요.`))) return;
    const r = await done(await doFor(f), f.do);
    ui.toast(r.message, 3, !r.ok);
  }

  /** 창 없이 값으로 (매크로 · AI) — 바꾸기는 find · to · regex · icase (re · nth · level을 주지 않으면 찾을 글이 있는 항목 모두) */
  async function eachWith({ do: act, re = '', nth = '', level = '', find = '', to = '', regex = false, icase = false }) {
    const by = byOf({ re, nth, level });
    sel = api.view.selection(); // 화면에서 고른 항목이 있으면 그 안에서만 (조건이 없으면 고른 항목 모두)
    if (act === 'replace' && !find) return fail('바꾸기에는 find(찾을 글)를 주세요');
    if (!by && act !== 'replace' && !sel.length) return fail('re(정규식) · nth(순서) · level(단계) 중 하나를 주세요 (또는 화면에서 항목을 고르고)');
    await api.view.flush?.();
    const v = { do: act, by: by || 're', re, nth, level: String(level), within: 'sel', narrow: !!by, find, to, rx: regex === true || regex === 'true', i: icase === true || icase === 'true' };
    const r = await doFor(v);
    // 할 것이 없으면 실패가 아니라 그대로 둬요 — 매크로가 거기서 멈추지 않게 (예: ### 제목이 없는 글에 '### 들여쓰기' 줄)
    if (r && !r.error && !r.picked) return { ok: true, message: '고른 항목이 없어서 그대로 뒀어요' };
    if (r && !r.error && !r.count) return { ok: true, message: `고른 ${r.picked}개 중 ${NAME[act]}할 것이 없어서 그대로 뒀어요` };
    return done(r, act);
  }

  return { each, eachWith };
}

export default (api) => command(api, {
  name: 'each', category: '편집', keys: 'Alt+G', // 예전 replace의 단축키
  label: '한꺼번에 접기 · 바꾸기 · 지우기',
  risk: 'destroy', // 지우기도 해요 (매크로에서는 실행 전에 한 번 물어요)
  riskOf: (v) => (v.do === 'delete' ? 'destroy' : v.do === 'fold' || v.do === 'unfold' ? 'read' : 'change'), // 접기 · 펼치기는 묻지 않아요
  params: {
    do: { one: DO.map(([v]) => v), required: true, desc: 'fold(접기) · unfold(펼치기) · indent(들여쓰기, Tab과 같이) · outdent(내어쓰기) · delete(하위까지 지우기) · replace(찾아 바꾸기 — find · to)' },
    re: { type: 'text', desc: "정규식으로 고르기 (예: '^[^#]' · '/^todo/i')" },
    level: { type: 'text', desc: '단계로 고르기 (1 = 화면 바로 아래): 2 · 2+ · 1-2 · last · leaf · 식(d, h, kids …)' },
    nth: { type: 'text', desc: '순서로 고르기 (문서 차례로 1부터): first · last · 3 · -1 · 2-4 · even · 3n · n % 2 == 0' },
    find: { type: 'text', when: { do: 'replace' }, desc: 'replace: 찾을 글 (re · nth · level이 없으면 이 글이 있는 항목 모두)' },
    to: { type: 'text', when: { do: 'replace' }, desc: 'replace: 바꿀 글 (regex면 $1 · $&)' },
    regex: { type: 'boolean', when: { do: 'replace' }, desc: 'replace: find가 정규식이면 true' },
    icase: { type: 'boolean', when: { do: 'replace' }, desc: 'replace: 대소문자 무시면 true' },
  },
  examples: [{ say: '2단계부터 다 접어 줘', args: { do: 'fold', level: '2+' } }, { say: '#로 시작하지 않는 줄을 들여써', args: { do: 'indent', re: '^[^#]' } }, { say: 'todo로 시작하는 항목을 지워', args: { do: 'delete', re: '^todo' } }, { say: '보고서를 리포트로 전부 바꿔 줘', args: { do: 'replace', find: '보고서', to: '리포트' } }, { say: '2단계 항목 앞에 #장을 붙여', args: { do: 'replace', level: '2', find: '^', to: '#장 ', regex: true } }],
  perform: (a, u, t, v) => make(a, u).eachWith(v),
  preload: false, // 서버에서 계산해요 — 화면 아래를 불러오지 않아요
  make,
});
