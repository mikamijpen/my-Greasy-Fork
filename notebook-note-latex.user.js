// ==UserScript==
// @name         Notebook Note 公式渲染预览
// @namespace    http://tampermonkey.net/
// @version      1.3
// @description  专为 notebook.google.com / notebooklm.google.com Notes 设计的 KaTeX 可拖拽浮层渲染工具
// @match        https://notebook.google.com/*
// @match        https://notebooklm.google.com/*
// @require      https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.js
// @resource     katexCSS https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.css
// @grant        GM_addStyle
// @grant        GM_getResourceText
// ==/UserScript==

(function () {
  'use strict';

  const cssText = GM_getResourceText('katexCSS').replace(
    /url\(fonts\//g,
    'url(https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/fonts/'
  );
  GM_addStyle(cssText);
  GM_addStyle(`
    #nlm-latex-btn {
      position: fixed; right: 20px; bottom: 20px; z-index: 99999;
      padding: 8px 14px; border-radius: 20px; border: 1px solid #3c4043;
      background: #1a73e8; color: #fff; font-size: 13px; font-weight: 500;
      cursor: pointer; box-shadow: 0 2px 10px rgba(0,0,0,0.45);
    }
    #nlm-latex-btn:hover { background: #1557b0; }
    #nlm-latex-modal {
      position: fixed; top: 6%; left: 40px; width: min(560px, 85vw); height: 80vh;
      min-width: 300px; min-height: 220px; max-width: 95vw; max-height: 92vh;
      z-index: 100000; background: #1e1f20; color: #e3e3e3; border: 1px solid #3c4043;
      border-radius: 12px; box-shadow: 0 8px 32px rgba(0,0,0,0.6);
      display: flex; flex-direction: column; resize: both; overflow: hidden;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    }
    #nlm-latex-header {
      display: flex; justify-content: space-between; align-items: center;
      padding: 10px 14px; border-bottom: 1px solid #3c4043; font-weight: 600; font-size: 14px;
      cursor: move; user-select: none; background: #26282a; flex-shrink: 0;
    }
    #nlm-latex-actions {
      display: flex; align-items: center; gap: 8px;
    }
    .nlm-header-btn {
      border: 1px solid #444746; background: #303134; color: #e3e3e3;
      font-size: 12px; padding: 3px 9px; border-radius: 6px; cursor: pointer;
    }
    .nlm-header-btn:hover { background: #3c4043; }
    #nlm-latex-close {
      border: none; background: transparent; font-size: 20px; line-height: 1;
      cursor: pointer; color: #9aa0a6; padding: 0 4px;
    }
    #nlm-latex-close:hover { color: #fff; }
    #nlm-latex-body {
      padding: 16px 20px; overflow-y: auto; line-height: 1.8; font-size: 15px;
      word-break: break-word; flex: 1; min-height: 0;
    }
    .nlm-math-block { margin: 12px 0; overflow-x: auto; text-align: center; }
  `);

  const TOOLBAR_TOKENS = new Set([
    'delete', 'undo', 'redo', 'Normal', 'arrow_drop_down',
    'format_bold', 'format_italic', 'format_underlined', 'format_strikethrough',
    'link', 'link_2', 'code', 'code_blocks', 'more_horiz',
    'format_list_bulleted', 'format_list_numbered', 'checklist',
  ]);

  function cleanNoteText(text) {
    return text
      .split('\n')
      .filter((line) => !TOOLBAR_TOKENS.has(line.trim()))
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  function pickBestElement(selector) {
    const candidates = Array.from(document.querySelectorAll(selector)).filter((el) => {
      const rect = el.getBoundingClientRect();
      const text = (el.value ?? el.innerText ?? '').trim();
      return rect.width > 120 && rect.height > 60 && text.length > 0;
    });

    candidates.sort((a, b) => {
      const ta = (a.value ?? a.innerText ?? '').trim();
      const tb = (b.value ?? b.innerText ?? '').trim();
      const hasMathA = /\$|\\\(|\\\[/.test(ta) ? 1 : 0;
      const hasMathB = /\$|\\\(|\\\[/.test(tb) ? 1 : 0;
      if (hasMathA !== hasMathB) return hasMathB - hasMathA;
      return tb.length - ta.length;
    });

    return candidates[0] || null;
  }

  function extractNoteText() {
    const sel = window.getSelection()?.toString().trim();
    if (sel) return cleanNoteText(sel);

    // 优先只抓正文编辑区，避开外层工具栏；找不到再回退到 note-editor
    const target =
      pickBestElement('[contenteditable="true"], textarea') ||
      pickBestElement('.note-editor, note-editor');

    if (!target) return '';
    return cleanNoteText(target.value ?? target.innerText ?? '');
  }

  function renderTextToNode(text, container) {
    while (container.firstChild) container.removeChild(container.firstChild);

    if (!text) {
      container.textContent = '未检测到笔记内容。请先点开一条 Note，或用鼠标选中带公式的文字后再点击按钮。';
      return;
    }

    const regex = /\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\$([^\n$]+?)\$|\\\(([\s\S]+?)\\\)/g;
    let lastIndex = 0;
    let match;

    const appendPlainText = (str) => {
      const lines = str.split('\n');
      lines.forEach((line, idx) => {
        if (line) container.appendChild(document.createTextNode(line));
        if (idx < lines.length - 1) container.appendChild(document.createElement('br'));
      });
    };

    while ((match = regex.exec(text)) !== null) {
      if (match.index > lastIndex) {
        appendPlainText(text.slice(lastIndex, match.index));
      }
      const isDisplay = Boolean(match[1] !== undefined || match[2] !== undefined);
      const expr = (match[1] ?? match[2] ?? match[3] ?? match[4] ?? '').trim();
      const mathEl = document.createElement(isDisplay ? 'div' : 'span');
      if (isDisplay) mathEl.className = 'nlm-math-block';

      try {
        window.katex.render(expr, mathEl, { displayMode: isDisplay, throwOnError: false });
      } catch {
        mathEl.textContent = match[0];
      }
      container.appendChild(mathEl);
      lastIndex = regex.lastIndex;
    }

    if (lastIndex < text.length) {
      appendPlainText(text.slice(lastIndex));
    }
  }

  let dragCleanup = null;

  function makeDraggable(modal, handle) {
    let isDragging = false;
    let offsetX = 0;
    let offsetY = 0;

    const onMouseDown = (e) => {
      if (e.target.closest('button')) return;
      isDragging = true;
      const rect = modal.getBoundingClientRect();
      modal.style.left = `${rect.left}px`;
      modal.style.top = `${rect.top}px`;
      modal.style.right = 'auto';
      offsetX = e.clientX - rect.left;
      offsetY = e.clientY - rect.top;
      e.preventDefault();
    };

    const onMouseMove = (e) => {
      if (!isDragging) return;
      const maxLeft = window.innerWidth - 80;
      const maxTop = window.innerHeight - 48;
      const nextLeft = Math.min(Math.max(0, e.clientX - offsetX), maxLeft);
      const nextTop = Math.min(Math.max(0, e.clientY - offsetY), maxTop);
      modal.style.left = `${nextLeft}px`;
      modal.style.top = `${nextTop}px`;
    };

    const onMouseUp = () => {
      isDragging = false;
    };

    handle.addEventListener('mousedown', onMouseDown);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);

    return () => {
      handle.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }

  function closePreview() {
    if (dragCleanup) {
      dragCleanup();
      dragCleanup = null;
    }
    document.getElementById('nlm-latex-modal')?.remove();
  }

  function openPreview() {
    const existingBody = document.getElementById('nlm-latex-body');
    if (existingBody) {
      renderTextToNode(extractNoteText(), existingBody);
      return;
    }

    const modal = document.createElement('div');
    modal.id = 'nlm-latex-modal';

    const header = document.createElement('div');
    header.id = 'nlm-latex-header';

    const title = document.createElement('span');
    title.textContent = 'Note 公式渲染预览（可拖拽）';

    const actions = document.createElement('div');
    actions.id = 'nlm-latex-actions';

    const refreshBtn = document.createElement('button');
    refreshBtn.className = 'nlm-header-btn';
    refreshBtn.textContent = '刷新';
    refreshBtn.onclick = () => renderTextToNode(extractNoteText(), body);

    const closeBtn = document.createElement('button');
    closeBtn.id = 'nlm-latex-close';
    closeBtn.textContent = '×';
    closeBtn.onclick = closePreview;

    actions.append(refreshBtn, closeBtn);
    header.append(title, actions);

    const body = document.createElement('div');
    body.id = 'nlm-latex-body';
    renderTextToNode(extractNoteText(), body);

    modal.append(header, body);
    document.body.appendChild(modal);

    dragCleanup = makeDraggable(modal, header);
  }

  const btn = document.createElement('button');
  btn.id = 'nlm-latex-btn';
  btn.textContent = '渲染 Note 公式';
  btn.onclick = openPreview;
  document.body.appendChild(btn);

  document.addEventListener('keydown', (e) => {
    if (e.altKey && e.key.toLowerCase() === 'm') {
      e.preventDefault();
      openPreview();
    } else if (e.key === 'Escape') {
      closePreview();
    }
  });
})();
