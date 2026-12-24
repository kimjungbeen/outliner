// JSZip (전역) — 문서(.docx)와 압축(.zip) 보기가 같이 써요. 처음 쓸 때 한 번 불러요
import { lazy } from './kit/async.js';
import { loadScript } from './kit/dom.js';

export const jszip = lazy(async () => { if (!window.JSZip) await loadScript('/vendor/docx/jszip.min.js'); return window.JSZip; });
