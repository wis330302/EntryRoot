'use strict';

(() => {
    const key = Symbol.for('entryroot.block-data.call-profile/1');
    if (globalThis[key]) return;
    const calls = new Map();
    let runMs = 0;
    let wasRunning = false;
    let publish;
    const countCalls = (schema) => {
        if (!schema || typeof schema.func !== 'function' || schema.func.erCounted) return;
        const original = schema.func;
        const counted = function (...args) {
            if (!this?.initiated) {
                try {
                    const id = String(this.block.type).slice(5);
                    const key = id.startsWith('ers0g') ? `${id}|${this.values?.[0]}` : id;
                    calls.set(key, (calls.get(key) || 0) + 1);
                } catch {
                    /* 세기 실패는 실행에 영향 없게 */
                }
            }
            return original.apply(this, args);
        };
        counted.erCounted = true;
        schema.func = counted;
    };
    const freeze = () => {
        const ticks = (runMs * (globalThis.Entry?.FPS || 60)) / 1000;
        if (ticks < 30 || !calls.size) return;
        const out = {};
        for (const key of [...calls.keys()].sort()) {
            const rate = calls.get(key) / ticks;
            if (rate >= 1 / 64) out[key] = 2 ** Math.round(Math.log2(rate));
        }
        if (Object.keys(out).length) publish(out);
    };
    const watch = () => {
        const E = globalThis.Entry;
        countCalls(E?.block?.function_general);
        countCalls(E?.block?.function_value);
        const running = Boolean(E?.engine?.isState?.('run'));
        if (running) runMs += 500;
        else if (wasRunning) freeze();
        wasRunning = running;
        setTimeout(watch, 500);
    };
    globalThis[key] = Object.freeze({
        observe(handler) {
            if (publish) return;
            publish = handler;
            watch();
        },
        reset() {
            calls.clear();
            runMs = 0;
        },
    });
})();
