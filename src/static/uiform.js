// 플러그인 창을 데이터로 (api.ui.form) — 플러그인은 HTML · CSS 없이 칸 · 미리 보기 줄 · 단추만 적어요.
// 그리기는 view.js 부품(Segmented · TextField · Toggle · Lines · Button …)으로, 창은 ui.sheet로 — 다른 플러그인 창과 같은 부품 · 같은 모양이에요.
// 칸 배치(.wfx-line · .wfx-field · 두 칸 .wfx-split)만 style.css가 맡아요.
import { VStack, HStack, Text, Rich, Segmented, TextField, Toggle, Button, Lines, Element } from './view/view.js';
import { isModKey, fmtKeys } from './commands.js';
import { lineKey } from './base.js';
import { escapeHtml } from './kit/text.js';
import { txt } from './text.js';

/** 꾸민 글 → HTML: 글자는 그대로(이스케이프), **굵게** · `코드` · 줄바꿈만 (HTML 틀에 넣는 앱 창용 — 뷰에서는 Rich) */
export function rich(s) {
  return escapeHtml(s)
    .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\n/g, '<br>');
}

const val = (x, v) => (typeof x === 'function' ? x(v) : x);
const INPUTS = new Set(['text', 'number', 'area', 'keys']);
let seq = 0;

/** 칸 · 미리 보기가 있는 창 → 고른 값들(values) · 취소하면 null
 *  form({
 *    title, values: { 키: 처음 값 }, moreOpen: (v) => '더 보기' 칸을 펴 둘까 (그 안의 값을 쓰는 중이면),
 *    fields: [ // show(v): 보일지 · more: true면 '더 보기'를 눌러야 보여요 (가끔 쓰는 칸) · label: 글 또는 (v) => 글 · inline: 앞 칸과 한 줄에
 *      { key, type: 'seg', options: [[값, 이름, { disabled, title }?]] },   // 하나 고르기
 *      { key, type: 'text' | 'area' | 'number', mono, placeholder, min, max, step, suffix: (v) => 글, bad: (v) => 잘못됐나 },
 *      { key, type: 'keys' },                                                  // 키를 실제로 눌러 넣어요 → 'Mod+Up Tab' (빈칸으로 이어진 글)
 *      { key, type: 'check', label },                                         // 켜고 끄기
 *      { type: 'presets', items: [[이름, 값 또는 { 키: 값, $focus: '키', $select: '고를 글' }]], key }, // 누르면 그 값으로
 *      { type: 'help', label, text },                                         // 접은 도움말 (rich 글)
 *      { type: 'info', text },                                                // 옅은 설명 한 줄
 *    ],
 *    preview: (v) => ({ rows: [미리 보기 줄], text: '그대로 보일 긴 글', note: '개수 등', ok: 실행할 수 있나, submit: '단추 이름' }), // 던지면 빨간 오류 줄 · Promise도 돼요 (서버에서 계산 — 받을 때까지 '계산하는 중…')
 *    previewLabel: '미리 보기', submit: '바꾸기',
 *    change: (key, v, prev) => ({ 바꿀 값 }),                                // 값이 바뀔 때 다른 값도
 *    history: { key, show: (h) => 글, pick: (h) => ({ 값 }), save: (v) => 기록할 값 },  // 입력 기록 (★ · ✕), 실행하면 쌓여요
 *    buttons: [{ label, show: (v) => 보일지 }],                               // 미리 보기를 다시 (예: 다시 섞기)
 *    still, focus: '키' | 'submit', danger: 실행 단추를 빨갛게, enter: false면 Enter로 실행 안 함
 *  })
 *  hist: 입력 기록 부품 { load(key), star(key, v), drop(key, v), entries(h), ago(t), remember(key, v) } (ui.js) */
