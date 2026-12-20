'use strict';

(() => {
    const SHOW = 'entryroot/plugin-progress-show';
    const HIDE = 'entryroot/plugin-progress-hide';
    const MANAGER_SHOW = 'entryroot/manager-progress-show';
    const MANAGER_HIDE = 'entryroot/manager-progress-hide';

    const SAVE_SHOW = 'entryroot/save-progress-show';
    const SAVE_HIDE = 'entryroot/save-progress-hide';
    const SAVE_TITLE = '저장 중이에요.';

    const SAVE_MIN_VISIBLE_MS = 500;
    let progress = null;
    let applying = false;
    let opening = false;
    let saving = null;
    let savingShownAt = 0;
    let savingTimer = 0;

    function hide() {
        if (!progress) return;
        const current = progress;
        progress = null;
        const container = current.container;
        try {
            current.remove();
        } catch {}
        container?.remove();
    }

    function updateProgress() {
        if (!applying && !opening) return hide();
        const message = applying
            ? '작품에 플러그인을 적용하고 있습니다.'
            : '플러그인 관리 창을 열고 있습니다.';
        if (progress) {
            const label = progress.container?.querySelector('[class*="title___"]');
            if (label && label.textContent !== message) label.textContent = message;
            return;
        }
        if (!document.body) return;
        const NativeProgress = globalThis.EntryTool?.ModalProgress;
        if (typeof NativeProgress !== 'function') return;
        let next;
        try {
            next = new NativeProgress({
                props: {
                    type: 'progress',
                    title: message,
                    theme: 'entry',
                },
            });
            const container = next.container;
            const title = container?.querySelector('[class*="title___"]');
            if (
                !(container instanceof Element) ||
                !title ||
                !container.querySelector('[class*="progressEntryBot"]')
            ) {
                next.remove();
                return;
            }

            title.style.width = 'max-content';
            title.style.maxWidth = 'calc(100vw - 32px)';
            title.style.boxSizing = 'border-box';
            title.style.paddingInline = '1.25em';
            title.style.left = '50%';
            title.style.transform = 'translateX(-50%)';

            container.style.position = 'fixed';
            container.style.inset = '0';
            container.style.zIndex = '9992';

            document.documentElement.appendChild(container);
            progress = next;
        } catch {
            try {
                next?.remove();
            } catch {}
        }
    }

    function removeSaving() {
        clearTimeout(savingTimer);
        savingTimer = 0;
        if (!saving) return;
        const current = saving;
        saving = null;
        const container = current.container;
        try {
            current.remove();
        } catch {}
        container?.remove();
    }

    function showSaving() {
        clearTimeout(savingTimer);
        savingTimer = 0;
        if (saving || !document.body) return;
        const NativeProgress = globalThis.EntryTool?.ModalProgress;
        if (typeof NativeProgress !== 'function') return;
        let next;
        try {
            next = new NativeProgress({
                props: { type: 'progress', title: SAVE_TITLE, theme: 'entry' },
            });
            const container = next.container;
            if (
                !(container instanceof Element) ||
                !container.querySelector('[class*="title___"]') ||
                !container.querySelector('[class*="progressEntryBot"]')
            ) {
                next.remove();
                return;
            }

            document.body.appendChild(container);
            saving = next;
            savingShownAt = performance.now();
        } catch {
            try {
                next?.remove();
            } catch {}
        }
    }

    function hideSaving() {
        if (!saving || savingTimer) return;
        const wait = SAVE_MIN_VISIBLE_MS - (performance.now() - savingShownAt);
        if (wait <= 0) removeSaving();
        else savingTimer = setTimeout(removeSaving, wait);
    }

    window.addEventListener(SHOW, () => {
        applying = true;
        updateProgress();
    });
    window.addEventListener(HIDE, () => {
        applying = false;
        updateProgress();
    });
    window.addEventListener(MANAGER_SHOW, () => {
        opening = true;
        updateProgress();
    });
    window.addEventListener(MANAGER_HIDE, () => {
        opening = false;
        updateProgress();
    });
    window.addEventListener('pagehide', () => {
        applying = opening = false;
        hide();
    });
    window.addEventListener(SAVE_SHOW, showSaving);
    window.addEventListener(SAVE_HIDE, hideSaving);
    window.addEventListener('pagehide', removeSaving);
})();
