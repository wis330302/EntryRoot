'use strict';

(() => {
    const CONTRACT = 'entryroot.change-notify/1';
    const KEY = Symbol.for(CONTRACT);
    if (globalThis[KEY]) return;
    const HOLD_LIMIT_MS = 8000;
    const SCROLL_IDLE_MS = 4000;
    const pointers = new Set();
    const held = [];
    let deferredScroll = null;
    let marking = 0;
    let releasing = false;
    let holdTimer = null;
    let scrollTimer = null;
    let originalNotify = null;
    const facts = { held: 0, released: 0, scrollDeferred: 0, scrollMerged: 0, scrollSent: 0, forced: 0 };

    const send = (event, args) => {
        releasing = true;
        try {
            Reflect.apply(originalNotify, event, args);
        } finally {
            releasing = false;
        }
    };
    const current = () => globalThis.Entry?.creationChangedEvent;
    const flushHeld = () => {
        if (holdTimer) {
            clearTimeout(holdTimer);
            holdTimer = null;
        }
        const items = held.splice(0);
        if (!items.length) return;

        if (deferredScroll) {
            deferredScroll = null;
            facts.scrollMerged += 1;
        }
        for (const [event, args] of items)
            if (event === current()) {
                facts.released += 1;
                send(event, args);
            }
    };
    const flushScroll = () => {
        if (scrollTimer) {
            clearTimeout(scrollTimer);
            scrollTimer = null;
        }
        const item = deferredScroll;
        deferredScroll = null;
        if (item && item[0] === current()) {
            facts.scrollSent += 1;
            send(item[0], item[1]);
        }
    };
    const flushAll = (forced = false) => {
        if (forced && (held.length || deferredScroll)) facts.forced += 1;
        pointers.clear();
        flushHeld();
        flushScroll();
    };
    const armScroll = () => {
        if (scrollTimer) clearTimeout(scrollTimer);
        scrollTimer = setTimeout(flushScroll, SCROLL_IDLE_MS);
    };

    const install = () => {
        const Entry = globalThis.Entry;
        const proto = Entry?.Event?.prototype;
        const states = Entry?.StateManager?.prototype;
        const scrollType = Entry?.STATIC?.COMMAND_TYPES?.scrollBoard;
        if (
            typeof proto?.notify !== 'function' ||
            typeof states?.addCommand !== 'function' ||
            scrollType === undefined
        )
            return false;
        if (proto.notify.__entryRootChangeNotify) return true;
        originalNotify = proto.notify;
        const notify = function (...args) {
            if (releasing || this !== current()) return Reflect.apply(originalNotify, this, args);
            if (marking) {
                deferredScroll = [this, args];
                facts.scrollDeferred += 1;
                armScroll();
                return undefined;
            }
            if (pointers.size) {
                held.push([this, args]);
                facts.held += 1;
                if (!holdTimer) holdTimer = setTimeout(() => flushAll(true), HOLD_LIMIT_MS);
                return undefined;
            }
            if (deferredScroll) {
                deferredScroll = null;
                facts.scrollMerged += 1;
                if (scrollTimer) {
                    clearTimeout(scrollTimer);
                    scrollTimer = null;
                }
            }
            return Reflect.apply(originalNotify, this, args);
        };
        Object.defineProperty(notify, '__entryRootChangeNotify', { value: true });
        proto.notify = notify;
        const originalAdd = states.addCommand;
        const addCommand = function (type, ...rest) {
            if (type !== scrollType) return Reflect.apply(originalAdd, this, [type, ...rest]);
            marking += 1;
            try {
                return Reflect.apply(originalAdd, this, [type, ...rest]);
            } finally {
                marking -= 1;
            }
        };
        Object.defineProperty(addCommand, '__entryRootChangeNotify', { value: true });
        states.addCommand = addCommand;
        return true;
    };

    if (typeof window !== 'undefined') {
        for (const type of ['pointerdown', 'pointerup', 'pointercancel']) {
            window.addEventListener(
                type,
                (event) => {
                    if (event.type === 'pointerdown') {
                        pointers.add(event.pointerId);
                        return;
                    }
                    pointers.delete(event.pointerId);

                    if (!pointers.size && held.length) setTimeout(flushHeld, 0);
                },
                true,
            );
        }

        for (const type of ['wheel', 'keydown', 'pointermove']) {
            window.addEventListener(
                type,
                () => {
                    if (deferredScroll) armScroll();
                },
                { capture: true, passive: true },
            );
        }
        window.addEventListener('blur', () => flushAll(true));
        window.addEventListener('pagehide', () => flushAll(true));
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'hidden') flushAll(true);
        });
        const timer = setInterval(() => {
            if (install()) clearInterval(timer);
        }, 100);
    }
    const api = Object.freeze({
        contract: CONTRACT,
        install,
        flushAll,
        facts: () =>
            Object.freeze({
                ...facts,
                pending: held.length,
                scrollPending: Boolean(deferredScroll),
                pointers: pointers.size,
            }),
    });
    Object.defineProperty(globalThis, KEY, { value: api });
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