export function makeForm({ sheet, hist }) {
  return function form(spec) {
    const fields = spec.fields || [], split = !!spec.preview, id = `f${++seq}`;
    const focusKey = spec.focus === 'submit' ? 'submit'
      : (fields.find((f) => f.key === spec.focus && INPUTS.has(f.type)) || fields.find((f) => INPUTS.has(f.type) && (!f.show || f.show(spec.values || {}))))?.key ?? 'submit';
    const late = { key: null, pv: null, last: null }; // 미리 보기가 Promise일 때
    let lastShown = null; // 지난번에 보인 칸들 — 고르기로 새로 보인 입력 칸으로 커서를 옮겨요
    const inputOf = (key) => document.querySelector(`[data-form="${id}"] [data-f="${key}"]`);

    return sheet({
      title: spec.title, still: !!spec.still, size: split ? 'wide' : 'auto', cls: split ? '' : 'narrow',
      state: { v: { ...(spec.values || {}) }, changed: null, h: null, n: 0, more: false }, // more: '더 보기'를 눌렀나 · n: 미리 보기를 다시 (buttons)
      onKey: (e, s, set) => { // 키 칸(type: 'keys')에서는 Esc · Enter · Tab까지 모두 받아 적어요 — 나가려면 다른 곳을 눌러요
        const key = e.target.dataset?.keys;
        if (!key) return false;
        e.preventDefault(); e.stopPropagation();
        const k = lineKey(e);
        if (!isModKey(e) && !k.endsWith('+')) set({ v: { ...s.v, [key]: [s.v[key], k].filter(Boolean).join(' ') }, changed: key });
        return true;
      },
      task: async (s, set) => { if (spec.history) set({ h: await hist.load(spec.history.key) }); },
      body: (s, set, close) => {
        const v = s.v;
        const put = (key, x) => {
          const prev = v[key], nv = { ...v, [key]: x };
          if (spec.change) Object.assign(nv, spec.change(key, nv, prev) || {});
          set({ v: nv, changed: key });
        };
        // 미리 보기 (오른쪽)
        let pv = { ok: true };
        if (split) { try { pv = spec.preview(v) || {}; } catch (e) { pv = { rows: [{ err: true, text: e.message }], ok: false }; } }
        if (pv && typeof pv.then === 'function') { // 서버에서 계산하는 미리 보기: 받을 때까지 지난 결과를 흐리게 · 마지막 입력의 결과만 써요
          const key = JSON.stringify(v);
          if (late.key === key && late.pv) pv = late.pv;
          else {
            if (late.key !== key) { late.key = key; late.pv = null; pv.then((r) => { if (late.key === key) { late.pv = r || {}; set({ n: s.n + 1 }); } }, (e) => { if (late.key === key) { late.pv = { rows: [{ err: true, text: e.message }], ok: false }; set({ n: s.n + 1 }); } }); }
            pv = { ...(late.last || {}), note: txt('app.uiform.calculating'), ok: false };
          }
          if (late.pv) late.last = late.pv;
        }
        const ok = pv.ok !== false;
        const submit = () => {
          if (!ok) return;
          if (spec.history) hist.remember(spec.history.key, spec.history.save ? spec.history.save(v) : v);
          close({ ...v });
        };

        const usable = fields.filter((f) => !f.show || f.show(v)), forced = !!spec.moreOpen?.(v), open = s.more || forced;
        const visible = usable.filter((f) => !f.more || open);
        const shownKeys = new Set(visible.filter((f) => INPUTS.has(f.type)).map((f) => f.key)); // 보이는 입력 칸들
        const seg = s.changed && fields.find((f) => f.key === s.changed)?.type === 'seg';
        const reveal = seg && lastShown && visible.find((f) => INPUTS.has(f.type) && !lastShown.has(f.key))?.key; // '직접'을 고르면 그 칸으로
        lastShown = shownKeys;

        const control = (f) => {
          const lab = val(f.label, v);
          if (f.type === 'seg') return Segmented(f.options, v[f.key], (x) => put(f.key, x)).attr('data-f', f.key);
          if (f.type === 'keys') {
            const keys = String(v[f.key] ?? '').split(/\s+/).filter(Boolean);
            const box = Element('div', keys.map((k, i) => Button(`${fmtKeys(k)} ×`, () => put(f.key, keys.filter((_, j) => j !== i).join(' '))).style('pill').size('sm').tooltip(txt('app.uiform.drop_key', { key: fmtKeys(k) })).attr('tabindex', '-1').event('mousedown', (e) => e.preventDefault()).key(`k${i}`)),
              Text(txt(keys.length ? 'app.uiform.press_more' : 'app.uiform.press_keys')).color('mute').font('caption').key('hint')).cls('wfx-input wfx-keys').attr('tabindex', '0').attr('data-keys', f.key).attr('data-f', f.key);
            return f.key === reveal || (f.key === focusKey && !s.changed) ? box.autofocus() : box;
          }
          if (INPUTS.has(f.type)) {
            const i = TextField(v[f.key], (x) => put(f.key, x), {
              number: f.type === 'number', multiline: f.type === 'area', mono: !!f.mono, placeholder: f.placeholder, min: f.min, max: f.max, step: f.step,
              invalid: !!val(f.bad, v), onSubmit: spec.enter === false ? null : submit,
            }).attr('data-f', f.key).cls(f.type === 'area' ? 'wfx-small' : '');
            if (f.key === reveal) i.autofocus();
            else if (f.key === focusKey && !s.changed) i.autoselect(); // 미리 넣은 글 · 숫자는 바로 바꿔 쓰게 골라 둬요
            const suffix = f.suffix && val(f.suffix, v);
            return f.suffix ? HStack({ gap: 8 }, f.type === 'number' ? i : i.grow(), Text(suffix ?? '').cls('wfx-help-inline')).cls('wfx-row') : i;
          }
          if (f.type === 'check') return Toggle(lab ?? '', !!v[f.key], (x) => put(f.key, x)).attr('data-f', f.key);
          if (f.type === 'presets') {
            return HStack({ gap: 6, wrap: true }, f.items.map(([l, x]) => Button(l).style('pill').tooltip(typeof x !== 'object' ? String(x) : '').onTap(() => {
              const { $focus, $select, ...patch } = typeof x === 'object' && x ? x : { [f.key]: x };
              set({ v: { ...v, ...patch }, changed: null });
              requestAnimationFrame(() => { // 바로 고쳐 쓸 자리를 골라 둬요
                const i = inputOf($focus ?? f.key); if (!i) return;
                i.focus(); const at = $select ? i.value.indexOf($select) : -1;
                if (at >= 0) i.setSelectionRange(at, at + $select.length);
              });
            }))).cls('wfx-presets').attr('data-f', 'presets');
          }
          if (f.type === 'help') return Element('details', Element('summary', val(f.label, v) || txt('app.uiform.help')), Rich(val(f.text, v)).cls('wfx-help')).cls('wfx-tips');
          if (f.type === 'info') return Rich(val(f.text, v)).cls('wfx-help-inline');
          return null;
        };
        const fieldBox = (f, i) => VStack({ gap: 0 },
          f.label && f.type !== 'check' && f.type !== 'help' && Element('label', val(f.label, v) ?? ''),
          control(f),
        ).cls(f.inline ? 'wfx-field inline' : 'wfx-field').key(f.key || `${f.type}${i}`);
        // 한 줄: inline 칸은 앞 칸과 같은 줄 오른쪽에
        const lines = [];
        visible.forEach((f, i) => { if (f.inline && lines.length) lines.at(-1).push([f, i]); else lines.push([[f, i]]); });
        const left = VStack({ gap: 0 },
          lines.map((l) => Element('div', l.map(([f, i]) => fieldBox(f, i))).cls('wfx-line').key(l[0][0].key || `l${l[0][1]}`)),
          !forced && usable.some((f) => f.more) && Button(txt(s.more ? 'app.uiform.less' : 'app.uiform.more'), () => set({ more: !s.more, changed: null })).style('plain').size('sm').cls('wfx-more').attr('data-f', 'more').attr('aria-expanded', String(s.more)),
          spec.history && s.h && historyView(hist, spec.history, s.h, {
            onPick: (h) => set({ v: { ...v, ...(spec.history.pick ? spec.history.pick(h) : h) }, changed: null }),
            onChange: (h) => set({ h }),
          }),
        ).cls(split ? 'wfx-col' : '');
        const right = split && VStack({ gap: 0 },
          Element('label', spec.previewLabel || txt('app.uiform.preview'), ' ', Text(pv.note ?? '').cls('wfx-help-inline').attr('data-f', 'note')),
          (pv.text != null ? Element('div', Text(pv.text).wrap()) : Lines(pv.rows || [])).cls('wfx-preview').attr('data-f', 'pv'),
        ).cls('wfx-col');
        const go = Button(pv.submit || spec.submit || txt('app.uiform.ok'), submit).style(spec.danger ? 'danger' : 'primary').cls(split ? '' : 'v-wide').disabled(!ok).attr('data-f', 'go').autofocus(focusKey === 'submit');
        const cancel = Button(txt('common.cancel'), () => close(null)).style('plain').size(split ? '' : 'sm').attr('data-f', 'cancel');
        return VStack({ gap: 0 },
          split ? Element('div', left, right).cls('wfx-split') : left,
          HStack({ gap: 8 },
            (spec.buttons || []).filter((b) => !b.show || b.show(v)).map((b) => Button(b.label, () => set({ n: s.n + 1 })).key(`b:${b.label}`)),
            split ? [cancel, go] : [go, cancel], // 칸만 있는 작은 창은 할 일이 위에, 취소는 아래에
          ).cls('wfx-actions'),
        ).attr('data-form', id);
      },
    }).then((r) => (r && typeof r === 'object' ? r : null));
  };
}

