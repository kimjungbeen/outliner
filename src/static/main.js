// 앱을 켜요: 플러그인을 불러오고 첫 화면을 그려요. 모듈을 잇는 맨 위층이라 아무도 이 파일을 가져오지 않아요
// 전역 키 · 마우스 처리는 등록 순서대로 불려요 — 모듈을 읽는 순서를 여기서 정해요 (바꾸면 단축키가 달라질 수 있어요)
import { txt } from './text.js'; // 글자 파일을 먼저 읽어요 (다른 모듈이 맨 위에서 txt()를 써도 되게)
import { booted } from './progress.js';
import './attach.js';
import { heicFallback } from './heic.js';
import './commands.js';
import './tooltip.js'; // 아이콘 · 단추에 마우스를 올리면 하는 일을 보여줘요
import './nodeview.js'; // 점 오른쪽 클릭: 항목을 팝업 · 분할 화면으로
import { apiFor, pluginsLoaded } from './api.js';
import './app.js';
import { childRows, loadZoom, openAppLink, render, rowFor } from './render.js';
import { paintMenuBar } from './select.js';
import { connectSync } from './sync.js';
import { http, state, toast } from './base.js';
import { loadCmdPrefs } from './commands.js';
import { hashTarget } from './backscroll.js';
import { refillIds } from './data.js';

async function loadPlugins() {
  const { plugins } = await http('/api/plugins');
  for (const name of plugins) {
    try {
      const mod = await import(`/plugins/${name}`);
      mod.default(apiFor(name.replace(/\.js$/, '')));
    } catch (e) { console.error(txt('app.main.plugin_failed', { name }), e); }
  }
}

state.zoom = hashTarget(); // #항목/커서 항목 (backscroll.js)
if (new URLSearchParams(location.search).has('embed')) document.documentElement.classList.add('in-embed'); // 다른 항목에 임베드된 화면: 메뉴 막대 없이 (style.css)
if (new URLSearchParams(location.search).has('win')) document.documentElement.classList.add('in-win'); // 점 우클릭으로 띄운 창(nodeview.js): 임베드여도 메뉴 막대는 보여요
if (location.search.includes('debug')) window.__outliner = { state, render, childRows, rowFor }; // 성능 측정용
refillIds();
heicFallback(); // 아이폰 HEIC 사진: 브라우저가 못 열면 JPEG로 바꿔 보여 줘요
const prefsReady = loadCmdPrefs();
try { const m = sessionStorage.getItem('outliner.toast'); if (m) { sessionStorage.removeItem('outliner.toast'); setTimeout(() => toast(m, 6000), 300); } } catch { /* 무시 */ }
try {
  await loadPlugins();
  pluginsLoaded(); // api.ready
  prefsReady.then(paintMenuBar);
  await loadZoom();
  if (/[?&](img|pdf|doc|sheet|media)=/.test(location.search)) setTimeout(() => openAppLink(location.href), 80); // 이미지 보기 · PDF · 오디오 · 영상 북마크 링크로 열었으면 그 자리로
} catch (e) { if (!/Failed to fetch|Load failed|NetworkError/i.test(String(e?.message ?? e))) throw e; } // 페이지 이동으로 끊긴 초기 요청은 무시
finally { booted(); } // 처음 화면을 그렸어요 → '불러오는 중' 표시 끄기
connectSync();
