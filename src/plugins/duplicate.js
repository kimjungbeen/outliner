// 항목 복제 (duplicate) — 고른 항목(없으면 커서 항목)을 하위까지 바로 아래에 복제해요
import { command } from './_kit.js';

export default (api) => command(api, {
  name: 'duplicate', category: '편집', params: {},
  async perform(a, u, t) {
    const nodes = t.targets();
    if (!nodes.length) return t.NO_TARGET;
    for (const n of nodes) await a.nodes.duplicate(n.id);
    return `${nodes.length}개 항목을 복제했어요`;
  },
  label: '항목 복제', preload: false,
  make: (api, ui, t) => ({
    async duplicate() {
      const nodes = t.targets(); // 고른 항목들 (선택 막대), 없으면 커서 항목
      if (!nodes.length) return ui.toast('먼저 항목에 커서를 두세요', 2, true);
      for (const n of nodes) await api.nodes.duplicate(n.id);
    },
  }),
});