// ---- 창 없이 (매크로가 적어 둔 값으로 — answers.js) ----
/** 고른 칸들: 보이는 칸 — '더 보기'에 접힌 칸은 처음 값에서 바꿨을 때만 (건드리지 않은 것은 실행할 때 그 창의 처음 값으로) */
const chosen = ({ fields = [], values = {}, moreOpen }, v) => fields.filter((f) => f.key && f.type !== 'presets' && (!f.show || f.show(v)) && (!f.more || moreOpen?.(v) || v[f.key] !== values[f.key]));
/** 고른 값들을 쉬운 말로: 고른 칸만 · 하나 고르기는 고른 이름 · 켠 것은 그 이름 · 글 칸은 이름과 글 */
export function sayForm(spec, v) {
  const out = [];
  for (const f of chosen(spec, v)) {
    const x = v[f.key], name = String(val(f.label, v) ?? '').replace(/[*`]/g, '');
    if (f.type === 'seg') out.push(f.options.find(([o]) => o === x)?.[1] ?? '');
    else if (f.type === 'check') { if (x) out.push(name); }
    else if (INPUTS.has(f.type) && x != null && x !== '') out.push(`${name && name.length <= 14 ? `${name} ` : ''}${String(x).slice(0, 60)}`);
  }
  return out.filter(Boolean).join(' · ');
}
/** 적어 둘 값: 고른 칸의 값만 — 보이지 않아 고를 수 없던 것은 실행할 때 그 창의 처음 값으로 (each의 '어디서' 등) */
export const keepForm = (spec, v) => Object.fromEntries(chosen(spec, v).map((f) => [f.key, v[f.key]]));
/** 적어 둔 값을 이번 창의 값으로 → 값들 | null(할 것이 없어요) · 틀리면 던져요. 플러그인이 미리 보기에서 계산해 두는 것이 있어서 preview도 한 번 불러요 */
export async function useForm({ fields = [], values = {}, preview }, saved) {
  const has = new Set(fields.map((f) => f.key)), v = { ...values, ...Object.fromEntries(Object.entries(saved).filter(([k]) => has.has(k))) };
  const can = (key) => fields.some((f) => f.type === 'seg' && f.key === key && f.options.some(([x, , o]) => x === v[key] && !o?.disabled)); // 한 고르기를 두 칸('더 보기')에 나눠 두기도 해요
  for (const f of fields) if (f.type === 'seg' && !can(f.key)) v[f.key] = values[f.key]; // 지금은 고를 수 없는 것 (고른 항목이 없는데 '고른 항목' …)
  const pv = (await preview?.(v)) || {};
  if (pv.ok === false) { const bad = pv.rows?.find((r) => r.err); if (bad) throw new Error(bad.text); return null; }
  return v;
}

/** 입력 기록 목록 (★ 즐겨찾기 → 최근): 누르면 그 값으로 · ☆ · ✕ */
function historyView(hist, { key, show = (x) => String(x) }, h, { onPick, onChange }) {
  const list = hist.entries(h);
  if (!list.length) return null;
  const small = (label, title, fn, cls) => Element('button', label).attr('type', 'button').cls(cls).tooltip(title)
    .event('mousedown', (e) => e.preventDefault()).event('click', async (e) => { e.stopPropagation(); onChange(await fn()); });
  return VStack({ gap: 0 }, list.map((it) => HStack({ gap: 6 },
    small(it.kind === 'fav' ? '★' : '☆', it.kind === 'fav' ? txt('app.uiform.unfav') : txt('app.uiform.fav'), () => hist.star(key, it.v), it.kind === 'fav' ? 'wfx-star on' : 'wfx-star'),
    Text(show(it.v)).cls('wfx-hist-text'),
    Text(it.t ? hist.ago(it.t) : '').cls('wfx-hist-when'),
    small('✕', txt('app.uiform.forget'), () => hist.drop(key, it.v), 'wfx-del'),
  ).cls(it.kind === 'fav' ? 'wfx-hist-row fav' : 'wfx-hist-row').onTap(() => onPick(it.v)).key(JSON.stringify(it.v)))).cls('wfx-hist');
}
