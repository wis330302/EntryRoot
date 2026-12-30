(() => {
    'use strict';

    const ENTRY_INTERNALS = [
        {
            name: 'picture-list',
            tab: 'entryPictureTab',
            list: 'entryPictureList',
            row: 'entryPlaygroundPictureElement',
            style: { display: 'block', position: 'relative', height: '61px' },
        },
        {
            name: 'sound-list',
            tab: 'entrySoundTab',
            list: 'entrySoundList',
            row: 'entryPlaygroundSoundElement',
            style: { display: 'block', position: 'relative', height: '61px' },
        },
    ];

    const ENTRY_SCREEN = {
        name: 'board-pan',
        board: '.entryBoardWrapper > svg.entryBoard',
        scrollbar: '.scrollbar',
        workspace: '.entryPlaygroundWorkspace',
        coordinates:
            '.entryContainerListElementWorkspace.selectedObject .entryObjectCoordinateWorkspaceWrapper > input.entryObjectCoordinateInputWorkspace',
        layers: ['svgThreadGroup', 'svgBlockGroup', 'svgCommentGroup'],
        widget: 'entry-widget-',
    };

    const ENTRY_LIFETIMES = {
        slot: {
            name: 'slot-observer',
            render: (Entry) => [Entry.FieldBlock?.prototype, 'renderStart'],
            observers: (field) => field.box.observers,
            owner: (field) => field._blockView,
            method: 'dAlignContent',
            keys: 'width,height',
        },
        dropdown: {
            name: 'dropdown-listener',
            create: (Entry) => [Entry.FieldDropdownDynamic?.prototype, 'initialize'],
            rebuild: (Entry) => [Entry.BlockView?.prototype, '_startContentRender'],
            destroy: (Entry) => [Entry.BlockView?.prototype, 'destroy'],
            destroyName: 'dropdown-destroyed',
            event: (blockView) => blockView?.getBoard?.()?.workspace?.changeEvent,
            listeners: (event) => event._listeners,
            fields: (blockView) => blockView._contents,
        },

        click: {
            name: 'field-click',
            fields: (blockView) => blockView._contents,
            group: (field) => field?.svgGroup,
            bound: '_isBinded',
            events: '.fieldBindEvent',
            jQuery: () => globalThis.$,
        },

        refs: {
            name: 'view-less-refs',
            destroy: (Entry) => [Entry.Block?.prototype, 'destroy'],
            hasView: (block) => Boolean(block.view),

            refused: (block, [, , isNotForce]) =>
                Boolean(isNotForce) && typeof block.isDeletable === 'function' && !block.isDeletable(),
            container: () => globalThis.Entry?.variableContainer,
            lists: ['_messageRefs', '_variableRefs', '_functionRefs'],
        },
    };

    const ENTRY_MEASURES = {
        dropdown: {
            name: 'dropdown-measure',
            resize: (Entry) => [Entry.FieldDropdown?.prototype, 'resize'],
            hash: 'a8eb8000',
            text: (field) => field.textElement,
            measure: (field) => field.getTextBBox?.(),
            scale: (field) => (field._blockView.getBoard() || {}).scale,
        },
    };
    const KEY = Symbol.for('entryroot.editor-scale/1');
    if (globalThis[KEY]) return;
    const state = (globalThis[KEY] = { enabled: [], disabled: [] });
    const pending = new Set(ENTRY_INTERNALS);
    const turnOff = (name, reason) => {
        if (state.disabled.includes(name)) return;
        state.disabled.push(name);
        console.warn(`[EntryRoot] 편집기 빠른 길 꺼짐: ${name} (${reason})`);
    };

    const mismatch = (item, row) => {
        if (
            globalThis.CSS?.supports?.('content-visibility', 'auto') !== true ||
            typeof globalThis.getComputedStyle !== 'function'
        )
            return '브라우저 기능 없음';
        const bounds = row.getBoundingClientRect();
        if (!bounds.width || !bounds.height) return null;
        const computed = getComputedStyle(row);
        const changed = Object.keys(item.style).find((key) => computed[key] !== item.style[key]);
        if (changed) return `${changed} 바뀜`;

        const outside = [...row.children]
            .map((child) => child.getBoundingClientRect())
            .some(
                (child) =>
                    child.width &&
                    child.height &&
                    (child.top < bounds.top ||
                        child.bottom > bounds.bottom ||
                        child.left < bounds.left ||
                        child.right > bounds.right),
            );
        return outside ? '줄 밖으로 나온 내용' : '';
    };

    const settle = (item) => {
        let reason;
        try {
            const row = document.getElementById(item.list)?.getElementsByClassName(item.row)[0];
            if (!row) return;
            reason = mismatch(item, row);
            if (reason === null) return;
            if (!reason) {
                const style = document.createElement('style');
                style.textContent = `#${item.list} .${item.row}{content-visibility:auto}`;
                document.head.appendChild(style);
            }
        } catch (error) {
            reason = String(error?.message || error);
        }
        pending.delete(item);
        if (reason) turnOff(item.name, reason);
        else state.enabled.push(item.name);
        if (!pending.size) document.removeEventListener('click', onClick, true);
    };

    const installed = new WeakMap();

    const around = ([owner, method], parts) => {
        const original = owner?.[method];
        if (typeof original !== 'function') {
            for (const [name] of parts) turnOff(name, `${method} 없음`);
            return undefined;
        }

        if (!installed.has(owner)) installed.set(owner, new Set());
        if (installed.get(owner).has(method)) return undefined;
        installed.get(owner).add(method);
        const wrapped = function (...args) {
            const finishes = [];
            for (const [name, prepare] of parts) {
                if (state.disabled.includes(name)) continue;
                try {
                    const finish = prepare(this, args);
                    if (finish) finishes.push([name, finish]);
                } catch (error) {
                    turnOff(name, String(error?.message || error));
                }
            }
            const result = Reflect.apply(original, this, args);
            for (const [name, finish] of finishes) {
                try {
                    finish(this);
                } catch (error) {
                    turnOff(name, String(error?.message || error));
                }
            }
            return result;
        };
        Object.defineProperties(wrapped, {
            __entryRootEditorScale: { value: true },
            __entryRootOriginal: { value: original },
        });

        for (const key of Object.getOwnPropertyNames(original)) {
            if (key.startsWith('__entryRoot') && !Object.prototype.hasOwnProperty.call(wrapped, key)) {
                Object.defineProperty(wrapped, key, { value: original[key] });
            }
        }
        owner[method] = wrapped;
        return undefined;
    };

    const keepOneSlotObserver = (field) => {
        const { slot } = ENTRY_LIFETIMES;
        const observers = slot.observers(field);
        if (!Array.isArray(observers)) throw new Error('감시 목록 없음');
        const owner = slot.owner(field);
        const same = (item) =>
            item?.object === owner && item.funcName === slot.method && String(item.attrs) === slot.keys;
        const first = observers.findIndex(same);
        if (first < 0) return;
        for (let i = observers.length - 1; i > first; i -= 1) if (same(observers[i])) observers.splice(i, 1);
    };

    const registrations = new WeakMap();
    const trackDropdown = (field, [blockView]) => {
        const { dropdown } = ENTRY_LIFETIMES;
        const event = dropdown.event(blockView);
        if (!event) return null;
        const before = dropdown.listeners(event)?.length;
        if (!Number.isInteger(before)) throw new Error('등록 목록 없음');
        return () => {
            const added = dropdown
                .listeners(event)
                .slice(before)
                .filter((item) => item?.obj === field && typeof item.destroy === 'function');
            if (added.length) registrations.set(field, added);
        };
    };

    const releaseReplaced = (blockView) => {
        const { dropdown } = ENTRY_LIFETIMES;
        const replaced = (dropdown.fields(blockView) || []).filter((field) => registrations.has(field));
        if (!replaced.length) return null;
        return () => {
            const alive = new Set(dropdown.fields(blockView));
            for (const field of replaced) {
                if (alive.has(field)) continue;
                for (const item of registrations.get(field) || []) item.destroy();
                registrations.delete(field);
            }
        };
    };

    const releaseDestroyed = (blockView) => {
        const { dropdown } = ENTRY_LIFETIMES;
        const fields = (dropdown.fields(blockView) || []).filter((field) => registrations.has(field));
        if (!fields.length) return null;
        return () => {
            for (const field of fields) {
                for (const item of registrations.get(field) || []) item.destroy();
                registrations.delete(field);
            }
        };
    };

    let removedBlocks = null;
    const dropViewLessRefs = () => {
        const { refs } = ENTRY_LIFETIMES;
        const removed = removedBlocks;
        removedBlocks = null;
        const container = refs.container();
        if (!container || !removed?.size) return;
        for (const list of refs.lists) {
            const items = container[list];
            if (!Array.isArray(items) || !items.length) continue;
            let write = 0;
            for (let read = 0; read < items.length; read += 1) {
                if (!removed.has(items[read]?.block)) items[write++] = items[read];
            }
            items.length = write;
        }
    };
    const releaseViewLessRefs = (block, args) => {
        const { refs } = ENTRY_LIFETIMES;
        if (refs.hasView(block) || refs.refused(block, args)) return null;
        return () => {
            if (!removedBlocks) {
                removedBlocks = new Set();
                queueMicrotask(() => {
                    try {
                        dropViewLessRefs();
                    } catch (error) {
                        removedBlocks = null;
                        turnOff(refs.name, String(error?.message || error));
                    }
                });
            }
            removedBlocks.add(block);
        };
    };

    const releaseClicks = (blockView) => {
        const { click } = ENTRY_LIFETIMES;
        const bound = (click.fields(blockView) || []).filter((field) => click.group(field)?.[click.bound]);
        if (!bound.length) return null;
        const jQuery = click.jQuery();
        if (typeof jQuery !== 'function') throw new Error('jQuery 없음');
        return () => {
            const alive = new Set(click.fields(blockView));
            for (const field of bound) {
                const group = click.group(field);
                if (alive.has(field) || group.isConnected !== false) continue;
                group[click.bound] = false;
                jQuery(group).off(click.events);
            }
        };
    };

    const sourceHash = (fn) => {
        const text = Function.prototype.toString.call(fn).replace(/(?<![\w$."'])[A-Za-z_$](?![\w$])/g, '_');
        let hash = 0x811c9dc5;
        for (let i = 0; i < text.length; i += 1)
            hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193) >>> 0;
        return hash.toString(16);
    };

    const measureFromCanvas = ([owner, method], item) => {
        const original = owner?.[method];
        if (typeof original !== 'function') return turnOff(item.name, `${method} 없음`);
        if (!installed.has(owner)) installed.set(owner, new Set());
        if (installed.get(owner).has(method)) return undefined;
        if (sourceHash(original) !== item.hash) return turnOff(item.name, '원문 바뀜');
        installed.get(owner).add(method);
        const wrapped = function (...args) {
            let node = null;
            if (!state.disabled.includes(item.name)) {
                try {
                    const box = item.measure(this);
                    const text = item.text(this);
                    const scale = item.scale(this);
                    const factor = scale === undefined ? 1 : scale;
                    if (
                        box?.width > 0 &&
                        text &&
                        Number.isFinite(factor) &&
                        factor > 0 &&
                        !Object.prototype.hasOwnProperty.call(text, 'getBoundingClientRect')
                    ) {
                        const width = box.width * factor;
                        Object.defineProperty(text, 'getBoundingClientRect', {
                            configurable: true,
                            value: () => ({ width }),
                        });
                        node = text;
                    }
                } catch (error) {
                    turnOff(item.name, String(error?.message || error));
                }
            }
            try {
                return Reflect.apply(original, this, args);
            } finally {
                if (node) delete node.getBoundingClientRect;
            }
        };
        Object.defineProperties(wrapped, {
            __entryRootEditorScale: { value: true },
            __entryRootOriginal: { value: original },
        });
        owner[method] = wrapped;
        return undefined;
    };

    const coordinateLayer = (input, scale) => {
        const holder = input.parentElement;
        const label = input.previousElementSibling;
        if (
            !input.disabled ||
            !label?.classList.contains('entryObjectCoordinateSpanWorkspace') ||
            input.style.contentVisibility ||
            input.style.verticalAlign ||
            input.style.position ||
            input.style.zIndex ||
            holder.style.isolation
        )
            return null;
        const style = getComputedStyle(input);
        const parent = getComputedStyle(holder);
        if (
            parent.position !== 'relative' ||
            style.position !== 'static' ||
            parent.verticalAlign !== 'top' ||
            style.textAlign !== 'left' ||
            style.direction !== 'ltr' ||
            style.contentVisibility !== 'visible' ||
            !style.font ||
            style.textIndent !== '0px' ||
            !style.backgroundColor.startsWith('rgb(')
        )
            return null;
        const box = input.getBoundingClientRect();
        const outer = holder.getBoundingClientRect();
        const inset = (side) =>
            parseFloat(style['border' + side + 'Width']) + parseFloat(style['padding' + side]);
        const left = inset('Left'),
            top = inset('Top');
        const width = box.width - left - inset('Right'),
            height = box.height - top - inset('Bottom');
        if (
            !(width > 0 && height > 0) ||
            box.width !== outer.width ||
            box.height !== outer.height ||
            box.left !== outer.left ||
            box.top !== outer.top
        )
            return null;
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(width * scale);
        canvas.height = Math.round(height * scale);
        canvas.setAttribute('aria-hidden', 'true');
        canvas.style.cssText =
            'position:absolute;pointer-events:none;left:' +
            left +
            'px;top:' +
            top +
            'px;width:' +
            width +
            'px;height:' +
            height +
            'px';
        const ctx = canvas.getContext('2d', { alpha: false });
        if (!ctx || !('letterSpacing' in ctx)) return null;
        ctx.scale(canvas.width / width, canvas.height / height);
        ctx.font = style.font;
        ctx.letterSpacing = style.letterSpacing;
        const { color, backgroundColor } = style;
        const metrics = ctx.measureText('0');
        const baseline = Math.round(
            (height + metrics.fontBoundingBoxAscent - metrics.fontBoundingBoxDescent) / 2,
        );
        if (!Number.isFinite(baseline)) return null;
        let last;
        const draw = () => {
            const value = input.value;
            if (value === last) return;
            ctx.fillStyle = backgroundColor;
            ctx.fillRect(0, 0, width, height);
            ctx.fillStyle = color;
            ctx.fillText(value, 0, baseline);
            last = value;
        };
        return {
            mount() {
                draw();
                holder.appendChild(canvas);
                input.style.verticalAlign = 'top';
                input.style.contentVisibility = 'hidden';
                holder.style.isolation = 'isolate';
                input.style.position = 'relative';
                input.style.zIndex = '-1';
            },
            update() {
                if (
                    !input.disabled ||
                    !input.isConnected ||
                    canvas.parentElement !== holder ||
                    input.parentElement !== holder ||
                    input.style.contentVisibility !== 'hidden' ||
                    ctx.isContextLost?.()
                )
                    return false;
                draw();
                return true;
            },
            remove() {
                canvas.remove();
                if (input.style.contentVisibility === 'hidden')
                    input.style.removeProperty('content-visibility');
                if (input.style.verticalAlign === 'top') input.style.removeProperty('vertical-align');
                if (input.style.position === 'relative') input.style.removeProperty('position');
                if (input.style.zIndex === '-1') input.style.removeProperty('z-index');
                if (holder.style.isolation === 'isolate') holder.style.removeProperty('isolation');
            },
        };
    };
    const watchCoordinates = () => {
        if (!CSS.supports('content-visibility', 'hidden') || typeof requestAnimationFrame !== 'function')
            return null;
        let frame, layers;
        const scale = globalThis.devicePixelRatio;
        const clear = () => {
            cancelAnimationFrame(frame);
            for (const layer of layers || []) layer.remove();
            layers = [];
        };

        const paint = () => {
            try {
                if (!layers) {
                    const fields = document.querySelectorAll(ENTRY_SCREEN.coordinates);
                    layers = Array.from(fields, (field) => coordinateLayer(field, scale)).filter(Boolean);
                    if (!layers.length) return;
                    for (const layer of layers) layer.mount();
                }
                if (scale !== globalThis.devicePixelRatio || !layers.every((layer) => layer.update()))
                    return clear();
                frame = requestAnimationFrame(paint);
            } catch (error) {
                clear();
                turnOff('coordinate-layer', String(error?.message || error));
            }
        };
        frame = requestAnimationFrame(paint);
        return clear;
    };
    state.beginPlayback = () => {
        try {
            if (!globalThis.CSS?.supports?.('will-change', 'opacity')) return null;
            const panel = document.querySelector(ENTRY_SCREEN.workspace);
            if (!panel || panel.style.willChange || getComputedStyle(panel).willChange !== 'auto')
                return null;
            const stop = watchCoordinates();
            panel.style.willChange = 'opacity';
            return () => {
                stop?.();
                if (panel.style.willChange === 'opacity') panel.style.removeProperty('will-change');
            };
        } catch (error) {
            turnOff('playback-layer', String(error?.message || error));
        }
    };
    state.install = (Entry) => {
        const { dropdown: measure } = ENTRY_MEASURES;
        try {
            measureFromCanvas(measure.resize(Entry), measure);
        } catch (error) {
            turnOff(measure.name, String(error?.message || error));
        }
        const { slot, dropdown, click, refs } = ENTRY_LIFETIMES;
        try {
            around(slot.render(Entry), [[slot.name, () => keepOneSlotObserver]]);
        } catch (error) {
            turnOff(slot.name, String(error?.message || error));
        }
        try {
            around(dropdown.create(Entry), [[dropdown.name, trackDropdown]]);
            around(dropdown.rebuild(Entry), [
                [dropdown.name, releaseReplaced],
                [click.name, releaseClicks],
            ]);
        } catch (error) {
            turnOff(dropdown.name, String(error?.message || error));
            turnOff(click.name, String(error?.message || error));
        }
        try {
            around(dropdown.destroy(Entry), [[dropdown.destroyName, releaseDestroyed]]);
        } catch (error) {
            turnOff(dropdown.destroyName, String(error?.message || error));
        }
        try {
            around(refs.destroy(Entry), [[refs.name, releaseViewLessRefs]]);
        } catch (error) {
            turnOff(refs.name, String(error?.message || error));
        }
        try {
            holdParkedMoves([Entry.BlockView?.prototype, '_setPosition']);
        } catch (error) {
            turnOff(ENTRY_CULL.name, String(error?.message || error));
        }
    };

    const SHIELD_IDLE_MS = 150;
    const LAYER_IDLE_MS = 1000;
    const LAYER_LIMIT = 120;
    const POINTER_SLOP = 4;
    const shields = new WeakMap();
    let pan = null;
    let grabbed = null;
    const hideShield = () => {
        if (!pan?.shield) return;
        clearTimeout(pan.shieldTimer);
        pan.shield.setAttribute('display', 'none');
        pan.shield = null;
    };
    const endPan = () => {
        if (!pan) return;
        hideShield();
        clearTimeout(pan.layerTimer);
        for (const [node, before] of pan.layers) {
            node.style.willChange = before;
            if (node.getAttribute('style') === '') node.removeAttribute('style');
        }
        pan = null;
    };

    const promote = (board) => {
        if (globalThis.CSS?.supports?.('will-change', 'transform') !== true) return [];
        const nodes = [];
        for (const name of ENTRY_SCREEN.layers) {
            for (const node of board.getElementsByClassName(name)[0]?.children || []) {
                if (node.style && node.firstElementChild) nodes.push(node);
            }
        }
        if (nodes.length > LAYER_LIMIT) return [];
        return nodes.map((node) => {
            const before = node.style.willChange || '';
            node.style.willChange = 'transform';
            return [node, before];
        });
    };

    const keepPanning = (board, x, y) => {
        if (pan && pan.board !== board) endPan();
        if (!pan) pan = { board, layers: promote(board), x, y };
        if (!pan.shield) {
            let shield = shields.get(board);
            if (!shield) {
                shield = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
                const looks = {
                    width: '100%',
                    height: '100%',
                    fill: 'transparent',
                    'pointer-events': 'all',
                    style: 'cursor:move',
                };
                for (const [key, value] of Object.entries(looks)) shield.setAttribute(key, value);
                shields.set(board, shield);
            }
            shield.setAttribute('display', 'inline');
            if (board.lastElementChild !== shield) board.appendChild(shield);
            Object.assign(pan, { shield, x, y });
        }
        clearTimeout(pan.shieldTimer);
        clearTimeout(pan.layerTimer);
        pan.shieldTimer = setTimeout(() => {
            if (!grabbed) hideShield();
        }, SHIELD_IDLE_MS);
        pan.layerTimer = setTimeout(() => {
            if (!grabbed) endPan();
        }, LAYER_IDLE_MS);
    };
    const safely = (handle) => (event) => {
        if (state.disabled.includes(ENTRY_SCREEN.name)) return;
        try {
            handle(event);
        } catch (error) {
            turnOff(ENTRY_SCREEN.name, String(error?.message || error));
            grabbed = null;
            try {
                endPan();
            } catch {
                pan = null;
            }
        }
    };
    const boardOf = (target) => target?.closest?.(ENTRY_SCREEN.board) || null;
    if (typeof globalThis.addEventListener === 'function') {
        const listen = (type, handle) =>
            globalThis.addEventListener(type, safely(handle), { capture: true, passive: true });
        listen('wheel', (event) => {
            const board = boardOf(event.target);

            if (board && !event.ctrlKey && !event.buttons) keepPanning(board, event.clientX, event.clientY);
            else endPan();
        });
        listen('pointerdown', (event) => {
            const { target } = event;
            const board = event.button === 0 ? boardOf(target) : null;
            const empty =
                board &&
                (target === board || target === pan?.shield || target.closest(ENTRY_SCREEN.scrollbar));
            endPan();
            grabbed = empty ? board : null;
        });
        listen('pointermove', (event) => {
            if (grabbed && event.buttons) keepPanning(grabbed, event.clientX, event.clientY);
            else if (
                pan?.shield &&
                !event.buttons &&
                Math.abs(event.clientX - pan.x) + Math.abs(event.clientY - pan.y) > POINTER_SLOP
            )
                hideShield();
        });
        for (const type of ['pointerup', 'pointercancel', 'blur']) {
            listen(type, (event) => {
                if (type === 'blur' && event.target !== globalThis) return;
                grabbed = null;
                hideShield();
                if (!pan) return;
                clearTimeout(pan.layerTimer);
                pan.layerTimer = setTimeout(endPan, LAYER_IDLE_MS);
            });
        }
        listen('keydown', () => {
            if (!grabbed) hideShield();
        });
    }

    const ENTRY_CULL = {
        name: 'board-cull',
        layer: 'svgBlockGroup',
        mark: 'data-offscreen',
        park: 'data-parked',
        batchLimit: 400,
        margin: 0.5,
        showMargin: 1,
        parkMargin: 1.5,
        holdMs: 1000,
        unparkBudget: 300,
        view: (group) => group.blockView,
        parts: (view) => [view.pathGroup, view.contentSvgGroup],
        position: (view) => [view.x, view.y],
    };
    const cull = {
        board: null,
        layer: null,
        observer: null,
        resize: null,
        roots: new Map(),
        all: true,
        view: null,
        frame: 0,
        holding: false,
        parkedRoots: new Set(),
        ariaHidden: new WeakSet(),
        known: new WeakMap(),
        key: '',
    };
    const area = (box, margin) => ({
        left: box.left - box.width * margin,
        right: box.right + box.width * margin,
        top: box.top - box.height * margin,
        bottom: box.bottom + box.height * margin,
    });
    const apart = (r, a) => r.right < a.left || r.left > a.right || r.bottom < a.top || r.top > a.bottom;
    const marked = (el) => el.hasAttribute(ENTRY_CULL.mark);
    const setMark = (el, on) => {
        if (on) el.setAttribute(ENTRY_CULL.mark, '');
        else el.removeAttribute(ENTRY_CULL.mark);
    };
    const clearMarks = (scope) => {
        for (const el of [
            ...(scope?.querySelectorAll?.(`[${ENTRY_CULL.mark}],[${ENTRY_CULL.park}]`) || []),
        ]) {
            el.removeAttribute(ENTRY_CULL.mark);
            unpark(el, null);
        }
    };
    const rootOf = (node) => {
        while (node && node.parentNode !== cull.layer) node = node.parentNode;
        return node || null;
    };
    const measureRoot = (root) => {
        const rootView = ENTRY_CULL.view(root);
        if (!rootView) return null;
        unpark(root, null);
        const whole = root.getBoundingClientRect();
        const items = [];
        for (const group of [root, ...root.getElementsByTagName('g')]) {
            const view = ENTRY_CULL.view(group);
            if (!view || view.svgGroup !== group) continue;
            const parts = ENTRY_CULL.parts(view).filter((part) => part?.isConnected && group.contains(part));
            let left = Infinity;
            let top = Infinity;
            let right = -Infinity;
            let bottom = -Infinity;
            for (const part of parts) {
                const box = part.getBoundingClientRect();
                if (!box.width && !box.height) continue;
                left = Math.min(left, box.left);
                top = Math.min(top, box.top);
                right = Math.max(right, box.right);
                bottom = Math.max(bottom, box.bottom);
            }
            if (left === Infinity) continue;
            items.push({ parts, left, top, right, bottom, off: marked(parts[0]) });
        }
        const [x, y] = ENTRY_CULL.position(rootView);
        if (typeof x !== 'number' || typeof y !== 'number') throw new Error('블록 위치 모양 다름');
        const box = { left: whole.left, top: whole.top, right: whole.right, bottom: whole.bottom };
        const entry = {
            view: rootView,
            x,
            y,
            items,
            box,
            key: cull.key,
            parked: false,
            hold: 0,
            dirty: false,
        };
        cull.known.set(root, entry);
        return entry;
    };

    const unpark = (root, entry) => {
        if (entry) Object.assign(entry, { parked: false, hold: performance.now() + ENTRY_CULL.holdMs });
        if (!root.hasAttribute(ENTRY_CULL.park)) return;
        root.removeAttribute(ENTRY_CULL.park);
        cull.parkedRoots.delete(root);
        if (cull.ariaHidden.delete(root)) root.removeAttribute('aria-hidden');
        const view = ENTRY_CULL.view(root);
        if (view?.visible && view.display && typeof view._setPosition === 'function') view._setPosition();
    };
    const validEntry = (root) => {
        const entry = cull.known.get(root);
        return entry?.box && entry.key === cull.key ? entry : null;
    };
    const park = (root, entry) => {
        entry.parked = true;
        cull.parkedRoots.add(root);
        root.setAttribute(ENTRY_CULL.park, '');

        if (!root.hasAttribute('aria-hidden')) {
            root.setAttribute('aria-hidden', 'true');
            cull.ariaHidden.add(root);
        }
    };

    const SKIP_WRITE = {
        attr() {
            return this;
        },
        removeAttr() {
            return this;
        },
    };
    const holdParkedMoves = ([owner, method]) => {
        const original = owner?.[method];

        if (typeof original !== 'function') return;
        if (original.__entryRootParkHold) {
            cull.holding = true;
            return;
        }
        const wrapped = function (...args) {
            const group = this.svgGroup;
            if (
                !cull.parkedRoots.size ||
                state.disabled.includes(ENTRY_CULL.name) ||
                !group?.hasAttribute?.(ENTRY_CULL.park)
            ) {
                return Reflect.apply(original, this, args);
            }
            this.svgGroup = SKIP_WRITE;
            try {
                return Reflect.apply(original, this, args);
            } finally {
                this.svgGroup = group;
            }
        };
        Object.defineProperties(wrapped, {
            __entryRootParkHold: { value: true },
            __entryRootOriginal: { value: original },
        });
        owner[method] = wrapped;
        cull.holding = true;
    };
    const applyCull = () => {
        cull.frame = 0;
        if (state.disabled.includes(ENTRY_CULL.name) || !cull.board) return;
        const layer = cull.board.getElementsByClassName(ENTRY_CULL.layer)[0] || null;
        if (layer !== cull.layer) {
            cull.layer = layer;
            cull.all = true;
        }
        if (!layer) {
            cull.roots.clear();
            return;
        }
        if (cull.all || !cull.view) {
            const box = cull.board.getBoundingClientRect();
            cull.view = area(box, ENTRY_CULL.margin);
            cull.show = area(box, ENTRY_CULL.showMargin);
            cull.far = area(box, ENTRY_CULL.parkMargin);
            cull.key = [box.left, box.top, box.width, box.height, layer.board?.scale ?? 1].join(',');
        }
        if (cull.all) {
            cull.all = false;

            for (const root of [...cull.parkedRoots])
                if (root.parentNode !== layer) unpark(root, cull.known.get(root));

            const fresh = new Map();
            for (const root of layer.children) fresh.set(root, validEntry(root) || { dirty: true });
            cull.roots = fresh;
        }
        const view = cull.view;
        const markItems = (current, x, y) => {
            const dx = x - current.x;
            const dy = y - current.y;
            for (const item of current.items) {
                const off =
                    item.right + dx < view.left ||
                    item.left + dx > view.right ||
                    item.bottom + dy < view.top ||
                    item.top + dy > view.bottom;
                if (off === item.off) continue;
                item.off = off;
                for (const part of item.parts) setMark(part, off);
            }
        };
        const arriving = [];
        for (const [root, entry] of cull.roots) {
            if (!root.isConnected || root.parentNode !== layer) {
                cull.roots.delete(root);
                unpark(root, null);
                continue;
            }
            let current = entry;
            const remeasure = () => {
                current = measureRoot(root);
                if (current) cull.roots.set(root, current);
                else cull.roots.delete(root);
                return current;
            };

            if (entry.dirty && !(entry.parked && entry.box) && !remeasure()) continue;
            const [x, y] = ENTRY_CULL.position(current.view);
            const { box } = current;
            const moved = {
                left: box.left + x - current.x,
                right: box.right + x - current.x,
                top: box.top + y - current.y,
                bottom: box.bottom + y - current.y,
            };
            const near = !apart(moved, current.parked ? cull.show : cull.far);
            if (current.parked) {
                if (near) arriving.push({ root, entry: current, seen: !apart(moved, view) });
                continue;
            }
            if (cull.holding && !near && performance.now() >= current.hold) {
                park(root, current);
                continue;
            }
            markItems(current, x, y);
        }
        if (!arriving.length) return;

        arriving.sort((a, b) => b.seen - a.seen);
        let budget = ENTRY_CULL.unparkBudget;
        const back = [];
        for (const job of arriving) {
            if (budget <= 0) break;
            budget -= Math.max(1, job.entry.items.length);
            unpark(job.root, job.entry);
            back.push(job);
        }
        if (back.length < arriving.length) scheduleCull();

        const ready = [];
        for (const { root, entry } of back) {
            const current = entry.dirty ? measureRoot(root) : entry;
            if (current) {
                cull.roots.set(root, current);
                ready.push(current);
            } else cull.roots.delete(root);
        }
        for (const current of ready) markItems(current, ...ENTRY_CULL.position(current.view));
    };
    const scheduleCull = () => {
        if (!cull.frame) cull.frame = requestAnimationFrame(safeCull);
    };

    const reveal = (el) => {
        if (!cull.parkedRoots.size || state.disabled.includes(ENTRY_CULL.name) || !el?.closest) return null;
        const root = el.closest(`[${ENTRY_CULL.park}]`);
        if (root) {
            unpark(root, cull.known.get(root));
            scheduleCull();
            return null;
        }
        if (
            el !== cull.layer &&
            !(el instanceof SVGGElement && el.contains(cull.layer)) &&
            !el.classList?.contains(ENTRY_CULL.layer)
        )
            return null;
        return el;
    };
    const unparkAll = (el) => {
        for (const root of [...cull.parkedRoots]) if (el.contains(root)) unpark(root, cull.known.get(root));
        scheduleCull();
    };
    const wholeLayer = (el, native) => {
        const boxes = [];
        for (const root of [...el.children]) {
            if (!root.hasAttribute(ENTRY_CULL.park)) continue;
            const entry = validEntry(root);
            if (!entry?.parked) {
                unpark(root, entry);
                continue;
            }
            const [x, y] = ENTRY_CULL.position(entry.view);
            boxes.push([
                entry.box.left + x - entry.x,
                entry.box.top + y - entry.y,
                entry.box.right + x - entry.x,
                entry.box.bottom + y - entry.y,
            ]);
        }
        const rect = native.call(el);
        if (rect.width || rect.height) boxes.push([rect.left, rect.top, rect.right, rect.bottom]);
        if (!boxes.length) return rect;
        const [l, t, r, b] = boxes.reduce((a, c) => [
            Math.min(a[0], c[0]),
            Math.min(a[1], c[1]),
            Math.max(a[2], c[2]),
            Math.max(a[3], c[3]),
        ]);
        return new DOMRect(l, t, r - l, b - t);
    };
    const guardMeasures = () => {
        if (cull.guarded || typeof SVGGElement !== 'function') return;
        cull.guarded = true;
        const wrap = (proto, method, layerRect) => {
            const native = proto?.[method];
            if (typeof native !== 'function') return;
            proto[method] = function (...args) {
                const whole = reveal(this);
                if (whole && layerRect && whole.classList?.contains(ENTRY_CULL.layer))
                    return wholeLayer(whole, native);
                if (whole) unparkAll(whole);
                return native.apply(this, args);
            };
        };
        wrap(Element.prototype, 'getBoundingClientRect', true);
        wrap(Element.prototype, 'getClientRects', false);
        for (const method of ['getBBox', 'getCTM', 'getScreenCTM'])
            wrap(SVGGraphicsElement.prototype, method, false);
        for (const method of ['getComputedTextLength', 'getSubStringLength', 'getExtentOfChar'])
            wrap(globalThis.SVGTextContentElement?.prototype, method, false);
    };
    const stopCull = (reason) => {
        turnOff(ENTRY_CULL.name, reason);
        for (const root of [...cull.parkedRoots]) unpark(root, null);
        document.getElementById('editor-offscreen-rule')?.remove();
        cull.observer?.disconnect();
        cull.resize?.disconnect();
        if (cull.frame) cancelAnimationFrame(cull.frame);
        clearMarks(cull.board);
        cull.roots.clear();
    };
    function safeCull() {
        try {
            applyCull();
        } catch (error) {
            stopCull(String(error?.message || error));
        }
    }
    const swapsLayer = (record) =>
        [...record.addedNodes].some(
            (node) =>
                node.classList?.contains(ENTRY_CULL.layer) ||
                node.getElementsByClassName?.(ENTRY_CULL.layer).length,
        ) || [...record.removedNodes].includes(cull.layer);
    const onMutations = (records) => {
        const layer = cull.layer;
        let walks = 0;
        for (const record of records) {
            if (cull.all) break;
            const { target } = record;
            if (!layer || !layer.isConnected) {
                cull.all = true;
                break;
            }

            if (record.type === 'attributes' && record.oldValue === target.getAttribute(record.attributeName))
                continue;
            if (target === layer) {
                for (const node of record.addedNodes)
                    if (node.parentNode === layer) cull.roots.set(node, { dirty: true });
                continue;
            }
            if (!layer.contains(target)) {
                if (record.type === 'attributes' ? target.contains(layer) : swapsLayer(record))
                    cull.all = true;
                continue;
            }

            if (record.type === 'attributes' && target.parentNode === layer) continue;

            if (walks > ENTRY_CULL.batchLimit) continue;
            if ((walks += 1) > ENTRY_CULL.batchLimit) {
                for (const entry of cull.roots.values()) entry.dirty = true;
                for (const node of layer.children)
                    if (!cull.roots.has(node)) cull.roots.set(node, { dirty: true });
                continue;
            }
            const root = rootOf(target);
            if (!root) continue;
            const entry = cull.roots.get(root);
            if (entry) entry.dirty = true;
            else cull.roots.set(root, { dirty: true });
        }
        scheduleCull();
    };
    const findBoard = () => {
        if (state.disabled.includes(ENTRY_CULL.name)) return;
        const board = document.querySelector(ENTRY_SCREEN.board);
        if (!board || board === cull.board) return;
        if (typeof MutationObserver !== 'function' || typeof requestAnimationFrame !== 'function') return;
        cull.observer?.disconnect();
        cull.resize?.disconnect();
        if (cull.board) clearMarks(cull.board);
        Object.assign(cull, { board, layer: null, roots: new Map(), all: true, view: null });
        if (!document.getElementById('editor-offscreen-rule')) {
            const style = document.createElement('style');
            style.id = 'editor-offscreen-rule';
            style.textContent =
                `${ENTRY_SCREEN.board} g.${ENTRY_CULL.layer} [${ENTRY_CULL.mark}]{visibility:hidden}` +
                `${ENTRY_SCREEN.board} g.${ENTRY_CULL.layer} > [${ENTRY_CULL.park}]{display:none}`;
            (document.head || document.documentElement).appendChild(style);
        }
        guardMeasures();
        cull.observer = new MutationObserver((records) => {
            try {
                onMutations(records);
            } catch (error) {
                stopCull(String(error?.message || error));
            }
        });
        cull.observer.observe(board, {
            subtree: true,
            childList: true,
            attributes: true,
            attributeFilter: ['transform'],
            attributeOldValue: true,
        });
        if (typeof ResizeObserver === 'function') {
            cull.resize = new ResizeObserver(() => {
                cull.view = null;
                cull.all = true;
                scheduleCull();
            });
            cull.resize.observe(board);
        }
        scheduleCull();
    };
    if (
        typeof globalThis.addEventListener === 'function' &&
        typeof document !== 'undefined' &&
        typeof setInterval === 'function'
    ) {
        globalThis.addEventListener(
            'resize',
            () => {
                cull.view = null;
                cull.all = true;
                scheduleCull();
            },
            { passive: true },
        );
        setInterval(findBoard, 1000);
    }

    state.busy = () => {
        if (pan?.shield) return true;
        for (const node of document.body?.children || []) {
            if (
                String(node.getAttribute?.('class') || '').startsWith(ENTRY_SCREEN.widget) &&
                node.getClientRects().length
            )
                return true;
        }
        return false;
    };

    function onClick({ target }) {
        for (const item of pending) {
            if (!target?.closest?.(`#${item.tab}, #${item.list}`)) continue;
            setTimeout(() => {
                if (pending.has(item)) settle(item);
            }, 0);
        }
    }
    document.addEventListener('click', onClick, true);
})();
