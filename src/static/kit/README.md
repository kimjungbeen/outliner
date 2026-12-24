# kit — 자주 쓰는 도구 상자

앱을 모르는 작은 도구 모음이에요. 의존성 없음 · 빌드 없음 (`kit/` 안에서만 서로 가져와요). 다른 프로젝트에서는 이 폴더를 복사해서 `import` 하면 돼요.
화면 짜기는 옆의 [view/](../view/README.md)가, 여기는 그 밖의 것(글 · 날짜 · 기다리기 · 끌기 · 저장 · 점과 선)을 맡아요.

```js
import { dragBox } from './kit/drag.js';      // 앱에서
import { ymd } from '/kit/format.js';         // 플러그인에서 (플러그인이 가져올 수 있는 앱 폴더는 여기뿐이에요)
```

| 파일 | 있는 것 |
| --- | --- |
| `text.js` | `escapeRe` 정규식에 글자 그대로 · `escapeHtml` HTML에 글자 그대로 · `findRe` 찾기 칸의 글 → 정규식 · `safeName` 파일 이름으로 쓸 수 있게 |
| `format.js` | `pad2` · `ymd` · `hms` · `dayStart` · `addDays` 날짜 · `fmtSize` 크기 · `fmtTime` · `parseTime` 재생 시간 |
| `dates.js` | `WEEKDAYS` 요일 · `monthDays` · `weekDays` 그 달 · 그 주의 날들 · `addMonths` 달 옮기기 · `dayLabel` '12월 5일 (토)' |
| `async.js` | `sleep` · `until` 될 때까지 기다리기 · `debounce` 모아서 한 번 · `lazy` 처음 쓸 때 한 번만 · `cached` 이름마다 한 번만 (실패하면 잊어요) |
| `dom.js` | `loadScript` · `whenNear` 화면 가까이 오면 · `revealRect` 보이게 스크롤 · `saveFile` 내려받기 · `pickFile` 파일 고르기 |
| `drag.js` | `dragPointer` 바탕 · `dragBox` 사각형 그리기 · `dragStroke` 펜으로 긋기(멈추면 직선) · `dragCorner` 떠 있는 상자를 화면 모서리에 |
| `local.js` | `readLocal` · `writeLocal` · `readJson` · `writeJson` · `dropLocal` — 저장이 막힌 브라우저여도 예외 없이 |
| `geom.js` | `clamp` · `smoothSegs` · `svgPathD` 점 → 부드러운 곡선 · `simplifyPts` 점 줄이기 · `nearPolyline` 선 가까이인지 |

지키는 것 (`tests/boundary_test.py` · `tests/kit.test.mjs`): 서버 주소 · 앱의 글자 파일(`txt`) · 앱 화면 구조를 쓰지 않아요. 앱에 매인 것은 여기 넣지 말고 앱의 공통 모듈(`viewcard.js` · `findbar.js` · `coremap.js` …)에 둬요.
