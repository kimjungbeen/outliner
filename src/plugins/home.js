// 홈 (home) — 맨 위 화면으로
import { command } from './_kit.js';

export default (api) => command(api, { name: 'home', category: '보기', params: {}, risk: 'read', perform: async (a) => { if (a.view.zoomId() !== null) await a.view.zoomTo(null); return '맨 위 화면이에요'; }, label: '홈으로', preload: false, make: (api) => ({ home: () => api.view.zoomId() !== null && api.view.zoomTo(null) }) });
