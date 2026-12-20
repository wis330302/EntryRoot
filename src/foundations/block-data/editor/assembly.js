'use strict';

(() => {
    const contract = 'entryroot.block-data.editor/1';
    const key = Symbol.for(contract);
    if (globalThis[key]?.contract === contract) return;
    const parts = new Map();
    let sealed = false;

    function define(name, build) {
        if (sealed || parts.has(name) || typeof build !== 'function') throw new Error('EDITOR_PART_INVALID');
        parts.set(name, build);
    }

    function open() {
        const basics = parts.get('primitives')();
        const snapshot = parts.get('snapshots')(basics);
        const bind = (request, schedule) => {
            const ports = Object.assign(Object.create(null), basics, snapshot, { request, schedule });
            const pending = [];
            const link = (connect) => pending.push(connect);
            const bindings = new Proxy(ports, {
                get(target, name) {
                    if (!(name in target)) throw new Error('EDITOR_BINDING_MISSING:' + String(name));
                    return target[name];
                },
            });
            for (const [name, build] of parts) {
                if (name === 'primitives' || name === 'snapshots') continue;
                const values = build(bindings, link);
                for (const id of Object.keys(values)) {
                    if (id in ports) throw new Error('EDITOR_BINDING_DUPLICATE:' + id);
                    ports[id] = values[id];
                }
            }

            for (const connect of pending) connect(bindings);
            return ports;
        };
        return { ...basics, ...snapshot, bind };
    }

    function seal(createHandler) {
        if (sealed) return;
        sealed = true;
        const receive = createHandler(open);
        Object.defineProperty(globalThis, key, {
            value: Object.freeze({ contract, receive }),
            configurable: false,
            writable: false,
        });
    }

    Object.defineProperty(globalThis, key, {
        value: Object.freeze({ contract, define, seal }),
        configurable: true,
    });
})();
