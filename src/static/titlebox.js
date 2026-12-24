// 제목(들어와 있는 항목) 칸: 바로 고치기 · 키 (↓ · Enter로 첫 항목, ⌘↑↓ 이 화면 접고 펴기) · 붙여넣기는 한 줄로
import { $, state, timers } from './base.js';
import { attachTimers } from './attach.js';
import { caretOffset, setCaret } from './caret.js';
import { flushAll, saveNow } from './data.js';
import { blockBrowserFmt } from './format.js';
import { edgeAfterDefault, scheduleMarks, scheduleMdPaint } from './paint.js';
import { tagAcUpdate } from './tagmenu.js';
import { syncTitleAttach } from './render.js';
import { foldStep } from './edit.js';
import { undoKey } from './undo.js';

// 제목(들어와 있는 항목)도 바로 고칠 수 있어요
{
  const title = $('#title');
  title.contentEditable = 'plaintext-only';
  if (title.contentEditable !== 'plaintext-only') title.contentEditable = 'true';
  title.spellcheck = false;
  title.addEventListener('input', () => {
    const n = state.nodes.get(+title.dataset.id);
    if (!n) return;
    n.content = title.textContent.replace(/\s*\n\s*/g, ' ');
    scheduleMdPaint(title, () => n.content, false);
    scheduleMarks(150, title);
    tagAcUpdate(title); // # · @ 태그 목록 — 제목도 다른 항목과 같아요
    clearTimeout(attachTimers.get('title'));
    attachTimers.set('title', setTimeout(() => syncTitleAttach(n.content), 250));
    clearTimeout(timers.get(n.id));
    timers.set(n.id, setTimeout(() => saveNow(n.id), 400));
  });
  title.addEventListener('keydown', async (e) => {
    if (e.isComposing || e.keyCode === 229) return;
    const first = () => document.querySelector('#tree .text');
    const mod = e.ctrlKey || e.metaKey;
    if (mod && !e.shiftKey && !e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { // 제목에서 ⌘↓↑: 이 화면 전체를 한 단계씩
      e.preventDefault(); e.stopPropagation(); foldStep(state.zoom, e.key === 'ArrowDown' ? 'down' : 'up', true); return;
    }
    if (undoKey(e)) return;
    if (blockBrowserFmt(e)) return;
    if (e.key === 'Tab' || (mod && e.shiftKey && !e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown'))) { // 제목(들어와 있는 항목)은 들여쓰기 · 옮기기 안 해요
      e.preventDefault(); e.stopPropagation(); return;
    }
    if (mod || e.altKey) return; // ⌘Enter 등은 아래 공통 단축키로 (명령 단축키는 commands.js가 먼저 받아요)
    if ((e.key === 'ArrowDown' || e.key === 'ArrowRight') && !e.shiftKey && getSelection().isCollapsed && caretOffset(title) < title.textContent.length) {
      if (e.key === 'ArrowDown') edgeAfterDefault(title, caretOffset(title), false); // 먼저 제목 끝까지
      return;
    }
    if (e.key === 'Enter' || ((e.key === 'ArrowDown' || e.key === 'ArrowRight') && !e.shiftKey && !e.altKey)) {
      e.preventDefault();
      let el = first();
      if (!el && e.key === 'Enter') { $('#add').click(); return; } // 자식이 없으면 첫 자식을 만들어요
      if (el) setCaret(el, 0);
    }
  });
  title.addEventListener('paste', (e) => { e.preventDefault(); document.execCommand('insertText', false, (e.clipboardData.getData('text/plain') || '').replace(/\s*\n\s*/g, ' ')); });
  title.addEventListener('blur', () => { if (!title.textContent && state.nodes.get(+title.dataset.id)) title.textContent = ''; flushAll(); });
}
