# 아웃라이너 플러그인 API

플러그인을 만들 때 쓰는 `api`의 설명서예요. 플러그인은 앱과 이 `api`로만 만나요.

- 코드의 기준은 [`src/static/api.js`](../src/static/api.js)예요.
- UI 부품의 수식어까지 자세히 보려면 [`src/static/view/README.md`](../src/static/view/README.md)를 봐요.

## 차례

- [빠르게 시작](#빠르게-시작)
- [지켜야 할 규칙](#지켜야-할-규칙)
- [명령 만들기: `command`](#명령-만들기-command)
- [값으로 바로 실행하기: `perform`](#값으로-바로-실행하기-perform)
- [`api.commands`](#apicommands) · [`api.doc`](#apidoc--항목-다루기-쉬운-길) · [`api.nodes`](#apinodes--낮은-길-ops를-직접) · [`api.view`](#apiview) · [`api.text`](#apitext)
- [`api.files`](#apifiles) · [`api.export`](#apiexport) · [`api.backup`](#apibackup) · [`api.vault`](#apivault)
- [`api.ui`](#apiui) · [패널과 화면 분할](#패널과-화면-분할-apiuifloating)
- [`api.storage` · `api.store`](#apistorage--apistore) · [`api.secrets`](#apisecrets) · [`api.net`](#apinet) · [`api.md`](#apimd) · [`api.mobile`](#apimobile) · [`api.vendor`](#apivendor)
- [자주 쓰는 모양](#자주-쓰는-모양)

## 빠르게 시작

`src/plugins/`에 파일 하나를 만들면 명령 하나가 돼요. 파일 이름과 명령 이름은 같아야 해요. 탭을 새로고침하면 ⌘/ 명령 목록에 나타나요.

```js
// src/plugins/hello.js
import { command } from './_kit.js';

export default (api) => command(api, {
  name: 'hello',
  label: '인사하기 (알림을 띄워요)',
  preload: false,
  make: (api, ui, t) => ({
    hello: () => ui.toast('안녕'),
  }),
});
```

앱이 켜질 때 `src/plugins/`의 `.js`를 이름 순서대로 불러요. 각 파일의 `default` 함수가 `api`를 받아요. `_`로 시작하는 파일은 명령이 아니라 여러 명령이 같이 쓰는 도구예요. 한 파일이 실패해도 다른 명령은 그대로 불러와요.

## 지켜야 할 규칙

`tests/boundary_test.py`가 플러그인 코드를 훑어 확인해요.

| 하면 안 돼요 | 대신 |
|---|---|
| 앱 파일 가져오기 (`import … from '/app.js'`) | `api`만 써요. 가져올 수 있는 것은 `./_이름.js` 도구와 앱을 모르는 도구 상자 [`/kit/이름.js`](../src/static/kit/README.md)(날짜 · 글 · 기다리기 · 브라우저 저장)뿐이에요 |
| 서버 주소 직접 부르기 (`'/api/…'`, `fetch('/…')`) | 알맞은 `api.*`를 써요 |
| `http://` 주소 적기 | 바깥 서비스는 `https://`로 직접 `fetch`해요. 이 기기의 서비스는 `api.net`을 써요 |
| 앱 화면 구조 건드리기 (`#tree`, `.row` 등) | `api.view`, `api.nodes`를 써요 |
| 플러그인에 HTML · CSS 넣기 | `api.ui` 부품으로 화면을 짜요 |

플러그인은 사용자가 부를 때만 실행돼요. 앱이 그리거나 고칠 때 끼어드는 길은 없어요.

## 명령 만들기: `command`

`./_kit.js`의 `command(api, 설정)`으로 등록해요. `make`는 처음 실행할 때 한 번 불려요.

| 설정 | 뜻 |
|---|---|
| `name` | 명령 이름. 파일 이름과 같아요 |
| `label` | ⌘/ 목록에 보이는 설명 |
| `make(api, ui, t)` | `{ [name]: (...인자) => … }`를 돌려줘요. `ui`는 `api.ui`, `t`는 트리 도구예요 |
| `keys` | 기본 단축키 `'Alt+C'` (Mac ⌃C). 사용자가 ⌘/에서 바꿔요 |
| `preload` | 실행 전에 지금 화면 아래 항목을 모두 불러올지. 기본 `true` |
| `selection` · `selectionMin` | 항목을 고르면 선택 막대에 뜰 단추 글 · 최소 개수 (기본 1) |
| `menu` | `true`면 화면 위 메뉴바에 명령 이름으로 단추 (글자를 주면 그 글로) |
| `tag` | `true`면 글 속 태그를 누를 때 불러요. 태그가 첫 인자로 와요 |
| `text` | 글자 메뉴의 단추 `{ label, title, style, group, order, active(ctx), hidden(ctx), render(ctx), marks }` |
| `params` · `perform` · `risk` · `examples` | [값으로 바로 실행하기](#값으로-바로-실행하기-perform) |

어떤 길로 부르든 **그때 고른 글자가 첫 인자**로 와요. `api.text.picked()`로도 읽어요. 항목 글, 파일 보기의 글, 여러 항목에 걸친 글자 모두 해당해요.

### 트리 도구 `t`

| 이름 | 뜻 |
|---|---|
| `t.root()` · `t.kids(id)` · `t.label()` | 지금 화면의 기준 항목 · 불러온 자식들 · 화면 이름 |
| `t.descendants(id)` · `t.scope()` | 하위 전체 · 기준 항목과 하위 전체 (제너레이터) |
| `await t.picked()` | 다룰 항목 `{ nodes, sel, text }`. 고른 항목이 있으면 그것, 없으면 지금 화면 |
| `t.targets()` | 고른 항목, 없으면 커서 항목 |
| `await t.editTargets(글 => 새 글)` | 대상의 글을 바꿔요 → `{ ok, message }`. `null`을 돌려주면 그 항목은 건너뛰어요 |
| `t.NO_TARGET` | 대상이 없을 때 돌려줄 `{ ok: false, message }` |
| `await t.setAllCollapsed(참/거짓)` | 화면 아래 전부 접기 · 펼치기 → 바꾼 개수 |
| `t.ancestorsUpTo(n, 멈출곳)` · `t.expandOps(ids)` | 조상 id들 · 펼치기용 `apply` 값 |
| `t.tagsOf(글)` | 글 속 태그들 |

`./_tools.js`에서 가져오는 함수도 있어요: `findRe(글, { regex, icase, g })`, `toggleMark(글, 기호, 부분)`, `toggleHeading(글, 단계)`, `paintText(글, 색, 부분)`.

## 값으로 바로 실행하기: `perform`

창 없이 값만 받아 수행하는 길이에요. `ai` 같은 LLM 도구도 이 길을 써요.

```js
export default (api) => command(api, {
  name: 'hello',
  label: '인사하기',
  params: {
    who: { type: 'text', required: true, desc: '누구에게' },
    loud: { type: 'boolean', desc: '크게 말하면 true' },
    tone: { one: ['plain', 'warm'], desc: '말투' },
  },
  risk: 'read',
  examples: [{ say: '철수에게 인사해 줘', args: { who: '철수' } }],
  perform: (api, ui, t, { who, loud = false }) => `안녕 ${who}${loud ? '!' : ''}`,
  make: (api, ui) => ({ hello: () => ui.toast('안녕') }),
});
```

- **`say(값들)`:** 그 값으로 하는 일을 쉬운 말로 돌려줘요 (매크로의 순서 목록에 보여요. 없으면 이름과 값).
- **`params`:** `{ 이름: { desc, type, required, one, check, hidden, input } }`. `hidden`은 사람이 고치지 않는 값, `input: 'keys'`는 매크로 창에서 키를 눌러 넣는 칸이에요. `type`은 `'text'` · `'number'` · `'boolean'`이에요. `one`은 고를 수 있는 값, `check(값)`은 오류 글이나 `null`을 돌려주는 검사예요. `_kit.js`가 값을 검사하고, Baruk은 허용을 묻기 전에 검사해요.
- **`perform(api, ui, t, 값들, ctx)`:** 글을 돌려주면 성공이에요. `{ ok, message }`로 직접 돌려줘도 돼요. 던진 오류는 `{ ok: false, message }`가 돼요. `ctx`는 부르는 쪽이 `api.commands.perform(이름, 값들, ctx)`의 셋째 인자로 준 것이에요 — 매크로는 `{ via: 'macro' }`를 줘요 (예: jump · find는 매크로에서 부르면 직접 고를 때처럼 그 항목으로 가요). 결과가 이미 화면에 보이면 `{ ok, message, shown: true }`로 돌려줘요 — 매크로가 결과 글 창을 따로 띄우지 않아요.
- **`risk`:** `'read'`(읽기) · `'change'`(기본) · `'destroy'`(지우기, 식 실행). `ai`는 `read`를 묻지 않고, `change`는 물어보며 계속 허용할 수 있고, `destroy`는 매번 물어요. 매크로는 `destroy`가 있으면 실행 전에 한 번 물어요.
- **`riskOf(값)`:** 값에 따라 risk가 다르면 함수로 줘요 (그때 `risk`는 가장 큰 쪽). 예: `each`는 `do`가 fold · unfold면 `'read'`(묻지 않아요), delete면 `'destroy'`. `api.commands.list()`의 명령에도 `riskOf(값)`가 있어요.
- **`examples`:** LLM이 이 명령을 고르도록 돕는 예예요.

부르는 쪽은 이렇게 해요.

```js
const { ok, message } = await api.commands.perform('each', { do: 'replace', find: '보고서', to: '리포트' });
```

`perform`은 **묻지 않고 바로 실행해요.** 확인이 필요하면 부르는 쪽이 물어요.

대상은 대개 고른 항목, 없으면 커서 항목이나 지금 화면이에요. 부르기 전에 `api.view.select(ids)`나 `api.view.focus(id)`로 정해요.

### 값으로 실행할 수 있는 명령

`*`는 꼭 줘야 하는 값이에요. 뜻은 `api.commands.list()`의 `params`에 있어요.

| 명령 | 위험도 | 값 |
|---|---|---|
| `bold` · `italic` · `code` · `strike` | change | `part` |
| `highlight` | change | `color`, `part` |
| `each` | 값마다 (riskOf) | `do*`: fold · unfold · indent · outdent · delete · replace, `re` · `level` · `nth`(고르기), `find` · `to` · `regex` · `icase`(replace) |
| `macro` · `macro:이름` | destroy | `name*`(macro), `text`(줄의 `{선택}` 자리) |
| `todo` | change | `state`: todo · done · none |
| `now` | change | `format`: date · datetime |
| `duplicate` | change | 없음 |
| `move` | change | `to*` |
| `join` | change | `how`: space · line · blank · custom, `custom`, `kids`, `trim` |
| `split` | change | `by`: line · blank · sentence · custom, `custom`, `kids` |
| `plain` | change | `fmt`, `links`: text · both · fold · keep |
| `collapse` · `expand` | change | 없음 |
| `blank` | change | `kind`: pdf · xlsx · docx, `title`, `paper`: lined · grid · dot · blank, `size`: portrait · landscape · square, `pages` (pdf), `sheets` (xlsx), `open` |
| `subtitle` | change | `track` |
| `export` | change | `format*`: md · txt · json · pdf · all · db, `title` |
| `review` | change | `action`: due · rate, `rating`: again · hard · good · easy |
| `toolbar` | change | `layout*` |
| `count` · `home` | read | 없음 |
| `find` | read | `query*`, `regex` |
| `jump` | read | `query*`, `regex`, `where`: nodes · marks · files |
| `verse` | read | `ref*` |
| `calendar` | read | `date*` |
| `play` | read | `shuffle` |
| `sort` | destroy | `method`: sort · reverse · shuffle · rotate · interleave, `by`, `desc` |
| `tree` | destroy | `action`: fold · find · depth · group, `mode`: top · bottom, `n`, `keep`, `find`, `regex`, `act`: show · only · fold · unfold, `expr`, `all` |
| `generate` | destroy | `tpl*`, `mode`: range · regex, `src`, `rx`, `i`, `where`: screen · cursor |
| `file` | destroy | `action`: list · clean · zip · download · delete · add, `names`, `query` |
| `vault` | destroy | `path*`, `move` |
| `dropbox` | destroy | `first`: push · pull |

`import`, `record`, `ai`는 값으로 실행할 수 없어요. 파일 고르기, 마이크, 대화처럼 사람이 직접 해야 해요.

`sort`의 `by`, `tree`의 `expr`, `generate`의 `{=식}`은 자바스크립트 식으로 실행돼요. LLM처럼 믿을 수 없는 곳에서 온 값은 보여 주고 확인받아요.

## `api.commands`

| 함수 | 뜻 |
|---|---|
| `add([{ name, label, keys, selection, selectionMin, text, tag, menu, run(...인자) }])` | 명령 등록. 보통은 `command`를 써요 |
| `run(이름, ...인자)` | 사용자가 부른 것처럼 실행. 창이 있으면 창이 떠요 |
| `perform(이름, 값들)` → `{ ok, message }` | 창 없이 값으로 실행. `perform`이 없는 명령이면 오류를 던져요 |
| `get(이름)` | 명령 하나 (`list()`의 commands와 같은 꼴) 또는 `null` |
| `fmtKeys('Mod+Up')` | 매크로 줄의 키를 보일 글로 (맥 `⌘↑` · 그 밖 `Ctrl+↑`) |
| `list()` | `{ core: [{ text, keys }], commands: [{ name, title, label, params, check, risk, examples, perform, keys, bar, text, tag, menu }] }` |
| `shortcuts()` · `setShortcuts({ map, off })` | 사용자가 바꾼 단축키 통째로: `map`은 조합 → 이름, `off`는 기본 단축키를 뺀 이름들 |
| `places()` · `setPlaces({ favs, bar, text, tag, menu })` | 사용자가 정한 명령 자리 통째로: ★ 이름들 · 선택 막대 · 글자 메뉴 · 태그(`{ 이름: 켬 }`) · 메뉴바(`[[이름, 켬]]`) |
| `openList()` | ⌘/ 명령 목록 열기 |
| `assignShortcut(이름)` | 단축키 지정 창 |
| `setSelectionBar(이름, 참/거짓)` · `setTextMenu` · `setTagMenu` | 선택 막대 · 글자 메뉴 · 태그 메뉴에 띄울지 |

다른 명령들의 이름 · 값을 켜질 때 봐야 하면 `await api.ready`로 모든 플러그인이 올라오기를 기다려요.

## `api.actions` — 사람이 하는 일 지켜보기 · 다시 하기

매크로처럼 한 일을 적었다가 다시 하는 명령이 써요 (보기: `plugins/_macrorec.js`). 앱은 알려 주기만 하고, 적고 저장하는 건 플러그인이에요. 창 안 · 떠 있는 막대 안에서 한 일은 알리지 않아요.

| 함수 | 뜻 |
|---|---|
| `watch({ key, text, click, command, skip })` → 그만두는 함수 | 지켜보기 (한 번에 하나). `key('Mod+Up')` · `text('쓴 글')` · `click({ by, id, title, pick, at })`(마우스로 누른 항목 — 아래 `click`에 그대로 줘요) · `skip('mouse')`(점 · 화살표 · 링크를 누름 — 다시 할 수 없는 일) · `command(이름)`은 `null`(넘겨요) 또는 `{ whole, done }`을 돌려줘요. 명령이 끝나면 `done({ opened, answers, cancelled, looked })` — `answers`는 그 창에서 고른 것이에요. `whole: true`면 그 명령 안의 일은 보지 않아요 |
| `click({ by, id, title, pick, at })` → 됐나 | 항목을 마우스로 누른 것처럼. `by`는 지금 자리에서 몇 줄 아래(음수는 위), `id`는 정한 항목, `title`은 화면 제목. `pick`: `'range'`(여기까지 고르기) · `'add'`(더 고르기) · 없으면 커서. `at`: `'start'` · `'end'` · `'all'` · `'5'` · `'3-7'`. 화면에 없으면 `false` |
| `run(이름, answers?)` → `{ ok, message, shown }` | 사람이 부른 것처럼 열고 뜬 창이 모두 닫히기를 기다려요. `answers`가 있으면 대신 골라요 |

이어서 다른 명령을 부를 때는 `api.view.followCursor()`로 지금 커서가 있는 항목을 '이 항목'으로 삼아요. 저장한 것이 다른 창 · 기기에서 바뀌면 `api.storage.onChange(키, 함수)`가 알려 줘요.

## `api.doc` — 항목 다루기 (쉬운 길)

항목을 **손잡이**로 읽고, 바꾸기는 **`change` 하나**로 해요. 안에서는 `nodes`와 같은 서버 주소(`/api/read` · `/api/apply`)를 써요.
실패하면 늘 예외를 던지고, 화면은 `change`가 끝나면 알아서 다시 그려요.

```js
const a = await api.doc.get(id);                   // 화면에 안 불러온 항목도 → 손잡이 | null
for await (const n of a.descendants()) …          // 하위 전부를 문서 차례로 (백만 개도 1000개씩)
const made = await api.doc.change((tx) => {       // 묶음 하나 = 서버 한 번 = ⌘Z 한 번
  tx.edit(a, { content: '고친 글' });
  tx.add(a, '새 항목', { at: 0 });                 // at: 몇 번째 (없으면 맨 끝)
  tx.where({ depth: '2+' }).fold();               // 서버에서 고르고 고른 항목마다
});                                               // → 만든 것들의 id
```

| 읽기 | 뜻 |
|---|---|
| `await get(id)` | 손잡이 하나 (없으면 `null`) |
| `await here()` · `await selection()` | 지금 화면(홈이면 `null`) · 고른 항목들 |
| `find({ re \| nth \| depth, root })` | `for await`로 문서 차례로 하나씩. 고르기를 빼면 전부. `root` 기본은 지금 화면 |
| `await count({ re \| nth \| depth })` | `{ total, picked }` — 바꾸지 않고 세기만 |
| `await search(글, { scope, limit, regex })` | 검색 결과 손잡이들 |

손잡이는 `{ id, parentId, content, collapsed, hasKids, depth? }`와 `await parent()` · `await children()` · `descendants(고르기?)`를 가져요.

| `change(tx => …)`의 tx | 뜻 |
|---|---|
| `edit(n, { content, collapsed })` · `fold(n, on)` | 글 · 접힘 고치기 |
| `add(부모, 글, { at, collapsed })` | 새 항목 (부모 `null`이면 맨 위 단계) |
| `paste(부모, [{ depth, text }], { at })` | 여러 항목 한 번에 |
| `move(ns, 부모, { before \| after })` | 옮기기 (기준이 없으면 맨 끝) |
| `remove(ns)` · `duplicate(n)` | 하위까지 지우기 · 복제 |
| `where({ re \| nth \| depth }).fold() · unfold() · indent() · outdent() · remove() · show()` | 서버에서 고르고 고른 항목마다 |

`n` 자리에는 손잡이 · 항목 · id 어느 것이든 넣어도 돼요. `change`는 만든 것들을 `add` · `duplicate` 차례로 돌려줘요(`paste`는 `{ tops, last, count }`).

## `api.nodes` — 낮은 길 (ops를 직접)

항목은 `{ id, parent_id, content, collapsed, … }` 모양이에요. 맨 위 단계의 부모는 `null`이에요.

**바꾸기는 `apply` 하나로 해요.** 서버가 바꾸기 전 모습을 남겨 두어서, 한 번 부른 `apply`는 ⌘Z 한 번에 통째로 되돌리고 다시 실행돼요. 다만 접기 · 펼치기만 하는 `apply`(where fold · unfold, fold, collapse, `{ id, collapsed }`)는 앱의 접기처럼 기록하지 않아요 (`undo: null`). 끝나면 화면도 한 번만 다시 그려요.

| 함수 | 뜻 |
|---|---|
| `await apply(ops, { dry, refresh, root })` | 여러 가지를 차례대로 한 번에 → `{ ok, count, made, changed, undo, picked?, total? }`. 하나라도 틀리면 하나도 안 바꾸고 `{ error }` |
| `await remove(ids)` | 하위까지 지우기 |
| `await create(부모, 자리, 글)` → 새 id | `자리`는 몇 번째, `null`이면 끝. 뒤에 `view.refresh()` |
| `await update(id, { content, collapsed })` | 하나를 바로 저장하고 그 줄만 다시 그려요 |
| `await move(ids, 부모, { before } \| { after } \| {})` → 옮겼나 | 옮기기 (자기 하위로는 `false`) |
| `await duplicate(id)` → 새 id | 하위까지 복제해 바로 다음 형제로 |
| `await importItems(부모, 자리, [{ depth, text, collapsed }])` → `{ tops, last, count }` | 여러 항목 넣기. 첫 항목의 `depth`는 0이에요. 뒤에 `view.refresh()` |

`remove` 아래는 모두 `apply` 하나를 부르는 짧은 길이에요. 그래서 모두 ⌘Z가 돼요. **명령 하나가 여러 번 바꾸면 ⌘Z 한 번에 모두** 되돌려요.

`apply`의 `ops` 한 줄은 이 가운데 하나예요.

| 모양 | 뜻 |
|---|---|
| `{ id, content?, collapsed? }` | 글 · 접힘 고치기 |
| `{ id, delete: true }` | 하위까지 지우기 |
| `{ ids, move: { parent_id, before_id? \| after_id? } }` | 그 부모 아래로 옮기기 (자리를 비워 끼워 넣어요, 기준이 없으면 맨 끝) |
| `{ id, parent_id, position }` | 자리 숫자로 바로 (형제 자리를 모두 계산해서 보낼 때) |
| `{ create: { parent_id, position?, content?, collapsed? } }` · `{ duplicate: id }` · `{ import: { parent_id, position?, items } }` | 만들기 · 복제 · 여러 항목 넣기. 새 id(넣기는 `{ tops, last, count }`)가 `made`에 차례로 와요 |
| `{ where: { by, value, root? }, do }` | **서버에서** 고르고 고른 항목마다 하기. `by`: re · nth · depth, `do`: fold · unfold · indent · outdent · delete · show · replace(`replace: { find, to, regex?, icase? }` — 고른 항목의 글에서 찾아 바꾸기, 정규식이면 `$1` · `$&`). 백만 개도 브라우저로 불러오지 않아요 |

- `dry: true`면 바꾸지 않고 `count` · `picked`만 세요. `refresh: false`면 화면은 부른 쪽이 `view.refresh()`로 다시 그려요.
- `where`가 여럿이면 모두 이 요청 전 모습에서 골라요.
- 60만 항목이 넘게 바뀌면 되돌리기 기록을 남기지 않아요 (`undo: null`). 그때는 앞의 되돌리기 기록도 지워요.
- 되돌리기 기록은 서버 메모리에 있어요. 서버를 다시 켜면 그 전 바꾸기는 되돌릴 수 없어요.

**읽기**

| 함수 | 뜻 |
|---|---|
| `get(id)` | 불러온 항목 하나 |
| `loaded()` | 지금까지 불러온 항목들. 전체가 아니에요 |
| `children(id)` | 불러온 자식들을 순서대로. `null`이면 맨 위 단계. 안 불러왔으면 `[]` |
| `await loadSubtree(id)` → `{ count, truncated }` | 그 아래 전부 화면 쪽으로 불러오기. 기본은 지금 화면 (20만 개까지 — 그보다 크면 `query`) |
| `await query({ by?, value?, root?, after?, limit? })` | **서버에서** 화면 아래를 문서 차례로 조금씩 읽기 → `{ total, picked, nodes: [{ id, parent_id, depth, content, collapsed, kids }], next }`. `next`를 `after`로 넘겨 이어 받아요 (한 번에 1만 개까지) |
| `await pick({ by, value, act?, preview?, ids? })` | **서버에서** 고르기만 → `{ total, picked, count?, rows, ids? }`. `act`를 주면 바뀔 수를 `count`로 세요 (`act: 'replace'`면 `replace: { find, to, regex?, icase? }`도) |
| `await search(글, { scope, limit, regex, after })` | `{ results: [{ id, parent_id, content, path }], more, error? }` |

- **순서:** `node.position`은 믿지 말고 `children(id)`의 배열 순서를 써요.
- **불러오기:** 앱은 보이는 항목만 불러와요. 화면 아래 전체가 필요하면 `query`로 조금씩 읽거나, 작으면 `loadSubtree` 뒤에 `children`으로 순회해요.
- **검색어:** 공백은 AND, `"구절"`, `-제외`, `#태그`를 써요. `regex: true`면 전체가 정규식이에요 (대소문자 무시). `limit`은 500까지예요.
- **바꾸기는 `apply`만:** 예전 `bulk` · `reorder`는 없앴어요. `pick`은 고르기만 해요 (`act`를 주면 바뀔 수만 세요) — 고른 항목마다 하려면 `apply([{ where, do }])`.

`await api.vendor('lamejs/lamejs.js')`처럼 앱이 함께 싣는 외부 라이브러리(`src/static/vendor/`)를 불러요.

## 자주 쓰는 모양

**화면 아래 항목을 모두 바꾸기**

```js
await api.doc.change(async (tx) => {               // ⌘Z 한 번에 되돌려요
  for await (const n of api.doc.find()) tx.edit(n, { content: n.content.trim() });
});
```

**파일을 올려 커서 항목 아래에 넣기**

```js
const { markdown } = await api.files.upload(blob, '그림.png');
await api.files.insert([markdown]);
```

**찾아서 그 항목으로 가기**

```js
const { results } = await api.nodes.search('회의록', { limit: 5 });
if (results[0]) await api.view.goTo(results[0]);
```

**설정 기억하기**

```js
const last = (await api.storage.get('last').catch(() => null)) || {};
api.storage.set('last', { ...last, kbps: 96 }).catch(() => {});
```

## 시험

플러그인을 고친 뒤에는 관련 시험만 돌려요.

```bash
python3 tests/boundary_test.py
```
