// 한 번에 한 가지만 묻는 작은 창의 조각 (dropbox · vault): 가운데 그림 하나 · 제목 한 줄 · 덧붙이는 말 · 넓은 단추
export const sceneKit = (api) => {
  const { VStack, HStack, Text, Button, Icon } = api.ui;
  /** 옅은 색 동그라미 안의 그림 */
  const badge = (icon, color = 'link', size = 68) => HStack({ justify: 'center' }, Icon(api.icon(icon, Math.round(size * 0.45)))).color(color).tint(color).frame({ width: size, height: size }).radius('pill').css({ flex: 'none' });
  /** 이 창에서 할 일 하나 · 그 아래 조용한 단추 */
  const main = (label, action) => Button(label, action).style('primary').cls('v-wide');
  const quiet = (label, action) => Button(label, action).style('plain').size('sm');
  const headline = (t) => Text(t).font('title').wrap().align('center');
  const scene = (icon, color, title, notes, ...rest) => VStack({ gap: 18, align: 'center' },
    badge(icon, color),
    VStack({ gap: 4, align: 'center' }, title, notes.map((t, i) => Text(t).font('callout').color('mute').wrap().align('center').css({ overflowWrap: 'anywhere' }).key(`n${i}`))),
    ...rest,
  ).padding({ top: 10 });
  /** 그림 · 이름 · 설명이 있는 큰 단추 */
  const pick = (f, action, icon, color, title, sub) => Button(HStack({ gap: 14 }, badge(icon, color, 42),
    VStack({ gap: 2 }, Text(title).font('headline'), Text(sub).font('caption').weight('regular').wrap()).grow().css({ textAlign: 'left' })).frame({ width: '100%' }), action)
    .frame({ width: '100%' }).padding({ x: 14, y: 12 }).radius('lg').attr('data-f', f);
  return { badge, main, quiet, headline, scene, pick };
};
