// 전체 재생 (play) — 커서 항목(없으면 지금 화면) 아래의 오디오 · 영상을 화면 순서대로 아래 재생 막대에서 이어 재생
import { command } from './_kit.js';

export default (api) => command(api, { name: 'play', category: '보기', params: { shuffle: { type: 'boolean', desc: '섞어서 재생하면 true' } }, risk: 'read', perform: async (a, u, t, { shuffle = false }) => { await a.files.playUnder(!!shuffle); return '재생을 시작했어요'; }, label: '오디오 · 영상 모두 이어 재생', preload: false, make: (api) => ({ play: () => api.files.playUnder(false) }) });
