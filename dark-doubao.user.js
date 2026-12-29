// ==UserScript==
// @name         豆包自动深色模式 (含PDF反色适配 + 黑字修复)
// @namespace    http://tampermonkey.net/
// @version      2025-01-24
// @description  开启豆包网页版隐藏的深色模式，跟随系统，并强制反转右侧PDF文档颜色，同时修复未跟随变色的黑色正文
// @author       alikia2x & Gemini
// @match        https://*.doubao.com/*
// @grant        none
// @license      MIT
// ==/UserScript==
(function() {
    'use strict';

    // 1. PDF/文档预览区域反色 & 左侧 Markdown 框内联 CSS 变量修复
    const style = document.createElement('style');
    style.innerHTML = `
        html[data-theme='dark'] canvas,
        html[data-theme='dark'] .pdf-viewer,
        html[data-theme='dark'] .pdfViewer,
        html[data-theme='dark'] embed[type="application/pdf"],
        html[data-theme='dark'] #viewerContainer {
            filter: invert(90%) hue-rotate(180deg) !important;
            transition: filter 0.3s ease;
        }
        html[data-theme='dark'] canvas img {
            filter: invert(1) hue-rotate(180deg) !important;
        }

        /* 修复左侧生成框/Markdown 渲染器（.md-box-root）因内联 CSS 变量导致无法变色的问题 */
        html[data-theme='dark'] .md-box-root {
            --md-box-color-fg: rgba(240, 240, 240, 0.95) !important;        /* 正文文字改白 */
            --md-box-color-fg-muted: rgba(240, 240, 240, 0.6) !important;   /* 辅助/次要文字 */
            --md-box-color-bg: transparent !important;                      /* 背景透明，适配外部容器 */
            --md-box-color-border: rgba(255, 255, 255, 0.12) !important;     /* 边框线 */
            --md-box-color-surface-muted: rgba(255, 255, 255, 0.08) !important;
            --md-box-color-surface-subtle: rgba(255, 255, 255, 0.04) !important;
            --md-box-color-border-emphasis: rgba(255, 255, 255, 0.3) !important;

            /* 代码块与语法高亮黑字修复 */
            --md-box-color-syntax-text: rgba(240, 240, 240, 0.9) !important;
            --md-box-color-syntax-doc: rgba(240, 240, 240, 0.5) !important;
            --md-box-color-syntax-variable: rgba(240, 240, 240, 0.9) !important;
            --md-box-color-syntax-selection-bg: rgba(47, 116, 255, 0.3) !important; /* 选中文本背景 */
        }
    `;
    document.head.appendChild(style);

    // 2. 深色模式检测
    function detectColorScheme() {
        if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
            return 'dark';
        }
        return 'light';
    }
    function setDataTheme(theme) {
        document.documentElement.setAttribute('data-theme', theme);
    }

    // 3. 黑字修复：检测计算后的文字颜色亮度，过暗就强制改浅色
    function getLuminance(colorStr) {
        const nums = colorStr.match(/[\d.]+/g);
        if (!nums) return 255;
        const [r, g, b] = nums.map(Number);
        return 0.299 * r + 0.587 * g + 0.114 * b;
    }

    // 检查颜色是否为透明
    function isTransparent(colorStr) {
        if (!colorStr || colorStr === 'transparent') return true;
        const nums = colorStr.match(/[\d.]+/g);
        // 如果是 rgba 且最后的 alpha 通道值为 0，判定为透明
        if (nums && nums.length === 4 && parseFloat(nums[3]) === 0) {
            return true;
        }
        return false;
    }

    function fixDarkText(root) {
        if (document.documentElement.getAttribute('data-theme') !== 'dark') return;
        if (!root || root.nodeType !== 1) return;

        // 1. 如果是 PDF 相关的容器，或者是其内部的元素（如 textLayer 文本层），直接跳过
        if (root.closest && (
            root.closest('.textLayer') ||
            root.closest('.pdf-viewer') ||
            root.closest('.pdfViewer') ||
            root.closest('#viewerContainer') ||
            root.closest('canvas') ||
            root.closest('embed[type="application/pdf"]')
        )) {
            return;
        }

        const cs = window.getComputedStyle(root);
        if (cs.color) {
            // 2. 如果颜色本身是透明的，直接跳过，防止透明字变成可见白字
            if (isTransparent(cs.color)) {
                return;
            }

            const lum = getLuminance(cs.color);
            // 阈值可调，60 大致对应很深的灰/黑
            if (lum < 60) {
                root.style.setProperty('color', '#e6e6e6', 'important');
            }
        }
        // 递归处理子元素
        for (const child of root.children) {
            fixDarkText(child);
        }
    }

    // 防抖，避免 MutationObserver 频繁触发导致卡顿
    let debounceTimer = null;
    function scheduleFix() {
        clearTimeout(debounceTimer);
        debounceTimer = setTimeout(() => fixDarkText(document.body), 150);
    }

    const observer = new MutationObserver(scheduleFix);
    observer.observe(document.body, {
        childList: true,
        subtree: true,
        characterData: true
    });

    // 4. 启动主循环
    setInterval(() => {
        setDataTheme(detectColorScheme());
        scheduleFix();
    }, 300); // 这里降到 300ms，因为黑字修复有递归遍历，频率太高会有性能压力
})();
