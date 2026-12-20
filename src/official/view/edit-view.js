(() => {
    'use strict';

    if (globalThis.__entryRootEditView) return;
    const PRIMARY = '#4f80ff';
    const ICON = '#8ba4b3';

    const BASE_WIDTH = 640;
    const WORLD_PER_PIXEL = 0.75;
    const GAP = 5;
    const SIZE = 25;
    const HAND =
        'M5 9V4.5a1 1 0 0 1 2 0V8M7 8V3.5a1 1 0 0 1 2 0V8M9 8V4a1 1 0 0 1 2 0v5M11 9V6a1 1 0 0 1 2 0v4c0 3-2 5-4.5 5S4 13.5 3 11.5L2 9.5a1 1 0 0 1 1.7-1L5 10';
    const RESET = 'M8 3a5 5 0 1 1 0 10A5 5 0 0 1 8 3ZM8 1v3M8 12v3M1 8h3M12 8h3';
    const icon = (path, color) =>
        `url("data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke="${color}" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/></svg>`)}")`;

    const state = {
        pan: { x: 0, y: 0 },
        applied: { x: 0, y: 0 },
        hand: false,
        space: false,
        over: false,
        drag: null,
        ui: null,
        bound: false,
        mouse: null,
        watched: null,
    };

    const Entry = () => globalThis.Entry;
    const stageRoot = () => Entry()?.stage?.canvas || null;
    const canvasEl = () => document.getElementById('entryCanvas');
    const stopped = () => !Entry()?.engine?.isState || Entry().engine.isState('stop');
    const panned = () => state.pan.x !== 0 || state.pan.y !== 0;

    function place(offset) {
        const root = stageRoot();
        const canvas = root?.canvas || canvasEl();
        if (!root || !canvas?.width) return;
        const k = canvas.width / BASE_WIDTH;
        root.x = canvas.width / 2 + offset.x * k;
        root.y = canvas.height / 2 + offset.y * k;
        state.applied = { x: offset.x, y: offset.y };
        Entry().requestUpdate = true;
        Entry().stage?.updateForce?.();
    }

    function setPan(next) {
        state.pan = { x: Math.round(next.x), y: Math.round(next.y) };
        if (stopped()) place(state.pan);
        fixMouse(panned() && stopped());
        layout();
    }

    function button(kind, title, onClick) {
        const element = document.createElement('button');
        element.type = 'button';
        element.className = 'entryEngineButtonWorkspace_w entryEngineTopWorkspace';
        element.dataset.entryrootEditView = kind;
        element.title = title;
        element.setAttribute('aria-label', title);
        element.style.cssText =
            `position:absolute;left:0;top:0;float:none;width:${SIZE}px;height:24px;margin:0;padding:0;border:0;` +
            'background-color:transparent;background-repeat:no-repeat;background-position:center;background-size:16px;cursor:pointer;';
        element.addEventListener('click', (event) => {
            event.preventDefault();
            event.stopPropagation();
            onClick();
        });
        return element;
    }

    function ensureUi() {
        const canvas = canvasEl();
        const header = canvas?.parentElement;
        const coordinate = header?.querySelector('.entryCoordinateButtonWorkspace_w');
        if (!canvas || !coordinate) return false;
        if (!state.ui) {
            const hand = button('hand', '화면 이동 (스페이스바를 누른 채 끌어도 됨)', () => {
                state.hand = !state.hand;
                layout();
            });
            const reset = button('reset', '원래 화면', () => setPan({ x: 0, y: 0 }));
            const clip = document.createElement('div');
            clip.dataset.entryrootEditView = 'frame';
            clip.style.cssText = 'position:absolute;overflow:hidden;pointer-events:none;';
            const frame = document.createElement('div');
            frame.style.cssText = `position:absolute;left:0;top:0;box-sizing:border-box;border:1px dashed ${PRIMARY};`;
            clip.append(frame);
            state.ui = { hand, reset, clip, frame };
        }
        const ui = state.ui;
        if (ui.hand.parentElement !== header || ui.hand.previousElementSibling !== coordinate)
            coordinate.after(ui.hand);
        if (ui.reset.parentElement !== header || ui.reset.previousElementSibling !== ui.hand)
            ui.hand.after(ui.reset);
        if (ui.clip.parentElement !== header) header.append(ui.clip);
        watch(header, canvas);
        bindEntry();
        layout();
        return true;
    }

    let pending = 0;
    const relayout = () => {
        if (!pending)
            pending = requestAnimationFrame(() => {
                pending = 0;
                ensurePlaced();
                layout();
            });
    };

    function ensurePlaced() {
        if (!stopped() || (!panned() && !state.applied.x && !state.applied.y)) return;
        const root = stageRoot();
        const canvas = root?.canvas || canvasEl();
        if (!root || !canvas?.width) return;
        const k = canvas.width / BASE_WIDTH;
        if (
            Math.abs(root.x - (canvas.width / 2 + state.pan.x * k)) > 0.5 ||
            Math.abs(root.y - (canvas.height / 2 + state.pan.y * k)) > 0.5
        )
            place(state.pan);
    }
    function watch(header, canvas) {
        if (state.watched?.header === header && state.watched.canvas === canvas) return;
        state.watched?.resize.disconnect();
        state.watched?.mutation.disconnect();
        const ui = state.ui;
        const mine = (node) =>
            node === canvas || ui.hand.contains(node) || ui.reset.contains(node) || ui.clip.contains(node);
        const resize = new ResizeObserver(relayout);
        resize.observe(canvas);
        resize.observe(header);

        const mutation = new MutationObserver((records) => {
            if (
                records.some(
                    (record) =>
                        !mine(record.target) ||
                        (record.target === canvas &&
                            (record.attributeName === 'width' || record.attributeName === 'height')),
                )
            )
                relayout();
        });
        mutation.observe(header, {
            childList: true,
            subtree: true,
            attributes: true,
            attributeFilter: ['class', 'style', 'hidden'],
        });
        mutation.observe(canvas, { attributes: true, attributeFilter: ['width', 'height'] });
        state.watched = { header, canvas, resize, mutation };
    }

    function placeButtons(header, anchor) {
        const ui = state.ui;
        const a = anchor.getBoundingClientRect();
        const shown = [ui.hand, ui.reset].filter((el) => el.style.display !== 'none');

        if (!a.width) {
            shown.forEach((el) => {
                el.style.visibility = 'hidden';
            });
            return;
        }
        const base = ui.hand.offsetParent || header;
        const origin = base.getBoundingClientRect();
        const top = a.top - origin.top - base.clientTop;
        let right = a.left - origin.left - base.clientLeft - GAP;
        const put = () =>
            shown.forEach((el, index) => {
                el.style.visibility = '';
                el.style.left = `${Math.round(right - (index + 1) * SIZE - index * GAP)}px`;
                el.style.top = `${Math.round(top)}px`;
            });
        put();
        for (let step = 0; step < 8; step += 1) {
            const blocker = coverOf(shown, header);
            if (!blocker) return;
            const next = blocker.getBoundingClientRect().left - origin.left - base.clientLeft - GAP;
            if (next >= right) return;
            right = next;
            put();
        }
    }

    function coverOf(buttons, header) {
        const ui = state.ui;
        for (const el of buttons) {
            const r = el.getBoundingClientRect();
            for (const [fx, fy] of [
                [0.5, 0.5],
                [0.15, 0.2],
                [0.85, 0.2],
                [0.15, 0.8],
                [0.85, 0.8],
            ]) {
                let hit = document
                    .elementsFromPoint(r.left + r.width * fx, r.top + r.height * fy)
                    .find((node) => header.contains(node));
                if (!hit || hit === header || hit === canvasEl()) continue;
                if (ui.hand.contains(hit) || ui.reset.contains(hit) || ui.clip.contains(hit)) continue;
                while (
                    hit.parentElement !== header &&
                    hit.parentElement.getBoundingClientRect().width < header.clientWidth / 2
                ) {
                    hit = hit.parentElement;
                }
                return hit;
            }
        }
        return null;
    }

    function layout() {
        const ui = state.ui;
        const canvas = canvasEl();
        if (!ui || !canvas) return;
        const editing = stopped();
        ui.hand.style.backgroundImage = icon(HAND, state.hand ? PRIMARY : ICON);
        ui.hand.setAttribute('aria-pressed', String(state.hand));
        ui.reset.style.backgroundImage = icon(RESET, ICON);
        ui.reset.style.display = editing && panned() ? '' : 'none';
        const header = canvas.parentElement;
        const anchor = header?.querySelector('.entryCoordinateButtonWorkspace_w');
        if (anchor && ui.hand.parentElement === header) placeButtons(header, anchor);

        const show = editing && panned();
        ui.clip.style.display = show ? '' : 'none';
        if (show) {
            const scale = canvas.clientWidth / BASE_WIDTH;
            Object.assign(ui.clip.style, {
                left: `${canvas.offsetLeft}px`,
                top: `${canvas.offsetTop}px`,
                width: `${canvas.clientWidth}px`,
                height: `${canvas.clientHeight}px`,
            });
            Object.assign(ui.frame.style, {
                width: `${canvas.clientWidth}px`,
                height: `${canvas.clientHeight}px`,
                transform: `translate(${state.pan.x * scale}px, ${state.pan.y * scale}px)`,
            });
        }
        cursor();
    }

    function cursor() {
        const canvas = canvasEl();
        if (!canvas) return;
        const next = state.drag
            ? 'grabbing'
            : stopped() && (state.hand || (state.space && state.over))
              ? 'grab'
              : '';
        if (canvas.style.cursor !== next) canvas.style.cursor = next;
    }

    function bindEntry() {
        const entry = Entry();
        if (state.bound || !entry?.addEventListener) return;

        entry.addEventListener('run', () => {
            state.drag = null;
            place({ x: 0, y: 0 });
            fixMouse(false);
            layout();
        });
        entry.addEventListener('stop', () => {
            place(state.pan);
            fixMouse(panned());
            layout();
        });
        entry.addEventListener('loadProject', () => {
            state.pan = { x: 0, y: 0 };
            place(state.pan);
            fixMouse(false);
            layout();
        });
        entry.addEventListener('stageMouseMove', () => fixMouse(panned() && stopped()));
        state.bound = true;
    }

    function fixMouse(active) {
        const stage = Entry()?.stage;
        const current = stage?.mouseCoordinate;
        if (!current) return;
        const raw = current === state.mouse?.fixed ? state.mouse.raw : current;
        if (!active) {
            if (raw !== current) stage.mouseCoordinate = raw;
            state.mouse = null;
            return;
        }

        const fixed = {
            x: Math.round((Number(raw.x) - state.pan.x * WORLD_PER_PIXEL) * 10) / 10,
            y: Math.round((Number(raw.y) + state.pan.y * WORLD_PER_PIXEL) * 10) / 10,
        };
        state.mouse = { raw, fixed };
        stage.mouseCoordinate = fixed;
    }

    const typing = (target) =>
        target?.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target?.tagName || '');

    window.addEventListener(
        'pointerdown',
        (event) => {
            const canvas = canvasEl();
            if (event.target !== canvas || !stopped()) return;
            const wants = event.button === 1 || (event.button === 0 && (state.hand || state.space));
            if (!wants) return;
            event.preventDefault();
            event.stopImmediatePropagation();
            state.drag = {
                id: event.pointerId,
                x: event.clientX,
                y: event.clientY,
                start: { ...state.pan },
                ratio: BASE_WIDTH / canvas.getBoundingClientRect().width,
            };
            layout();
        },
        true,
    );
    window.addEventListener(
        'pointermove',
        (event) => {
            state.over = event.target === canvasEl();
            if (!state.drag || event.pointerId !== state.drag.id) {
                cursor();
                return;
            }

            if (event.buttons === 0) {
                state.drag = null;
                layout();
                return;
            }
            event.preventDefault();
            event.stopImmediatePropagation();
            const { start, x, y, ratio } = state.drag;
            setPan({ x: start.x + (event.clientX - x) * ratio, y: start.y + (event.clientY - y) * ratio });
        },
        true,
    );
    const endDrag = (event) => {
        if (!state.drag || event.pointerId !== state.drag.id) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        state.drag = null;
        layout();
    };
    window.addEventListener('pointerup', endDrag, true);
    window.addEventListener('pointercancel', endDrag, true);

    window.addEventListener(
        'mousedown',
        (event) => {
            if (event.button === 1 && event.target === canvasEl() && stopped()) event.preventDefault();
        },
        true,
    );

    window.addEventListener(
        'keydown',
        (event) => {
            if (event.code !== 'Space' || typing(event.target) || !state.over || !stopped()) return;
            event.preventDefault();
            if (!state.space) {
                state.space = true;
                layout();
            }
        },
        true,
    );
    window.addEventListener(
        'keyup',
        (event) => {
            if (event.code !== 'Space' || !state.space) return;
            state.space = false;
            layout();
        },
        true,
    );
    window.addEventListener('blur', () => {
        state.space = false;
        state.drag = null;
        if (state.ui) layout();
    });
    window.addEventListener('resize', () => {
        if (state.ui) relayout();
    });

    const observer = new MutationObserver(() => {
        if (!state.ui?.hand.isConnected || !state.ui?.clip.isConnected) ensureUi();
    });
    const start = () => {
        ensureUi();
        observer.observe(document.documentElement, { childList: true, subtree: true });
    };
    if (document.documentElement) start();
    else document.addEventListener('DOMContentLoaded', start, { once: true });

    globalThis.__entryRootEditView = Object.freeze({
        diagnostics: () => ({
            pan: { ...state.pan },
            applied: { ...state.applied },
            hand: state.hand,
            space: state.space,
            mounted: Boolean(state.ui?.hand.isConnected),
            bound: state.bound,
        }),
    });
})();
