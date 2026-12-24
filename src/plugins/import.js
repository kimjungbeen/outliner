// 가져오기 (import) — 파일 고르는 창: 종류를 보고 알아서 (이미지 · 영상 · 오디오 · PDF · 첨부 ZIP은 첨부로, JSON · HTML · Markdown · 텍스트는 항목으로, 백업 .zip · .db는 아래에 추가 · 대체하기, export로 받은 설정 · 매크로 파일은 설정으로)
// 끌어다 놓기 · 붙여넣기도 같은 길로 가요 (앱의 attach.js)
import { command } from './_kit.js';
import { TAKES, importSettings } from './_settings.js';

export default (api) => command(api, {
  name: 'import', category: '파일', preload: false,
  label: '가져오기', menu: true, takes: TAKES,
  make: (api) => ({ import: (got) => (got && typeof got === 'object' ? importSettings(api, got) : api.files.pick(api.view.cursorId())) }), // got: takes의 파일을 고르거나 놓았을 때 그 내용
});
