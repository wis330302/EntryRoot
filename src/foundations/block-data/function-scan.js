'use strict';

(() => {
    const CONTRACT = 'entryroot.block-data.function-scan/1';
    const key = Symbol.for(CONTRACT);
    const compiler = globalThis[Symbol.for('entryroot.artifact-compiler/1')];
    if (globalThis[key]?.contract === CONTRACT || !compiler?.installClearBoundary) return;

    let services;

    // 등록된 삭제 처리기와 블록 구조가 그대로일 때만 함수 참조 검색 결과를 재사용한다.
    const withFunctionScan = (Entry, run, grouped = false) => {
        const { sourceHash, originalHash, isRedrawDeferred } = services;
        const { Code, Block, Thread } = Entry;
        const remove = Code?.prototype?.removeBlocksByType;
        const list = Code?.prototype?.getBlockList;
        const threads = Code?.prototype?.getThreads;
        const blockList = Block?.prototype?.getBlockList;
        const threadList = Thread?.prototype?.getBlockList;
        if (![remove, list, threads, blockList, threadList].every((fn) => typeof fn === 'function'))
            return run();
        const hash = [remove, list, threads, blockList, threadList].map(originalHash).join('/');
        const getter =
            hash === '364fae7e/6d5581e1/d12bf056/31abfa72/8379ffd0'
                ? '4c034c4a'
                : hash === 'ec22ff22/d7f62095/4c4c27d0/92968df5/9f7e175b'
                  ? '871f03dc'
                  : null;
        if (!getter) return run();

        const vc = Entry.variableContainer;
        const destroy = Entry.Func?.prototype?.destroy;
        const handlers = () => [
            Entry.clearProject,
            vc?.clear,
            vc?.removeFunction,
            Entry.container?.removeFuncBlocks,
            destroy,
            vc?.updateList,
        ];
        const clear =
            !grouped &&
            handlers().every((fn) => typeof fn === 'function') &&
            isRedrawDeferred(vc.updateList) &&
            handlers().slice(0, 5).map(sourceHash).join('/') ===
                '68780cd4/73a2a3d4/f5cef371/ab9f0da6/3ecd2551';
        const stable = clear ? handlers() : null;
        const reusable = () =>
            clear &&
            handlers().every((fn, i) => fn === stable[i]) &&
            Object.values(vc.functions_).every((func) => {
                const menu = func && Object.getOwnPropertyDescriptor(func, 'blockMenuBlock');
                return (
                    func?.destroy === destroy &&
                    (menu ? Object.hasOwn(menu, 'value') && !menu.value : !('blockMenuBlock' in func))
                );
            });
        let index = grouped || reusable() ? new WeakMap() : null;
        const validated = new WeakSet();
        const fields = ['type', 'params', 'statements'];
        let descriptorSource;
        const sameGetter = (get) => {
            const text = Function.prototype.toString.call(get);
            if (text === descriptorSource) return true;
            if (sourceHash(get) !== getter) return false;
            descriptorSource = text;
            return true;
        };
        const trusted = (block) => {
            for (const key of fields) {
                const field = Object.getOwnPropertyDescriptor(block, key);
                if (
                    field?.configurable !== false ||
                    typeof field.get !== 'function' ||
                    !sameGetter(field.get) ||
                    block.data[key] !== block[key]
                )
                    return false;
            }
            validated.add(block);
            return true;
        };
        const mayCall = (value, type, found) => {
            if (!value || typeof value !== 'object') return typeof value === 'function';
            if (value.constructor === Thread) {
                if (value.getBlockList !== threadList || !value._data) return true;
                const blocks = value._data;
                for (let i = 0; i < blocks.length; i += 1) {
                    if (!blocks[i] || mayCall(blocks[i], type, found)) return true;
                }
            } else if (value.constructor === Block) {
                if (
                    value.getBlockList !== blockList ||
                    !value._schema ||
                    !value.data ||
                    (!validated.has(value) && !trusted(value))
                )
                    return true;
                const { type: key, params, statements } = value.data;
                if (key === type || !Array.isArray(params) || !Array.isArray(statements)) return true;
                if (found && typeof key === 'string' && key.startsWith('func_')) found.add(key);
                for (let i = 0; i < params.length; i += 1) if (mayCall(params[i], type, found)) return true;
                for (let i = 0; i < statements.length; i += 1)
                    if (mayCall(statements[i], type, found)) return true;
            }
            return false;
        };
        const filter = function (type) {
            if (
                typeof type === 'string' &&
                type.startsWith('func_') &&
                this.getBlockList === list &&
                this.getThreads === threads
            ) {
                try {
                    const prior = index?.get(this);
                    if (prior && !prior.has(type)) return;
                    const found = index ? new Set() : null;
                    if (
                        !this.getThreads().some(
                            (thread) => thread?.constructor !== Thread || mayCall(thread, type, found),
                        )
                    ) {
                        if (found) index?.set(this, found);
                        return;
                    }
                } catch {}
            }

            const renew = clear && index;
            index = null;
            const result = Reflect.apply(remove, this, arguments);
            if (renew && reusable()) index = new WeakMap();
            return result;
        };
        const patched = [];
        let codes;
        try {
            codes = [
                ...(grouped ? Entry.container.objects_ : Entry.container?.getAllObjects?.() || []).map(
                    (o) => o?.script,
                ),
                ...Object.values(Entry.variableContainer?.functions_ || {}).map((f) => f?.content),
            ];
        } catch {
            return run();
        }
        try {
            for (const code of codes) {
                try {
                    if (
                        code?.constructor !== Code ||
                        code.removeBlocksByType !== remove ||
                        Object.hasOwn(code, 'removeBlocksByType')
                    ) {
                        index = null;
                        continue;
                    }
                    Object.defineProperty(code, 'removeBlocksByType', {
                        value: filter,
                        configurable: true,
                        writable: true,
                    });
                    patched.push(code);
                } catch {
                    index = null;
                }
            }
            return run();
        } finally {
            for (const code of patched) {
                if (Object.getOwnPropertyDescriptor(code, 'removeBlocksByType')?.value === filter) {
                    Reflect.deleteProperty(code, 'removeBlocksByType');
                }
            }
        }
    };
    const removeObjectFunctions = (ids) => {
        const { sourceHash, withListRedrawDeferred } = services;
        const Entry = globalThis.Entry;
        const vc = Entry.variableContainer;
        const group = Array.from(ids);
        const run = () => {
            for (const id of group) vc.removeFunction({ id });
        };
        const destroy = Entry.Func?.prototype?.destroy;
        const handlers = [vc.removeFunction, Entry.container.removeFuncBlocks, destroy];
        if (!handlers.every((fn) => typeof fn === 'function')) return run();
        const hash = handlers.map(sourceHash).join('/');
        if (hash !== 'f5cef371/ab9f0da6/3ecd2551' && hash !== '799a4c93/53ba4223/cd9c5a3c') return run();
        const redraw = typeof vc.updateList === 'function' && sourceHash(vc.updateList);
        if (!['b75e743d', 'afa71664', '3d282473'].includes(redraw)) return run();

        if (
            group.length < 2 ||
            !Array.isArray(Entry.container.objects_) ||
            !group.every((id) => {
                const func = typeof id === 'string' && vc.functions_[id];
                const menu = func && Object.getOwnPropertyDescriptor(func, 'blockMenuBlock');
                return func?.destroy === destroy && menu && Object.hasOwn(menu, 'value') && !menu.value;
            })
        )
            return run();
        return withListRedrawDeferred(() => withFunctionScan(Entry, run, true), true);
    };
    const installed = compiler.installClearBoundary((context) => {
        services = context;
        return withFunctionScan;
    });
    if (installed)
        Object.defineProperty(globalThis, key, {
            value: Object.freeze({ contract: CONTRACT, removeObjectFunctions }),
        });
})();
